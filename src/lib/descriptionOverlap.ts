/**
 * What a draft description says that the structured fields already say.
 *
 * Every listing carries its brand, size, measurements and condition grade as
 * columns, and the product page prints them as a spec list. The description
 * then prints underneath. When the prose repeats a column the page says the
 * same thing twice; when the prose disagrees with a column the page argues
 * with itself in front of the buyer.
 *
 * Measured over the live catalogue: 56 of 111 descriptions repeat a column,
 * and 24 grade the condition differently from the grade we chose. Nine of
 * those are graded Great and say "good condition", and Good is a real, lower
 * tier on our own four-point scale. That is not untidy writing. Buyer
 * Protection gives a buyer seven days to claim an item was not as described,
 * and a listing that grades itself twice hands them the claim.
 *
 * The cause is our own copy. The Sell page asked for "the brand, material,
 * condition" in prose on the same screen that grades the condition in a
 * dropdown. This module is what the form now checks instead.
 */

import { CONDITIONS } from './condition.ts'; // explicit, so the node:test runner resolves it too

export type Overlap = {
  /** Which column the prose collides with. */
  kind: 'condition' | 'condition-echo' | 'off-scale' | 'measurements' | 'brand' | 'authenticity';
  /** True only where the prose contradicts a column. Those stop a submit. */
  blocking: boolean;
  /** The words found in the description, quoted back so the fix is obvious. */
  found: string;
  /** What the writer should do about it. */
  message: string;
};

/**
 * Prose that plainly means one of our four grades.
 *
 * Deliberately short. A phrase earns a place here only if it can mean one
 * grade and no other, because a false positive blocks a seller from listing a
 * real item, which costs far more than a missed duplicate. "Used", "worn" and
 * "distressed" are all left out: the first two describe every item on the
 * site and the third is a style, not a grade.
 */
const GRADE_PHRASES: Record<string, string[]> = {
  Pristine: [
    'pristine', 'brand new', 'new with tags', 'nwt', 'deadstock',
    'never worn', 'unworn', 'like new', 'mint condition', 'mint',
  ],
  Great: ['great condition', 'barely worn', 'lightly worn', 'hardly worn'],
  Good: ['good condition', 'light wear', 'minor wear', 'some light marks'],
  Worn: ['heavily worn', 'well worn', 'lots of wear', 'plenty of wear'],
};

/**
 * Condition words that are not on our scale at all.
 *
 * These are the quiet problem. "Excellent condition" sounds careful and means
 * nothing we publish: a buyer cannot check it against the four grades, the
 * Condition page does not define it, and it reads as a fifth tier invented
 * for this one listing. Worth a note, never worth a block.
 */
const OFF_SCALE = [
  'excellent condition', 'perfect condition', 'immaculate', 'flawless',
  'good as new', 'a1 condition', '10/10', '9/10', '8/10',
];

/** Measurement words. Only count when a number is nearby: "long sleeve" is a cut. */
const MEASUREMENT_TERMS = [
  'pit to pit', 'pit-to-pit', 'chest', 'length', 'sleeve', 'sleeves',
  'waist', 'inseam', 'outseam', 'shoulder',
];

const AUTHENTICITY = ['authentic', 'genuine', '100% real', 'legit check', 'legit'];

/** Whole-word search, so "mint" does not fire on "minty" and "legit" not on "legitimate". */
function hasPhrase(haystack: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(haystack);
}

