import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Where each visited page was left, by history entry, so Back lands where you
// were (the shop's grid, several pages down) instead of at the top.
const positions = new Map<string, number>();

// Top of the page on every new route, or the section a link names
// (/terms#promo-codes). Back and Forward restore the old position. Pages load
// lazily, so the target may not exist straight away: keep trying for up to a
// second before settling.
export function ScrollToTop() {
  const { pathname, hash, key } = useLocation();
  const navType = useNavigationType();
  // A filter change on the same page (a new query string) is not a new page:
  // it must not jump to the top.
  const lastPage = useRef<string | null>(null);

  // The outgoing entry's position, read while rendering the new location:
  // the old page is still on screen then, so this is where it was left.
  // Reading it later (on scroll, or in an effect) races the browser clamping
  // the scroll as the old page is swapped for a shorter one.
  const shownKey = useRef(key);
  if (shownKey.current !== key) {
    positions.set(shownKey.current, window.scrollY);
    shownKey.current = key;
  }

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  }, []);

  // Layout, not plain effect, and this is the whole point of the component.
  // A plain useEffect runs after the browser has painted, so arriving at a
  // page from halfway down the last one drew the new page at the old scroll
  // position for a frame or more before snapping it to the top. That flash of
  // a mid-scrolled page is exactly what someone reads as "it didn't scroll
  // up": you land in the middle of a page you have never seen and have to
  // work out where you are. React Router puts navigations in a transition,
  // so the new page commits only once its chunk has arrived, which makes the
  // gap between commit and paint long enough to see. useLayoutEffect scrolls
  // in the same frame, before anything is painted, so the page is simply
  // there, at the top.
  useLayoutEffect(() => {
    let tries = 0;
    let timer = 0;
    const page = pathname + hash;
    const samePage = lastPage.current === page;
    lastPage.current = page;
    const saved = navType === 'POP' ? positions.get(key) : undefined;
    if (saved !== undefined) {
      const restore = () => {
        const reachable = document.documentElement.scrollHeight - window.innerHeight >= saved;
        if (reachable || ++tries > 60) { window.scrollTo(0, saved); return; }
        timer = window.setTimeout(restore, 16);
      };
      restore();
      return () => clearTimeout(timer);
    }
    if (samePage) return;
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    const id = decodeURIComponent(hash.slice(1));
    const find = () => {
      const el = document.getElementById(id);
      if (el) { el.scrollIntoView(); return; }
      if (++tries > 60) { window.scrollTo(0, 0); return; }
      timer = window.setTimeout(find, 16);
    };
    find();
    return () => clearTimeout(timer);
  }, [pathname, hash, key, navType]);

  return null;
}
