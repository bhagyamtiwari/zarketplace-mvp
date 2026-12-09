// This check blocks a seller from listing a real item, so a false positive is
// far more expensive than a missed duplicate. These tests are mostly about
// what must NOT fire.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findOverlaps, blockingOverlap, GRADE_PHRASE_KEYS_ARE_REAL,
} from '../src/lib/descriptionOverlap.ts';

test('every grade the check knows is a real tier on our scale', () => {
  assert.equal(GRADE_PHRASE_KEYS_ARE_REAL, true);
});

test('blocks only when the prose promises a BETTER grade than the one chosen', () => {
  // "Mint" is our Pristine wording on an item graded Great: the buyer is
  // told unworn and receives lightly worn, which is the refund.
  const clash = blockingOverlap({
    description: 'Mint, hardly off the hanger.',
    condition: 'Great',
  });
  assert.ok(clash, 'Great vs "mint" must block');
  assert.match(clash.message, /Great/);
  assert.match(clash.message, /mint/);

  // The common case on the live site, and the harmless direction: the prose
  // undersells and the garment beats it. Worth a note, not worth a block.
  const undersell = findOverlaps({
    description: 'Lovely jacket, good condition, barely any fading.',
    condition: 'Great',
  });
  assert.ok(undersell.some((o) => o.kind === 'condition-echo'), 'should still say something');
  assert.ok(undersell.every((o) => !o.blocking), 'underselling must never block');

  // Same grade in words: worth a note, never a block.
  assert.equal(blockingOverlap({
    description: 'In good condition, worn a handful of times.',
    condition: 'Good',
  }), null);

  // "Like new" is the literal help text under Pristine, so it agrees.
  assert.equal(blockingOverlap({
    description: 'Like new, never taken out of the bag.',
    condition: 'Pristine',
  }), null);

  // No grade chosen yet: nothing to contradict.
  assert.equal(blockingOverlap({
    description: 'Good condition.', condition: '',
  }), null);
});

test('ordinary descriptions are left alone', () => {
  const clean = [
    'Heavyweight cotton, cut boxy, made for winter layering.',
    'Japanese selvedge, red line, fades beautifully with wear.',
    'A long sleeve tee in a heavy jersey.',       // "sleeve" with no number
    'Distressed finish straight off the factory.', // a style, not a grade
    'Worn by the band on the 1994 tour.',          // provenance, not a grade
    'Bought in Tokyo in 2019.',
  ];
  for (const description of clean) {
    assert.deepEqual(
      findOverlaps({ description, condition: 'Great', brand: 'Kardo' }), [],
      `should not fire on: ${description}`,
    );
  }
});

test('catches measurements only when a number is attached', () => {
  const withNumbers = findOverlaps({ description: 'Chest 21in, length 22".' });
  assert.ok(withNumbers.some((o) => o.kind === 'measurements'));
  assert.ok(withNumbers.every((o) => !o.blocking), 'measurements never block');

  assert.equal(
    findOverlaps({ description: 'Roomy through the chest and long in the body.' }).length,
    0,
  );
});

test('catches a brand only as a whole word, and never blocks', () => {
  const [hit] = findOverlaps({ description: 'Kardo made this in Jaipur.', brand: 'Kardo' });
  assert.equal(hit.kind, 'brand');
  assert.equal(hit.blocking, false);

  // A two-letter brand is too short to match safely.
  assert.deepEqual(findOverlaps({ description: 'Fits a UK 8.', brand: 'FA' }), []);
});

test('flags condition words that are not on our scale', () => {
  const [hit] = findOverlaps({ description: 'Excellent condition throughout.', condition: 'Pristine' });
  assert.equal(hit.kind, 'off-scale');
  assert.equal(hit.blocking, false);
});

test('flags an item vouching for its own authenticity', () => {
  const hits = findOverlaps({ description: '100% authentic, bought in store.' });
  assert.ok(hits.some((o) => o.kind === 'authenticity'));
  // "legitimate" must not trip the "legit" phrase.
  assert.equal(
    findOverlaps({ description: 'A legitimate reason to size up.' }).length, 0,
  );
});

test('an empty or whitespace description says nothing', () => {
  assert.deepEqual(findOverlaps({ description: '' }), []);
  assert.deepEqual(findOverlaps({ description: '   \n ' }), []);
});
