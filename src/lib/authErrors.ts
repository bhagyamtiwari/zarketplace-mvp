// Supabase auth errors, turned into something a person can act on.
//
// GoTrue's own strings are written for developers ("Token has expired or is
// invalid"), and some of them are deliberately vague for security reasons. A
// login screen has to say what went wrong and what to do next, so the codes
// are mapped by hand. error.code is checked first because it is stable;
// message matching is only a fallback for older responses that carry no code.
//
// One deliberate limitation: GoTrue returns the same otp_expired for a wrong
// code and for an expired one, so the copy has to cover both honestly rather
// than guess which it was.

import type { AuthError } from '@supabase/supabase-js';

export type AuthStep = 'send' | 'verify' | 'password' | 'link';

/** Copy for an error, fit to show the user, plus whether retrying may help. */
export interface DescribedError {
  message: string;
  /** True when the number itself is the problem, so the form should go back. */
  restart?: boolean;
  /** Seconds the user should wait before trying again, when the server says. */
  retryAfter?: number;
}

/** Pulls "try again in 47 seconds" out of a rate-limit message. */
function parseRetryAfter(message: string): number | undefined {
  const m = /after (\d+) second/i.exec(message) ?? /(\d+) second/i.exec(message);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function describeAuthError(error: unknown, step: AuthStep): DescribedError {
  // Matched by name rather than `instanceof CaptchaError` on purpose: an
  // import of captcha.ts would drag import.meta.env in here and put this
  // module out of reach of the node test runner. A CaptchaError already
  // carries copy written for a user, so it passes straight through.
  if ((error as Error | undefined)?.name === 'CaptchaError') {
    return { message: (error as Error).message };
  }

  const err = error as Partial<AuthError> & { message?: string };
  const code = (err?.code ?? '') as string;
  const raw = err?.message ?? '';
  const msg = raw.toLowerCase();
  const status = (err as { status?: number })?.status;

  switch (code) {
    case 'over_sms_send_rate_limit': {
      const wait = parseRetryAfter(raw);
      return {
        message: wait
          ? `Too many codes requested. Try again in ${wait} seconds.`
          : 'Too many codes requested for this number. Wait a few minutes and try again.',
        retryAfter: wait,
      };
    }
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit': {
      const wait = parseRetryAfter(raw);
      return {
        message: wait
          ? `Too many attempts. Try again in ${wait} seconds.`
          : 'Too many attempts. Wait a minute and try again.',
        retryAfter: wait,
      };
    }
    case 'otp_expired':
      return {
        message: 'That code is wrong or has expired. Check the SMS and type it again, or ask for a new code.',
      };
    case 'otp_disabled':
    case 'phone_provider_disabled':
      return { message: 'Phone sign-in is unavailable right now. Please use your email and password.' };
    case 'sms_send_failed':
      return { message: 'We could not send the SMS. Check the number and try again.', restart: true };
    case 'validation_failed':
      return step === 'verify'
        ? { message: 'Enter the 6-digit code from the SMS.' }
        : { message: 'That does not look like a valid mobile number.', restart: true };
    case 'captcha_failed':
      return { message: 'The security check failed. Please try again.' };
    case 'phone_exists':
      return { message: 'That number is already on another zarketplace account.', restart: true };
    case 'user_already_exists':
    case 'email_exists':
      return { message: 'An account with those details already exists. Try signing in instead.' };
    case 'invalid_credentials':
      return { message: 'Those details do not match an account. Check them and try again.' };
    case 'email_not_confirmed':
      return { message: 'Confirm your email first. Check your inbox for the verification link.' };
    case 'signup_disabled':
      return { message: 'New accounts are paused right now. Please try again later.' };
    case 'same_phone':
      return { message: 'That number is already on your account.' };
    case 'weak_password':
      return { message: 'Password must be 10+ characters and include a letter and a digit.' };
    default:
      break;
  }

  // No code, or a code we have not seen. Fall back to the message text.
  if (status === 429 || msg.includes('rate limit') || msg.includes('too many requests')) {
    const wait = parseRetryAfter(raw);
    return {
      message: wait
        ? `Too many attempts. Try again in ${wait} seconds.`
        : 'Too many attempts. Wait a minute and try again.',
      retryAfter: wait,
    };
  }
  if (step === 'verify' && (msg.includes('expired') || msg.includes('invalid'))) {
    return { message: 'That code is wrong or has expired. Check the SMS and type it again, or ask for a new code.' };
  }
  if (msg.includes('captcha')) return { message: 'The security check failed. Please try again.' };
  if (msg.includes('phone')) return { message: 'That does not look like a valid mobile number.', restart: true };
  if (msg.includes('failed to fetch') || msg.includes('network')) {
    return { message: 'We could not reach the server. Check your connection and try again.' };
  }

  return {
    message: raw
      ? `Something went wrong. ${raw}`
      : 'Something went wrong. Please try again.',
  };
}

/**
 * The same mapping in the shape the phone steps return, so a caller reads
 * `.error` like it does everywhere else in the auth context. Keeping the two
 * shapes apart cost a real bug once: returning a DescribedError straight from
 * sendPhoneOtp left `.error` undefined, which every caller read as success.
 */
export function otpFailure(
  error: unknown,
  step: AuthStep,
): { error: string; restart?: boolean; retryAfter?: number } {
  const described = describeAuthError(error, step);
  return {
    error: described.message,
    restart: described.restart,
    retryAfter: described.retryAfter,
  };
}
