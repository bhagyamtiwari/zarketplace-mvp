/**
 * The one way the site states a set of facts about itself: the company
 * details on Terms, the officer's details on the Grievance page.
 *
 * These used to be a boxed grid, cells ruled in black on a black ground, two
 * to a row. It was from an earlier design language and it had stopped
 * matching this one: a filled-and-divided table is the heaviest thing on
 * either page, drawn in the strongest ink on the site, around the five
 * smallest facts on it. Set against a page of plain running text it reads as
 * a form to fill in rather than a company telling you who it is.
 *
 * So: no box, no cells, no fill. A label over its value, rows parted by a
 * hairline, the last one open at the bottom. One column, because these are
 * things to read down and not to compare across, and because two columns put
 * "CIN" next to "GSTIN" where the eye has to work out which number it is
 * looking at. The restraint is the premium part; the facts are still exactly
 * as findable, which is the whole legal point of printing them.
 */

import * as React from 'react';
import { cn } from '../lib/utils';

export interface Detail {
  /** The micro-label, e.g. "Legal name". */
  term: string;
  value: React.ReactNode;
  /**
   * An identifier rather than a phrase: a GSTIN, a CIN. Set in tabular
   * figures with a little tracking, so the digits can be checked against a
   * document character by character.
   */
  code?: boolean;
}

export function DetailList({ items, className }: { items: Detail[]; className?: string }) {
  return (
    <dl className={cn('not-prose flex flex-col', className)}>
      {items.map(({ term, value, code }, i) => (
        <div
          key={term}
          className={cn(
            'flex flex-col gap-1 py-4',
            // Hairlines between, nothing around. The last row ends on the
            // page rather than closing a container that was never drawn.
            i < items.length - 1 && 'border-b border-black/10',
            i === 0 && 'pt-0',
          )}
        >
          <dt className="text-[10px] font-black uppercase tracking-[0.2em] text-black">{term}</dt>
          <dd className={cn('text-sm leading-relaxed text-black', code && 'tabular-nums tracking-wide')}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
