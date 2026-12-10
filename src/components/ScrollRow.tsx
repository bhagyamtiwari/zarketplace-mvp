// A row you push, with a bar under it that says so.
//
// A shelf that scrolls sideways and shows no scrollbar is a shelf half the
// people never scroll: the cards running off the edge are a hint, and a hint
// is not an affordance. The browser's own bar is the obvious answer and the
// wrong one, because it is drawn differently in every engine and, on macOS
// with the usual setting, is not drawn at all until the moment someone
// scrolls, which is exactly the moment the hint stops being needed.
//
// So the bar is ours: always visible once there is anything to scroll to,
// sized to the share of the row on screen, and draggable like the real one.

import * as React from 'react';

export function ScrollRow({ children, label }: { children: React.ReactNode; label?: string }) {
  const ref = React.useRef<HTMLUListElement>(null);
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [bar, setBar] = React.useState({ width: 0, left: 0 });
  const drag = React.useRef<{ x: number; scrollLeft: number } | null>(null);

  const update = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const visible = el.clientWidth / el.scrollWidth;
    if (visible >= 0.999) { setBar({ width: 0, left: 0 }); return; }
    const travel = el.scrollWidth - el.clientWidth;
    const width = visible * 100;
    setBar({ width, left: travel > 0 ? (el.scrollLeft / travel) * (100 - width) : 0 });
  }, []);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    // The row is measured again when it resizes and when its cards do, so a
    // late-loading photograph or a rotated phone does not leave the bar the
    // wrong length.
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (let i = 0; i < el.children.length; i += 1) ro.observe(el.children[i]);
    return () => ro.disconnect();
  }, [update, children]);

  const onThumbDown = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, scrollLeft: el.scrollLeft };
    e.preventDefault();
  };

  const onThumbMove = (e: React.PointerEvent) => {
    const el = ref.current;
    const track = trackRef.current;
    if (!drag.current || !el || !track) return;
    const travel = el.scrollWidth - el.clientWidth;
    const trackTravel = track.clientWidth * (1 - el.clientWidth / el.scrollWidth);
    if (trackTravel <= 0) return;
    el.scrollLeft = drag.current.scrollLeft + ((e.clientX - drag.current.x) / trackTravel) * travel;
  };

  return (
    <div className="flex flex-col gap-4">
      <ul
        ref={ref}
        aria-label={label}
        onScroll={update}
        className="flex gap-x-6 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </ul>

      {bar.width > 0 && (
        <div ref={trackRef} aria-hidden className="relative h-[3px] w-full bg-black/10">
          <div
            onPointerDown={onThumbDown}
            onPointerMove={onThumbMove}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            className="absolute inset-y-0 bg-black cursor-grab active:cursor-grabbing touch-none"
            style={{ width: `${bar.width}%`, left: `${bar.left}%` }}
          />
        </div>
      )}
    </div>
  );
}
