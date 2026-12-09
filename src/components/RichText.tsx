// Draws a description. The grammar and the parsing live in lib/richText;
// this is only the markup, and it is deliberately modest: a vendor's heading
// sits inside a product page and should not outrank the page's own.
import * as React from 'react';
import { parseInline, parseBlocks } from '../lib/richText';

function runsToNodes(line: string, keyPrefix: string): React.ReactNode[] {
  return parseInline(line).map((run, i) => {
    const key = `${keyPrefix}-${i}`;
    if (run.bold && run.italic) return <strong key={key}><em>{run.text}</em></strong>;
    if (run.bold) return <strong key={key}>{run.text}</strong>;
    if (run.italic) return <em key={key}>{run.text}</em>;
    return <React.Fragment key={key}>{run.text}</React.Fragment>;
  });
}

/**
 * The description as elements. Three sizes, matching the three the editor
 * offers, and deliberately modest: this sits inside a product page and a
 * vendor's heading should not outrank the page's own.
 */
export function RichText({ source, className }: { source: string; className?: string }) {
  const blocks = React.useMemo(() => parseBlocks(source), [source]);
  if (blocks.length === 0) return null;
  return (
    <div className={className}>
      {blocks.map((b, bi) => {
        const nodes = b.lines.map((line, li) => (
          <React.Fragment key={li}>
            {li > 0 && <br />}
            {runsToNodes(line, `${bi}-${li}`)}
          </React.Fragment>
        ));
        if (b.kind === 'heading') {
          return <p key={bi} className="mt-4 text-[15px] font-bold leading-snug first:mt-0">{nodes}</p>;
        }
        if (b.kind === 'subheading') {
          return <p key={bi} className="mt-3 text-sm font-bold leading-snug first:mt-0">{nodes}</p>;
        }
        return <p key={bi} className="mt-2 text-sm leading-relaxed first:mt-0">{nodes}</p>;
      })}
    </div>
  );
}
