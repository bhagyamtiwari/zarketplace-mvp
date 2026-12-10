// What we owe the people who sent us an item and heard nothing back.
//
// Fifty-six items are sitting unpriced, and three vendors had a notification
// queued against a blank email address for weeks. The email half is fixed, but
// a fix does not reach the person who already decided we were a dead site.
// This says it on the way in, before they have to ask.
//
// Why a dialog rather than a band. A band at the top of the page is the
// honest-looking choice and it is the wrong one here: this is an apology, and
// an apology that can be scrolled past has been designed not to be read. It
// costs one cross to clear and it never comes back.
//
// Why five seconds. Arriving into a modal reads as a popup and gets dismissed
// before it is read. Five seconds in, the page has drawn, the person has
// decided to stay, and the interruption lands as a message rather than a toll
// gate.
//
// It shows at most twice: once wherever someone first lands, and once on the
// selling page, which is where the people this is about actually are. Each
// cross is remembered for good, per device.

import * as React from 'react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { X, Clock } from 'lucide-react';
import { useDialog } from '../lib/dialog';
import { usePhoneGateOpen } from '../lib/phoneGate';
import { DUR, EASE } from '../lib/motion';

/** Bumped only to say it again, which is a decision, not a deploy. */
const SITE_KEY = 'zk_offer_delay_notice_v1';
const SELL_KEY = 'zk_offer_delay_notice_sell_v1';

const DELAY_MS = 5000;

function dismissed(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'seen';
  } catch {
    // Private mode, or storage denied. Better to stay quiet than to show this
    // on every single page load to someone who has already read it.
    return true;
  }
}

function remember(key: string) {
  try {
    localStorage.setItem(key, 'seen');
  } catch {}
}

export function ServiceNotice() {
  const { pathname } = useLocation();
  const onSell = pathname === '/sell';
  const reduced = useReducedMotion();

  // The phone wall has no "later" and no way past it but verifying, so a
  // notice on top of it would be a dialog over a dead end. It stands down and
  // waits: the moment that account has a number, the five seconds start.
  const phoneGateOpen = usePhoneGateOpen();

  const [open, setOpen] = React.useState(false);

  // Keyed on the place, so arriving at /sell starts its own five seconds
  // rather than inheriting a timer that already ran on the home page.
  const key = onSell ? SELL_KEY : SITE_KEY;

  React.useEffect(() => {
    if (phoneGateOpen) return;
    if (dismissed(key)) return;
    const timer = window.setTimeout(() => setOpen(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [key, phoneGateOpen]);

  const close = React.useCallback(() => {
    setOpen(false);
    // Reading it anywhere counts as reading it, so the general one is spent
    // either way. The selling page keeps its own turn, because that is the
    // audience this is written for.
    remember(SITE_KEY);
    if (onSell) remember(SELL_KEY);
  }, [onSell]);

  const panel = useDialog({ open, onClose: close });

  // Move focus in, so a screen reader announces this instead of a dialog
  // appearing silently behind wherever the reader already was.
  //
  // Except over a field someone is typing in. Everything else on this site
  // opens because a person pressed something; this one opens on a timer, and
  // a timer that yanks the cursor out of the search box five seconds in is a
  // worse bug than the one it fixes. Tab still walks into the panel from
  // outside, so the keyboard route stays open either way.
  React.useEffect(() => {
    if (!open) return;
    const active = document.activeElement as HTMLElement | null;
    const typing =
      !!active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.isContentEditable);
    if (typing) return;
    panel.current?.focus();
  }, [open, panel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: DUR.step, ease: EASE }}
        >
          {/* Tapping the ground behind closes it too. A cross is the stated
              way out, but on a phone the thumb lands here first. */}
          <button
            type="button"
            aria-label="Close"
            tabIndex={-1}
            onClick={close}
            // Plain, unblurred, the same bg-black/70 the sign-in modal and
            // the phone wall use. Three dialogs that dim the page the same
            // way is one site; a fourth that blurs as well is a fourth idea.
            className="absolute inset-0 bg-black/70"
          />

          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby="service-notice-title"
            tabIndex={-1}
            className="relative flex max-h-[calc(100dvh-2rem)] outline-none w-full max-w-lg flex-col gap-6 overflow-y-auto border border-black bg-white p-6 sm:p-9"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: DUR.entrance, ease: EASE }}
          >
            {/* 44px of target on the smallest screen, pulled out into the
                panel's own padding so it does not cost the heading any room. */}
            <button
              type="button"
              onClick={close}
              aria-label="Close this notice"
              className="press absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center ink-mid transition-colors hover:text-black focus-visible:text-black sm:right-3 sm:top-3"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex flex-col gap-2 pr-10">
              <Clock className="h-4 w-4" aria-hidden="true" />
              <h2
                id="service-notice-title"
                className="text-sm font-black uppercase tracking-[0.2em]"
              >
                If you sent us an item and heard nothing
              </h2>
            </div>

            <div className="flex flex-col gap-4">
              <p className="text-sm font-normal leading-relaxed">
                A problem on our side held up our replies for far longer than it
                should have. If you sent us an item for an offer and we never
                came back to you, we know, and we are going through every one of
                them now.
              </p>
              <p className="text-sm font-normal leading-relaxed ink-mid">
                Not every item will get an offer. The most common reason is
                photos we cannot grade an item from. Where that is the case we
                will write to you and tell you why, rather than leave you
                waiting on an answer that is not coming.
              </p>
              <p className="text-sm font-normal leading-relaxed ink-mid">
                This is not how we usually work. Thank you for your patience
                with it.
              </p>
            </div>

            <button
              type="button"
              onClick={close}
              className="press-wide border border-black bg-black px-6 py-4 text-[10px] font-black uppercase tracking-[0.25em] text-white transition-opacity hover:opacity-80"
            >
              Got it
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
