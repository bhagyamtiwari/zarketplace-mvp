// A client-side ceiling on how many OTPs one browser can ask for.
//
// Honest about what this is: a courtesy brake, not a security control. It
// lives in localStorage, so anyone willing to open devtools can clear it. The
// protections that actually hold are the CAPTCHA (Supabase verifies the token
// server-side before the Send SMS hook runs) and the SMS rate limits set in
// the Supabase dashboard.
//
// What it does buy, which is not nothing: a stuck retry loop, a leaning
// finger on the resend button or a bored visitor cannot run up an MSG91 bill
// before the server-side limits notice. It also lets the UI say "wait a
// minute" instead of showing a 429 from somewhere deeper.

const KEY = 'zk_otp_sends';

/**
 * Seconds the resend button stays disabled after a send. A minute, because
 * the carrier leg alone can take twenty seconds and a resend before the first
 * SMS lands buys a second message and no new information. Correcting the
 * number is not made to wait: the cooldown follows the number, not the form.
 */
export const RESEND_COOLDOWN_SECONDS = 60;

/** Most codes one number may be sent from this browser within the window. */
const PER_NUMBER_LIMIT = 5;
/** Most codes this browser may request across all numbers within the window. */
const TOTAL_LIMIT = 10;
/** How long sends are remembered, in milliseconds. */
const WINDOW_MS = 60 * 60 * 1000;

interface Send {
  phone: string;
  at: number;
}

function read(): Send[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - WINDOW_MS;
    return parsed.filter(
      (s): s is Send =>
        !!s && typeof (s as Send).phone === 'string' && typeof (s as Send).at === 'number' && (s as Send).at > cutoff,
    );
  } catch {
    // Private browsing, a full quota, or someone editing the key by hand.
    // None of those should stop a real user signing in.
    return [];
  }
}

function write(sends: Send[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(sends));
  } catch {
    /* storage unavailable; the server-side limits still apply */
  }
}

/** Null when a send is allowed, or the reason to show when it is not. */
export function blockedReason(phone: string): string | null {
  const sends = read();
  if (sends.filter((s) => s.phone === phone).length >= PER_NUMBER_LIMIT) {
    return 'Too many codes sent to this number. Try again in an hour, or sign in with your email and password.';
  }
  if (sends.length >= TOTAL_LIMIT) {
    return 'Too many codes requested from this device. Try again in an hour, or sign in with your email and password.';
  }
  return null;
}

/** Records a send. Call it only once the request has actually gone out. */
export function recordSend(phone: string): void {
  const sends = read();
  sends.push({ phone, at: Date.now() });
  write(sends);
}

/** Clears the count for a number, once its code has been verified. */
export function clearSends(phone: string): void {
  write(read().filter((s) => s.phone !== phone));
}