/** A measurement word with a number within about twenty characters of it. */
function hasMeasurement(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${escaped}[^a-z0-9]{0,20}\\d|\\d[^a-z0-9]{0,8}(in|cm|")?[^a-z0-9]{0,8}${escaped}`, 'i').test(text);
}

export type Draft = {
  description: string;
  brand?: string | null;
  condition?: string | null;
};

/**
 * Everything the description says that a column already says.
 *
 * Returns in severity order, contradictions first, so a form can show the one
 * that matters without sorting.
 */
export function findOverlaps(draft: Draft): Overlap[] {
  const text = (draft.description ?? '').trim();
  if (!text) return [];

  const out: Overlap[] = [];
  const chosen = (draft.condition ?? '').trim();

  // Condition. The only kind that blocks, and only where the prose names a
  // different grade than the one chosen: two answers to one question, where
  // the buyer gets to pick whichever suits a refund claim.
  for (const [grade, phrases] of Object.entries(GRADE_PHRASES)) {
    for (const phrase of phrases) {
      if (!hasPhrase(text, phrase)) continue;
      const proseRank = CONDITIONS.find((c) => c.name === grade)?.bars ?? 0;
      const chosenRank = CONDITIONS.find((c) => c.name === chosen)?.bars ?? 0;

      // Only one direction costs us anything, and it took being argued with
      // to see it. A description that promises MORE than the grade sets an
      // expectation the item will not meet: "mint" on a Great jacket is a
      // buyer told the thing is unworn, receiving one that is lightly worn,
      // with seven days to say so. That is a refund we handed them.
      //
      // The other direction is the common one here, and it is nearly
      // harmless. Nine listings are graded Great and say "good condition" in
      // prose. The buyer's expectation is set low and the garment beats it.
      // It reads untidy and it is worth a note, but it is not worth stopping
      // someone listing a real jacket over, and the first version of this
      // did exactly that.
      if (chosen && grade !== chosen && proseRank > chosenRank) {
        out.push({
          kind: 'condition',
          blocking: true,
          found: phrase,
          message: `You graded this ${chosen}, and the description says "${phrase}", which is our ${grade} grade, a better one. A buyer who reads that and gets a ${chosen} item has seven days to call it not as described. Pick one.`,
        });
      } else if (chosen && grade !== chosen) {
        out.push({
          kind: 'condition-echo',
          blocking: false,
          found: phrase,
          message: `You graded this ${chosen} and the description says "${phrase}", which is our lower ${grade} grade. No harm done, the item beats what the words promise, but the page says two things at once.`,
        });
      } else {
        // No grade chosen yet. On the Sell form the grade is a later step, so
        // this is a warning about a collision that has not happened yet, and
        // saying "already above" would point at a field the writer cannot see.
        out.push({
          kind: 'condition-echo',
          blocking: false,
          found: phrase,
          message: chosen
            ? `The description says "${phrase}" and the condition grade says the same thing in its own row. You can take it out of the description.`
            : `The condition is graded on its own, on a four-point scale, and the page prints that grade in its own row. "${phrase}" here will end up sitting next to it.`,
        });
      }
      break; // one note per grade is enough
    }
  }

  for (const phrase of OFF_SCALE) {
    if (!hasPhrase(text, phrase)) continue;
    out.push({
      kind: 'off-scale',
      blocking: false,
      found: phrase,
      message: `"${phrase}" is not one of our four grades, so a buyer has nothing to check it against. Say what the wear actually is, or leave the grade to do the work.`,
    });
    break;
  }

  const measured = MEASUREMENT_TERMS.filter((t) => hasMeasurement(text, t));
  if (measured.length) {
    out.push({
      kind: 'measurements',
      blocking: false,
      found: measured.join(', '),
      message: `The measurements you typed above are shown in their own row, in inches or centimetres as the buyer prefers. Repeating them here in one unit makes the two disagree the moment one is corrected.`,
    });
  }

  const brand = (draft.brand ?? '').trim();
  if (brand.length > 2 && hasPhrase(text, brand)) {
    out.push({
      kind: 'brand',
      blocking: false,
      found: brand,
      message: `The brand is its own field and its own row on the page. Fine to use in a sentence, worth cutting if the line is only naming it again.`,
    });
  }

  for (const phrase of AUTHENTICITY) {
    if (!hasPhrase(text, phrase)) continue;
    out.push({
      kind: 'authenticity',
      blocking: false,
      found: phrase,
      message: `We check every item and the page says so in its own row. An item telling the buyer it is ${phrase} reads like it is answering a doubt nobody raised.`,
    });
    break;
  }

  return out;
}

/** The one that stops a submit, if any. */
export function blockingOverlap(draft: Draft): Overlap | null {
  return findOverlaps(draft).find((o) => o.blocking) ?? null;
}

/** Guard: every grade in the map is a real tier, so a typo cannot block a seller forever. */
export const GRADE_PHRASE_KEYS_ARE_REAL = Object.keys(GRADE_PHRASES)
  .every((g) => CONDITIONS.some((c) => c.name === g));
