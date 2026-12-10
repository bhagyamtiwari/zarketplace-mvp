// The marketplace feed. This is both "/" and "/browse" - there is no separate
// landing page, because a homepage that explains the marketplace instead of
// being the marketplace costs us the visitor who arrived from an Instagram
// story. A dismissible intro banner sits on top for first-time visitors; below
// it the page is search, filters and real inventory, and nothing else.
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Search, SlidersHorizontal, X, Loader2, ChevronDown, Zap, Heart } from 'lucide-react';
import { supabasePublic } from '../lib/supabase';
import { rememberListings } from '../lib/listingCache';
import { Listing } from '../types';
import { ListingCard } from '../components/ListingCard';
import { EmptyState } from '../components/EmptyState';
import { CampaignBand } from '../components/CampaignBand';
import { cn } from '../lib/utils';
import { isAdminHost } from '../lib/adminHost';
import { log } from '../lib/log';
import { usePageMeta, META } from '../lib/pageMeta';
import { useFavorites, useFavoritesSyncTick, favoriteSnapshots, refreshSnapshots, removeFavorite, type FavoriteSnapshot } from '../lib/favorites';
import { GoneFavorites } from '../components/GoneFavorites';
import { CONDITIONS, conditionByName } from '../lib/condition';
import { CATEGORY_SIZES, ALL_SIZES } from '../lib/sizes';
import { reportError } from '../lib/errorReport';
import { DUR, EASE, fadeRise } from '../lib/motion';

const mlog = log('marketplace');

const PAGE_SIZE = 24;




interface ToggleProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

// Neutralize PostgREST-significant characters before interpolating a user search
// term into a `.or(...)` filter string. Strips comma, parens, star, colon, and
// backslash (which reshape the filter), collapses whitespace, and caps length.
function sanitizeSearch(q: string): string {
  return q
    .replace(/[,()*:\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

const GENDERS = ['Men', 'Women', 'Unisex'];
const PRODUCT_TYPES = ['Tops', 'Bottoms', 'Outerwear', 'Accessories', 'Shoes'];



const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'newest', label: 'Newest' },
  { value: 'price_low', label: 'Price: Low to High' },
  { value: 'price_high', label: 'Price: High to Low' },
];

// Mirrors the server-side filters for the dev-only sample rows. Dev build only;
// delete alongside src/lib/devListings.ts.
function applyDevFilters(
  rows: Listing[],
  f: {
    category: string | null; gender: string | null; quick: string | null; sortBy: string;
    brands: string[]; sizes: string[]; conditions: string[]; min: number | null; max: number | null;
  },
): Listing[] {
  let out = rows.filter((l) => {
    if (!matchesFacets(l as FacetRow, f)) return false;
    if (f.quick === 'under_999') return l.price <= 999;
    if (f.quick === 'sale') return l.sale_price !== null;
    return true;
  });
  if (f.sortBy === 'price_low') out = [...out].sort((a, b) => a.price - b.price);
  else if (f.sortBy === 'price_high') out = [...out].sort((a, b) => b.price - a.price);
  return out;
}

// The fields the filter column counts over. The whole shelf is a few hundred
// rows, so they are fetched once and counted in the browser: each option shows
// how many items it would leave, given every other filter already chosen.
interface FacetRow {
  id: string; sale_price: number | null;
  brand: string | null; size_type: string | null; condition: string | null;
  category: string | null; gender: string | null; price: number; is_verified: boolean | null;
}
interface Facets {
  category: string | null; gender: string | null; quick: string | null;
  brands: string[]; sizes: string[]; conditions: string[]; min: number | null; max: number | null;
}
type FacetKey = 'brand' | 'size' | 'condition' | 'category' | 'gender' | 'price' | 'instant';

function matchesFacets(r: FacetRow, f: Facets, skip?: FacetKey): boolean {
  if (skip !== 'category' && f.category && r.category !== f.category) return false;
  if (skip !== 'gender' && f.gender && r.gender !== f.gender && !(f.gender !== 'Unisex' && r.gender === 'Unisex')) return false;
  if (skip !== 'brand' && f.brands.length && !f.brands.includes((r.brand ?? '').trim())) return false;
  if (skip !== 'size' && f.sizes.length && !f.sizes.includes(r.size_type ?? '')) return false;
  if (skip !== 'condition' && f.conditions.length && !f.conditions.includes(r.condition ?? '')) return false;
  if (skip !== 'price' && f.min !== null && r.price < f.min) return false;
  if (skip !== 'price' && f.max !== null && r.price > f.max) return false;
  if (skip !== 'instant' && f.quick === 'verified' && !r.is_verified) return false;
  return true;
}

interface FeedEntry { listings: Listing[]; total: number | null; page: number; at: number }
const feedCache = new Map<string, FeedEntry>();
const FEED_FRESH_MS = 3 * 60 * 1000;
let facetCache: FacetRow[] | null = null;

const RAIL_MIN = 180;
const RAIL_MAX = 380;
const RAIL_DEFAULT = 232;

/** The desktop filter column: shown or hidden, and its width, kept per device. */
function useFilterRail() {
  const read = <T,>(key: string, fallback: T): T => {
    try { const v = localStorage.getItem(key); return v == null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
  };
  const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };
  // No open/closed any more: the filters are how this page is used, and a
  // reader who had hidden them once arrived at a shop with no way to narrow
  // it until they found the button that brought them back. The width stays
  // theirs, remembered on this device; narrower is the answer to "I want more
  // room", not gone.
  const [width, setWidthState] = React.useState<number>(() => read('zk_filters_width', RAIL_DEFAULT));
  const clampW = (w: number) => Math.round(Math.min(RAIL_MAX, Math.max(RAIL_MIN, w)));
  const setWidth = (w: number) => { const c = clampW(w); setWidthState(c); write('zk_filters_width', c); };
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    let last = startW;
    const move = (ev: PointerEvent) => { last = clampW(startW + ev.clientX - startX); setWidthState(last); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      write('zk_filters_width', last);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return { width, setWidth, startDrag };
}

/** How many of PRICE_RANGES show before "More prices". */
const PRICE_SHOWN = 4;

// What a card needs, and nothing more: the feed no longer downloads every
// item's description and measurements. An item page opened from the grid
// draws from these at once and fetches the rest behind them.
const GRID_COLUMNS = 'id,sku,title,brand,price,sale_price,size,size_type,image_url,image_urls,is_sold,is_verified,category,gender,condition,status,created_at';
const PRICE_RANGES: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: 'Under ₹1,500', min: null, max: 1499 },
  { label: '₹1,500 to ₹3,000', min: 1500, max: 3000 },
  { label: '₹3,000 to ₹5,000', min: 3001, max: 5000 },
  { label: '₹5,000 to ₹10,000', min: 5001, max: 10000 },
  { label: '₹10,000 to ₹15,000', min: 10001, max: 15000 },
  { label: '₹15,000 and up', min: 15001, max: null },
];

