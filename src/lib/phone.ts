// Indian mobile numbers: normalisation to E.164 and display formatting.
//
// One place, because the same number arrives in several shapes and every one
// of them has to end up as the identical +91XXXXXXXXXX string. Supabase keys
// a phone identity on the exact text, so "+919876543210" and "+91 98765
// 43210" would be two different people.
//
// What people actually type, all of it seen in the live profiles table:
//   9876543210         the plain ten digits
//   98765 43210        with the habitual space
//   09876543210        with the old STD leading zero (14 live rows had this)
//   +91 9876543210     already international
//   919876543210       country code, no plus
//   0091 9876543210    the ISD prefix instead of a plus

/** A ten-digit Indian mobile: the series are 6, 7, 8 and 9. */
export const IN_MOBILE_RE = /^[6-9]\d{9}$/;

/** +91 followed by a valid ten-digit Indian mobile. What we store and send. */
export const IN_E164_RE = /^\+91[6-9]\d{9}$/;

/** The only country we send OTPs to. DLT registration is India-only. */
export const IN_DIAL_CODE = '+91';

/**
 * The ten national digits of an Indian mobile, or null if the input cannot be
 * read as one. Tolerant of spaces, dashes, brackets, a leading +, a leading
 * 0, a 91 country code and a 0091 ISD prefix, in any combination.
 */
export function toNationalDigits(input: string): string | null {
  let d = (input || '').replace(/\D/g, '');
  if (!d) return null;
  // 0091..., 00 91... - the ISD prefix, which is just a typed-out plus.
  if (d.startsWith('00')) d = d.slice(2);
  // 91XXXXXXXXXX - country code with or without the plus.
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  // 0XXXXXXXXXX - the STD zero, which no mobile number needs.
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return IN_MOBILE_RE.test(d) ? d : null;
}

/**
 * The E.164 form we hand to Supabase, or null if the input is not a valid
 * Indian mobile. Every send and verify call goes through this, so a user who
 * types their number differently the second time still reaches one account.
 */
export function toE164(input: string): string | null {
  const d = toNationalDigits(input);
  return d ? `${IN_DIAL_CODE}${d}` : null;
}

/** True when the input is a usable Indian mobile. */
export function isValidIndianMobile(input: string): boolean {
  return toNationalDigits(input) !== null;
}

/** "9876543210" -> "98765 43210". How the number is read aloud here. */
export function formatNational(digits: string): string {
  const d = (digits || '').replace(/\D/g, '').slice(0, 10);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

/** "+919876543210" -> "+91 98765 43210", for showing the number back. */
export function formatE164(e164: string): string {
  if (!IN_E164_RE.test(e164)) return e164;
  return `${IN_DIAL_CODE} ${formatNational(e164.slice(3))}`;
}

/**
 * Keeps a typed field to the ten national digits. Used as the input's
 * onChange, so a pasted "+91 98765 43210" collapses to "9876543210" rather
 * than being truncated to the first ten characters of the wrong thing.
 */
export function sanitiseNationalInput(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length > 10) {
    const national = toNationalDigits(digits);
    if (national) return national;
  }
  return digits.slice(0, 10);
}
