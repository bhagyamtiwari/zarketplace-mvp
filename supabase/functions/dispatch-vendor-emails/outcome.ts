// What to do with one queued vendor notification.
//
// Pulled out of index.ts so it can be tested under plain node, because the
// cost of getting it wrong is not an error anyone sees. It is a vendor who
// hears nothing: this is the code that decided three people who sent us an
// item on 9 December were never told it arrived.
//
// The distinction that was missing is between a message that cannot be sent
// and a message that cannot be sent YET. Both were marked "failed" on the
// first try, and nothing retries a failure.
//
//   - No template for the kind is a bug in our code. Retrying runs the same
//     bug four times. Abandon it and let it show up in the queue.
//   - No address on file is a waiting state, not a verdict. Someone who signs
//     in with their phone has no email anywhere until the selling flow asks
//     for one, and a notification enqueued around that moment has to survive
//     until the address lands. So it waits, and it does not spend an attempt
//     doing so: attempts exist to stop us hammering a provider that is
//     refusing us, and nobody is being hammered while we wait for a field to
//     be filled in.

export type Outcome =
  /** Send it to this address. */
  | { action: 'send'; to: string }
  /** Leave it queued and do not count an attempt: the reason may resolve. */
  | { action: 'wait'; reason: string }
  /** Give up for good: retrying cannot help. */
  | { action: 'abandon'; reason: string };

/** An address we are willing to send to. Not validation, just a sanity check. */
function usable(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim().toLowerCase();
  return value.includes('@') && !value.startsWith('@') && !value.endsWith('@') ? value : null;
}

export function resolveOutcome(input: {
  /** vendors.email, the row the dispatcher has always read. */
  vendorEmail?: string | null;
  /**
   * profiles.email, where the selling flow actually writes the address a
   * phone-first vendor types. The two had drifted apart: ensure_vendor_row
   * copies auth.users.email, which is null for a phone signup, so every
   * phone-first vendor had a blank vendors.email and an address sitting in
   * profiles that nothing read.
   */
  profileEmail?: string | null;
  /** Whether a template rendered for this kind. */
  hasTemplate: boolean;
  kind: string;
}): Outcome {
  // Checked first: if the template is missing, the address does not matter,
  // and the missing template is the thing worth reporting.
  if (!input.hasTemplate) {
    return { action: 'abandon', reason: `No template for ${input.kind}` };
  }

  const to = usable(input.vendorEmail) ?? usable(input.profileEmail);
  if (!to) {
    return { action: 'wait', reason: 'Waiting for an email address for this vendor' };
  }

  return { action: 'send', to };
}
