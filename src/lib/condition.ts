// Shared condition vocabulary for the Sell form, product page, and the
// public Conditions Guide, so a listing's condition always resolves to the
// same label/description wherever it's shown.

export interface ConditionOption {
  name: string;
  /** Grade out of four, shown alongside the name so the tiers rank at a glance. */
  grade: string;
  /** How many of the four bars are filled. Pristine 4, Worn 1. */
  bars: number;
  /**
   * The colour of those bars.
   *
   * Colour was here once as violet and teal and came out again, correctly:
   * four arbitrary hues ranked nothing, nobody could decode them without a
   * key, and on a monochrome brand they read as decoration. BrandKit says
   * colour is a signal and never a style, and that was a style.
   *
   * This is the other thing. The ramp runs green to terracotta, which is the
   * one colour axis a person reads without being taught, so it ranks the
   * tiers on sight in a grid of twenty cards where four words would have to
   * be read one at a time. The count is what carries the meaning: four bars
   * filled is four bars filled in greyscale, on a monochrome printout and to
   * the eight percent of men who cannot separate the two ends of this ramp.
   * Colour only makes it faster for everyone else.
   *
   * Muted on purpose, pigment rather than traffic light. Saturated green and
   * amber would be status chips, which BrandKit bans outright, and twenty of
   * them would fight the photographs the whole palette exists to showcase.
   * The bottom of the scale is terracotta and not red: a Worn jacket is a
   * price, not a fault.
   *
   * Every value is checked in tests/condition-colour.test.ts: at least 4.5:1
   * on white and on zinc-50, each tier clearly apart from its neighbour, and
   * every filled bar clearly apart from an empty one.
   */
  tint: string;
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
export const CONDITIONS: ConditionOption[] = [
  { name: 'Pristine', grade: '4/4', bars: 4, tint: '#00875A', desc: 'Like new. Never worn, or worn once, with no visible wear.' },
  { name: 'Great',    grade: '3/4', bars: 3, tint: '#3F9A33', desc: 'Lightly worn, well kept. No flaws. Ready to wear.' },
  { name: 'Good',     grade: '2/4', bars: 2, tint: '#B57F00', desc: 'Used, with light fading or small marks. Solid shape, plenty of life left.' },
  { name: 'Worn',     grade: '1/4', bars: 1, tint: '#CC5428', desc: 'Clear wear: fading, marks, loose threads or damage, shown in the listing.' },
];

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
