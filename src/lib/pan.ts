// PAN: the one piece of paperwork a payout can wait on.
//
// Where the line sits is not decided here, and deliberately not decided
// anywhere in this codebase. The database holds the threshold
// (acquisition_config.pan_required_above), totals each vendor's payouts for
// the financial year as each one is raised, and writes the answer onto the
// vendor as pan_required_at. Everything on this side reads that one timestamp
// and never does the arithmetic itself, so there is no second copy of a
// number an accountant may want to move.

/** Five letters, four digits, one letter: the format every PAN takes. */
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/**
 * What a PAN field should hold while it is being typed: capitals and digits,
 * no spaces or dashes, never longer than a PAN.
 */
export function normalisePan(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

export function isValidPan(input: string | null | undefined): boolean {
  return PAN_REGEX.test((input ?? '').trim().toUpperCase());
}

/** The vendor-record fields this decision is made from. */
export interface PanStanding {
  pan: string | null;
  pan_required_at: string | null;
}

/**
 * True when we have asked for a PAN and do not have one. This is the whole
 * rule: a payout to this vendor cannot go out until it is false. The database
 * enforces the same thing on the payouts table, so a screen that forgets to
 * check still cannot pay someone.
 */
export function panOutstanding(v: PanStanding | null | undefined): boolean {
  if (!v?.pan_required_at) return false;
  return !isValidPan(v.pan);
}
