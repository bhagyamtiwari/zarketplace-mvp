import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAN_REGEX, normalisePan, isValidPan, panOutstanding } from '../src/lib/pan.ts';

test('a PAN is five letters, four digits and a letter', () => {
  assert.ok(PAN_REGEX.test('ABCDE1234F'));
  assert.ok(isValidPan('ABCDE1234F'));
  assert.ok(isValidPan('  abcde1234f  '), 'spacing and case are the typist, not the PAN');
});

test('anything else is not a PAN', () => {
  for (const bad of ['', 'ABCDE1234', 'ABCDE12345', 'ABCD1234EF', '1234567890', 'ABCDE123GF']) {
    assert.equal(isValidPan(bad), false, `${bad} should not pass`);
  }
  assert.equal(isValidPan(null), false);
  assert.equal(isValidPan(undefined), false);
});

test('typing a PAN drops what a PAN cannot contain', () => {
  assert.equal(normalisePan('abcde-1234 f'), 'ABCDE1234F');
  assert.equal(normalisePan('ABCDE1234FGHIJ'), 'ABCDE1234F', 'never longer than a PAN');
  assert.equal(normalisePan(''), '');
});

test('nothing is outstanding until the database says we asked', () => {
  assert.equal(panOutstanding({ pan: null, pan_required_at: null }), false);
  assert.equal(panOutstanding({ pan: 'ABCDE1234F', pan_required_at: null }), false);
  assert.equal(panOutstanding(null), false);
  assert.equal(panOutstanding(undefined), false);
});

test('once asked, only a real PAN settles it', () => {
  const asked = '2026-12-10T00:00:00Z';
  assert.equal(panOutstanding({ pan: null, pan_required_at: asked }), true);
  assert.equal(panOutstanding({ pan: '', pan_required_at: asked }), true);
  assert.equal(panOutstanding({ pan: '   ', pan_required_at: asked }), true);
  assert.equal(panOutstanding({ pan: 'ABCDE1234', pan_required_at: asked }), true, 'a half-typed PAN is not one');
  assert.equal(panOutstanding({ pan: 'ABCDE1234F', pan_required_at: asked }), false);
});
