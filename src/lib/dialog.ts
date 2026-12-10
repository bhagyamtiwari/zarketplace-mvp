/**
 * The three things a dialog owes a keyboard.
 *
 * The sign-in modal was a `fixed inset-0` div and nothing else: Escape did
 * nothing, Tab walked straight out of it and carried on through the page
 * behind, and closing it dropped focus back to the top of the document, so
 * whoever opened it with the keyboard had to find their place again. The
 * share sheet was the same. Both are built from the same parts now, because
 * two copies of this is how one of them drifts.
 *
 * Deliberately not in here: hiding the page behind from screen readers, and
 * locking body scroll. Both are real, both need to know about the rest of
 * the app, and both are easy to get wrong in a way that strands someone. The
 * dialogs carry aria-modal, which is what tells a screen reader to stay
 * inside.
 */

import * as React from 'react';

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', 'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function useDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = React.useRef<HTMLDivElement | null>(null);

  // Whoever had focus when this opened gets it back when it closes. Captured
  // on open rather than on close: by then the element may be gone.
  const opener = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    return () => {
      const el = opener.current;
      // Only if it is still on the page and still focusable.
      if (el && document.contains(el)) el.focus?.();
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const panel = ref.current;
      if (!panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      // Wrap at both ends. Also catches focus that is outside the panel
      // entirely, which is where it starts if nothing inside was focused.
      if (e.shiftKey && (active === first || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return ref;
}