export function Marketplace() {
  usePageMeta(META.home);

  const [searchParams, setSearchParams] = useSearchParams();
  const favorites = useFavorites();

  const category = searchParams.get('category');
  const gender = searchParams.get('gender');
  // Brand, size and condition take several values at once, comma separated
  // in the address (?brand=Nike,Carhartt), so a filtered view can be shared.
  const listParam = (k: string) => (searchParams.get(k) ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  const brandsKey = searchParams.get('brand') ?? '';
  const sizesKey = searchParams.get('size_type') ?? '';
  const conditionsKey = searchParams.get('condition') ?? '';
  const brands = React.useMemo(() => listParam('brand'), [brandsKey]);
  const sizes = React.useMemo(() => listParam('size_type'), [sizesKey]);
  const conditions = React.useMemo(() => listParam('condition'), [conditionsKey]);
  const numParam = (k: string) => {
    const n = Number(searchParams.get(k));
    return searchParams.get(k) && Number.isFinite(n) && n >= 0 ? n : null;
  };
  const minPrice = numParam('min');
  const maxPrice = numParam('max');
  const quick = searchParams.get('q');
  const searchQuery = searchParams.get('search') ?? '';
  // Relevance, not recency. Newest-first made the homepage a function of
  // upload order, so the last thing listed led - which put a Rs 50 jersey
  // ahead of a Rs 14,500 jacket on the only screen most visitors ever see.
  const sortBy = searchParams.get('sort') || 'relevance';
  // Opt-in, never the default. Defaulting this on would show an empty feed to
  // everyone outside Delhi, where all current stock is, and an empty grid
  // cannot distinguish "nothing near you" from "nothing here".


  // The favorites view also reloads when the account's list has just been
  // read (after signing in, or on returning to the tab), so a heart added on
  // another device shows up without a refresh.
  const syncTick = useFavoritesSyncTick();
  const filterKey = [category, gender, brandsKey, sizesKey, conditionsKey, minPrice, maxPrice, quick, searchQuery, sortBy, quick === 'saved' ? syncTick : 0].join('|');

  // Coming back to the shop (from an item, or the back button) draws the feed
  // that was there, every page of it, instead of a skeleton and a refetch.
  const [restored] = React.useState(() => {
    const c = feedCache.get(filterKey);
    return c && Date.now() - c.at < FEED_FRESH_MS ? c : null;
  });
  const skipFirstFetch = React.useRef(!!restored);
  const fetchedAt = React.useRef(restored?.at ?? 0);
  const [listings, setListings] = React.useState<Listing[]>(() => restored?.listings ?? []);
  // Set once the end of the feed is reached: how many there are in all.
  const [total, setTotal] = React.useState<number | null>(() => restored?.total ?? null);
  const [page, setPage] = React.useState(() => restored?.page ?? 0);
  const [state, setState] = React.useState<'loading' | 'paging' | 'ready' | 'error'>(() => (restored ? 'ready' : 'loading'));
  const [showFilters, setShowFilters] = React.useState(false);
  const [reloadKey, setReloadKey] = React.useState(0);
  // Favorites that have left the shop (sold, or taken off it), shown under
  // the ones still on sale so a hearted item never just disappears.
  const [gone, setGone] = React.useState<FavoriteSnapshot[]>([]);

  // Search box is local so typing stays instant; the URL (the source of truth
  // for every other filter) catches up on a debounce.
  const [searchInput, setSearchInput] = React.useState(searchQuery);
  React.useEffect(() => { setSearchInput(searchQuery); }, [searchQuery]);

  // Read at fetch time rather than tracked as a dependency: un-hearting an item
  // while looking at the Favorites view should not yank the card out from under the
  // cursor, so the list stays as-fetched until the user changes something.
  const favoritesRef = React.useRef(favorites);
  favoritesRef.current = favorites;

  // Any filter change starts a fresh feed rather than appending to the old
  // one. Not on first mount: a feed restored from the cache keeps its pages.
  const lastFilterKey = React.useRef(filterKey);
  React.useEffect(() => {
    if (lastFilterKey.current === filterKey) return;
    lastFilterKey.current = filterKey;
    setPage(0);
  }, [filterKey]);

  React.useEffect(() => {
    if (skipFirstFetch.current) { skipFirstFetch.current = false; return; }
    let cancelled = false;
    const t = mlog.time('fetchPage');
    // A filter already looked at this visit shows its last result at once,
    // and the fresh one replaces it when it lands.
    const cached = page === 0 ? feedCache.get(filterKey) : undefined;
    if (cached) { setListings(cached.listings.slice(0, PAGE_SIZE)); setTotal(cached.total); setState('ready'); }
    else setState(page === 0 ? 'loading' : 'paging');

    async function fetchPage() {
      try {
        let query = supabasePublic
          .from('public_listings')
          // Not counted: no total is shown, and a count header makes the
          // browser send a preflight first, a second round trip.
          .select(GRID_COLUMNS)
          .eq('status', 'approved')
          // Sold stock never reaches the buyer. Scrolling past things you cannot
          // buy is the single most irritating thing a resale feed can do, so the
          // moment an item sells it leaves the grid.
          .or('is_sold.is.null,is_sold.eq.false');

        if (sortBy === 'price_low') query = query.order('price', { ascending: true });
        else if (sortBy === 'price_high') query = query.order('price', { ascending: false });
        else if (sortBy === 'newest') query = query.order('created_at', { ascending: false });
        // relevance_score is price times a jitter fixed once per listing, so
        // the order is stable across pages and across visits. See the
        // migration: a feed reshuffled per request breaks .range() paging.
        else query = query.order('relevance_score', { ascending: false, nullsFirst: false });
        // Stable tiebreaker: without it, rows sharing a price can shift between
        // pages and the feed shows duplicates or silently skips items.
        query = query.order('id', { ascending: false });

        if (category) query = query.eq('category', category);
        // Unisex pieces are for everyone, so they appear under Men and under
        // Women as well as under Unisex itself.
        if (gender) query = gender === 'Unisex' ? query.eq('gender', 'Unisex') : query.in('gender', [gender, 'Unisex']);
        if (brands.length) query = query.in('brand', brands);
        if (sizes.length) query = query.in('size_type', sizes);
        if (conditions.length) query = query.in('condition', conditions);
        if (minPrice !== null) query = query.gte('price', minPrice);
        if (maxPrice !== null) query = query.lte('price', maxPrice);

        if (quick === 'verified') {
          query = query.eq('is_verified', true);
        } else if (quick === 'under_999') {
          query = query.lte('price', 999);
        } else if (quick === 'sale') {
          query = query.not('sale_price', 'is', null);
        } else if (quick === 'saved') {
          const ids = [...favoritesRef.current];
          if (ids.length === 0) {
            // `.in('id', [])` is a valid query that returns nothing, but short
            // -circuiting keeps an empty Favorites view off the network entirely.
            setListings([]);
            setTotal(0);
            setGone([]);
            setState('ready');
            return;
          }
          query = query.in('id', ids);
          if (page === 0) {
            // Which favorites are still on sale, all of them, not just this
            // page: the rest have sold or come off the site. Those are shown
            // from the snapshot taken when they were hearted; one hearted
            // before snapshots existed has nothing to show, so it is dropped.
            const { data: onSale } = await supabasePublic
              .from('public_listings')
              .select('id')
              .eq('status', 'approved')
              .or('is_sold.is.null,is_sold.eq.false')
              .in('id', ids);
            if (cancelled) return;
            if (onSale) {
              const available = new Set(onSale.map((r: { id: string }) => r.id));
              const snaps = favoriteSnapshots();
              const leftShop = ids.filter((id) => !available.has(id));
              for (const id of leftShop) if (!snaps[id]) removeFavorite(id);
              setGone(leftShop.map((id) => snaps[id]).filter(Boolean));
            }
          }
        }

        const safe = sanitizeSearch(searchQuery);
        if (safe) {
          query = query.or(
            `title.ilike.%${safe}%,description.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%`,
          );
        }

        const from = page * PAGE_SIZE;
        // Hard ceiling on the request. A feed that spins forever is worse than
        // one that says it failed and offers Retry: the spinner gives the
        // visitor nothing to do, so they leave or reload blind.
        const { data, error, count } = await Promise.race([
          query.range(from, from + PAGE_SIZE - 1),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Listings request timed out')), 12000),
          ),
        ]);
        if (cancelled) return;
        t.end({ count: data?.length, error });
        if (error) throw error;

        let rows = ((data ?? []) as unknown) as Listing[];
        let totalCount: number | null = count ?? null;

        // Local development with an empty catalogue: fall back to sample rows so
        // the feed can actually be looked at. Never runs in a production build,
        // and real data always wins the moment a single listing exists.
        // Imported dynamically, not statically: with DEV compiled to false the
        // whole branch is eliminated and the sample data never reaches the
        // production bundle at all.
        if (import.meta.env.DEV && page === 0 && rows.length === 0 && !searchQuery) {
          const { devListings } = await import('../lib/devListings');
          rows = applyDevFilters(devListings, { category, gender, quick, sortBy, brands, sizes, conditions, min: minPrice, max: maxPrice });
          totalCount = rows.length;
        }

        // Keeps each favorite's snapshot current while it is still on sale.
        refreshSnapshots(rows as Listing[]);
        rememberListings(rows as Listing[], { partial: true });
        fetchedAt.current = Date.now();
        setListings((prev) => (page === 0 ? rows : [...prev, ...rows]));
        if (page === 0) setTotal(totalCount);
        // A short page means we've reached the end; remember it via total.
        if (rows.length < PAGE_SIZE) setTotal(from + rows.length);
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        mlog.warn('fetchPage failed', err);
        // Local development with no way to reach Supabase: a sandbox with no
        // outbound network, a dropped wifi, a paused project. The sample rows
        // already exist for an empty catalogue, and the layout is just as
        // workable on them when the query threw instead of returning nothing.
        // Guarded by DEV like the branch above, so a production build still
        // shows the error, which is the truth there.
        if (import.meta.env.DEV && page === 0) {
          const { devListings } = await import('../lib/devListings');
          const rows = applyDevFilters(devListings, { category, gender, quick, sortBy, brands, sizes, conditions, min: minPrice, max: maxPrice });
          setListings(rows as Listing[]);
          setTotal(rows.length);
          fetchedAt.current = Date.now();
          setState('ready');
          return;
        }
        reportError('load', err, 'Shop feed');
        setState('error');
      }
    }

    fetchPage();
    return () => { cancelled = true; };
  }, [filterKey, page, reloadKey]);

  const hasMore = total === null ? listings.length > 0 && listings.length % PAGE_SIZE === 0 : listings.length < total;

  // Where the sell prompt goes: two thirds down the cards actually loaded,
  // never in the first row, and nowhere at all until there are enough cards
  // for it to be an interruption rather than the content.
  const sellTileAfter = listings.length >= 8
    ? Math.max(3, Math.floor(listings.length * 0.66))
    : -1;

  // Remember this feed for coming back to it.
  React.useEffect(() => {
    if (state !== 'ready' || fetchedAt.current === 0) return;
    feedCache.set(filterKey, { listings, total, page, at: fetchedAt.current });
  }, [state, listings, total, page, filterKey]);
  // Un-hearting one of these takes it off the list straight away.
  const goneShown = gone.filter((g) => favorites.has(g.id));

  // Infinite scroll: load the next page as the sentinel comes into view.
  const sentinelRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || state === 'loading' || state === 'paging') return;
    const io = new IntersectionObserver(
      (entries) => { if (entries[0].isIntersecting) setPage((p) => p + 1); },
      { rootMargin: '600px' },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [hasMore, state]);

  // The shelf's facet fields, for the counts beside each filter option.
  const [facetRows, setFacetRows] = React.useState<FacetRow[]>(() => facetCache ?? []);
  React.useEffect(() => {
    let live = true;
    supabasePublic
      .from('public_listings')
      .select('id,brand,size_type,condition,category,gender,price,sale_price,is_verified')
      .eq('status', 'approved')
      .or('is_sold.is.null,is_sold.eq.false')
      .limit(2000)
      .then(({ data }) => { if (data) facetCache = data as FacetRow[]; if (live && data) setFacetRows(data as FacetRow[]); });
    return () => { live = false; };
  }, []);

  // Applies every change in one pass. Two separate setParam calls inside one
  // handler would both build from the same render's searchParams, so the second
  // silently discarded the first - which is how picking a category used to do
  // nothing at all.
  const setParams = (changes: Array<[string, string | null]>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of changes) {
      if (value === null || value === 'all') next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next, { replace: true });
  };

  const setParam = (key: string, value: string | null) => setParams([[key, value]]);

  // Choosing a category resets size: "UK 9" means nothing once you switch from
  // Shoes to Tops.
  const selectCategory = (value: string | null) => setParams([['category', value], ['size_type', null]]);

  const toggleInList = (key: string, current: string[], value: string) => {
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    setParam(key, next.length ? next.join(',') : null);
  };
  const setPrice = (min: number | null, max: number | null) =>
    setParams([['min', min === null ? null : String(min)], ['max', max === null ? null : String(max)]]);

  const facets: Facets = { category, gender, quick, brands, sizes, conditions, min: minPrice, max: maxPrice };
  const countBy = (skip: FacetKey, pick: (r: FacetRow) => string | null) => {
    const m = new Map<string, number>();
    for (const r of facetRows) {
      if (!matchesFacets(r, facets, skip)) continue;
      const k = (pick(r) ?? '').trim();
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };

  const toggleParam = (key: string, value: string) => {
    setParam(key, searchParams.get(key) === value ? null : value);
  };

  const onSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setParam('search', searchInput.trim() || null);
  };

  const rail = useFilterRail();
  const activeFilterCount = [category, gender, quick].filter(Boolean).length
    + brands.length + sizes.length + conditions.length + (minPrice !== null || maxPrice !== null ? 1 : 0);
  const clearAll = () => setSearchParams({}, { replace: true });


  // Everything chosen, as removable chips above the grid.
  const chips: Array<{ label: string; remove: () => void }> = [
    ...(quick === 'verified' ? [{ label: 'Instant Ship', remove: () => setParam('q', null) }] : []),
    ...(quick === 'under_999' ? [{ label: 'Under ₹999', remove: () => setParam('q', null) }] : []),
    ...(quick === 'sale' ? [{ label: 'On Sale', remove: () => setParam('q', null) }] : []),
    ...(gender ? [{ label: gender, remove: () => setParam('gender', null) }] : []),
    ...(category ? [{ label: category, remove: () => selectCategory(null) }] : []),
    ...brands.map((b) => ({ label: b, remove: () => toggleInList('brand', brands, b) })),
    ...sizes.map((z) => ({ label: `Size ${z}`, remove: () => toggleInList('size_type', sizes, z) })),
    // The chip says what the filter row said. `c` is the stored value,
    // which is not always the word we show: the bottom tier is stored as
    // Worn and shown as Well worn.
    ...conditions.map((c) => ({ label: conditionByName(c)?.label ?? c, remove: () => toggleInList('condition', conditions, c) })),
    ...(minPrice !== null || maxPrice !== null ? [{
      label: minPrice !== null && maxPrice !== null ? `₹${minPrice.toLocaleString('en-IN')} to ₹${maxPrice.toLocaleString('en-IN')}`
        : minPrice !== null ? `From ₹${minPrice.toLocaleString('en-IN')}` : `Up to ₹${maxPrice!.toLocaleString('en-IN')}`,
      remove: () => setPrice(null, null),
    }] : []),
  ];

  const sizeOptions = category ? CATEGORY_SIZES[category] ?? ALL_SIZES : ALL_SIZES;
  const sizeCounts = countBy('size', (r) => r.size_type);
  const brandCounts = countBy('brand', (r) => r.brand);
  const conditionCounts = countBy('condition', (r) => r.condition);
  // Whole shelf, unfiltered: a tab is shown when its category has stock at all.
  const allCategoryCounts = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const r of facetRows) if (r.category) m.set(r.category, (m.get(r.category) ?? 0) + 1);
    return m;
  }, [facetRows]);
  // Shelves are what the feed is until the reader narrows it. The moment any
  // filter, search or sort is on, they have told us what they want and the
  // answer is all of it in one grid, not eight of each kind: a shelf is a way
  // of browsing, and once you are looking for something it is in the way.
  // ?view=all is the same escape hatch for someone who simply wants the lot.
  const viewAll = searchParams.get('view') === 'all';
  const shelvesActive = !viewAll
    && !category && !gender && !quick && !searchQuery && sortBy === 'relevance'
    && brands.length === 0 && sizes.length === 0 && conditions.length === 0
    && minPrice === null && maxPrice === null;
  // Only categories the shelf actually carries, so no empty rows. Until the
  // facet counts land we ask for all of them and drop whatever comes back
  // empty, which is one render rather than a wait.
  const shelfCategories = React.useMemo(
    () => (facetRows.length === 0
      ? PRODUCT_TYPES
      : PRODUCT_TYPES.filter((c) => (allCategoryCounts.get(c) ?? 0) > 0)),
    [facetRows.length, allCategoryCounts],
  );
  const { shelves, state: shelfState } = useCategoryShelves(shelvesActive, shelfCategories);

  const genderCounts = countBy('gender', (r) => r.gender);
  const genderCount = (g: string) => g === 'Unisex'
    ? genderCounts.get('Unisex') ?? 0
    : (genderCounts.get(g) ?? 0) + (genderCounts.get('Unisex') ?? 0);

  // The filter column. The same panel is the desktop sidebar and the body of
  // the phone's sheet, so the two can never offer different filters.
  const filterPanel = (
    <div className="flex flex-col">
      {/* Price first. It is the one filter nearly everyone sets, it is the
          only one that is a budget rather than a taste, and on a resale
          catalogue where every item is one of one it cuts the shelf down
          faster than anything else. Category follows because it is also a
          row of tabs over the grid, so someone who has come to this column
          has usually narrowed by it already. */}
      <PanelSection title="Price" count={minPrice !== null || maxPrice !== null ? 1 : 0}>
        <PriceFilter min={minPrice} max={maxPrice} onApply={setPrice} />
      </PanelSection>

      <PanelSection title="Brand" count={brands.length}>
        <BrandFilter counts={brandCounts} selected={brands} onToggle={(b) => toggleInList('brand', brands, b)} />
      </PanelSection>

      {/* Category drives the same parameter as the tabs over the grid, so
          whichever you use, the other shows it. */}
      <PanelSection title="Category" count={category ? 1 : 0}>
        {/* One at a time, so these are drawn as radios. "All categories"
            carries no count: it is the absence of this filter, not a bucket
            of its own. */}
        <CheckRow label="All categories" checked={!category} radio onChange={() => selectCategory(null)} />
        {PRODUCT_TYPES.filter((c) => category === c || facetRows.length === 0 || (allCategoryCounts.get(c) ?? 0) > 0).map((c) => (
          <CheckRow
            key={c}
            label={c}
            checked={category === c}
            count={allCategoryCounts.get(c) ?? 0}
            radio
            onChange={() => selectCategory(category === c ? null : c)}
          />
        ))}
      </PanelSection>

      <PanelSection title="Gender" count={gender ? 1 : 0}>
        {GENDERS.map((g) => (
          <CheckRow key={g} label={g} count={genderCount(g)} radio
            checked={gender === g} onChange={() => toggleParam('gender', g)} />
        ))}
      </PanelSection>

      <PanelSection title="Condition" count={conditions.length}>
        {CONDITIONS.map((c) => (
          <CheckRow key={c.name} label={c.label} count={conditionCounts.get(c.name) ?? 0}
            checked={conditions.includes(c.name)} onChange={() => toggleInList('condition', conditions, c.name)} />
        ))}
      </PanelSection>

      <PanelSection title="Size" count={sizes.length}>
        <div className="grid grid-cols-4 gap-1.5">
          {sizeOptions.map((z) => {
            const n = sizeCounts.get(z) ?? 0;
            const on = sizes.includes(z);
            if (!n && !on) return null;
            return (
              <button key={z} type="button" aria-pressed={on} onClick={() => toggleInList('size_type', sizes, z)}
                className={cn('min-h-[40px] border px-1 text-xs transition-colors',
                  on ? 'border-black bg-black font-bold text-white' : 'border-black/15 hover:border-black')}>
                {z}
              </button>
            );
          })}
        </div>
        {sizeOptions.every((z) => !sizeCounts.get(z)) && !sizes.length && <p className="text-xs ink-mid">No sizes in this selection.</p>}
      </PanelSection>

      {/* Instant Ship and Favorites are one-click cuts rather than filters you
          build up, so on a computer they sit beside the search as chips. Here
          they are the phone's version of the same two, in the sheet: lg:hidden
          takes them out of the column, which only exists at that width.
          They sit after the folding sections rather than among them: a
          two-line switch wedged between closed headings broke the run of
          six, and read as though the headings above it had failed to open. */}
      <label className="lg:hidden flex min-h-[44px] cursor-pointer items-center justify-between gap-3 border-b border-black/10 py-3">
        <span className="flex flex-col">
          <span className="text-sm font-bold">Instant Ship</span>
          <span className="text-xs ink-mid">At our hub, dispatched next day</span>
        </span>
        <span className="flex items-center gap-2">
          <input type="checkbox" checked={quick === 'verified'} onChange={() => toggleParam('q', 'verified')} className="h-4 w-4 accent-black" />
        </span>
      </label>

      {favorites.size > 0 && (
        <label className="lg:hidden flex min-h-[44px] cursor-pointer items-center justify-between gap-3 border-b border-black/10 py-3">
          <span className="flex flex-col">
            <span className="text-sm font-bold">Favorites</span>
            <span className="text-xs ink-mid">Only the ones you have saved</span>
          </span>
          <input type="checkbox" checked={quick === 'saved'} onChange={() => toggleParam('q', 'saved')} className="h-4 w-4 accent-black" />
        </label>
      )}

    </div>
  );

  return (
    <div className="flex flex-col pt-20">
      {/* The pitch, above the controls, so a newcomer reads what zarketplace is
          before reaching the grid. */}
      {!isAdminHost && <HeroBanner />}

      {/* No promise ticker between the hero and the shop. The hero already
          says sold and shipped by us, prices upfront, checked; the striped
          tape said it again, louder, and pushed the products down. */}

      {/* The shop's controls, one strip: what you are looking at on the left
          as a row of words, and the tools on the right. It stays where it
          sits rather than following the scroll: pinned, it rode all the way
          down to the footer. The hero's "Shop now" scrolls here (#shop). */}
      <div id="shop" className="scroll-mt-20 border-b border-black/10 bg-white">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-col gap-1 lg:flex-row lg:items-center lg:justify-between lg:gap-10">
          {/* Phone and tablet only. There is no filter column at these
              widths, so this row is the only way to cut the feed without
              opening the sheet, and category is what people cut by first.
              From lg up the column is always open beside the grid and holds
              all of this, so the row would be the same control twice: two
              places to change one thing, and an eye going back and forth to
              see which one is winning. */}
          <div className="lg:hidden -mx-4 px-4 sm:mx-0 sm:px-0 flex items-center gap-6 overflow-x-auto scrollbar-hide">
            <Tab active={!category && !quick} onClick={() => setParams([['category', null], ['size_type', null], ['q', null]])}>All</Tab>
            {PRODUCT_TYPES.filter((c) => category === c || facetRows.length === 0 || (allCategoryCounts.get(c) ?? 0) > 0).map((c) => (
              <React.Fragment key={c}>
                <Tab active={category === c} onClick={() => selectCategory(category === c ? null : c)}>{c}</Tab>
              </React.Fragment>
            ))}
            <Tab active={quick === 'verified'} onClick={() => toggleParam('q', 'verified')}>Instant Ship</Tab>
            {favorites.size > 0 && (
              <Tab active={quick === 'saved'} onClick={() => toggleParam('q', 'saved')}>Favorites</Tab>
            )}
          </div>

          {/* Search sits on the left edge, under the grid's own left edge and
              in line with the filter column's heading; sort stays on the
              right. On a phone the two share one row under the tabs. */}
          <div className="flex items-center gap-5 sm:gap-6 lg:w-full lg:justify-between lg:gap-6">
            <form onSubmit={onSearchSubmit} className="relative min-w-0 flex-1 lg:w-72 lg:flex-none lg:mr-auto">
              <Search className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-4 w-4" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search brands, items, sizes"
                aria-label="Search listings"
                className="w-full min-h-[44px] border-b border-black/20 bg-transparent pl-7 pr-2 text-sm placeholder:text-black/40 focus:border-black focus:outline-none"
              />
            </form>
            {/* Computer only: the two cuts people arrive wanting, one click
                each, where the eye already is after the search. On a phone
                they are tabs over the grid and rows in the sheet. */}
            <span className="hidden lg:flex items-center gap-2">
              <QuickChip active={quick === 'verified'} onClick={() => toggleParam('q', 'verified')}>
                <Zap className="h-3.5 w-3.5" />
                Instant Ship
              </QuickChip>
              {favorites.size > 0 && (
                <QuickChip active={quick === 'saved'} onClick={() => toggleParam('q', 'saved')}>
                  <Heart className={cn('h-3.5 w-3.5', quick === 'saved' && 'fill-current')} />
                  Favorites
                </QuickChip>
              )}
            </span>
            {/* Sort moves into the sheet on a phone, where the row has no room
                for it next to the search. */}
            <span className="hidden sm:flex">
              <SortChip value={sortBy} onChange={(v) => setParam('sort', v === 'relevance' ? null : v)} />
            </span>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1600px] w-full px-4 sm:px-6 lg:px-8 pb-16 pt-6 sm:pt-8 flex gap-10">

        {/* The filter column is always there, and can be dragged narrower or
            wider by its right edge. The width is remembered on this device. */}
        <aside aria-label="Filters" className="relative hidden lg:block shrink-0" style={{ width: rail.width }}>
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-3 scrollbar-hide">
              <div className="flex items-center justify-between gap-2 pb-2">
                <h2 className="text-sm font-black uppercase tracking-[0.2em]">Filters</h2>
                {activeFilterCount > 0 && (
                  <button type="button" onClick={clearAll} className="text-xs font-bold underline underline-offset-4">Clear all</button>
                )}
              </div>
              {filterPanel}
            </div>
            <div
              role="separator" aria-orientation="vertical" aria-label="Resize filters"
              aria-valuemin={RAIL_MIN} aria-valuemax={RAIL_MAX} aria-valuenow={rail.width} tabIndex={0}
              onPointerDown={rail.startDrag}
              onDoubleClick={() => rail.setWidth(RAIL_DEFAULT)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') rail.setWidth(rail.width - 16);
                if (e.key === 'ArrowRight') rail.setWidth(rail.width + 16);
              }}
              title="Drag to resize. Double-click to reset."
              className="group absolute -right-5 top-0 bottom-0 flex w-3 cursor-col-resize justify-center focus:outline-none"
            >
              <span className="h-full w-px bg-black/10 transition-colors group-hover:w-0.5 group-hover:bg-black group-focus-visible:bg-black" />
            </div>
        </aside>

        <div className="min-w-0 flex-1 flex flex-col gap-4">
          {chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {chips.map((c) => (
                <button key={c.label} type="button" onClick={c.remove} aria-label={`Remove ${c.label}`}
                  className="flex min-h-[36px] items-center gap-1.5 border border-black/15 px-3 text-xs hover:border-black">
                  {c.label}<X className="h-3.5 w-3.5" />
                </button>
              ))}
              {chips.length > 1 && (
                <button type="button" onClick={clearAll} className="min-h-[36px] px-1 text-xs font-bold underline underline-offset-4">Clear all</button>
              )}
            </div>
          )}
          {shelvesActive ? (
            shelfState === 'loading' && shelves.length === 0 ? (
              <div className="flex flex-col gap-14">
                {Array.from({ length: 3 }).map((_, s) => (
                  <div key={s} className="flex flex-col gap-4">
                    <div className="h-3.5 w-28 animate-pulse bg-zinc-100" />
                    <div className="flex gap-4 overflow-hidden">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div
                          key={i}
                          className="aspect-[3/4] shrink-0 basis-[62%] animate-pulse border border-black/5 bg-zinc-50 min-[420px]:basis-[44%] sm:basis-[36%] md:basis-[29%] lg:basis-[23%] xl:basis-[19%]"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : shelves.length === 0 ? (
              <EmptyState
                detail="Every piece here is one we sourced, checked, and dispatched ourselves, so the shelf fills one item at a time. Sell us something and it could be the next one."
                action={
                  <Link to="/sell" className="press bg-black px-8 py-3 text-[10px] font-black uppercase tracking-[0.3em] text-white">
                    Sell us something
                  </Link>
                }
              >
                We&apos;re buying stock right now
              </EmptyState>
            ) : (
              /* One arrival for the whole set of shelves, like the grid: the
                 rows are one thing landing, not six things queueing up. */
              <motion.div
                initial={fadeRise.initial}
                animate={fadeRise.animate}
                transition={fadeRise.transition}
                className="flex flex-col gap-14"
              >
                {shelves.map((s, i) => (
                  <Shelf
                    key={s.category}
                    title={s.category}
                    items={s.items}
                    seeAllTo={`/browse?category=${encodeURIComponent(s.category)}`}
                    /* Only the first shelf's leading cards are worth
                       preloading: they are the ones above the fold. */
                    priority={i === 0}
                  />
                ))}
                {/* The way out of the shelves, for someone who does not want
                    to be shown eight of anything. It is the same grid the
                    filters lead to, so nothing new has to be learned. */}
                <div className="flex justify-center pt-2">
                  <Link
                    to="/browse?view=all"
                    className="press border border-black px-10 py-4 text-[11px] font-black uppercase tracking-[0.3em] transition-colors hover:bg-black hover:text-white"
                  >
                    Browse everything
                  </Link>
                </div>
              </motion.div>
            )
          ) : state === 'error' && listings.length === 0 ? (
            /* A failed fetch must never look like an empty catalogue. */
            <div className="border border-black/10 p-8 flex flex-col items-start gap-4">
              <p className="text-sm font-bold">
                We could not load listings just now.
              </p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="press bg-black px-8 py-3 text-[10px] font-black uppercase tracking-[0.3em] text-white hover:bg-zinc-800"
              >
                Try again
              </button>
            </div>
          ) : state === 'loading' ? (
            <FeedGrid>
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="aspect-[3/4] bg-zinc-50 animate-pulse border border-black/5" />
              ))}
            </FeedGrid>
          ) : listings.length === 0 && !(quick === 'saved' && goneShown.length > 0) ? (
            <EmptyState
              detail={
                quick === 'saved'
                  ? 'Tap the heart on anything you like and it stays here, so you can come back to it.'
                  : activeFilterCount > 0 || searchQuery
                  ? undefined
                  : 'Every piece here is one we sourced, checked, and dispatched ourselves, so the shelf fills one item at a time. Sell us something and it could be the next one.'
              }
              action={
                quick === 'saved' ? (
                  <Link to="/" className="press bg-black px-8 py-3 text-[10px] font-black uppercase tracking-[0.3em] text-white">
                    Shop now
                  </Link>
                ) : (
                  <Link to="/sell" className="press bg-black px-8 py-3 text-[10px] font-black uppercase tracking-[0.3em] text-white">
                    Sell us something
                  </Link>
                )
              }
            >
              {quick === 'saved'
                ? 'No favorites yet'
                : quick === 'verified' && activeFilterCount === 1 && !searchQuery
                  ? 'Nothing in our hub right now'
                : activeFilterCount > 0 || searchQuery
                  ? 'Nothing matches that'
                  // No filters and no results means the shelf is genuinely
                  // empty, which is a different thing from a search that missed
                  // and deserves a different answer.
                  : "We're buying stock right now"}
            </EmptyState>
          ) : (
            <>
              {/* The grid arrives, once, as one thing: BrandKit's fade-rise on
                  the container and not on the cards. Staggering two dozen
                  photographs in turn would be the interface performing, which
                  is the one thing BrandKit says motion must not do, and it
                  would animate the largest image on the page while the browser
                  is still decoding it. Appended pages are not an arrival and
                  get nothing: the container is already mounted. */}
              {listings.length > 0 && <motion.div initial={fadeRise.initial} animate={fadeRise.animate} transition={fadeRise.transition}><FeedGrid>
                {listings.map((listing, i) => (
                  <React.Fragment key={listing.id}>
                    <ListingCard listing={listing} priority={i < 4} />
                    {/* One contextual sell prompt, deep enough in the feed
                        that it reaches someone who is browsing rather than
                        someone who just landed. Pinned to card 16 it never
                        appeared at all on a shelf smaller than that, which is
                        most days: two thirds of the way down whatever is
                        there, and never in the first row. */}
                    {i === sellTileAfter && <SellTile />}
                  </React.Fragment>
                ))}
              </FeedGrid></motion.div>}
              {quick === 'saved' && listings.length === 0 && (
                <p className="text-sm">None of your favorites are on sale right now.</p>
              )}

              <div ref={sentinelRef} className="h-10" />
              {/* At the end of the feed, nothing. A closing line under the last
                  row ("new pieces go up as we buy them") read as an apology,
                  and the band below the grid already ends the page. */}
              {state === 'paging' ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin ink-low" />
                </div>
              ) : hasMore ? (
                // Explicit fallback for the auto-loader. IntersectionObserver is
                // silently unavailable in some embedded webviews, and a feed that
                // simply stops at item 24 with no way forward is worse than one
                // extra tap.
                <div className="flex justify-center py-6">
                  <button
                    type="button"
                    onClick={() => setPage((p) => p + 1)}
                    className="press border border-black px-10 py-4 text-[11px] font-black uppercase tracking-[0.3em] transition-colors hover:bg-black hover:text-white"
                  >
                    Browse all listings
                  </button>
                </div>
              ) : null}

              {quick === 'saved' && goneShown.length > 0 && <GoneFavorites items={goneShown} />}
            </>
          )}
        </div>
      </div>

      {/* On a phone the filters live in a sheet, reached from a pill that
          follows the scroll, the way most shopping apps do it. */}
      {!showFilters && (
        /* The centring lives on the wrapper and the press on the button:
           `.press` sets `transform` outright, so a button that was also
           holding -translate-x-1/2 would jump half its width left when
           pressed. */
        <div
          className="lg:hidden fixed bottom-5 left-1/2 z-40 -translate-x-1/2"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <button
            type="button"
            onClick={() => setShowFilters(true)}
            className="press flex min-h-[48px] items-center gap-2 whitespace-nowrap bg-black px-6 text-[11px] font-black uppercase tracking-[0.2em] text-white shadow-lg"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filter · Sort{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>
      )}

      {/* Mobile filter sheet. It used to appear and vanish between two frames,
          with nothing to say which direction it had come from. BrandKit gives
          drawers the signature easing and an entrance: the scrim fades, the
          sheet comes up off the bottom edge it is attached to, and both leave
          the same way. Exits need AnimatePresence, so the sheet is wrapped
          rather than conditionally rendered. */}
      <AnimatePresence>
        {showFilters && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end sm:items-center sm:justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DUR.step, ease: EASE }}
            className="absolute inset-0 bg-black/40"
            onClick={() => setShowFilters(false)}
          />
          {/* Up from the bottom on a phone, where it is a sheet hinged on the
              screen edge; a centred dialog from sm up, where it is a modal and
              gets BrandKit's scale-settle instead. One component cannot hold
              two entrances, so the y is small enough to read as either. */}
          <motion.div
            initial={{ opacity: 0, y: 32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 32 }}
            transition={{ duration: DUR.step, ease: EASE }}
            className="relative h-[92dvh] sm:h-auto sm:max-h-[85vh] w-full sm:max-w-lg overflow-y-auto overscroll-contain bg-white border-t sm:border border-black/10 px-5 pt-4 sm:p-8 flex flex-col gap-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-[0.2em]">Filters</h2>
              <button onClick={() => setShowFilters(false)} aria-label="Close filters" className="p-2">
                <X className="h-5 w-5" />
              </button>
            </div>


            <SheetGroup title="Sort by">
              {SORT_OPTIONS.map((o) => (
                <SheetChip key={o.value} active={sortBy === o.value}
                  onClick={() => setParam('sort', o.value === 'relevance' ? null : o.value)}>
                  {o.label}
                </SheetChip>
              ))}
            </SheetGroup>

            {filterPanel}

            {/* press-wide, not press: these two fill the sheet's width, where
                the 1.05 figure reads as the sheet flexing. */}
            <div className="mt-auto flex gap-3 sticky bottom-0 bg-white py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                onClick={clearAll}
                className="press-wide flex-1 border border-black py-4 text-[11px] font-black uppercase tracking-widest"
              >
                Clear all
              </button>
              <button
                onClick={() => setShowFilters(false)}
                className="press-wide flex-1 bg-black py-4 text-[11px] font-black uppercase tracking-widest text-white"
              >
                Show results
              </button>
            </div>
          </motion.div>
        </div>
        )}
      </AnimatePresence>

      {/* One band, to the seller. By the foot of the feed the buyer has
          been served; the one reader left to reach is someone with something
          to sell. A second band ("Reduce waste, buy pre-loved", to Browse)
          said the same thing again and linked to the page it sat on. The
          photograph is a real resale crowd, not a single shoe. */}
      <CampaignBand
        image="/images/resale-web.jpg"
        heading="Good clothes deserve"
        script="another life."
        emphasis="script"
        cta={{ label: 'Get an offer', to: '/sell' }}
      />

    </div>
  );
}

