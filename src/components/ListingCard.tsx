import React from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Heart, Zap } from 'lucide-react';
import { Listing } from '../types';
import { cn, formatCurrency } from '../lib/utils';
import { variantUrl, variantSrcSet } from '../lib/images';
import { toggleFavorite, useFavorites } from '../lib/favorites';
import { itemPath } from '../lib/pageMeta';
import { DUR, EASE } from '../lib/motion';
import { ConditionBars } from './ConditionBars';

interface ListingCardProps {
  listing: Listing;
  /** First row of the feed: load immediately instead of lazily. On a phone the
      grid is the largest thing on screen, so these images are the LCP. */
  priority?: boolean;
}

/**
 * The title with the brand taken off the front, because the card sets the
 * brand in bold at the start of the name itself. Without this, "Carhartt WIP"
 * then "Carhartt WIP Michigan Chore Coat" read the brand twice.
 */
export function titleWithoutBrand(title: string, brand: string | null | undefined): string {
  if (!brand) return title;
  const b = brand.trim();
  if (b && title.toLowerCase().startsWith(b.toLowerCase())) {
    const rest = title.slice(b.length).replace(/^[\s,:\-–]+/, '');
    if (rest) return rest;
  }
  return title;
}

// A card is a photograph and a few lines of type, nothing laid over the photo.
//
//   **Brand** name of the item      up to two lines
//   Price                  Size     bold price, plain size
//
// Status is said in words in that stack rather than as stickers on the
// picture: a sale is the red price, Instant Ship is a line of its own, sold
// is the grey photo and "Sold" where the price was. On a pointer device the
// second photo fades in on hover, loaded only once someone actually hovers.
export const ListingCard: React.FC<ListingCardProps> = ({ listing, priority = false }) => {
  const favorites = useFavorites();
  const favorited = favorites.has(listing.id);
  const sold = !!listing.is_sold;
  const second = listing.image_urls?.find((u) => u && u !== listing.image_url) ?? null;
  const [showSecond, setShowSecond] = React.useState(false);
  const reduced = useReducedMotion();
  // Counts presses on this card's heart, so the mark animates when someone
  // makes it and not when the feed simply arrives already carrying it. A
  // favorites view of a dozen hearted cards should not pop on load.
  const [presses, setPresses] = React.useState(0);

  const onHeart = (e: React.MouseEvent) => {
    // The whole card is a link; saving must not navigate.
    e.preventDefault();
    e.stopPropagation();
    if (sold) return;
    setPresses((n) => n + 1);
    toggleFavorite(listing);
  };

  const size = listing.size_type || listing.size;

  return (
    <Link
      to={itemPath(listing)}
      onMouseEnter={() => { if (second && !sold) setShowSecond(true); }}
      className="group flex flex-col gap-3"
    >
      <div className="relative aspect-[3/4] overflow-hidden bg-zinc-100">
        <img
          src={variantUrl(listing.image_url, 'grid') || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?q=80&w=600'}
          srcSet={variantSrcSet(listing.image_url, ['thumb', 'grid'])}
          alt={listing.title}
          className={cn('h-full w-full object-cover', sold && 'grayscale opacity-40')}
          referrerPolicy="no-referrer"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          sizes="(min-width: 1536px) 20vw, (min-width: 1280px) 25vw, (min-width: 640px) 33vw, 50vw"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
          style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
        />
        {showSecond && second && (
          <img
            src={variantUrl(second, 'grid')}
            srcSet={variantSrcSet(second, ['thumb', 'grid'])}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-300 group-hover:opacity-100"
            referrerPolicy="no-referrer"
            decoding="async"
            sizes="(min-width: 1536px) 20vw, (min-width: 1280px) 25vw, (min-width: 640px) 33vw, 50vw"
            draggable={false}
            onContextMenu={(e) => e.preventDefault()}
            style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
          />
        )}
      </div>

      {/* The heart is taken out of the flow rather than sitting beside the
          type. As a flex sibling it narrowed the whole text column by 44px
          for its entire height, when only the title ever runs alongside it:
          at 375 that left the price and the line under it 124px to work in,
          and adding the condition mark pushed "Instant Ship" onto two lines.
          Only the title reserves room for it now, and the rows below get the
          full width of the card. */}
      <div className={cn('relative', sold && 'opacity-50')}>
        <div className="flex min-w-0 flex-col gap-0.5">
          {/* The item's name, with its brand in bold as the first words of
              it, rather than the brand on a line of its own: a grid led by a
              column of brand names reads as a list of logos. */}
          {/* Two lines whether the name needs them or not. The photos are a
              fixed 3:4 and already line up; it was the text under them,
              one line here and two there, that left the grid's rows ending
              at different heights with nothing for the eye to run along. */}
          <h3 className="line-clamp-2 min-h-[2.4rem] pr-9 text-sm leading-snug">
            {listing.brand ? (
              <>
                <span className="font-bold">{listing.brand}</span>{' '}
                {titleWithoutBrand(listing.title, listing.brand)}
              </>
            ) : (
              <span className="font-bold">{listing.title}</span>
            )}
          </h3>
          {/* Every price is nowrap. On a sale card at 375 the two prices and
              the size came to more than the column, and the only thing here
              that could break was the text inside a price, so "Rs. 10,900"
              was being set as "Rs." over "10,900". A price split down the
              middle is unreadable and looks like a fault. The row wraps
              instead, which drops the size to its own line on the few cards
              that need it and leaves every number whole. */}
          <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
            {sold ? (
              <span className="whitespace-nowrap text-sm font-bold">Sold</span>
            ) : listing.sale_price ? (
              <span className="flex items-baseline gap-2">
                <span className="whitespace-nowrap text-sm font-bold text-red-600">{formatCurrency(listing.sale_price)}</span>
                <span className="whitespace-nowrap text-sm line-through">{formatCurrency(listing.price)}</span>
              </span>
            ) : (
              <span className="whitespace-nowrap text-sm font-bold">{formatCurrency(listing.price)}</span>
            )}
            {size && <span className="shrink-0 whitespace-nowrap text-sm">{size}</span>}
          </div>
          {/* The same mark as the sign on the item page, so the two read as
              one thing. The slot is there on every card, filled or not, for
              the same reason the title is always two lines. */}
          <div className="flex min-h-[1.375rem] items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-1">
              {listing.is_verified && !sold && (
                <>
                  <Zap aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  Instant Ship
                </>
              )}
            </span>
            {/* Condition, which this card has never shown. It is the thing
                after price that decides a second-hand purchase, and leaving
                it out meant comparing twenty items took twenty page loads.
                Bars and no word: on a card you are comparing, and four
                counts compare on sight where four words have to be read.
                The item page puts the name beside the same mark. */}
            {!sold && <ConditionBars condition={listing.condition} />}
          </div>
        </div>

        {/* Beside the type rather than floating on the photo. Pulled out past
            the corner so the 44px target does not eat into the title. */}
        <button
          type="button"
          onClick={onHeart}
          disabled={sold}
          aria-label={favorited ? 'Remove from favorites' : 'Add to favorites'}
          aria-pressed={favorited}
          className={cn('absolute -right-3 -top-3 flex h-11 w-11 items-center justify-center', sold && 'cursor-default')}
        >
          {/* Hearting something used to happen between two frames, which on a
              grid of twenty cards is a change small enough to miss. The mark
              settles into place instead: 0.82 to 1 on the signature easing,
              which lands and stops. Not past 1 and back - BrandKit forbids
              overshoot outright, and this is a mark being made, not a thing
              bouncing. Keyed on the press count so React remounts it and the
              animation runs again each time. */}
          <motion.span
            key={presses}
            initial={reduced || presses === 0 ? false : { scale: favorited ? 0.82 : 1.12 }}
            animate={{ scale: 1 }}
            transition={{ duration: DUR.micro, ease: EASE }}
            className="flex items-center justify-center"
          >
            <Heart className={cn('h-[18px] w-[18px]', favorited && 'fill-black')} strokeWidth={1.75} />
          </motion.span>
        </button>
      </div>
    </Link>
  );
};
