import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveOutcome } from '../supabase/functions/dispatch-vendor-emails/outcome.ts';

const base = { hasTemplate: true, kind: 'item_submitted' as const };

test('a vendor with an email on their vendor row is sent to', () => {
  const out = resolveOutcome({ ...base, vendorEmail: 'v@example.com' });
  assert.deepEqual(out, { action: 'send', to: 'v@example.com' });
});

test('a phone-first vendor is reached at the address the selling flow saved', () => {
  // The actual bug: vendors.email is blank because ensure_vendor_row copies
  // auth.users.email, which a phone signup does not have. The address the
  // vendor typed is in profiles.
  const out = resolveOutcome({ ...base, vendorEmail: null, profileEmail: 'p@example.com' });
  assert.deepEqual(out, { action: 'send', to: 'p@example.com' });
  assert.deepEqual(
    resolveOutcome({ ...base, vendorEmail: '   ', profileEmail: 'p@example.com' }),
    { action: 'send', to: 'p@example.com' },
  );
});

test('the vendor row wins when both have an address', () => {
  const out = resolveOutcome({ ...base, vendorEmail: 'v@example.com', profileEmail: 'p@example.com' });
  assert.deepEqual(out, { action: 'send', to: 'v@example.com' });
});

test('addresses are trimmed and lowercased before we send', () => {
  assert.deepEqual(
    resolveOutcome({ ...base, vendorEmail: '  V@Example.COM ' }),
    { action: 'send', to: 'v@example.com' },
  );
});

test('no address anywhere waits, and does not fail', () => {
  // This is the whole fix. It used to be { action: 'abandon' } on the first
  // try, which is why three vendors heard nothing.
  for (const pair of [
    { vendorEmail: null, profileEmail: null },
    { vendorEmail: '', profileEmail: '' },
    { vendorEmail: undefined, profileEmail: undefined },
    { vendorEmail: 'not-an-address', profileEmail: 'also-bad' },
    { vendorEmail: '@example.com', profileEmail: 'name@' },
  ]) {
    const out = resolveOutcome({ ...base, ...pair });
    assert.equal(out.action, 'wait', `${JSON.stringify(pair)} should wait, not fail`);
  }
});

test('a missing template is abandoned, because retrying runs the same bug', () => {
  const out = resolveOutcome({ kind: 'invented_kind', hasTemplate: false, vendorEmail: 'v@example.com' });
  assert.deepEqual(out, { action: 'abandon', reason: 'No template for invented_kind' });
});

test('a missing template is reported even when there is also no address', () => {
  const out = resolveOutcome({ kind: 'invented_kind', hasTemplate: false, vendorEmail: null });
  assert.equal(out.action, 'abandon');
});