// Column count follows the width the grid actually has, not a ladder of
// viewport breakpoints. Breakpoints could not see the filter rail, so a 1440
// laptop got five narrow cards; they also ignore browser zoom, which changes
// CSS pixels and so should change the count. The 240px floor puts four across
// the 1089px grid a 1440 screen leaves, and scales from there. Two stays
// hard-coded below sm: one card per row on a phone is a catalogue you scroll
// forever.
/** How many pieces sit on one shelf before you have to open the category. */
const SHELF_SIZE = 8;

interface ShelfData { category: string; items: Listing[] }

/**
 * The default feed, as shelves: one row per category, eight pieces on it,
 * swiped sideways, and the rows stack down the page.
 *
 * A single grid of everything asks the reader to do the sorting. Eight of one
 * kind, labelled, then eight of the next, lets someone who came for shoes
 * find shoes without touching a filter, and someone who came for nothing in
 * particular see the width of the shelf in one screen instead of the first
 * twenty-four pieces of whatever ranked highest.
 *
 * One request per category rather than one big one sliced up here: a
 * category with four items should show its four, not lose them because the
 * first hundred rows happened to be tops. They go out together, so it is one
 * round trip's worth of waiting.
 */
function useCategoryShelves(active: boolean, categories: string[]) {
  const [shelves, setShelves] = React.useState<ShelfData[]>([]);
  const [state, setState] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  // Depend on the names, not the array: the list is rebuilt every render.
  const key = categories.join('|');

  React.useEffect(() => {
    if (!active || categories.length === 0) return;
    let cancelled = false;
    const t = mlog.time('fetchShelves');
    setShelves((prev) => { if (prev.length === 0) setState('loading'); return prev; });

    (async () => {
      try {
        const rows = await Promise.all(
          categories.map(async (c) => {
            const { data, error } = await supabasePublic
              .from('public_listings')
              .select(GRID_COLUMNS)
              .eq('status', 'approved')
              .eq('category', c)
              .or('is_sold.is.null,is_sold.eq.false')
              // Same order as the grid, so a piece near the front of the
              // shelf is near the front of the category when you open it.
              .order('relevance_score', { ascending: false, nullsFirst: false })
              .order('id', { ascending: false })
              .limit(SHELF_SIZE);
            if (error) throw error;
            return { category: c, items: ((data ?? []) as unknown) as Listing[] };
          }),
        );
        if (cancelled) return;
        t.end({ shelves: rows.length });
        let filled = rows.filter((r) => r.items.length > 0);
        // Same dev-only fallback the grid has, so an empty catalogue or a
        // sandbox with no network still has a feed worth looking at. Compiled
        // out of a production build entirely.
        if (import.meta.env.DEV && filled.length === 0) {
          const { devListings } = await import('../lib/devListings');
          if (cancelled) return;
          filled = categories
            .map((c) => ({ category: c, items: devListings.filter((l) => l.category === c).slice(0, SHELF_SIZE) as Listing[] }))
            .filter((r) => r.items.length > 0);
        }
        setShelves(filled);
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        mlog.warn('fetchShelves failed', err);
        if (import.meta.env.DEV) {
          const { devListings } = await import('../lib/devListings');
          if (cancelled) return;
          setShelves(categories
            .map((c) => ({ category: c, items: devListings.filter((l) => l.category === c).slice(0, SHELF_SIZE) as Listing[] }))
            .filter((r) => r.items.length > 0));
          setState('ready');
          return;
        }
        setState('error');
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);

  return { shelves, state };
}

/**
 * One shelf: a heading, a row that scrolls sideways, and a way into the rest
 * of the category.
 *
 * The rail is a real scroller, not a carousel that moves on a timer. It snaps
 * so a swipe lands on a card rather than between two, and the arrows are the
 * computer's version of the swipe, shown only where there is a pointer to use
 * them with. They disable at each end instead of wrapping around: a shelf of
 * eight that loops has no end, and no way to tell you that you have seen it.
 */
const Shelf: React.FC<{
  title: string; items: Listing[]; seeAllTo: string; priority: boolean;
}> = ({ title, items, seeAllTo, priority }) => {
  const rail = React.useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = React.useState(true);
  const [atEnd, setAtEnd] = React.useState(false);

  const measure = React.useCallback(() => {
    const el = rail.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 8);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 8);
  }, []);

  React.useEffect(() => {
    measure();
    const el = rail.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, items.length]);

  const nudge = (dir: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    // Just under a full width, so the card at the edge stays on screen and
    // you keep your place rather than being teleported a screen along.
    el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.85), behavior: 'smooth' });
  };

  return (
    <section className="flex flex-col gap-4" aria-label={title}>
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-sm font-black uppercase tracking-[0.2em]">{title}</h2>
        <div className="flex items-center gap-1">
          <Link
            to={seeAllTo}
            className="min-h-[36px] flex items-center text-xs font-bold underline underline-offset-4 hover:no-underline"
          >
            See all
          </Link>
          {/* Pointer only. On a phone the swipe is the control, and two
              buttons beside it are two things to miss. */}
          <div className="hidden lg:flex items-center gap-1 pl-2">
            <ShelfArrow dir={-1} disabled={atStart} onClick={() => nudge(-1)} label={`Scroll ${title} back`} />
            <ShelfArrow dir={1} disabled={atEnd} onClick={() => nudge(1)} label={`Scroll ${title} forward`} />
          </div>
        </div>
      </div>

      <div
        ref={rail}
        onScroll={measure}
        className="scrollbar-hide -mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain scroll-smooth px-1 pb-1"
      >
        {items.map((listing, i) => (
          <div
            key={listing.id}
            className="shrink-0 snap-start basis-[62%] min-[420px]:basis-[44%] sm:basis-[36%] md:basis-[29%] lg:basis-[23%] xl:basis-[19%]"
          >
            <ListingCard listing={listing} priority={priority && i < 2} />
          </div>
        ))}
      </div>
    </section>
  );
};

