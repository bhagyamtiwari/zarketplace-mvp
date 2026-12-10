// Edge Function: inbound-email
//
// Customer mail arrives here as a webhook, becomes a row in support_tickets,
// and gets an immediate acknowledgement with a reference. That reply is the
// whole point: until now a message to contact@zarketplace.com produced no
// sign at all that it had arrived anywhere, which is the single clearest
// difference between a shop and somebody's inbox.
//
// It is a public endpoint, like razorpay-webhook, so verify_jwt is off for
// it in config.toml and authenticity is proven by a signature instead. Two
// are accepted, because the mail provider has not been chosen yet and this
// should not have to be rewritten when it is:
//
//   1. Standard Webhooks / Svix headers (svix-id, svix-timestamp,
//      svix-signature), which is what Resend sends. Set
//      INBOUND_EMAIL_SIGNING_SECRET to the whsec_... value.
//   2. A shared secret in X-Inbound-Secret, for a forwarder you control,
//      such as a Cloudflare Email Routing worker. Set INBOUND_EMAIL_SECRET.
//
// At least one must be configured or the function refuses every request. It
// will not run open to the internet: an unauthenticated endpoint that sends
// email on demand is a spam relay with our domain on it.
//
// Required secrets:
//   - INBOUND_EMAIL_SIGNING_SECRET and/or INBOUND_EMAIL_SECRET
//   - RESEND_API_KEY, EMAIL_FROM, PUBLIC_SITE_URL (same as send-email)
//   - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (auto-injected)

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { htmlToText } from "../_shared/plainText.ts";
import { REPLY_TO } from "../_shared/email.ts";
import { buildEmail } from "../send-email/templates/index.ts";
import {
  ACK_WINDOW_HOURS,
  clampBody,
  displayName,
  findOrderNumber,
  normaliseEmail,
  shouldAcknowledge,
  type InboundHeaders,
} from "./guards.ts";

const OWN_DOMAINS = ["zarketplace.com"];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const SIGNING_SECRET = Deno.env.get("INBOUND_EMAIL_SIGNING_SECRET");
  const SHARED_SECRET = Deno.env.get("INBOUND_EMAIL_SECRET");
  if (!SIGNING_SECRET && !SHARED_SECRET) {
    console.error("inbound-email: no INBOUND_EMAIL_SIGNING_SECRET and no INBOUND_EMAIL_SECRET");
    return new Response("Server not configured", { status: 500 });
  }

  const rawBody = await req.text();

  const authorised =
    (SHARED_SECRET && timingSafeEqual(req.headers.get("X-Inbound-Secret") ?? "", SHARED_SECRET)) ||
    (SIGNING_SECRET && (await verifySvix(req.headers, rawBody, SIGNING_SECRET)));
  if (!authorised) {
    console.error("inbound-email: rejected, no valid signature or secret");
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  // Resend wraps the message in { type, data }; a hand-rolled forwarder will
  // most likely post the message itself. Accept both.
  const msg = payload?.data ?? payload;
  const headers: InboundHeaders = normaliseHeaders(msg?.headers);

  const fromRaw: string = msg?.from ?? headers["from"] ?? "";
  const fromEmail = normaliseEmail(fromRaw);
  const fromName = displayName(fromRaw) ?? (msg?.from_name ?? null);
  const subject: string = (msg?.subject ?? headers["subject"] ?? "").toString().slice(0, 500);
  const text: string = msg?.text ?? (msg?.html ? htmlToText(msg.html) : "");
  const messageId: string | null = (msg?.message_id ?? msg?.messageId ?? headers["message-id"] ?? null) || null;

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

  // Redelivery and retries. The unique index on message_id is the real
  // guarantee; this check is so the ordinary case does not rely on an error.
  if (messageId) {
    const { data: seen } = await supabase
      .from("support_tickets")
      .select("id, reference")
      .eq("message_id", messageId)
      .maybeSingle();
    if (seen) {
      console.log("inbound-email: already recorded", seen.reference);
      return json({ ok: true, duplicate: true, reference: seen.reference });
    }
  }

  // How many acknowledgements this address has already had today, which is
  // the one input to the rate limit that the guards cannot work out alone.
  const since = new Date(Date.now() - ACK_WINDOW_HOURS * 3600_000).toISOString();
  const { count: recentFromSender } = await supabase
    .from("support_tickets")
    .select("id", { count: "exact", head: true })
    .eq("from_email", fromEmail)
    .not("acknowledged_at", "is", null)
    .gte("received_at", since);

  const decision = shouldAcknowledge({
    from: fromRaw,
    headers,
    ownDomains: OWN_DOMAINS,
    recentFromSender: recentFromSender ?? 0,
  });

  // Tie it to an account and an order where we can. Best effort: a ticket
  // with neither is still a ticket, and guessing wrong here costs nothing
  // because nothing is decided on it.
  const orderNumber = findOrderNumber(subject, text);
  let orderId: string | null = null;
  let userId: string | null = null;
  if (orderNumber) {
    const { data: order } = await supabase
      .from("orders")
      .select("id, buyer_id")
      .eq("order_number", orderNumber)
      .maybeSingle();
    orderId = order?.id ?? null;
    userId = order?.buyer_id ?? null;
  }
  if (!orderId) {
    // No number quoted, which is most messages. Their latest order is the
    // one they are almost certainly writing about, and having it on the
    // ticket is the difference between reading a complaint and answering
    // one. It is a hint for whoever opens the queue, not a fact: nothing is
    // decided on it, and a wrong guess costs a glance.
    const { data: recent } = await supabase
      .from("orders")
      .select("id, buyer_id")
      .eq("buyer_email", fromEmail)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    orderId = recent?.id ?? null;
    userId = userId ?? recent?.buyer_id ?? null;
  }

  const { data: ticket, error } = await supabase
    .from("support_tickets")
    .insert({
      from_email: fromEmail,
      from_name: fromName,
      subject,
      body: clampBody(text),
      message_id: messageId,
      provider_payload: payload,
      order_id: orderId,
      user_id: userId,
      ack_skipped_reason: decision.ack ? null : decision.reason,
    })
    .select("id, reference")
    .single();

  if (error) {
    // A duplicate that slipped past the check above: two deliveries of the
    // same message racing. Already recorded is a success, not a failure, and
    // a 500 here would have the provider retry it a third time.
    if ((error as any).code === "23505") {
      console.log("inbound-email: duplicate on insert", messageId);
      return json({ ok: true, duplicate: true });
    }
    console.error("inbound-email: insert failed", error);
    return new Response("Could not record message", { status: 500 });
  }

  if (!decision.ack) {
    console.log("inbound-email: recorded without replying", ticket.reference, decision.reason);
    return json({ ok: true, reference: ticket.reference, acknowledged: false, reason: decision.reason });
  }

  const sent = await sendAck({
    to: fromEmail,
    name: fromName,
    subject,
    reference: ticket.reference,
  });

  if (sent) {
    await supabase
      .from("support_tickets")
      .update({ acknowledged_at: new Date().toISOString() })
      .eq("id", ticket.id);
  }

  return json({ ok: true, reference: ticket.reference, acknowledged: sent });
});

