// Somebody wrote to us. This says it arrived, gives them the reference, and
// says when they will hear back.
//
// It is the only email we send that is answering a person rather than an
// order, so it is the shortest one we have. Someone who has just written in
// with a problem does not want a newsletter; they want to know a human will
// see it. Four sentences, no button, nothing to click.
//
// It is also our acknowledgement for the purposes of the commitment on the
// Grievance page, which is why it says a working day rather than being vague.
import { shell, baseStyle, EmailContent, EmailContext, esc, header, MUTED, INK } from "./_shared.ts";

export function supportAck(ctx: EmailContext): EmailContent {
  const reference = String(ctx.extra?.reference ?? "");
  const to = String(ctx.extra?.to ?? "");
  const name = String(ctx.extra?.name ?? "").trim();
  const theirSubject = String(ctx.extra?.subject ?? "").trim();

  return {
    to,
    // The reference goes in the subject so their own reply carries it back
    // without anyone having to be asked to quote it.
    subject: `We have your message · ${reference}`,
    html: shell(`<div style="${baseStyle}">
      ${header(ctx.siteUrl)}
      <h1 style="color:${INK}; font-weight:900; text-transform:uppercase; letter-spacing:-1px;">We have it.</h1>
      <p style="color:${INK}; margin:0 0 14px;">${name ? `Hi ${esc(name)},` : "Hi,"}</p>
      <p style="color:${INK}; margin:0 0 14px;">Your message reached us${theirSubject ? ` about <strong>${esc(theirSubject)}</strong>` : ""}, and a person will read it. We reply within one working day. If it is going to take longer than that, we will write and tell you why before the day is out.</p>
      <p style="color:${INK}; margin:0 0 14px;">Your reference is <strong>${esc(reference)}</strong>. Replying to this email keeps everything in one place, so there is no need to write again.</p>
      <p style="color:${MUTED}; font-size:13px; margin:0;">If your message is about an order and you have not sent the order number yet, replying with it will get you a faster answer.</p>
    </div>`),
  };
}
