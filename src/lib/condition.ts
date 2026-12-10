// Shared condition vocabulary for the Sell form, product page, and the
// public Conditions Guide, so a listing's condition always resolves to the
// same label/description wherever it's shown.

export interface ConditionOption {
  /**
   * The stored value. This is what sits in `listings.condition` and in the
   * offer log, what the filter column puts in the query string, and what the
   * grade-phrase map in descriptionOverlap keys on. It is an identifier, not
   * copy: renaming one means migrating rows and rewriting an audit trail, so
   * `label` exists to change what a reader sees without touching any of that.
   */
  name: string;
  /**
   * What a person is shown. The same as `name` for three of the four tiers;
   * the bottom one is the exception and the reason this field exists.
   */
  label: string;
  /** Grade out of four, shown alongside the name so the tiers rank at a glance. */
  grade: string;
  /** How many of the four bars are filled. Pristine 4, Worn 1. */
  bars: number;
  /**
   * The definition, one or two short sentences. Deliberately short enough to
   * read on a card: the vendor form stacks all four while choosing, and the
   * paragraph-length version meant nobody read any of them.
   */
  desc: string;
}

// Four tiers, not five. Fair and As Is were the bottom two and between them
// held one listing in the whole catalogue; "Fair" was a euphemism and "As Is"
// was a disclaimer rather than a description of a garment. What a buyer needs
// at the bottom of the scale is not a finer shelf label, it is the specific
// damage, and the form already requires that in writing and in a close-up
// photograph before a flawed item can be submitted.
//
// The bottom tier is shown as "Well worn" and stored as "Worn". Pristine,
// Great and Good are all words for how good something is; "Worn" was the only
// one that read as a verdict on the garment rather than a kind of garment you
// might want, and it sits under a single bar, which says the same thing
// twice. A resale shelf has nothing wrong with its bottom tier: that is where
// the price is, and the specific wear is written out and photographed on the
// item's own page. "Well worn" is the same fact without the judgement.
export const CONDITIONS: ConditionOption[] = [
  { name: 'Pristine', label: 'Pristine',  grade: '4/4', bars: 4, desc: 'Like new. Never worn, or worn once, with no visible wear.' },
  { name: 'Great',    label: 'Great',     grade: '3/4', bars: 3, desc: 'Lightly worn, well kept. No flaws. Ready to wear.' },
  { name: 'Good',     label: 'Good',      grade: '2/4', bars: 2, desc: 'Used, with light fading or small marks. Solid shape, plenty of life left.' },
  { name: 'Worn',     label: 'Well worn', grade: '1/4', bars: 1, desc: 'Clear wear: fading, marks, loose threads or damage, shown in the listing.' },
];

/**
 * The colour of a filled bar. One green, every tier, Pristine to Worn.
 *
 * There was a ramp here, green through amber to terracotta, on the argument
 * that warm-to-cool is the one colour axis a person reads without being
 * taught, so it ranked the tiers on sight across a grid of cards.
 *
 * The count already does that, and it does it everywhere the colour cannot:
 * in greyscale, on a monochrome printout, and for the eight percent of men
 * who cannot separate the two ends of a green-to-red ramp. What the ramp
 * added on top was a second, redundant encoding that cost a page of warm
 * colour fighting the photographs, and made the bottom of the scale look
 * like a warning about an item we are selling. A Worn jacket is a price, not
 * a fault, and now it is drawn like one.
 *
 * So: one bar colour, and rank is the number of them. Checked in
 * tests/condition-colour.test.ts at the 3:1 WCAG 1.4.11 graphic floor on
 * both grounds it is drawn on.
 */
export const CONDITION_FILL = '#00875A';

/** Retired tiers, mapped so an older listing still resolves to a live one. */
const RETIRED: Record<string, string> = { Fair: 'Worn', 'As Is': 'Worn' };

export function conditionByName(name: string): ConditionOption | undefined {
  const resolved = RETIRED[name] ?? name;
  return CONDITIONS.find((c) => c.name === resolved);
}

/** The ground an unfilled bar is drawn on. Light enough to read as absent. */
/**
 * The outline of a bar that is not filled.
 *
 * It used to be a pale fill, #E4E4E7, which coupled two things that pull
 * against each other: a brighter filled bar is lighter, and a lighter filled
 * bar contrasts less with a pale empty one. Three-way contrast (fill against
 * the page, empty against the page, fill against empty) cannot all clear 3:1
 * by lightness alone.
 *
 * So the empty bar is a shape now, not a shade: an outline against a solid.
 * That difference survives any fill we choose, and frees the ramp to be as
 * bright as the 3:1 floor allows. 3.43:1 on white, 3.28:1 on zinc-50.
 */
export const CONDITION_EMPTY = '#8A8A91';
