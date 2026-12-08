// Supabase's Send SMS hook. GoTrue calls this with the user and the OTP it
// generated; this sends that OTP over MSG91 and reports success or failure.
//
// Deployed with verify_jwt false, deliberately: the caller is GoTrue, not a
// signed-in user, and it authenticates with a Standard Webhooks signature
// that this function verifies itself. Turning verify_jwt on would reject
// every real call.
//
// The SMS wording is fixed by India's DLT rules and lives in the MSG91
// template, not here. Nothing in this file should ever set message text.

import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const fail = (code: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: code, message } }), {
    status: code,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  // Config first, and loudly. Read with ! and a missing secret becomes the
  // string "undefined" on the wire: MSG91 answers 400 "Template ID Missing or
  // Invalid Template", which reads as a vendor problem and sends you to their
  // dashboard to debug our own unset variable. Ask here instead.
  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  const authKey = Deno.env.get("MSG91_AUTH_KEY");
  const templateId = Deno.env.get("MSG91_TEMPLATE_ID");
  if (!hookSecret || !authKey || !templateId) {
    // Names only, never values: these are credentials.
    console.error("send-sms is missing configuration", {
      SEND_SMS_HOOK_SECRET: Boolean(hookSecret),
      MSG91_AUTH_KEY: Boolean(authKey),
      MSG91_TEMPLATE_ID: Boolean(templateId),
    });
    return fail(500, "SMS is not configured");
  }

  const payload = await req.text();
  const headers = Object.fromEntries(req.headers);
  const secret = hookSecret.replace("v1,whsec_", "");

  let data: any;
  try {
    data = new Webhook(secret).verify(payload, headers);
  } catch {
    return fail(401, "Invalid signature");
  }

  // Which number to text.
  //
  // Supabase sends this hook for two different events and does not use the
  // same field for both. A sign-in or sign-up puts the number on the user as
  // `phone`. Linking a number to an existing account goes through
  // updateUser({ phone }), and there the number is somewhere else, so check
  // the places it can be rather than assume one. A change wins over the
  // account's current number: the code belongs to the new number.
  //
  // Deliberately NOT searched: user_metadata. A stale number left there by an
  // old signup would send someone else's phone a live code.
  const candidates = [
    data.user?.phone_change,
    data.user?.new_phone,
    data.sms?.phone,
    data.phone,
    data.user?.phone,
  ];
  const found = candidates.find((v) => typeof v === "string" && /\d{10}/.test(v));
  const target = (found ?? "").replace(/\D/g, "");

  if (!/^\d{10,15}$/.test(target)) {
    // Nothing to send to. Print the shape of what arrived so this is a fact
    // to read rather than a thing to guess at twice. The OTP is redacted:
    // it is a live credential and must never reach the logs.
    console.error("No number to text. Payload shape: " + JSON.stringify({
      top_keys: Object.keys(data ?? {}),
      user_keys: Object.keys(data?.user ?? {}),
      sms: { ...(data?.sms ?? {}), otp: "[redacted]" },
      phone_like_fields: Object.fromEntries(
        Object.entries(data?.user ?? {}).filter(([k]) => k.toLowerCase().includes("phone")),
      ),
    }));
    return fail(500, "No phone number on the request");
  }

  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.searchParams.set("template_id", templateId);
  url.searchParams.set("mobile", target);
  url.searchParams.set("otp", data.sms.otp);

  const res = await fetch(url, {
    method: "POST",
    headers: { authkey: authKey, "Content-Type": "application/json" },
    body: "{}",
  });
  const body = await res.json().catch(() => ({}));

  if (!res.ok || body.type === "error") {
    // Why this line exists. When MSG91 refuses, the only account of why is in
    // its reply. Supabase does not surface a hook's response body: the user
    // sees "Unexpected status code returned from hook: 500" and nothing more,
    // so without this the failure is unreadable from either end.
    //
    // Never log `url` or data.sms.otp here. The OTP travels as a query
    // parameter, so logging the URL would write live one-time codes into the
    // function logs. Status and MSG91's own message are enough.
    console.error("MSG91 refused the send", { status: res.status, body });
    return fail(500, body.message ?? "MSG91 send failed");
  }

  return new Response("{}", { headers: { "Content-Type": "application/json" } });
});
