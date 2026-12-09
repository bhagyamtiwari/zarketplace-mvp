// The description grammar. The point of these is the things that must NOT
// happen: no HTML, and no stray asterisk quietly italicising the rest of a
// sentence a vendor wrote about measurements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, parseBlocks, richTextToPlain } from '../src/lib/richText.ts';

test('bold and italic come out as runs, not markup', () => {
  assert.deepEqual(parseInline('a **b** c'), [
    { text: 'a ' }, { text: 'b', bold: true }, { text: ' c' },
  ]);
  assert.deepEqual(parseInline('*soft*'), [{ text: 'soft', italic: true }]);
});

test('** is taken before *', () => {
  assert.deepEqual(parseInline('**x**'), [{ text: 'x', bold: true }]);
});

test('an unclosed marker is literal, so measurements survive', () => {
  assert.deepEqual(parseInline('56 * 72 cm'), [{ text: '56 * 72 cm' }]);
  assert.deepEqual(parseInline('a ** b'), [{ text: 'a ** b' }]);
  assert.deepEqual(parseInline('5*'), [{ text: '5*' }]);
});

test('headings are their own block and do not swallow the next line', () => {
  const b = parseBlocks('## Fit\nRuns big.');
  assert.deepEqual(b, [
    { kind: 'heading', lines: ['Fit'] },
    { kind: 'paragraph', lines: ['Runs big.'] },
  ]);
});

test('### is a subheading, ## a heading, and neither needs a blank line', () => {
  const b = parseBlocks('## A\n### B\nbody');
  assert.deepEqual(b.map((x) => x.kind), ['heading', 'subheading', 'paragraph']);
});

test('a blank line starts a paragraph, a single newline does not', () => {
  assert.deepEqual(parseBlocks('one\ntwo\n\nthree'), [
    { kind: 'paragraph', lines: ['one', 'two'] },
    { kind: 'paragraph', lines: ['three'] },
  ]);
});

test('two identical lines in one paragraph both survive', () => {
  assert.deepEqual(parseBlocks('same\nsame'), [{ kind: 'paragraph', lines: ['same', 'same'] }]);
});

test('a description with no markers is unchanged, as every old one is', () => {
  const old = 'Bought in Tokyo in 2019 and worn through two winters.';
  assert.deepEqual(parseBlocks(old), [{ kind: 'paragraph', lines: [old] }]);
  assert.equal(richTextToPlain(old), old);
});

test('empty input is no blocks, so the product page renders nothing', () => {
  assert.deepEqual(parseBlocks(''), []);
  assert.deepEqual(parseBlocks('\n\n  \n'), []);
});

test('the plain form drops every marker, for feeds and meta tags', () => {
  assert.equal(richTextToPlain('## Fit\n**Runs** *big*.'), 'Fit\nRuns big.');
});

test('html in a description is never markup, only characters', () => {
  // The parser has no HTML path at all: angle brackets are text, and the
  // renderer returns React elements, so this can only ever be shown as
  // the literal string a vendor typed.
  const evil = '<script>alert(1)</script>';
  assert.deepEqual(parseInline(evil), [{ text: evil }]);
  assert.equal(richTextToPlain(evil), evil);
});