function ShelfArrow({ dir, disabled, onClick, label }: {
  dir: 1 | -1; disabled: boolean; onClick: () => void; label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        'flex h-9 w-9 items-center justify-center border border-black/15 transition-colors',
        disabled ? 'cursor-not-allowed opacity-25' : 'hover:border-black hover:bg-black hover:text-white',
      )}
    >
      <ChevronDown className={cn('h-4 w-4', dir === 1 ? '-rotate-90' : 'rotate-90')} />
    </button>
  );
}

function FeedGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 sm:[grid-template-columns:repeat(auto-fill,minmax(240px,1fr))] gap-x-4 gap-y-10">
      {children}
    </div>
  );
}

const HERO_IMAGE = 'url(/images/banner-3-new.jpg)';

// The home banner. One line of display type that lands the joke the photo
// sets up (the headstone reads "DM FOR PRICE"), then two short sentences: what
// we are, and the answer to the joke (the price is on the page, and the piece
// has been checked). Then the two things a visitor can do.
//
// Mirrored by hand in index.html (#static-hero) for the first paint. The two
// must stay identical, or the page visibly changes as the app loads.
function HeroBanner() {
  // Hand off from the static hero in index.html. A layout effect runs after
  // this component is in the DOM but before the browser paints, so the swap
  // happens between two frames: never two heroes, never a gap where one was.
  React.useLayoutEffect(() => {
    document.getElementById('static-hero')?.remove();
  }, []);

  const toShop = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className="relative isolate overflow-hidden bg-black text-white">
      {/* Phone: the photo takes the right side whole, so the figure stays intact
          and the copy sits on flat black instead of fighting the image. */}
      <div aria-hidden className="absolute inset-y-0 right-0 w-[68%] sm:hidden">
        <div
          className="absolute inset-0 bg-cover bg-no-repeat"
          /* The shorter hero crops the frame harder, and centred it cut the
             face off the top. Held at 28% down, which keeps the head and the
             sunglasses in the panel. */
          style={{ backgroundImage: HERO_IMAGE, backgroundPosition: '14% 10%' }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black via-black/55 to-black/10" />
      </div>

      {/* Wide: the photo holds the right side, where the whole frame fits
          (figure and headstone both), and fades into flat black under the copy. */}
      <div aria-hidden className="hidden sm:block absolute inset-y-0 right-0 w-[64%]">
        <div className="absolute inset-0 bg-cover bg-no-repeat bg-center" style={{ backgroundImage: HERO_IMAGE }} />
        <div className="absolute inset-0 bg-gradient-to-r from-black via-black/45 via-35% to-transparent to-75%" />
      </div>

      {/* Half the vertical padding this had. The hero was tall enough to push
          the category tabs under the fold on a phone, which hid the shop
          behind a scroll on the page whose job is the shop. The copy block
          keeps its own order, just tighter. */}
      <div className="relative mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 py-7 sm:py-10 lg:py-12 flex flex-col items-start gap-4 sm:gap-5">
        {/* Two lines, broken where the joke breaks: the phrase, then the thing
            it buries. */}
        <h1 className="text-[2.35rem] leading-[0.9] sm:text-6xl lg:text-7xl font-black uppercase tracking-tighter">
          <span className="block">Rest in peace,</span>
          <span className="block">DM for price.</span>
        </h1>
        <p className="max-w-[34ch] text-sm sm:text-base font-medium leading-relaxed">
          Pre-owned fashion, sold and shipped by us. Every price upfront, every piece checked.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href="#shop"
            onClick={toShop}
            className="press bg-white px-8 py-4 text-[11px] font-black uppercase tracking-[0.2em] text-black transition-colors hover:bg-zinc-200"
          >
            Shop now
          </a>
          <Link
            to="/sell"
            className="press border border-white px-8 py-4 text-[11px] font-black uppercase tracking-[0.2em] text-white transition-colors hover:bg-white hover:text-black"
          >
            Get an offer
          </Link>
        </div>
      </div>
    </section>
  );
}

