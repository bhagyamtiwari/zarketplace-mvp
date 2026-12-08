// Edge Function: notify-ops
//
// Drains public.ops_notifications and mails the operator. This is the push
// that was missing: a vendor submits, the form promises an offer within 24
// hours, and until now nothing told a human it had happened. Submissions sat
// for days.
//
// Called by a trigger through pg_net the moment a submission lands, not by a
// cron. See 20261208100422_cron_io_reduction.sql for why this codebase is now
// careful about anything that ticks when there is nothing to do.
//
// Authorization: the same shared secret dispatch-vendor-emails uses. There is
// no session here, because the caller is Postgres.
//
// The recipient is read from internal_config.ops_email and is never taken
// from the request or from a row. A caller cannot redirect these anywhere,
// and the payload a row carries is item facts only, written by a
// SECURITY DEFINER trigger. No vendor name, email or address goes in an
// inbox: the operator is one click from all of it in the portal.

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { htmlToText } from "../_shared/plainText.ts";
import { REPLY_TO } from "../_shared/email.ts";

const BATCH = 25;
const MAX_ATTEMPTS = 4;

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string
  ));
}

function renderSubmission(payload: Record<string, unknown>, site: string, listingId: string) {
  const title = esc(payload.title) || "Untitled item";
  const brand = esc(payload.brand);
  const facts = [brand, esc(payload.category), esc(payload.size), esc(payload.condition)]
    .filter(Boolean).join(" &middot; ");
  // Straight to the pricing screen. An alert that makes you go and find the
  // thing it is telling you about is most of the delay it was meant to fix.
  const link = `${site}/admin?listing=${encodeURIComponent(listingId)}`;
  const img = typeof payload.image_url === "string" && payload.image_url
    ? `<img src="${esc(payload.image_url)}" width="120" height="120" alt="" style="display:block;border:1px solid #e4e4e7;object-fit:cover;margin:0 0 16px" />`
    : "";

  return {
    subject: `New item to price: ${title}`,
    html: `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#000">
<p style="margin:0 0 16px"><strong>A vendor has sent in an item.</strong> They were told they would get an offer within 24 hours.</p>
${img}
<p style="margin:0 0 4px;font-size:17px;font-weight:700">${title}</p>
<p style="margin:0 0 16px;color:#52525b">${facts || "No further details given"}</p>
<p style="margin:0 0 16px"><a href="${link}" style="background:#000;color:#fff;padding:12px 20px;text-decoration:none;display:inline-block;font-weight:700">Price this item</a></p>
<p style="margin:0;color:#71717a;font-size:13px">You are getting this because you are the operator on zarketplace.</p>
</div>`,
  };
}

serve(async (req) => {
  const secret = Deno.env.get("DISPATCH_SECRET");
  const provided = req.headers.get("x-dispatch-secret");
  if (!secret || provided !== secret) {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403, headers: { "Content-Type": "application/json" },
    });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
  const EMAIL_FROM = Deno.env.get("EMAIL_FROM") ?? "onboarding@resend.dev";
  const SITE = Deno.env.get("PUBLIC_SITE_URL") ?? "https://www.zarketplace.com";

  const db = createClient(SUPABASE_URL, SERVICE_KEY);

  const { data: cfg } = await db
    .from("internal_config").select("value").eq("key", "ops_email").maybeSingle();
  // Blank counts as unset: the key may exist with an empty value, and
  // Resend would reject "" as a recipient four times before giving up.
  const to = ((cfg as { value?: string } | null)?.value ?? "").trim() || null;

  const { data: rows, error } = await db
    .from("ops_notifications")
    .select("id, kind, listing_id, payload, attempts")
    .eq("status", "queued")
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(BATCH);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { "Content-Type": "application/json" },
    });
  }

  // No address configured is a setup problem, not a per-row failure. Burning
  // all four attempts on it would silently drop every alert until someone
  // noticed, so the rows are left alone and the answer says why.
  if (!to) {
    return new Response(JSON.stringify({
      ok: false,
      reason: "internal_config.ops_email is not set, so nothing was sent",
      queued: rows?.length ?? 0,
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  let sent = 0, failed = 0;

  for (const row of (rows ?? []) as Array<{
    id: number; kind: string; listing_id: string;
    payload: Record<string, unknown>; attempts: number;
  }>) {
    const email = row.kind === "submission_received"
      ? renderSubmission(row.payload ?? {}, SITE, row.listing_id)
      : null;

    if (!email) {
      await db.from("ops_notifications").update({
        status: "failed", attempts: row.attempts + 1,
        last_error: `No template for ${row.kind}`,
      }).eq("id", row.id);
      failed++;
      continue;
    }

    try {
      if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY not configured");

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: EMAIL_FROM, reply_to: REPLY_TO, to,
          subject: email.subject, html: email.html, text: htmlToText(email.html),
        }),
      });

      if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);

      await db.from("ops_notifications").update({
        status: "sent", sent_at: new Date().toISOString(), attempts: row.attempts + 1,
      }).eq("id", row.id);
      sent++;
    } catch (err) {
      const attempts = row.attempts + 1;
      await db.from("ops_notifications").update({
        status: attempts >= MAX_ATTEMPTS ? "failed" : "queued",
        attempts,
        last_error: String((err as Error).message ?? err).slice(0, 500),
      }).eq("id", row.id);
      failed++;
    }
  }

  return new Response(JSON.stringify({ ok: true, sent, failed, considered: rows?.length ?? 0 }), {
    headers: { "Content-Type": "application/json" },
  });
});
