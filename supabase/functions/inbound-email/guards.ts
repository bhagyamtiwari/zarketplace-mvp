// Whether an inbound message should get an automatic acknowledgement.
//
// Deliberately free of Deno, of network calls and of anything to do with the
// database, so the rules can be read in one sitting and tested by
// tests/inbound-email.test.ts under plain node. The function that uses them
// is index.ts in this folder.
//
// The stakes are higher than they look. An auto-responder that replies to the
// wrong thing is not merely untidy:
//
//   - Reply to another auto-responder and the two of you send mail to each
//     other until somebody notices. The classic version of this takes down a
//     mailing list; ours would burn the Resend quota and get the domain's
//     reputation marked down, which quietly stops order confirmations
//     arriving.
//   - Reply to a bounce and you are mailing a mailbox that already said it
//     does not exist, which is itself a spam signal.
//   - Reply to a mailing list and everyone on it receives it.
//
// So the default is to stay quiet. Every guard below says no to sending, and
// a message has to get past all of them to be worth a reply. When one fires
// we still record the ticket: the message is real and somebody should read
// it, we just do not answer it by machine.

/** Why we are not replying. Stored on the ticket so the queue can say so. */
export type SkipReason =
  | 'auto_submitted'
  | 'bulk_or_list'
  | 'no_reply_sender'
  | 'system_sender'
  | 'own_domain'
  | 'rate_limited'
  | 'no_sender';

export interface InboundHeaders {
  [name: string]: string | undefined;
}

/** Header lookup that does not care about case, since providers disagree. */
export function header(headers: InboundHeaders, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) return headers[key];
  }
  return undefined;
}

/**
 * The local parts that belong to machines rather than people. Matched on the
 * part before the @, so a human called "Noreply Sharma" is unaffected and
 * `no-reply@anything` is caught wherever it comes from.
 */
const SYSTEM_LOCAL_PARTS = [
  'mailer-daemon',
  'postmaster',
  'bounce',
  'bounces',
  'notifications',
  'notification',
  'no-reply',
  'noreply',
  'donotreply',
  'do-not-reply',
  'nobody',
];

/** Normalise an address for comparison and for storage. */
export function normaliseEmail(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  // "Bhagyam Tiwari <bt@example.com>" is as common as a bare address.
  const angled = value.match(/<([^>]+)>/);
  return (angled ? angled[1] : value).trim().toLowerCase();
}

/** The display name, where the provider gave us one inside the From header. */
export function displayName(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  const m = value.match(/^\s*"?([^"<]*?)"?\s*</);
  const name = (m?.[1] ?? '').trim();
  return name || null;
}

export interface AckDecision {
  ack: boolean;
  reason?: SkipReason;
}

const SEND: AckDecision = { ack: true };
const skip = (reason: SkipReason): AckDecision => ({ ack: false, reason });

/**
 * Decide whether to acknowledge.
 *
 * `recentFromSender` is how many messages this address has already had an
 * acknowledgement for inside the window the caller chose. The caller counts
 * them, because that is a database question; the limit lives here, because it
 * is a rule.
 */
export function shouldAcknowledge(input: {
  from: string | null | undefined;
  headers: InboundHeaders;
  ownDomains: string[];
  recentFromSender: number;
}): AckDecision {
  const from = normaliseEmail(input.from);
  if (!from || !from.includes('@')) return skip('no_sender');

  // RFC 3834. Any value other than "no" means the message was itself sent by
  // a machine, and the whole point of the header is to stop us answering.
  const autoSubmitted = (header(input.headers, 'auto-submitted') ?? '').trim().toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return skip('auto_submitted');

  // Microsoft's version of the same request.
  if (header(input.headers, 'x-auto-response-suppress')) return skip('auto_submitted');
  // What most auto-responders set on their own replies.
  if (header(input.headers, 'x-autoreply') || header(input.headers, 'x-autorespond')) {
    return skip('auto_submitted');
  }

  // Mailing lists and bulk senders. Replying reaches everyone, or nobody.
  if (header(input.headers, 'list-id') || header(input.headers, 'list-unsubscribe')) {
    return skip('bulk_or_list');
  }
  const precedence = (header(input.headers, 'precedence') ?? '').trim().toLowerCase();
  if (['bulk', 'list', 'junk', 'auto_reply'].includes(precedence)) return skip('bulk_or_list');

  // An empty return path is how a bounce says "do not bounce this back".
  // A missing one means the provider did not pass the header on, which is
  // not the same thing and is not a reason to stay quiet.
  if ((header(input.headers, 'return-path') ?? '').trim() === '<>') {
    return skip('auto_submitted');
  }

  const [localPart, domain] = from.split('@');

  // Never answer ourselves. Without this, one misrouted address is an
  // infinite loop between this function and its own acknowledgement.
  if (input.ownDomains.some((d) => domain === d.toLowerCase() || domain.endsWith(`.${d.toLowerCase()}`))) {
    return skip('own_domain');
  }

  if (SYSTEM_LOCAL_PARTS.includes(localPart)) return skip('system_sender');
  // Catches no-reply+anything@ and the longer variants nobody standardised.
  if (/^(no.?reply|do.?not.?reply)\b/.test(localPart)) return skip('no_reply_sender');

  if (input.recentFromSender >= ACK_LIMIT_PER_SENDER) return skip('rate_limited');

  return SEND;
}

/**
 * Acknowledgements to one address inside the caller's window.
 *
 * Three, not one. Somebody writing three times in a day about three different
 * orders should be told we have all three. Somebody whose mail server has
 * gone into a loop stops at three, which costs us nothing and makes the loop
 * visible in the queue rather than in the Resend bill.
 */
export const ACK_LIMIT_PER_SENDER = 3;

/** The window the caller should count over, in hours. */
export const ACK_WINDOW_HOURS = 24;

/**
 * An order number quoted anywhere in the subject or body.
 *
 * Only used to tie a ticket to an order in the queue, never to decide
 * anything. Matching is deliberately loose, because people retype these from
 * a phone screen, and wrong is no worse here than null.
 */
export function findOrderNumber(subject: string | null | undefined, body: string | null | undefined): string | null {
  const text = `${subject ?? ''}\n${body ?? ''}`;
  const m = text.match(/\b(ZK[A-Z]?-?\d{4,}|ORD-?\d{4,})\b/i);
  return m ? m[1].toUpperCase() : null;
}

/** Trim a body to something a queue can hold without storing an entire thread. */
export function clampBody(body: string | null | undefined, max = 20000): string {
  const value = (body ?? '').replace(/\r\n/g, '\n').trim();
  return value.length <= max ? value : `${value.slice(0, max)}\n\n[truncated]`;
}
