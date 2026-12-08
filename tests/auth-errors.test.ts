// The login screen is only as good as what it says when something fails, and
// the shape of these results matters as much as the words: a result whose
// `error` key is missing reads as success to every caller, which is exactly
// the bug this file exists to prevent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeAuthError, otpFailure } from '../src/lib/authErrors.ts';
import { RESEND_COOLDOWN_SECONDS } from '../src/lib/otpThrottle.ts';

const err = (code: string, message = '', status?: number) =>
  Object.assign(new Error(message), { code, status, name: 'AuthApiError' });

test('otpFailure always returns a non-empty error string', () => {
  const cases: unknown[] = [
    err('over_sms_send_rate_limit', 'sms rate limit exceeded'),
    err('otp_expired', 'Token has expired or is invalid'),
    err('captcha_failed', 'captcha protection: request disallowed'),
    err('sms_send_failed', 'Error sending sms'),
    err('an_unknown_future_code', 'something new'),
    new Error('Failed to fetch'),
    {},
    null,
    undefined,
  ];
  for (const c of cases) {
    const res = otpFailure(c, 'send');
    assert.equal(typeof res.error, 'string', `no error string for ${JSON.stringify(c)}`);
    assert.ok(res.error.length > 0, `empty error for ${JSON.stringify(c)}`);
    assert.ok(!('message' in res), 'otpFailure must not leak the DescribedError shape');
  }
});

test('a rate limit tells the user how long to wait when the server says', () => {
  const res = otpFailure(err('over_sms_send_rate_limit', 'For security purposes, you can only request this after 47 seconds.'), 'send');
  assert.equal(res.retryAfter, 47);
  assert.match(res.error, /47 seconds/);
});

test('a rate limit with no number still reads as a wait, not a failure', () => {
  const res = otpFailure(err('over_sms_send_rate_limit', 'sms rate limit exceeded'), 'send');
  assert.equal(res.retryAfter, undefined);
  assert.match(res.error, /Too many codes/i);
});

test('a 429 with no code is still recognised as a rate limit', () => {
  const res = otpFailure(Object.assign(new Error('Too many requests'), { status: 429 }), 'send');
  assert.match(res.error, /Too many attempts/i);
});

test('a wrong code and an expired code get copy that covers both', () => {
  // GoTrue returns otp_expired for both, so the wording must not claim to
  // know which it was.
  const res = describeAuthError(err('otp_expired', 'Token has expired or is invalid'), 'verify');
  assert.match(res.message, /wrong or has expired/i);
  assert.ok(!res.restart, 'a bad code should not send the user back to the number field');
});

test('a bad number sends the user back to the number field', () => {
  for (const code of ['sms_send_failed', 'validation_failed', 'phone_exists']) {
    const res = describeAuthError(err(code, 'bad phone'), 'send');
    assert.equal(res.restart, true, `${code} should restart the flow`);
  }
});

test('validation_failed reads differently on the two steps', () => {
  const send = describeAuthError(err('validation_failed', 'invalid format'), 'send');
  const verify = describeAuthError(err('validation_failed', 'invalid format'), 'verify');
  assert.notEqual(send.message, verify.message);
  assert.match(verify.message, /6-digit/);
});

test('a CAPTCHA error keeps its own wording', () => {
  const captcha = Object.assign(new Error('The security check could not load. Check your connection and try again.'), {
    name: 'CaptchaError',
  });
  assert.equal(describeAuthError(captcha, 'send').message, captcha.message);
});

test('no error message is ever shown raw and empty', () => {
  assert.match(describeAuthError({}, 'send').message, /Something went wrong/);
  assert.match(describeAuthError(err('', ''), 'verify').message, /Something went wrong/);
});

test('error copy carries no em dashes', () => {
  const steps = ['send', 'verify', 'password', 'link'] as const;
  const codes = [
    'over_sms_send_rate_limit', 'over_request_rate_limit', 'otp_expired', 'otp_disabled',
    'sms_send_failed', 'validation_failed', 'captcha_failed', 'phone_exists',
    'user_already_exists', 'invalid_credentials', 'email_not_confirmed', 'signup_disabled',
    'same_phone', 'weak_password', 'phone_provider_disabled', '',
  ];
  for (const step of steps) {
    for (const code of codes) {
      const { message } = describeAuthError(err(code, 'x'), step);
      assert.ok(!message.includes('—'), `em dash in ${code}/${step}: ${message}`);
    }
  }
});

test('the resend cooldown is a minute, and lives in one place', () => {
  // The copy on the button counts this down, and the form gates the resend on
  // it. A second definition anywhere would drift from the one users see.
  assert.equal(RESEND_COOLDOWN_SECONDS, 60);
});
