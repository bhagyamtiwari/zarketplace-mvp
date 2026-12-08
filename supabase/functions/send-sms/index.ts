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
//
// This file is the source of what is deployed, but deploying is by hand
// (a merge does not ship Supabase functions). Diff it against the live
// version before you touch it.

import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const fail = (code: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: code, message } }), {
    status: code,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  const payload = await req.text();
  const headers = Object.fromEntries(req.headers);
  const secret = Deno.env.get("SEND_SMS_HOOK_SECRET")!.replace("v1,whsec_", "");

  let data: any;
  try {
    data = new Webhook(secret).verify(payload, headers);
  } catch {
    return fail(401, "Invalid signature");
  }

  // Which number to text, and why this is not just data.user.phone.
  //
  // Two different events reach this hook. A sign-in or sign-up puts the
  // number on the user as `phone`. A phone change (updateUser({ phone }),
  // which is how an existing account links a number) leaves `phone` as
  // whatever the account already had and puts the new number in
  // `phone_change`. For an email-only account `phone` is empty there, so
  // reading only `phone` sent MSG91 a blank mobile and it refused the send.
  // The change takes precedence: during a change the code belongs to the new
  // number, not the old one.
  const target = (data.user?.phone_change || data.user?.phone || "").replace(/^\+/, "");

  if (!/^\d{10,15}$/.test(target)) {
    // No usable number, so there is nothing to send. Say so here rather than
    // letting MSG91 answer for us: a refusal from them for a blank mobile
    // reads as an outage when it is really a payload we did not handle.
    console.error("No number to text", {
      has_phone: Boolean(data.user?.phone),
      has_phone_change: Boolean(data.user?.phone_change),
      digits: target.length,
    });
    return fail(500, "No phone number on the request");
  }

  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.searchParams.set("template_id", Deno.env.get("MSG91_TEMPLATE_ID")!);
  url.searchParams.set("mobile", target);
  url.searchParams.set("otp", data.sms.otp);

  const res = await fetch(url, {
    method: "POST",
    headers: { authkey: Deno.env.get("MSG91_AUTH_KEY")!, "Content-Type": "application/json" },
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
