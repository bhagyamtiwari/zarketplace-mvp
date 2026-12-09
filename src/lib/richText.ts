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
