// The motion vocabulary, in one place, taken from BrandKit "Motion
// principles" rather than invented here. Import these instead of writing
// durations and easings inline: scattered numbers are how a site ends up
// feeling like several sites.
//
// The character we are after is BrandKit's: fast, weighted,
// expensive-feeling. Fast start, long soft landing. Motion confirms and
// reveals; it never performs. No springs, no bounce, no overshoot.

/**
 * The signature easing, `cubic-bezier(0.16, 1, 0.3, 1)`, easeOutExpo family.
 * Everything that enters or moves uses it. Set as the app-wide default by
 * the MotionConfig in App.tsx, so most components need not name it.
 */
export const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * The same curve for a plain CSS transition, where Motion is not involved.
 * The gallery rail was running cubic-bezier(0.22, 1, 0.36, 1) as a style
 * string, which the sweep for hand-written easings missed because it was
 * looking for Motion's `ease:` array and this is a stylesheet value.
 */
export const EASE_CSS = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * BrandKit's three timing bands, in seconds.
 *
 *   micro     150-250ms   feedback: presses, toggles, a field going invalid
 *   step      300-350ms   moving between steps of one task, inside one frame
 *   entrance  500-800ms   content arriving: panels, sections, reveals
 *
 * `step` is the one band BrandKit does not name, because it is about task UI
 * rather than marketing surfaces. It sits deliberately below the entrance
 * band: a step change is a continuation of something the user is already
 * doing, and animating it like an arrival makes a form feel slow.
 */
export const DUR = {
  micro: 0.2,
  step: 0.32,
  entrance: 0.6,
} as const;

/** How long a confirmation is allowed to hold the screen before moving on. */
export const CONFIRM_DWELL_MS = 700;
/** The same beat with reduced motion: still shown, just not dwelt upon. */
export const CONFIRM_DWELL_REDUCED_MS = 250;

/** Content arriving: `opacity:0, y:20` to settled. BrandKit's fade-rise. */
export const fadeRise = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -12 },
  transition: { duration: DUR.entrance, ease: EASE },
} as const;

/** Modals and panels: `scale:0.95, opacity:0` to full. BrandKit's scale-settle. */
export const scaleSettle = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.95 },
  transition: { duration: DUR.entrance, ease: EASE },
} as const;

/**
 * One step of a task replacing another in a fixed frame, e.g. the number
 * step giving way to the code step. Shorter and shallower than an entrance,
 * and it travels along the axis of progress so forward feels like forward.
 */
export const stepForward = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -24 },
  transition: { duration: DUR.step, ease: EASE },
} as const;

/** A plain crossfade for a step that is not part of a sequence. */
export const stepFade = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: DUR.step, ease: EASE },
} as const;

/**
 * Siblings arriving one after another. BrandKit asks for 0.2-0.3s between
 * them on marketing surfaces; task UI uses the short end so a form does not
 * assemble itself in front of someone trying to fill it in.
 */
export const stagger = (gap = 0.06) => ({
  animate: { transition: { staggerChildren: gap } },
});