async function sendAck(o: { to: string; name: string | null; subject: string; reference: string }): Promise<boolean> {
  const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
  const EMAIL_FROM = Deno.env.get("EMAIL_FROM") ?? "onboarding@resend.dev";
  const siteUrl = Deno.env.get("PUBLIC_SITE_URL") ?? "https://www.zarketplace.com";

  const built = buildEmail("support_ack", {
    order: {},
    siteUrl,
    extra: { to: o.to, name: o.name, subject: o.subject, reference: o.reference },
  });

  if (!RESEND_API_KEY) {
    console.log("[inbound-email] RESEND_API_KEY not set; not sending", built.subject);
    return false;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: built.to,
      subject: built.subject,
      html: built.html,
      // Gmail and Outlook both treat a missing plain-text part as a spam
      // signal, and this is the one email we most need delivered.
      text: htmlToText(built.html),
      reply_to: REPLY_TO,
      // Tells any auto-responder on the other end not to answer this, which
      // is the other half of the loop protection in guards.ts: theirs.
      headers: {
        "Auto-Submitted": "auto-replied",
        "X-Auto-Response-Suppress": "All",
      },
    }),
  });

  if (!res.ok) {
    console.error("[inbound-email] Resend rejected the acknowledgement", await res.text());
    return false;
  }
  return true;
}

/** Lower-cased header bag, from whatever shape the provider sent. */
function normaliseHeaders(input: unknown): InboundHeaders {
  const out: InboundHeaders = {};
  if (!input) return out;
  // An object of name -> value.
  if (!Array.isArray(input) && typeof input === "object") {
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k.toLowerCase()] = v == null ? undefined : String(v);
    }
    return out;
  }
  // An array of { name, value }, which is the other common shape.
  if (Array.isArray(input)) {
    for (const h of input) {
      const name = (h?.name ?? h?.key ?? "").toString().toLowerCase();
      if (name) out[name] = h?.value == null ? undefined : String(h.value);
    }
  }
  return out;
}

/**
 * Standard Webhooks signature, as Resend and anything else on Svix sends it.
 * The signed payload is `${id}.${timestamp}.${body}`, and the header can
 * carry several space-separated versioned signatures during a key rotation,
 * any one of which being right is enough.
 */
async function verifySvix(headers: Headers, body: string, secret: string): Promise<boolean> {
  const id = headers.get("svix-id") ?? headers.get("webhook-id");
  const timestamp = headers.get("svix-timestamp") ?? headers.get("webhook-timestamp");
  const signatureHeader = headers.get("svix-signature") ?? headers.get("webhook-signature");
  if (!id || !timestamp || !signatureHeader) return false;

  // Replay window. Without it a captured delivery can be posted back to us
  // for as long as the secret lives.
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false;

  const key = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = Uint8Array.from(atob(key), (c) => c.charCodeAt(0));
  } catch {
    keyBytes = new TextEncoder().encode(key);
  }

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));

  return signatureHeader
    .split(" ")
    .map((part) => (part.includes(",") ? part.split(",")[1] : part))
    .some((candidate) => timingSafeEqual(candidate, expected));
}

/** Constant-time compare, so a wrong secret cannot be found a byte at a time. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
