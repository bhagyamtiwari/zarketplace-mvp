import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACK_LIMIT_PER_SENDER,
  clampBody,
  displayName,
  findOrderNumber,
  header,
  normaliseEmail,
  shouldAcknowledge,
} from '../supabase/functions/inbound-email/guards.ts';

const OWN = ['zarketplace.com'];
const ask = (over: Partial<Parameters<typeof shouldAcknowledge>[0]> = {}) =>
  shouldAcknowledge({
    from: 'someone@example.com',
    headers: {},
    ownDomains: OWN,
    recentFromSender: 0,
    ...over,
  });

test('an ordinary message from a person gets a reply', () => {
  assert.equal(ask().ack, true);
  assert.equal(ask({ from: 'Bhagyam Tiwari <someone@example.com>' }).ack, true);
});

test('a message with no usable sender gets nothing', () => {
  for (const from of ['', '   ', null, undefined, 'not-an-address']) {
    assert.equal(ask({ from }).ack, false, `${String(from)} should not be replied to`);
  }
  assert.equal(ask({ from: '' }).reason, 'no_sender');
});

test('we never reply to another machine', () => {
  // RFC 3834, and the three headers everyone else invented instead.
  assert.equal(ask({ headers: { 'Auto-Submitted': 'auto-replied' } }).reason, 'auto_submitted');
  assert.equal(ask({ headers: { 'auto-submitted': 'auto-generated' } }).reason, 'auto_submitted');
  assert.equal(ask({ headers: { 'X-Auto-Response-Suppress': 'All' } }).reason, 'auto_submitted');
  assert.equal(ask({ headers: { 'X-Autoreply': 'yes' } }).reason, 'auto_submitted');
  // An empty return path is a bounce telling us not to bounce it back.
  assert.equal(ask({ headers: { 'Return-Path': '<>' } }).reason, 'auto_submitted');
});

test('"Auto-Submitted: no" is a human saying so, not a machine', () => {
  assert.equal(ask({ headers: { 'Auto-Submitted': 'no' } }).ack, true);
});

test('a missing Return-Path is not a bounce', () => {
  // Several providers drop the header. Treating absence as a bounce would
  // silence the acknowledgement for everybody behind one of them.
  assert.equal(ask({ headers: {} }).ack, true);
  assert.equal(ask({ headers: { 'Return-Path': '<someone@example.com>' } }).ack, true);
});

test('mailing lists and bulk mail are left alone', () => {
  assert.equal(ask({ headers: { 'List-Id': '<news.example.com>' } }).reason, 'bulk_or_list');
  assert.equal(ask({ headers: { 'List-Unsubscribe': '<mailto:x@y.com>' } }).reason, 'bulk_or_list');
  assert.equal(ask({ headers: { Precedence: 'bulk' } }).reason, 'bulk_or_list');
  assert.equal(ask({ headers: { precedence: 'LIST' } }).reason, 'bulk_or_list');
});

test('we never reply to ourselves, which is how a loop starts', () => {
  assert.equal(ask({ from: 'contact@zarketplace.com' }).reason, 'own_domain');
  assert.equal(ask({ from: 'bounce@mail.zarketplace.com' }).reason, 'own_domain');
  // A domain that merely ends in our name is somebody else.
  assert.equal(ask({ from: 'hi@notzarketplace.com' }).ack, true);
});

test('addresses that belong to machines get nothing back', () => {
  assert.equal(ask({ from: 'MAILER-DAEMON@example.com' }).reason, 'system_sender');
  assert.equal(ask({ from: 'postmaster@example.com' }).reason, 'system_sender');
  assert.equal(ask({ from: 'no-reply@example.com' }).reason, 'system_sender');
  assert.equal(ask({ from: 'noreply+orders@example.com' }).reason, 'no_reply_sender');
  assert.equal(ask({ from: 'donotreply@example.com' }).reason, 'system_sender');
  // A person whose name merely contains one of those words is a person.
  assert.equal(ask({ from: 'Noreply Sharma <n.sharma@example.com>' }).ack, true);
});

test('one sender gets three a day and no more', () => {
  assert.equal(ask({ recentFromSender: ACK_LIMIT_PER_SENDER - 1 }).ack, true);
  assert.equal(ask({ recentFromSender: ACK_LIMIT_PER_SENDER }).reason, 'rate_limited');
  assert.equal(ask({ recentFromSender: 99 }).reason, 'rate_limited');
});

test('headers are found whatever case the provider used', () => {
  assert.equal(header({ 'List-ID': 'x' }, 'list-id'), 'x');
  assert.equal(header({ 'list-id': 'x' }, 'List-Id'), 'x');
  assert.equal(header({}, 'list-id'), undefined);
});

test('an address is read out of a From header and lowercased', () => {
  assert.equal(normaliseEmail('Bhagyam <BT@Example.COM>'), 'bt@example.com');
  assert.equal(normaliseEmail('  BT@Example.com '), 'bt@example.com');
  assert.equal(normaliseEmail(null), '');
});

test('a display name is taken only when there is one', () => {
  assert.equal(displayName('Bhagyam Tiwari <bt@example.com>'), 'Bhagyam Tiwari');
  assert.equal(displayName('"Tiwari, Bhagyam" <bt@example.com>'), 'Tiwari, Bhagyam');
  assert.equal(displayName('bt@example.com'), null);
  assert.equal(displayName(''), null);
});

test('an order number is found wherever it was typed', () => {
  assert.equal(findOrderNumber('Problem with ZKT-12345', null), 'ZKT-12345');
  assert.equal(findOrderNumber(null, 'my order zkt12345 never came'), 'ZKT12345');
  assert.equal(findOrderNumber('Hello', 'no number here'), null);
  assert.equal(findOrderNumber(null, null), null);
});

test('a long thread is cut rather than stored whole', () => {
  const long = 'x'.repeat(30000);
  const out = clampBody(long, 100);
  assert.ok(out.length < 200);
  assert.ok(out.endsWith('[truncated]'));
  assert.equal(clampBody('  hi\r\nthere  '), 'hi\nthere');
  assert.equal(clampBody(null), '');
});