function SellTile() {
  return (
    <Link to="/sell" className="group flex flex-col gap-3">
      <div className="relative isolate aspect-[3/4] overflow-hidden bg-black text-white">
        <img
          src="/images/denim-2-web.jpg"
          alt=""
          aria-hidden
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <span className="absolute inset-x-5 bottom-5 text-xl sm:text-2xl font-black uppercase tracking-tighter leading-[0.95]">
          Got something<br />to sell?
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-bold">Sell it to us</span>
        <span className="text-sm">We'll make you an offer.</span>
        <span className="mt-1 text-sm font-bold underline underline-offset-4 group-hover:decoration-2">Get an offer</span>
      </div>
    </Link>
  );
}

// Sort, wearing the same chip as the filters beside it. index.css keeps a 16px
// floor on form controls so iOS Safari never auto-zooms on tap, so the native
// select is kept (native picker, no zoom) but rendered invisible over a label we
// size ourselves.
function SortChip({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative shrink-0 flex min-h-[44px] items-center gap-1.5 text-sm hover:underline underline-offset-4">
      <span>Sort:</span>
      <span className="font-bold">{SORT_OPTIONS.find((o) => o.value === value)?.label ?? 'Newest'}</span>
      <ChevronDown className="h-4 w-4" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Sort listings"
        className="absolute inset-0 h-full min-h-[44px] w-full cursor-pointer opacity-0"
      >
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

// One word in the shop's row of views. The one you are on is underlined,
// the rest are plain; no boxes, so the row reads as navigation, not a form.
function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'shrink-0 min-h-[44px] whitespace-nowrap text-sm font-bold underline-offset-[10px] decoration-2',
        active ? 'underline' : 'hover:underline hover:decoration-black/30',
      )}
    >
      {children}
    </button>
  );
}

