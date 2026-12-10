// The small amount of formatting a vendor can put in a description, and the
// only thing that reads it back out.
//
// WHY MARKERS AND NOT HTML
//
// The obvious build is a contenteditable box that produces HTML, and then the
// product page has to render somebody else's HTML. That needs a sanitiser,
// and a sanitiser is a thing you are wrong about once and have an XSS on a
// public page written by whoever signed up last. Nothing here ever produces
// or stores HTML: the column stays plain text with a few markers in it, and
// components/RichText turns the result of this into React elements, so there
// is no injection surface to get wrong in the first place.
//
// It also means every description ever written before this still renders: no
// markers is just paragraphs, which is exactly what it used to be.
//
// THE WHOLE GRAMMAR
//
//   ## text      a heading
//   ### text     a subheading
//   **text**     bold
//   *text*       italic
//   blank line   a new paragraph
//
// Anything else is literal, including a stray asterisk. No links (a vendor
// linking out of a listing is not something we want), no images, no lists.

/** One inline run of text, with whatever emphasis applies to it. */
interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * Splits a line into runs. `**` is taken before `*`, so "**bold**" is one
 * bold run rather than an italic empty string wrapped round "bold".
 *
 * An unclosed marker is not a marker. "2 * 3" and "a ** b" come out as the
 * characters typed, because a vendor writing about a 100 * 50 cm scarf should
 * not have the rest of the sentence silently turn italic.
 */
export function parseInline(line: string): Run[] {
  const runs: Run[] = [];
  let plain = '';
  let i = 0;

  const flush = () => {
    if (plain) { runs.push({ text: plain }); plain = ''; }
  };

  while (i < line.length) {
    // Three before two before one. The editor emits *** for text that is
    // both, and "**" taken first out of "***x***" would end the bold run on
    // the wrong asterisk.
    if (line.slice(i, i + 3) === '***') {
      const end = line.indexOf('***', i + 3);
      if (end > i + 3) {
        flush();
        runs.push({ text: line.slice(i + 3, end), bold: true, italic: true });
        i = end + 3;
        continue;
      }
    }
    const two = line.slice(i, i + 2);
    if (two === '**') {
      const end = line.indexOf('**', i + 2);
      if (end > i + 2) {
        flush();
        runs.push({ text: line.slice(i + 2, end), bold: true });
        i = end + 2;
        continue;
      }
    } else if (line[i] === '*') {
      const end = line.indexOf('*', i + 1);
      if (end > i + 1) {
        flush();
        runs.push({ text: line.slice(i + 1, end), italic: true });
        i = end + 1;
        continue;
      }
    }
    plain += line[i];
    i += 1;
  }
  flush();
  return runs;
}

export type BlockKind = 'heading' | 'subheading' | 'paragraph';

export interface Block {
  kind: BlockKind;
  /** Lines within one paragraph; a single newline is a line break, not a gap. */
  lines: string[];
}

/** Splits the source into blocks. Blank lines separate paragraphs. */
export function parseBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of (src || '').replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const lines = chunk.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;
    // A heading is a whole block: "## Fit" followed by a line is a heading
    // and then a paragraph, not a two-line heading. Plain lines inside one
    // chunk join a single paragraph, so a soft return is a line break.
    //
    // `open` is the paragraph currently being added to, and it is cleared by
    // any heading. Tracking it directly rather than looking at the last block
    // matters when two identical lines appear in one chunk.
    let open: Block | null = null;
    for (const line of lines) {
      if (line.startsWith('### ')) {
        blocks.push({ kind: 'subheading', lines: [line.slice(4)] });
        open = null;
      } else if (line.startsWith('## ')) {
        blocks.push({ kind: 'heading', lines: [line.slice(3)] });
        open = null;
      } else if (open) {
        open.lines.push(line);
      } else {
        open = { kind: 'paragraph', lines: [line] };
        blocks.push(open);
      }
    }
  }
  return blocks;
}

