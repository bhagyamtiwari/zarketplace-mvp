/**
 * A condition grade, drawn as four bars.
 *
 * Condition is the most important thing about a second-hand garment after its
 * price, and until now the browse grid did not mention it at all. Someone
 * comparing twenty cards had to open twenty pages to find out which were
 * clean. Four bars rank at a glance the way four words never will, because a
 * count is compared at a glance and a word has to be read.
 *
 * Same mark in both places, which is the whole point of having one: bars
 * alone on a card, where you are comparing and the names would be twenty
 * lines of small type, and bars beside the name on the item page, where you
 * are reading one item and the bars teach you what they meant on the grid.
 *
 * Square corners and no container, per BrandKit. The colours and the reasons
 * for them are in src/lib/condition.ts.
 */

import * as React from 'react';
import { conditionByName, CONDITION_EMPTY, CONDITION_FILL } from '../lib/condition';
import { cn } from '../lib/utils';

// Upright, like signal strength, and that is the point: it is the one
// four-step mark everybody already knows how to read without a key.
//
// The first attempt laid them flat at 3px tall and 2px apart, and four of
// them came out as a dashed line. You cannot count a dash, and at that height
// the colour had too little area to register as colour at all, so the whole
// thing read as dark grey punctuation. Tall enough to count, tall enough to
// carry a hue.
const SIZES = {
  // The grid, under the price.
  sm: { bar: 'h-[9px] w-[4px]', gap: 'gap-[3px]' },
  // The item page, beside the word.
  md: { bar: 'h-[12px] w-[5px]', gap: 'gap-[4px]' },
} as const;

export function ConditionBars({
  condition,
  size = 'sm',
  showLabel = false,
  onDark = false,
  className,
}: {
  condition: string | null | undefined;
  size?: keyof typeof SIZES;
  /** The tier's name beside the bars. On the item page, not on a card. */
  showLabel?: boolean;
  /**
   * Drawn on black, where the tints cannot go.
   *
   * Measured against #000 the ramp runs 2.52:1 to 4.16:1, so Pristine fails
   * the 3:1 floor outright and, worse, the order flips: the best grade
   * becomes the hardest of the four to see. White bars instead. The count is
   * what carries the meaning anyway, which is the whole reason the mark is a
   * count and not a colour.
   */
  onDark?: boolean;
  className?: string;
}) {
  const tier = conditionByName((condition ?? '').trim());
  // An unrecognised grade draws nothing rather than an empty ladder, which
  // would read as "we checked it and it scored zero".
  if (!tier) return null;

  const { bar, gap } = SIZES[size];

  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      {/* One label for the whole mark. Four separate bars would otherwise be
          read out one at a time as four meaningless rectangles. */}
      <span
        role="img"
        aria-label={`Condition: ${tier.label}, ${tier.bars} out of 4`}
        title={`${tier.label}: ${tier.desc}`}
        className={cn('inline-flex items-end', gap)}
      >
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            aria-hidden
            className={cn(bar, 'block shrink-0')}
            style={
              i < tier.bars
                ? { backgroundColor: onDark ? '#FFFFFF' : CONDITION_FILL }
                // Not filled: an outline, so filled and unfilled differ in
                // form and not only in shade. Colour alone could not carry it
                // once the ramp got bright.
                : {
                    backgroundColor: 'transparent',
                    boxShadow: `inset 0 0 0 1px ${onDark ? 'rgba(255,255,255,0.45)' : CONDITION_EMPTY}`,
                  }
            }
          />
        ))}
      </span>
      {showLabel && <span>{tier.label}</span>}
    </span>
  );
}