// One folding section of the filter column. A count of what is chosen in it
// shows beside the title, so a folded section still says it is filtering.
//
// Every section starts closed, with no way to open by default. Half of them
// used to open themselves, and two could not be closed at all, which meant
// the column opened as a wall of options several screens tall: you had to
// scroll the filters to find the filter you wanted. Closed, the whole set is
// six lines, you can see all six at once, and you open the one you came for.
function PanelSection({ title, count, children }: {
  title: string; count: number; children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="border-b border-black/10 py-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex min-h-[36px] w-full items-center justify-between gap-2 text-left">
        <span className="text-sm font-bold">{title}{count > 0 ? ` (${count})` : ''}</span>
        <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          // Reveals itself rather than appearing. BrandKit's own word for what
          // motion is for: it "confirms and reveals". The height carries the
          // rows above out of the way instead of teleporting them, and the
          // step band rather than the entrance band, because opening a filter
          // section is part of something the reader is already doing.
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: DUR.step, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-1 pt-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const CheckRow: React.FC<{
  label: string; count?: number; checked: boolean; onChange: () => void; radio?: boolean;
}> = ({ label, count, checked, onChange, radio = false }) => {
  // `count` is still how a row knows it has nothing behind it, which dims it.
  // It is not shown: a shop this size is counting in single figures, and a
  // number next to every line reads as an inventory report rather than a way
  // to narrow a feed.
  return (
    <label className={cn('flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm', count === 0 && !checked && 'opacity-40')}>
      <input type="checkbox" checked={checked} onChange={onChange}
        className={cn('h-4 w-4 shrink-0 accent-black', radio && 'rounded-full')} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </label>
  );
};

// Brands with a search box over them: the shelf carries dozens, so the list
// shows the biggest few and the search finds the rest.
function BrandFilter({ counts, selected, onToggle }: {
  counts: Map<string, number>; selected: string[]; onToggle: (b: string) => void;
}) {
  const [q, setQ] = React.useState('');
  const [all, setAll] = React.useState(false);
  const names = [...new Set([...counts.keys(), ...selected])]
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b));
  const needle = q.trim().toLowerCase();
  const matched = needle ? names.filter((n) => n.toLowerCase().includes(needle)) : names;
  // Chosen brands always stay in view, at the top.
  const ordered = [...matched.filter((n) => selected.includes(n)), ...matched.filter((n) => !selected.includes(n))];
  const shown = all || needle ? ordered : ordered.slice(0, Math.max(8, selected.length));
  return (
    <>
      <div className="relative mb-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brands" aria-label="Search brands"
          className="w-full min-h-[40px] border border-black/15 bg-white pl-8 pr-2 text-sm placeholder:text-black/40 focus:border-black focus:outline-none" />
      </div>
      <div className={cn('flex flex-col gap-1', (all || needle) && 'max-h-72 overflow-y-auto')}>
        {shown.map((b) => (
          <CheckRow key={b} label={b} count={counts.get(b) ?? 0} checked={selected.includes(b)} onChange={() => onToggle(b)} />
        ))}
        {needle && shown.length === 0 && <p className="py-2 text-xs ink-mid">No brand called that here.</p>}
      </div>
      {!needle && ordered.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="self-start py-1 text-xs font-bold underline underline-offset-4">
          See all {ordered.length}
        </button>
      )}
    </>
  );
}

