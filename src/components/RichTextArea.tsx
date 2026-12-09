// The description box, with the four formatting controls a vendor needs and
// nothing else: bold, italic, and two sizes above the body size.
//
// It is a plain textarea with a toolbar, not a contenteditable WYSIWYG. See
// lib/richText for why the stored value is markers rather than HTML. The
// honest cost of that choice is that you see "**heavy**" while typing, so
// Preview is right there and shows the paragraph exactly as the product page
// will draw it, from the same renderer.
//
// The toolbar works on the selection and puts the cursor back where a person
// expects it: inside the markers when nothing was selected, after the marked
// text when something was.

import * as React from 'react';
import { Bold, Italic, Eye, Pencil } from 'lucide-react';
import { cn } from '../lib/utils';
import { RichText } from './RichText';

type Mark = 'bold' | 'italic' | 'heading' | 'subheading';

const WRAP: Record<'bold' | 'italic', string> = { bold: '**', italic: '*' };
const PREFIX: Record<'heading' | 'subheading', string> = { heading: '## ', subheading: '### ' };

export function RichTextArea({
  id, value, onChange, rows = 6, placeholder, className,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  placeholder?: string;
  className?: string;
}) {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  const [preview, setPreview] = React.useState(false);

  /** Puts the value back and restores a selection, after React has painted. */
  const commit = (next: string, from: number, to: number) => {
    onChange(next);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(from, to);
    });
  };

  const apply = (mark: Mark) => {
    const el = ref.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    if (mark === 'heading' || mark === 'subheading') {
      // A size applies to the whole line the cursor is on, because that is
      // what a heading is. Toggling off removes whichever prefix is there,
      // so pressing Heading twice leaves the line as it started.
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const lineEndRaw = value.indexOf('\n', start);
      const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
      const line = value.slice(lineStart, lineEnd);
      const bare = line.replace(/^#{2,3} /, '');
      const wanted = PREFIX[mark];
      const nextLine = line.startsWith(wanted) ? bare : wanted + bare;
      const next = value.slice(0, lineStart) + nextLine + value.slice(lineEnd);
      const shift = nextLine.length - line.length;
      commit(next, start + shift, end + shift);
      return;
    }

    const wrap = WRAP[mark];
    const selected = value.slice(start, end);
    if (selected) {
      // Already wrapped: unwrap, so the button is a toggle rather than a way
      // of ending up with ****four stars****.
      if (selected.startsWith(wrap) && selected.endsWith(wrap) && selected.length > wrap.length * 2) {
        const bare = selected.slice(wrap.length, -wrap.length);
        commit(value.slice(0, start) + bare + value.slice(end), start, start + bare.length);
        return;
      }
      const next = `${value.slice(0, start)}${wrap}${selected}${wrap}${value.slice(end)}`;
      commit(next, end + wrap.length * 2, end + wrap.length * 2);
      return;
    }
    // Nothing selected: drop in the markers and sit between them.
    const next = `${value.slice(0, start)}${wrap}${wrap}${value.slice(end)}`;
    commit(next, start + wrap.length, start + wrap.length);
  };

  const Tool = ({ mark, label, children }: { mark: Mark; label: string; children: React.ReactNode }) => (
    <button
      type="button"
      onClick={() => apply(mark)}
      aria-label={label}
      title={label}
      className="flex h-9 min-w-9 items-center justify-center px-2.5 text-xs font-black uppercase tracking-wider text-black transition-colors hover:bg-black hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-black"
    >
      {children}
    </button>
  );

  return (
    <div className={cn('flex flex-col', className)}>
      <div className="flex items-stretch justify-between border border-b-0 border-black/20">
        <div className="flex items-stretch divide-x divide-black/10">
          <Tool mark="bold" label="Bold"><Bold className="h-3.5 w-3.5" strokeWidth={3} /></Tool>
          <Tool mark="italic" label="Italic"><Italic className="h-3.5 w-3.5" strokeWidth={3} /></Tool>
          {/* Named by size, not by tag: "Heading" and "Subheading" are what
              the vendor is choosing between, and there is no H1 to be wrong
              about because the product page owns the real heading levels. */}
          <Tool mark="heading" label="Heading">Heading</Tool>
          <Tool mark="subheading" label="Subheading">Sub</Tool>
        </div>
        <button
          type="button"
          onClick={() => setPreview((v) => !v)}
          aria-pressed={preview}
          className={cn(
            'flex h-9 items-center gap-1.5 px-3 text-xs font-black uppercase tracking-wider transition-colors',
            preview ? 'bg-black text-white' : 'text-black hover:bg-black hover:text-white',
          )}
        >
          {preview ? <Pencil className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {preview ? 'Edit' : 'Preview'}
        </button>
      </div>

      {preview ? (
        // Same height as the box it replaces, so pressing Preview does not
        // move everything below it up the page and back down again.
        <div
          className="w-full border border-black/20 bg-zinc-50 p-4"
          style={{ minHeight: `${rows * 1.5 + 2}rem` }}
        >
          {value.trim()
            ? <RichText source={value} />
            : <p className="text-sm text-black/35">Nothing to preview yet.</p>}
        </div>
      ) : (
        <textarea
          id={id}
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
          placeholder={placeholder}
          className="w-full resize-none border border-black/20 p-4 text-sm transition-colors placeholder:text-black/35 focus:border-black focus:outline-none"
        />
      )}
    </div>
  );
}