/**
 * The same text with the markers taken out, for the places that cannot show
 * formatting at all: meta descriptions, the merchant feed, an SMS. Keep this
 * in step with api/item.ts, which carries its own copy because api/ is
 * outside the app's tsconfig and imports nothing.
 */
export function richTextToPlain(src: string): string {
  return (src || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#{2,3} /gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .trim();
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string
  ));
}

/**
 * The markers as the HTML the editor box is seeded with. Every character of
 * the vendor's own text is escaped first, so this builds markup out of the
 * grammar above and never out of anything they typed.
 *
 * Only components/RichTextArea uses it. The product page renders through
 * React elements instead and touches no HTML at all.
 */
export function richTextToHtml(src: string): string {
  const blocks = parseBlocks(src);
  if (blocks.length === 0) return '<p><br></p>';
  return blocks.map((b) => {
    const inner = b.lines.map((line) => (
      parseInline(line).map((r) => {
        const t = escapeHtml(r.text);
        if (r.bold && r.italic) return `<strong><em>${t}</em></strong>`;
        if (r.bold) return `<strong>${t}</strong>`;
        if (r.italic) return `<em>${t}</em>`;
        return t;
      }).join('') || '<br>'
    )).join('<br>');
    if (b.kind === 'heading') return `<h3>${inner}</h3>`;
    if (b.kind === 'subheading') return `<h4>${inner}</h4>`;
    return `<p>${inner}</p>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Reading an editor box back into the grammar above.
//
// Lives here rather than in the component so it can be tested without a DOM:
// everything below touches only nodeType, tagName, childNodes and
// textContent, which a plain object can stand in for.
// ---------------------------------------------------------------------------

/** DOM nodeType values. Named, because `Node` is a browser-only global. */
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
/** The space a contenteditable inserts when it pads a line. */
const NBSP = '\u00a0';

/** The shape of a DOM node this reads. The real thing satisfies it. */
export interface ReadableNode {
  nodeType: number;
  tagName?: string;
  textContent?: string | null;
  childNodes: ArrayLike<ReadableNode>;
}

/** One node's text, wrapped in whatever emphasis encloses it. */
function toMarkers(node: ReadableNode, bold = false, italic = false): string {
  if (node.nodeType === TEXT_NODE) {
    // A contenteditable pads with non-breaking spaces; they are spaces.
    const t = (node.textContent ?? '').replace(new RegExp(NBSP, 'g'), ' ');
    if (!t) return '';
    if (bold && italic) return `***${t}***`;
    if (bold) return `**${t}**`;
    if (italic) return `*${t}*`;
    return t;
  }
  if (node.nodeType !== ELEMENT_NODE) return '';
  const tag = (node.tagName ?? '').toLowerCase();
  if (tag === 'br') return '\n';
  const b = bold || tag === 'b' || tag === 'strong';
  const i = italic || tag === 'i' || tag === 'em';
  return Array.from(node.childNodes).map((c) => toMarkers(c, b, i)).join('');
}

/**
 * The box as the stored string. Block tags become the heading markers, a
 * <br> becomes a line break, and anything else the browser left behind
 * contributes its text and nothing more.
 */
export function serialise(root: ReadableNode): string {
  const out: string[] = [];
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === TEXT_NODE) {
      const t = (node.textContent ?? '').replace(new RegExp(NBSP, 'g'), ' ');
      if (t.trim()) out.push(t);
      continue;
    }
    if (node.nodeType !== ELEMENT_NODE) continue;
    const tag = (node.tagName ?? '').toLowerCase();
    if (tag === 'br') { out.push(''); continue; }
    const inner = toMarkers(node);
    const prefix = tag === 'h3' ? '## ' : tag === 'h4' ? '### ' : '';
    const lines = inner === '\n' || inner === '' ? [''] : inner.split('\n');
    lines.forEach((line, k) => out.push(k === 0 ? prefix + line : line));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