// Typed bounds or a quick range. Typed values apply on Go or Enter, not per
// keystroke, so the grid does not reload on every digit.
function PriceFilter({ min, max, onApply }: {
  min: number | null; max: number | null; onApply: (min: number | null, max: number | null) => void;
}) {
  const [lo, setLo] = React.useState(min?.toString() ?? '');
  const [hi, setHi] = React.useState(max?.toString() ?? '');
  React.useEffect(() => { setLo(min?.toString() ?? ''); setHi(max?.toString() ?? ''); }, [min, max]);
  // The ranges most of the shelf falls in show first; the rest are a tap
  // away, and stay shown when one of them is the one chosen.
  const hiddenChosen = PRICE_RANGES.slice(PRICE_SHOWN).some((r) => min === r.min && max === r.max);
  const [more, setMore] = React.useState(hiddenChosen);
  const showAll = more || hiddenChosen;
  const parse = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : null);
  const apply = (e?: React.FormEvent) => { e?.preventDefault(); onApply(parse(lo), parse(hi)); };
  return (
    <>
      <form onSubmit={apply} className="flex items-center gap-2">
        <input inputMode="numeric" value={lo} onChange={(e) => setLo(e.target.value.replace(/[^0-9]/g, ''))} placeholder="₹ Min" aria-label="Minimum price"
          className="min-h-[40px] w-full min-w-0 border border-black/15 px-2 text-sm focus:border-black focus:outline-none" />
        <span className="text-xs">to</span>
        <input inputMode="numeric" value={hi} onChange={(e) => setHi(e.target.value.replace(/[^0-9]/g, ''))} placeholder="₹ Max" aria-label="Maximum price"
          className="min-h-[40px] w-full min-w-0 border border-black/15 px-2 text-sm focus:border-black focus:outline-none" />
        <button type="submit" className="min-h-[40px] shrink-0 bg-black px-3 text-xs font-bold text-white">Go</button>
      </form>
      <div className="flex flex-col gap-1 pt-1">
        {PRICE_RANGES.slice(0, showAll ? PRICE_RANGES.length : PRICE_SHOWN).map((r) => (
          <CheckRow key={r.label} label={r.label} radio
            checked={min === r.min && max === r.max}
            onChange={() => (min === r.min && max === r.max ? onApply(null, null) : onApply(r.min, r.max))} />
        ))}
        {!hiddenChosen && (
          <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={showAll}
            className="flex min-h-[36px] items-center gap-1.5 self-start text-xs font-bold underline underline-offset-4">
            {showAll ? 'Fewer prices' : 'More prices'}
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showAll && 'rotate-180')} />
          </button>
        )}
      </div>
    </>
  );
}

function SheetGroup({ title, summary, collapsible = false, defaultOpen = true, className, children }: {
  title: string;
  summary?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(collapsible ? defaultOpen : true);
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex items-center justify-between gap-2"
        >
          <span className="text-sm font-bold">{title}</span>
          <span className="flex items-center gap-2">
            {!open && summary && (
              <span className="text-sm">{summary}</span>
            )}
            <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
          </span>
        </button>
      ) : (
        <h3 className="text-sm font-bold">{title}</h3>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: DUR.step, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap gap-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const SheetChip: React.FC<ToggleProps> = ({ active, onClick, children }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'border px-4 py-2.5 min-h-[44px] text-sm transition-colors',
        active ? 'bg-black text-white border-black font-bold' : 'bg-white text-black border-black/15 hover:border-black',
      )}
    >
      {children}
    </button>
  );
};

// A one-click cut, beside the search: on when the feed is showing only that.
// Not a filter you build up, which is what the column is for.
function QuickChip({ active, onClick, children }: {
  active: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap border px-3 text-xs font-bold transition-colors',
        active
          ? 'border-black bg-black text-white'
          : 'border-black/20 text-black hover:border-black',
      )}
    >
      {children}
    </button>
  );
}
