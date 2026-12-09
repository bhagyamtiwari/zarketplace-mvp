// The condition tints are the only colour in the chrome, so they have to earn
// it every time somebody changes one. A tint that fails here is a tint that
// either cannot be seen or cannot be told from the tier next to it.
//
// tests/contrast.test.mjs measures the rendered page and needs a browser and a
// running server. This is arithmetic on four constants, so it runs in CI with
// everything else and fails the moment a value is edited by eye.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONDITIONS, CONDITION_EMPTY, conditionByName } from '../src/lib/condition.ts';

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

test('every tint is legible on both grounds it is drawn on', () => {
  for (const c of CONDITIONS) {
    for (const [ground, name] of [[WHITE, 'white'], [ZINC_50, 'zinc-50']] as const) {
      const ratio = contrast(c.tint, ground);
      assert.ok(
        ratio >= 4.5,
        `${c.name} ${c.tint} on ${name} is ${ratio.toFixed(2)}:1, needs 4.5:1`,
      );
    }
  }
});

test('a filled bar is clearly not an empty one', () => {
  for (const c of CONDITIONS) {
    const ratio = contrast(c.tint, CONDITION_EMPTY);
    assert.ok(ratio >= 3, `${c.name} against an empty bar is only ${ratio.toFixed(2)}:1`);
  }
});

test('no tier can be mistaken for the tier next to it', () => {
  for (let i = 0; i < CONDITIONS.length - 1; i += 1) {
    const [a, b] = [CONDITIONS[i], CONDITIONS[i + 1]];
    const d = distance(a.tint, b.tint);
    assert.ok(d >= 15, `${a.name} and ${b.name} are only ${d.toFixed(1)} apart`);
  }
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
