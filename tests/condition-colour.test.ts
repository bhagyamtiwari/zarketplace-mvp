// The condition bars are the only colour in the chrome, so the one fill has
// to earn it every time somebody changes it. A fill that fails here is one
// that cannot be seen on a ground we draw it on.
//
// tests/contrast.test.mjs measures the rendered page and needs a browser and a
// running server. This is arithmetic on four constants, so it runs in CI with
// everything else and fails the moment a value is edited by eye.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONDITIONS, CONDITION_EMPTY, CONDITION_FILL, conditionByName } from '../src/lib/condition.ts';

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const luminance = (h: string) => {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb(h);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** CIE76. Crude, but it answers "can a person tell these apart" well enough. */
const lab = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => (v / 255 > 0.04045 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 255 / 12.92));
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const Y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const Z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};
const distance = (a: string, b: string) => {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

const WHITE = '#FFFFFF';
const ZINC_50 = '#FAFAFA'; // the Conditions guide panels

// 3:1, not 4.5:1. These bars are a graphic, so WCAG 1.4.11 governs them, not
// the text rule. The first version of this file held them to 4.5:1, which is
// the threshold for body copy, and that stricter-than-necessary floor is what
// kept the ramp dark enough to read as muddy.
const GRAPHIC = 3;

test('the fill is legible on both grounds it is drawn on', () => {
  for (const [ground, name] of [[WHITE, 'white'], [ZINC_50, 'zinc-50']] as const) {
    const ratio = contrast(CONDITION_FILL, ground);
    assert.ok(
      ratio >= GRAPHIC,
      `the bar fill ${CONDITION_FILL} on ${name} is ${ratio.toFixed(2)}:1, needs ${GRAPHIC}:1`,
    );
  }
});

// A filled bar and an empty one are told apart by form, solid against
// outline, rather than by shade, so what has to hold is that the outline
// itself is visible on the grounds it is drawn on. Testing fill-against-empty
// contrast would re-impose the coupling the outline exists to break.
test('an empty bar is visible enough to be counted', () => {
  for (const [ground, name] of [[WHITE, 'white'], [ZINC_50, 'zinc-50']] as const) {
    const ratio = contrast(CONDITION_EMPTY, ground);
    assert.ok(
      ratio >= GRAPHIC,
      `the empty-bar outline on ${name} is ${ratio.toFixed(2)}:1, needs ${GRAPHIC}:1`,
    );
  }
});

// It must stay clear of the floor, but it should not sit at body-copy
// darkness either: a dark green reads as grey at four 3px bars.
test('the fill is bright, not just legal', () => {
  const ratio = contrast(CONDITION_FILL, WHITE);
  assert.ok(ratio <= 6, `the fill is ${ratio.toFixed(2)}:1 on white, darker than intended`);
});

// The ramp is gone on purpose, so this guards the replacement rather than
// the thing it replaced: rank is the COUNT, and the count is the only thing
// telling two tiers apart. If a tier ever shares a bar count with another,
// nothing on a card distinguishes them at all.
test('no tier can be mistaken for the tier next to it', () => {
  const counts = CONDITIONS.map((c) => c.bars);
  assert.equal(new Set(counts).size, counts.length, 'two tiers draw the same number of bars');
  assert.ok(distance(CONDITION_FILL, CONDITION_EMPTY) >= 15, 'the fill and the empty outline are too close');
});

test('the bars count down four to one, in order, and match the grade', () => {
  assert.deepEqual(CONDITIONS.map((c) => c.bars), [4, 3, 2, 1]);
  for (const c of CONDITIONS) assert.equal(c.grade, `${c.bars}/4`);
});

test('a retired grade still resolves, so an old listing still draws bars', () => {
  // Nothing in the catalogue should be graded "As Is" any more, but a row
  // that is would otherwise silently show no condition at all.
  for (const old of ['Fair', 'As Is']) {
    const tier = conditionByName(old);
    assert.ok(tier, `${old} must map to a live tier`);
    assert.equal(tier.name, 'Worn');
  }
});

test('an unknown grade resolves to nothing rather than to a wrong tier', () => {
  for (const junk of ['', '   ', 'Excellent', 'Mint', 'B+']) {
    assert.equal(conditionByName(junk), undefined);
  }
});
