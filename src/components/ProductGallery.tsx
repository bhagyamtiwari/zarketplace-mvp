// The product gallery: the carousel, the thumbnails and the zoom view.
//
// It was three behaviours that had grown separately and did not agree with
// each other. Arrows were hidden until hover, so on a laptop you could not see
// that there was more than one photo and on a phone they never appeared at
// all. A swipe did nothing until you let go, then cut abruptly to the next
// image. Zoom opened on any click and closed on any click, so tapping to look
// closer dismissed it, and the magnification was fixed with no way in or out.
//
// Rebuilt as one component so the three share a state and behave like one
// thing: the image follows your finger, arrows are always visible where a
// pointer exists, and zoom is a deliberate mode you enter and leave.

import * as React from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Minus, Plus } from 'lucide-react';
import { variantUrl, variantSrcSet } from '../lib/images';
import { cn } from '../lib/utils';

import { DUR, EASE_CSS } from '../lib/motion';
// Photos are the vendor's and the listing's; the usual soft deterrents against
// casual saving, which is all any of this can be.
const PROTECT: React.CSSProperties = {
  WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none',
};

interface Props { images: string[]; alt: string }

export function ProductGallery({ images, alt }: Props) {
  const [index, setIndex] = React.useState(0);
  const [zoomOpen, setZoomOpen] = React.useState(false);
  // The frame takes the shape of the cover photo, anywhere from square to
  // 3:4 portrait, rather than forcing every upload into one crop. Outside that
  // range it stops at the nearer edge and the photo fills the frame, trimmed
  // at the edges rather than letterboxed with bars. The zoom view always
  // shows the whole photo. One measurement on load, no processing.
  const [ratio, setRatio] = React.useState(3 / 4);

  // Live horizontal offset while a finger or pointer is down, so the image
  // tracks the gesture instead of sitting still until it ends.
  const [dragX, setDragX] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const gesture = React.useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);

  const count = images.length;
  const clamp = React.useCallback((i: number) => (i + count) % count, [count]);
  const go = React.useCallback((delta: number) => setIndex((i) => clamp(i + delta)), [clamp]);

  // A drag has to travel a quarter of the frame to advance. Below that it
  // springs back, which is what makes a half-hearted swipe feel deliberate
  // rather than random.
  const commitDrag = (dx: number) => {
    const width = frameRef.current?.offsetWidth ?? 320;
    if (Math.abs(dx) > width * 0.25) go(dx < 0 ? 1 : -1);
    setDragX(0);
    setDragging(false);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (count < 2) return;
    gesture.current = { x: e.clientX, y: e.clientY, locked: null };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!gesture.current) return;
    const dx = e.clientX - gesture.current.x;
    const dy = e.clientY - gesture.current.y;

    // Decide once whether this is a horizontal swipe or a vertical scroll, and
    // then stay out of the way of whichever it is. Without this the carousel
    // fights the page scroll on a phone.
    if (!gesture.current.locked && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
      gesture.current.locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (gesture.current.locked !== 'x') return;
    e.preventDefault();
    setDragX(dx);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const dx = e.clientX - g.x;
    if (g.locked === 'x') { commitDrag(dx); return; }
    setDragging(false);
    setDragX(0);
    // A tap that never became a drag opens the zoom view.
    if (Math.abs(dx) < 6 && Math.abs(e.clientY - g.y) < 6) setZoomOpen(true);
  };

  // Arrow keys move through the gallery when it has focus.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoomOpen(true); }
  };

  return (
    <div>
      {/* One frame at every width, with a thumbnail rail under it.
          Desktop used to stack every photo down the column. On a ten-photo
          listing that made the page close to seven screens tall, pushed the
          buy buttons below the fold, and sat oddly next to arrows that
          promised a frame there was none of. One frame, one behaviour, and
          the arrows now mean what they say. */}
      <div className="flex flex-col gap-2 lg:flex-row-reverse lg:items-start lg:gap-3">
      <div
        ref={frameRef}
        tabIndex={0}
        role="group"
        aria-label={`${alt}, image ${index + 1} of ${count}`}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { gesture.current = null; setDragX(0); setDragging(false); }}
        onContextMenu={(e) => e.preventDefault()}
        className="group/frame relative overflow-hidden bg-zinc-100 touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-black cursor-zoom-in lg:flex-1 lg:min-w-0"
        style={{ ...PROTECT, aspectRatio: String(ratio) }}
      >
        {/* One rail carrying every image, moved as a unit. The old version
            swapped the src and cross-faded, which is why a swipe read as a cut
            rather than as movement. */}
        <div
          className="flex h-full w-full"
          style={{
            transform: `translate3d(calc(${-index * 100}% + ${dragX}px), 0, 0)`,
            transition: dragging ? 'none' : `transform ${DUR.step * 1000}ms ${EASE_CSS}`,
          }}
        >
          {images.map((img, i) => (
            <img
              key={img + i}
              src={variantUrl(img, 'full')}
              srcSet={variantSrcSet(img, ['grid', 'full'])}
              sizes="(min-width: 1024px) 45vw, 100vw"
              alt={i === index ? alt : ''}
              draggable={false}
              loading={i === 0 ? 'eager' : 'lazy'}
              referrerPolicy="no-referrer"
              onLoad={i === 0 ? (e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                if (w && h) setRatio(Math.min(1, Math.max(3 / 4, w / h)));
              } : undefined}
              className="h-full w-full shrink-0 object-cover"
              style={PROTECT}
            />
          ))}
        </div>

        {/* Back on the photograph, at BT's call. They were taken off it once
            because an overlay sits on the garment you came to look at; the
            answer to that is not to hide them but to keep them off the middle
            of the frame and quiet until wanted. Small, at the edges, and they
            stop the press reaching the frame underneath, which would open the
            zoom instead of turning the page. */}
        {count > 1 && (
          <>
            {([[-1, 'Previous image', 'left-2'], [1, 'Next image', 'right-2']] as const).map(
              ([dir, label, side]) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); go(dir); }}
                  className={cn(
                    'absolute top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center',
                    'rounded-full bg-white/85 text-black backdrop-blur-sm transition',
                    'hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-black',
                    'opacity-0 focus-visible:opacity-100 group-hover/frame:opacity-100 sm:opacity-100',
                    side,
                  )}
                >
                  {dir === -1 ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
                </button>
              ),
            )}
          </>
        )}
      </div>

      {count > 1 && (
        <>
          {/* A rail, not dots: on a one-of-one garment the photographs are
              the description, and which one you are looking at matters. Too
              small to aim at on a phone, so there it stays a count. */}
          <ul className="hidden sm:flex flex-wrap gap-2 pt-1 lg:flex-col lg:flex-nowrap lg:w-14 lg:shrink-0 lg:pt-0">
            {images.map((img, i) => (
              <li key={img + i}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Show image ${i + 1} of ${count}`}
                  aria-current={i === index}
                  onContextMenu={(e) => e.preventDefault()}
                  className={cn(
                    'block h-16 w-16 lg:h-14 lg:w-14 overflow-hidden bg-zinc-100 outline-none transition-opacity',
                    'focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2',
                    i === index ? 'ring-2 ring-black ring-offset-2' : 'opacity-55 hover:opacity-100',
                  )}
                  style={PROTECT}
                >
                  <img
                    src={variantUrl(img, 'grid')}
                    alt=""
                    draggable={false}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                    style={PROTECT}
                  />
                </button>
              </li>
            ))}
          </ul>
          <p className="sm:hidden self-end text-xs font-medium tabular-nums" aria-hidden>
            {index + 1} / {count}
          </p>
        </>
      )}
      </div>

      {zoomOpen && (
        <ZoomView
          images={images} alt={alt} index={index}
          onIndex={setIndex} onClose={() => setZoomOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * Zoom is a mode, not a hover state.
 *
 * The old version opened on any click and closed on any click, so tapping to
 * look closer dismissed it. Here it closes on the X, on Escape, or on the
 * backdrop - and a tap on the image itself toggles magnification, which is
 * what a tap on a zoomed photo is for.
 */
function ZoomView({ images, alt, index, onIndex, onClose }: {
  images: string[]; alt: string; index: number;
  onIndex: (i: number) => void; onClose: () => void;
}) {
  const [scale, setScale] = React.useState(1);
  const [pan, setPan] = React.useState({ x: 0, y: 0 });
  // At normal size a sideways swipe moves between photos, and the photo
  // follows the finger while it does.
  const [swipeX, setSwipeX] = React.useState(0);
  const go = (delta: number) => { onIndex((index + delta + images.length) % images.length); reset(); };
  const drag = React.useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const pinch = React.useRef<{ dist: number; scale: number } | null>(null);

  const MIN = 1, MAX = 4;
  const reset = () => { setScale(1); setPan({ x: 0, y: 0 }); setSwipeX(0); };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') { onIndex((index - 1 + images.length) % images.length); reset(); }
      if (e.key === 'ArrowRight') { onIndex((index + 1) % images.length); reset(); }
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [index, images.length, onIndex, onClose]);

  const setZoom = (next: number) => {
    const s = Math.min(MAX, Math.max(MIN, next));
    setScale(s);
    if (s === 1) setPan({ x: 0, y: 0 });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
    drag.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.current.moved = true;
    if (scale === 1) {
      if (images.length > 1 && !pinch.current) setSwipeX(dx);
      return;
    }
    setPan({ x: drag.current.panX + dx, y: drag.current.panY + dy });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (scale === 1 && d.moved) {
      setSwipeX(0);
      if (images.length > 1 && !pinch.current && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - d.y)) go(dx < 0 ? 1 : -1);
      return;
    }
    // A clean tap toggles magnification rather than closing, which is what
    // people reach for when a photo is already open.
    if (!d.moved) setZoom(scale > 1 ? 1 : 2.5);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length !== 2) return;
    const [a, b] = [e.touches[0], e.touches[1]];
    const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    if (!pinch.current) { pinch.current = { dist, scale }; return; }
    setZoom(pinch.current.scale * (dist / pinch.current.dist));
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] bg-zinc-100 flex flex-col" role="dialog" aria-modal="true" aria-label={alt}>
      <div className="flex items-center justify-between px-4 py-4 text-black">
        <span className="text-[11px] font-black uppercase tracking-[0.3em] ink-mid">
          {index + 1} / {images.length}
        </span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(scale - 0.75)}
            className="p-3 hover:text-black/60 disabled:opacity-25" disabled={scale <= MIN}>
            <Minus className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(scale + 0.75)}
            className="p-3 hover:text-black/60 disabled:opacity-25" disabled={scale >= MAX}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Close" onClick={onClose} className="p-3 text-black hover:text-black/60">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        className="relative flex-1 overflow-hidden"
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        {images.length > 1 && (
          <>
            <button type="button" aria-label="Previous image" onClick={() => go(-1)}
              className="absolute left-3 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center bg-black/5 text-black transition-colors hover:bg-black/10 sm:flex">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" aria-label="Next image" onClick={() => go(1)}
              className="absolute right-3 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center bg-black/5 text-black transition-colors hover:bg-black/10 sm:flex">
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}
        <img
          src={variantUrl(images[index], 'full')}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { drag.current = null; setSwipeX(0); }}
          onTouchMove={onTouchMove}
          onTouchEnd={() => { pinch.current = null; }}
          className={cn('absolute inset-0 m-auto max-h-full max-w-full object-contain',
            scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in')}
          style={{
            ...PROTECT,
            transform: `translate3d(${pan.x + swipeX}px, ${pan.y}px, 0) scale(${scale})`,
            touchAction: 'none',
            transition: drag.current ? 'none' : 'transform 200ms ease-out',
          }}
        />
      </div>

      {images.length > 1 && (
        <div className="flex items-center justify-center gap-2 pb-6">
          {images.map((_, i) => (
            <button key={i} type="button" aria-label={`Image ${i + 1}`}
              onClick={() => { onIndex(i); reset(); }}
              className={cn('h-1.5 rounded-full transition-all',
                i === index ? 'w-6 bg-black' : 'w-1.5 bg-black/25 hover:bg-black/50')} />
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
