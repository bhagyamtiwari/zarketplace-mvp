// The description grammar. The point of these is the things that must NOT
// happen: no HTML, and no stray asterisk quietly italicising the rest of a
// sentence a vendor wrote about measurements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, parseBlocks, richTextToPlain, richTextToHtml, serialise } from '../src/lib/richText.ts';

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

test('bold-and-italic round-trips through the editor marker', () => {
  assert.deepEqual(parseInline('***both***'), [{ text: 'both', bold: true, italic: true }]);
});

test('the editor seed escapes the vendor text before it builds any markup', () => {
  const html = richTextToHtml('## <script>alert(1)</script>');
  assert.ok(html.includes('&lt;script&gt;'), html);
  assert.ok(!html.includes('<script>'), html);
});

test('the editor seed turns the three sizes into the three tags', () => {
  assert.equal(richTextToHtml('## A'), '<h3>A</h3>');
  assert.equal(richTextToHtml('### B'), '<h4>B</h4>');
  assert.equal(richTextToHtml('C'), '<p>C</p>');
  assert.equal(richTextToHtml(''), '<p><br></p>');
});

// --- Reading the editor box back out -------------------------------------
// Plain objects standing in for DOM nodes: serialise reads nothing else.
const txt = (s: string) => ({ nodeType: 3, textContent: s, childNodes: [] });
const el = (tagName: string, ...childNodes: any[]) => ({ nodeType: 1, tagName, childNodes });

test('the three block tags become the three markers', () => {
  assert.equal(serialise(el('div', el('h3', txt('Fit')))), '## Fit');
  assert.equal(serialise(el('div', el('h4', txt('Fit')))), '### Fit');
  assert.equal(serialise(el('div', el('p', txt('Fit')))), 'Fit');
});

test('bold and italic come back as markers whichever tag the browser used', () => {
  assert.equal(serialise(el('div', el('p', txt('a '), el('b', txt('b'))))), 'a **b**');
  assert.equal(serialise(el('div', el('p', el('strong', txt('b'))))), '**b**');
  assert.equal(serialise(el('div', el('p', el('i', txt('i'))))), '*i*');
  assert.equal(serialise(el('div', el('p', el('em', txt('i'))))), '*i*');
});

test('bold inside a heading keeps both', () => {
  assert.equal(serialise(el('div', el('h3', txt('Fit '), el('b', txt('notes'))))), '## Fit **notes**');
});

test('nested bold and italic survive the round trip', () => {
  const out = serialise(el('div', el('p', el('b', el('em', txt('both'))))));
  assert.equal(out, '***both***');
  assert.deepEqual(parseInline(out), [{ text: 'both', bold: true, italic: true }]);
});

test('a br inside a block is a line break, not a paragraph', () => {
  assert.equal(serialise(el('div', el('p', txt('one'), el('br'), txt('two')))), 'one\ntwo');
});

test('an empty box serialises to nothing at all', () => {
  assert.equal(serialise(el('div', el('p', el('br')))), '');
  assert.equal(serialise(el('div')), '');
});

test('a span the browser left behind contributes its text and no markers', () => {
  assert.equal(serialise(el('div', el('p', el('span', txt('plain'))))), 'plain');
});

test('what the editor writes is what the product page reads', () => {
  const stored = serialise(el('div',
    el('h3', txt('Fit')),
    el('p', txt('Runs '), el('b', txt('big')), txt('. 56 * 72 cm flat.')),
  ));
  assert.equal(stored, '## Fit\nRuns **big**. 56 * 72 cm flat.');
  assert.deepEqual(parseBlocks(stored).map((b) => b.kind), ['heading', 'paragraph']);
  assert.equal(richTextToPlain(stored), 'Fit\nRuns big. 56 * 72 cm flat.');
});
