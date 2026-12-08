// Every shape a number can arrive in has to come out as one identical E.164
// string, because Supabase keys a phone identity on the exact text. Two
// spellings of one number would be two accounts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toE164,
  toNationalDigits,
  isValidIndianMobile,
  formatNational,
  formatE164,
  sanitiseNationalInput,
  IN_E164_RE,
} from '../src/lib/phone.ts';

test('every spelling of one number normalises to the same E.164', () => {
  const same = [
    '9876543210',
    '98765 43210',
    '98765-43210',
    ' 9876543210 ',
    '09876543210',
    '+919876543210',
    '+91 98765 43210',
    '919876543210',
    '0091 9876543210',
    '(+91) 98765-43210',
  ];
  for (const input of same) {
    assert.equal(toE164(input), '+919876543210', `failed on ${JSON.stringify(input)}`);
  }
});

test('the four live mobile series are all accepted', () => {
  for (const first of ['6', '7', '8', '9']) {
    const n = `${first}123456789`;
    assert.equal(toE164(n), `+91${n}`);
    assert.ok(isValidIndianMobile(n));
  }
});

test('numbers that are not Indian mobiles are rejected, not guessed at', () => {
  const bad = [
    '',
    '   ',
    'abcdefghij',
    '123456789',      // nine digits
    '98765432100',    // eleven, no leading zero to strip
    '5876543210',     // landline series, not a mobile
    '0123456789',     // leading zero but then a 1
    '+1 415 555 2671', // not India
    '+44 7700 900000',
    '911234567890',   // 91 prefix but the rest is not a mobile
  ];
  for (const input of bad) {
    assert.equal(toE164(input), null, `should have rejected ${JSON.stringify(input)}`);
    assert.equal(isValidIndianMobile(input), false, `should have rejected ${JSON.stringify(input)}`);
  }
});

test('what toE164 returns always satisfies the stored-format pattern', () => {
  for (const input of ['9876543210', '09123456789', '+91 71234 56789'.replace(' 56789', '56789')]) {
    const e164 = toE164(input);
    if (e164) assert.match(e164, IN_E164_RE);
  }
  assert.match(toE164('9876543210')!, IN_E164_RE);
  assert.equal(IN_E164_RE.test('+9109876543210'), false);
  assert.equal(IN_E164_RE.test('+919876543210'), true);
});

test('the national digits are extracted without the country code', () => {
  assert.equal(toNationalDigits('+919876543210'), '9876543210');
  assert.equal(toNationalDigits('09876543210'), '9876543210');
  assert.equal(toNationalDigits('nope'), null);
});

test('a number is shown back the way it is read aloud', () => {
  assert.equal(formatNational('9876543210'), '98765 43210');
  assert.equal(formatNational('98765'), '98765');
  assert.equal(formatNational('987'), '987');
  assert.equal(formatE164('+919876543210'), '+91 98765 43210');
});

test('formatE164 leaves anything it does not recognise alone', () => {
  assert.equal(formatE164('+14155552671'), '+14155552671');
  assert.equal(formatE164('not a number'), 'not a number');
});

test('typing and pasting both leave ten digits in the field', () => {
  assert.equal(sanitiseNationalInput('98765 43210'), '9876543210');
  assert.equal(sanitiseNationalInput('98765432109999'), '9876543210');
  assert.equal(sanitiseNationalInput('+91 98765 43210'), '9876543210');
  assert.equal(sanitiseNationalInput('09876543210'), '9876543210');
  assert.equal(sanitiseNationalInput('987'), '987');
  assert.equal(sanitiseNationalInput('abc'), '');
});

test('the leading-zero repair matches what the backfill migration does', () => {
  // 20261208000001_link_phone_identities.sql strips one leading zero before
  // copying the number onto auth.users. The two must agree or a repaired
  // account would be reachable by a number the login form cannot produce.
  const repaired = '+91' + '09876543210'.slice(1);
  assert.equal(toE164('09876543210'), repaired);
});
