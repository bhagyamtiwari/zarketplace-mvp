// The description box. Bold, italic, and three text sizes, applied to the
// words you have highlighted and shown at that size in the box straight away.
//
// It is a contenteditable, but nothing it produces is ever stored or
// rendered as HTML. On every keystroke the box is read back into the marker
// grammar in lib/richText, and that string is what the form holds, what the
// column stores and what the product page parses into React elements. So the
// editing surface can be as loose as the browser makes it and there is still
// no path from a vendor's typing to markup on anyone's screen.
//
// The first build of this showed the markers themselves in a plain textarea
// with a Preview button. It worked, and it read as a developer's tool.

import * as React from 'react';
import { Bold, Italic, ChevronDown, Check } from 'lucide-react';
import { cn } from '../lib/utils';
import { richTextToHtml, serialise } from '../lib/richText';

/** The three sizes, named the way a person picks one. */
const SIZES: Array<{ label: string; tag: 'h3' | 'h4' | 'p' }> = [
  { label: 'Default', tag: 'p' },
  { label: 'Medium', tag: 'h4' },
  { label: 'Large', tag: 'h3' },
];

/** The block tag the caret sits in, so the menu can tick one. */
function currentTag(root: HTMLElement): 'h3' | 'h4' | 'p' {
  const sel = window.getSelection();
  let node: Node | null = sel?.anchorNode ?? null;
  while (node && node !== root) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const t = (node as HTMLElement).tagName.toLowerCase();
      if (t === 'h3' || t === 'h4') return t;
      if (t === 'p' || t === 'div') return 'p';
    }
    node = node.parentNode;
  }
  return 'p';
}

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
  const ref = React.useRef<HTMLDivElement | null>(null);
  // What we last handed up. Anything else in `value` came from outside and
  // has to be painted back into the box; our own keystrokes must not, or the
  // caret jumps to the start on every letter.
  const mine = React.useRef('');
  const [menu, setMenu] = React.useState(false);
  const [size, setSize] = React.useState<'h3' | 'h4' | 'p'>('p');

  React.useEffect(() => {
    const el = ref.current;
    if (!el || value === mine.current) return;
    el.innerHTML = richTextToHtml(value);
    mine.current = value;
  }, [value]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const next = serialise(el);
    mine.current = next;
    onChange(next);
  };

  /** Runs a command on the selection and keeps the box focused. */
  const exec = (fn: () => void) => {
    ref.current?.focus();
    // Tags, not inline styles: the serialiser reads <strong> and <em>, and a
    // span with font-weight on it would come back as plain text.
    try { document.execCommand('styleWithCSS', false, 'false'); } catch { /* not every engine has it */ }
    fn();
    emit();
    if (ref.current) setSize(currentTag(ref.current));
  };

  const setBlock = (tag: 'h3' | 'h4' | 'p') => {
    setMenu(false);
    exec(() => document.execCommand('formatBlock', false, `<${tag}>`));
  };

  const active = SIZES.find((s) => s.tag === size) ?? SIZES[0];
  const empty = value.trim() === '';

  return (
    <div className={cn('flex flex-col', className)}>
      {/* onMouseDown is prevented across the whole toolbar: a control that
          takes focus loses the highlight it is meant to act on. */}
      <div
        className="flex items-stretch border border-b-0 border-black/20"
        onMouseDown={(e) => e.preventDefault()}
      >
        <button
          type="button" aria-label="Bold" title="Bold"
          onClick={() => exec(() => document.execCommand('bold'))}
          className="flex h-9 w-9 items-center justify-center text-black transition-colors hover:bg-black hover:text-white"
        >
          <Bold className="h-3.5 w-3.5" strokeWidth={3} />
        </button>
        <button
          type="button" aria-label="Italic" title="Italic"
          onClick={() => exec(() => document.execCommand('italic'))}
          className="flex h-9 w-9 items-center justify-center border-l border-black/10 text-black transition-colors hover:bg-black hover:text-white"
        >
          <Italic className="h-3.5 w-3.5" strokeWidth={3} />
        </button>

        <div className="relative border-l border-black/10">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => {
              if (ref.current) setSize(currentTag(ref.current));
              setMenu((v) => !v);
            }}
            className={cn(
              'flex h-9 items-center gap-1.5 px-3 text-xs font-black uppercase tracking-wider transition-colors',
              menu ? 'bg-black text-white' : 'text-black hover:bg-black hover:text-white',
            )}
          >
            {active.label}
            <ChevronDown aria-hidden className="h-3.5 w-3.5" />
          </button>
          {menu && (
            <div role="menu" className="absolute left-0 top-full z-20 w-40 border border-black bg-white shadow-lg">
              {SIZES.map((s) => (
                <button
                  key={s.tag} type="button" role="menuitem"
                  onClick={() => setBlock(s.tag)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-zinc-100"
                >
                  {/* Each option is drawn at the size it sets. */}
                  <span className={cn(
                    s.tag === 'h3' ? 'text-[15px] font-bold'
                      : s.tag === 'h4' ? 'text-sm font-bold'
                        : 'text-sm',
                  )}>
                    {s.label}
                  </span>
                  {s.tag === size && <Check aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={3} />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        <div
          id={id}
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          onInput={emit}
          onBlur={() => { emit(); setMenu(false); }}
          onKeyUp={() => { if (ref.current) setSize(currentTag(ref.current)); }}
          onMouseUp={() => { if (ref.current) setSize(currentTag(ref.current)); }}
          // Paste as text. Copying a paragraph out of a brand's website
          // otherwise brings its markup, its links and its colours along.
          onPaste={(e) => {
            e.preventDefault();
            document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
          }}
          style={{ minHeight: `${rows * 1.5 + 2}rem` }}
          className={cn(
            'w-full border border-black/20 p-4 text-sm leading-relaxed transition-colors focus:border-black focus:outline-none',
            '[&_h3]:text-[15px] [&_h3]:font-bold [&_h3]:leading-snug',
            '[&_h4]:text-sm [&_h4]:font-bold [&_h4]:leading-snug',
            '[&_p]:text-sm [&_p]:leading-relaxed',
            '[&_p]:mt-2 [&_h3]:mt-3 [&_h4]:mt-3 [&>*:first-child]:mt-0',
          )}
        />
        {empty && placeholder && (
          <p aria-hidden className="pointer-events-none absolute left-4 top-4 text-sm leading-relaxed text-black/35">
            {placeholder}
          </p>
        )}
      </div>
    </div>
  );
}
