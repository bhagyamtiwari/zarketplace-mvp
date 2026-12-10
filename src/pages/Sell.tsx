// Sell page. Three steps: Photos -> Description -> Condition.
//
// The form asks for what we need in order to price the item, and nothing else.
// That line moved when we started taking physical possession: anything we can
// see for ourselves when the parcel is opened is not worth a field here. Tags,
// packaging, alterations and how often something was worn were all questions a
// vendor answered about an object we were about to hold in our hands, so they
// are gone. What survives is what a photograph cannot settle and an operator
// needs before quoting: what it is, whose it is for, what size, what condition,
// and what is wrong with it.
//
// No payout data is collected here. UPI, Instagram and the pickup address are
// asked for once, at the seller's first sale, in PayoutDetailsForm - see the
// gate in SellerPortal. A brand new seller can publish with nothing but their
// photos and the item itself.
//
// Per-listing requirements:
//   * Every listing is exactly one physical item - no multi-size/bulk/
//     wholesale listings. Enforced with a banned-phrase check, not just a
//     notice, since that's the highest-priority rule for a P2P marketplace.

import React from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { motion, AnimatePresence } from 'motion/react';
import { DUR, EASE, fadeRise, stepForward } from '../lib/motion';
import { Loader2, Check, X, Plus, ChevronLeft, ChevronRight, ChevronDown, ShieldCheck } from 'lucide-react';
import { ui } from '../lib/ui';
import { useAuth } from '../lib/auth';
import { RequireAuth } from '../components/RequireAuth';
import { getShippingCategories, type ShippingCategory } from '../lib/pricing';
import { trackEvent } from '../lib/analytics';
import { CONDITIONS } from '../lib/condition';
import { log } from '../lib/log';
import { scrollToTop } from '../lib/scrollToTop';
import { RichTextArea } from '../components/RichTextArea';
import { normalizePhoto } from '../lib/images';
import { uploadListingPhoto } from '../lib/listingPhotos';
import { usePhotoDrop } from '../lib/photoDrop';
import { removeBackground } from '../lib/backgroundRemoval';
import { usePageMeta, META } from '../lib/pageMeta';
import { resolvePincode } from '../lib/pincode';
import { cn, formatCurrency } from '../lib/utils';
import { CATEGORY_SIZES } from '../lib/sizes';

import { findOverlaps, blockingOverlap } from '../lib/descriptionOverlap';
import { ConditionBars } from '../components/ConditionBars';

import { ErrorText } from '../components/ErrorText';const slog = log('sell');

// Standard, pragmatic email regex. Same one the auth modal uses.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;


// Three lines instead of six ticks. One-item is its own rule, and accuracy
// carries the photos and the answers given about condition, flaws and
// authenticity (asked as its own Yes or No beside flaws, so this line cannot
// claim the item is genuine for a vendor who answered No). The binding version
// is the agreement at offer acceptance.
const PUBLISH_CONFIRMATIONS: Array<{ key: string; label: string }> = [
  { key: 'oneItem', label: 'This is one item, and it is mine to sell.' },
  { key: 'accurate', label: 'The photos are of this item, and I have answered honestly about its condition, flaws and authenticity.' },
  // The one the patient lane actually runs on. A listing is a promise that the
  // item is sitting somewhere, in the state described, ready to go: the two
  // ways that breaks are selling it elsewhere and wearing it in the meantime,
  // and both look identical to us until a courier arrives at an empty door.
  {
    key: 'heldReady',
    // "in the condition I described" came out: the accuracy line above
    // already carries that, and this one is the longest thing on the step.
    label: 'If I accept an offer, I will keep this item packed and unworn, and will not sell it anywhere else, until it is bought or I withdraw it.',
  },
];

// What happens next, in the order it happens. Numbered because it is a
// sequence: the most common patient-lane mistake is doing step four at step
// two, posting the item the day the offer is accepted.
//
// Written to keep the model straight (MODEL.md section 2, COPY_RULES.md). We
// make the offer and it is a fixed amount; the vendor's number is a payout,
// never a share of anything. We are the ones who sell the item, so it is "if
// we have not sold it", never "if your listing does not sell". And the vendor
// withdraws their item, not "their listing": they do not run a listing on
// zarketplace, they have agreed to sell us one item.
//
// Every number here matches the database and the policy pages: 7 days to
// accept (acquisition_config.offer_valid_days), 30 days on the site
// (listing_window_days), 5 days to hand it over (fulfillment_config
// .ship_by_days). The 48 hours is the courier's usual collection time, which
// sits inside those 5 days rather than replacing them.
const WHAT_HAPPENS_NEXT: Array<{ title: string; points: string[] }> = [
  // Making the offer and deciding on it used to be two steps. They are one
  // here because they are one wait: nothing is asked of the vendor between
  // them, and a four-step list is read where a five-step list is skimmed.
  {
    title: 'We make you an offer',
    points: [
      'A fixed amount in rupees. This is your payout, and it does not change.',
      'You have 7 days to accept it. Saying no costs you nothing.',
    ],
  },
  {
    title: 'The item stays with you until someone buys it',
    points: [
      'Keep it packed, unworn and as you described it.',
      'Do not sell it anywhere else.',
    ],
  },
  {
    title: 'When it is bought, we send you a free prepaid label',
    points: [
      'By email or WhatsApp. A courier collects it from your door, usually within 48 to 72 hours.',
      'Hand it over within 5 days, and send the exact item in your photos.',
    ],
  },
  {
    title: 'You are paid when it reaches our hub',
    points: [
      'We check it against your photos, then pay you the agreed amount.',
    ],
  },
];

const WHAT_HAPPENS_NOTES: Array<{ title: string; body: string }> = [
  {
    title: 'Changed your mind?',
    body: 'Withdraw your item from Your items any time until someone buys it.',
  },
  {
    title: 'If we have not sold it',
    body: 'After 30 days unsold, the offer expires and the item stays yours. Nothing is owed either way.',
  },
  {
    title: 'No GSTIN needed',
    body: 'You do not need a GSTIN to sell to us. We may ask to keep your PAN card on file.',
  },
];

// Recommended photo order - purely a labeling/placeholder aid over the same
// image array (index 0 is still the cover). Not a hard per-slot requirement.
// These are the instruction: they say what to shoot, so no paragraph above the
// grid has to.
// MODEL.md §9: completeness, not beauty. The first three settle what the item
// actually is, and we reject for a missing angle but never for bad lighting.
// A phone photo in a bedroom is what a buyer wants to see on used clothing;
// consistency comes from processing at upload, not from the vendor's camera.
const PHOTO_SLOTS: Array<{ label: string; required: boolean; hint?: string }> = [
  { label: 'Front of item', required: true },
  { label: 'Back of item', required: true },
  // The one label that says both what size it is and, usually, who made it.
  { label: 'Size tag', required: true, hint: 'At the neck, or inside the waistband or leg' },
  { label: 'Brand label', required: false, hint: 'If it is separate from the size tag' },
  { label: 'Close-up detail', required: false },
  { label: 'Any flaws', required: false },
];
const REQUIRED_PHOTOS = PHOTO_SLOTS.filter((p) => p.required).length;

// MODEL.md section 9 is the rule we hold to: reject for a missing angle,
// never for bad lighting. A phone photo in a bedroom is what a buyer wants to
// see on used clothing, and consistency comes from processing at upload, not
// from the vendor's camera.
//
// The three failures that make an item unsellable were listed here in words
// as well as shown in the examples: "Shot on a cluttered floor or an unmade
// bed" directly under a photograph captioned "Not crumpled in dim light", and
// so on for all three. One screen, the same three points twice, which is what
// made this step read as unedited. The photographs carry it; a caption under
// the thing itself beats a bullet about it. The promise the heading made,
// that we ask again rather than turn the item down, moved into the sentence
// at the gate where it is actually reassuring someone.

// What we are in the market for, said before the form rather than discovered
// at the category dropdown three steps in. MODEL.md section 1: streetwear,
// vintage and designer, mostly menswear, no ethnic wear.
//
// The gate belongs at the top because the alternative is worse for everyone:
// a vendor spends six photo uploads on a kurti and we still spend an operator
// review rejecting it.
//
// Deliberately not a hard allowlist in code. In thrift the margin sits in the
// pieces nobody predicted, so this says what we want and leaves the reject to
// a human.
const WHAT_WE_BUY: string[] = [
  'T-shirts, hoodies and sweatshirts',
  'Jackets and outerwear',
  'Denim, pants and cargos',
  'Sneakers',
  'Vintage and designer',
];

const WHAT_WE_DONT_BUY: string[] = [
  'Ethnic and formal wear',
  'Unbranded fast fashion',
  'Replicas',
  'Worn out or badly damaged',
];

// Named, because "streetwear" is a word people read as whatever happens to be
// in their own wardrobe. Seven, not ten: the three that came off were the
// ones nobody needed telling about.
const BRANDS_WE_WANT = 'Nike, Adidas, Puma, Ralph Lauren, Carhartt, St\u00fcssy, Supreme';

// MODEL.md §8: "it didn't fit" is the biggest single cause of returns in used
// clothing, and a tag size does not prevent it. A vintage L and a modern L are
// different garments, so the listing carries the item measured flat instead.
//
// Required where fit is least predictable and optional elsewhere, because
// making someone measure a belt to sell it is how you lose the listing.
type Measure = { key: MeasureKey; label: string; how: string; step?: number };

// The same ceilings the database enforces, in centimetres. Duplicated here on
// purpose: without them an inch typo converts to something over the limit and
// the vendor meets a Postgres constraint error at submit instead of a sentence
// telling them what is wrong.
const MAX_CM: Record<MeasureKey, number> = {
  pit_to_pit_cm: 200, length_cm: 250, sleeve_cm: 150, waist_cm: 200, inseam_cm: 150, outseam_cm: 200,
};

// What the vendor types in. Centimetres is what we store: the column names,
// the sanity bounds and any future size filter are all in cm, so inches are a
// front-of-house convenience converted once on the way out.
type MeasureUnit = 'cm' | 'in';
const CM_PER_INCH = 2.54;
const toCm = (value: string, unit: MeasureUnit): number | null => {
  const n = Number(value);
  if (!(n > 0)) return null;
  // Rounded to a millimetre. A tape is not more precise than that, and a
  // listing reading 51.943 cm is false precision.
  return Math.round((unit === 'in' ? n * CM_PER_INCH : n) * 10) / 10;
};

// A rupee amount a vendor optionally volunteered. Blank, junk or negative all
// become null rather than 0: "I paid nothing" and "I did not answer" are
// different facts, and only one of them is worth anything to the pricing data
// later. The ceiling matches the CHECK constraint on both columns, so a typo
// is caught here with a usable field value instead of a Postgres error at
// submit.
const toAmount = (value: string): number | null => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1000000) return null;
  return value.trim() === '' ? null : Math.round(n);
};
// The drawing for each garment shape, keyed by category. The numbers printed on
// each one match the step on the fields above, which is what lets the two be
// read together.
const MEASURE_GUIDES: Record<string, { src: string; alt: string }> = {
  Tops: {
    src: 'measure-tops',
    alt: 'How to measure a top or outerwear: 1, pit to pit, straight across the chest from armpit to armpit. 2, length, from the top of the shoulder down to the hem. 3, sleeve, from the shoulder seam to the end of the cuff.',
  },
  Outerwear: {
    src: 'measure-tops',
    alt: 'How to measure a top or outerwear: 1, pit to pit, straight across the chest from armpit to armpit. 2, length, from the top of the shoulder down to the hem. 3, sleeve, from the shoulder seam to the end of the cuff.',
  },
  Bottoms: {
    src: 'measure-bottoms',
    alt: 'How to measure trousers: 1, waist, straight across the waistband. 2, inseam, from the crotch seam down to the hem. 3, outseam, from the top of the waistband down the outside of the leg to the hem.',
  },
};

type MeasureKey = 'pit_to_pit_cm' | 'length_cm' | 'sleeve_cm' | 'waist_cm' | 'inseam_cm' | 'outseam_cm';

const MEASUREMENTS_BY_CATEGORY: Record<string, { required: Measure[]; optional: Measure[] }> = {
  Tops: {
    required: [
      { key: 'pit_to_pit_cm', label: 'Pit to pit (chest)', how: 'Lay it flat and measure straight across from one armpit seam to the other.', step: 1 },
      { key: 'length_cm', label: 'Length', how: 'From the highest point of the shoulder straight down to the hem.', step: 2 },
    ],
    optional: [
      { key: 'sleeve_cm', label: 'Sleeve', how: 'From the shoulder seam to the end of the cuff.', step: 3 },
    ],
  },
  Outerwear: {
    required: [
      { key: 'pit_to_pit_cm', label: 'Pit to pit (chest)', how: 'Lay it flat and measure straight across from one armpit seam to the other.', step: 1 },
      { key: 'length_cm', label: 'Length', how: 'From the highest point of the shoulder straight down to the hem.', step: 2 },
    ],
    optional: [
      { key: 'sleeve_cm', label: 'Sleeve', how: 'From the shoulder seam to the end of the cuff.', step: 3 },
    ],
  },
  // Waist and inseam are what fit a pair of trousers, so both are required;
  // outseam adds little once those two are known.
  Bottoms: {
    required: [
      { key: 'waist_cm', label: 'Waist', how: 'Button them, lay flat, and measure straight across the top of the waistband.', step: 1 },
      { key: 'inseam_cm', label: 'Inseam', how: 'From the crotch seam down to the bottom of the leg.', step: 2 },
    ],
    optional: [
      { key: 'outseam_cm', label: 'Outseam', how: 'From the top of the waistband down the outside of the leg to the hem.', step: 3 },
    ],
  },
  Shoes: { required: [], optional: [] },
  Accessories: { required: [], optional: [] },
};

const measurementsFor = (category: string) =>
  MEASUREMENTS_BY_CATEGORY[category] ?? { required: [], optional: [] };
const PHOTO_SLOT_LABELS = PHOTO_SLOTS.map((p) => p.label);

// Highest-priority rule: one listing = one physical item. Checked
// case-insensitively across title/brand/description.
// Measured over the live catalogue: 56 of 111 descriptions repeat something a
// column already holds, and 24 grade the condition differently from the grade
// we chose. The check lives in src/lib/descriptionOverlap.ts with its tests.
const BANNED_PHRASES = [
  'available in all sizes', 'all sizes available', 'multiple colours available',
  'multiple colors available', 'dm for other colors', 'dm for other colours',
  'dm for more', 'bulk available', 'wholesale', 'many pieces available',
  'several available', 'available in multiple',
];

function findBannedPhrase(text: string): string | null {
  const lower = text.toLowerCase();
  return BANNED_PHRASES.find((p) => lower.includes(p)) ?? null;
}

// How an item reaches our hub. Both choices are our courier on our prepaid
// label - they differ only in who absorbs the delivery cost, so they stay one
// shipping_mode with free_shipping deciding the payer.
//
// A vendor shipping with their own courier is no longer possible: every item
// has to come in to us, be checked, and be repacked before it goes out. The
// self_ship mode is kept in the type only because existing rows still carry it;
// it is not offered.
type ShippingMode = 'platform' | 'self_ship';

// No shipping choice is offered any more. Delivery on both legs is ours and is
// already inside the amount we offer, so asking a vendor who should absorb it
// was asking about a number they never see and cannot change.

// The shipping category is derivable from the item category the vendor has
// already chosen, so asking again is asking the same question twice in
// different words. Applied as a default the vendor can still override, since
// a heavy knit top genuinely does post like outerwear.
const CATEGORY_TO_SHIPPING: Record<string, string> = {
  Tops: 'tops',
  Bottoms: 'bottoms',
  Outerwear: 'outerwear',
  Accessories: 'accessories',
  Shoes: 'footwear',
};

// One per named angle. The cap used to be 8 while only 6 boxes were ever
// drawn, so the counter read "0/8" against six slots.
const MAX_IMAGES = PHOTO_SLOTS.length;

// Three steps. The last one used to be "Condition & price" and no longer holds
// a price: a vendor names no number at all now, so the step carries condition,
// how the item reaches us, and the two confirmations.
// 'Details', not 'Description'. The middle step holds the item details, the
// measurements, the description and two optional numbers, so naming the whole
// step after one of its fields put the stepper and the step's own first
// heading in disagreement on the same screen.
const STEP_LABELS = ['Photos', 'Details', 'Condition'];

type Declarations = Record<string, boolean>;

/** Every confirmation unticked. The only place this shape is built. */
const noDeclarations = (): Declarations =>
  Object.fromEntries(PUBLISH_CONFIRMATIONS.map((c) => [c.key, false]));

export function Sell() {
  usePageMeta(META.sell);
  // A fresh form on every visit, keyed by the visit: "Get an offer" pressed
  // straight after sending an item used to land back on the "sent" screen,
  // because it was the same page and the form never reset.
  const location = useLocation();

  return (
    <RequireAuth message="Sign in to get an offer." signedOut={(openSignIn) => <SellIntro onStart={openSignIn} />}>
      <React.Fragment key={location.key}><SellInner /></React.Fragment>
    </RequireAuth>
  );
}

// Background removal is a nicety, and a photo waits for it before it uploads,
// so a slow answer is cut off rather than allowed to hold the photo back: the
// vendor's own photo is kept and uploads straight away.
const CLEAN_TIMEOUT_MS = 20_000;
function atMost<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

export function SellInner({ initialStep = 0 }: { initialStep?: number } = {}) {
  const navigate = useNavigate();
  const { user, profile, refreshProfile } = useAuth();
  const [loading, setLoading] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [step, setStep] = React.useState(initialStep);
  const [stepError, setStepError] = React.useState<string | null>(null);
  // An email is optional when you sign in, and required to send us an item:
  // listings.seller_email is NOT NULL and every offer and payout message goes
  // to it. Asked for here, at the one moment it is actually needed, rather
  // than held over a sign-in that does not need it.
  const [vendorEmail, setVendorEmail] = React.useState('');
  const [needsEmail, setNeedsEmail] = React.useState(false);
  const [savingEmail, setSavingEmail] = React.useState(false);
  // Set when "Get my offer" is pressed with a confirmation unticked: the
  // unticked ones are then marked as required, the way a required field is.
  const [showRequired, setShowRequired] = React.useState(false);
  // Compressing eight photos takes a few seconds on a mid-range phone. A
  // spinner with no count reads as a hang, so say which photo we are on.
  const [uploadProgress, setUploadProgress] = React.useState<{ done: number; total: number } | null>(null);

  // One entry per photo, in the order the vendor wants them; the first is the
  // cover. Each carries its own original and cleaning flag, so reordering or
  // removing a photo never lets one photo's state land on another.
  const [photos, setPhotos] = React.useState<SellPhoto[]>([]);
  const imageFiles = React.useMemo(() => photos.map((p) => p.file), [photos]);
  const imagePreviews = React.useMemo(() => photos.map((p) => p.preview), [photos]);
  // What the vendor actually uploaded, kept per index so "use original" can
  // put it back. Only populated where background removal produced something.

  // True while picked photos are being read and resized, which on a phone can
  // take a moment per photo; the add boxes say so instead of looking dead.
  const [adding, setAdding] = React.useState(false);
  // One quiet line under the photos when something was left out, instead of
  // an alert per file.
  const [photoNote, setPhotoNote] = React.useState<string | null>(null);

  // Photos are resized, encoded and uploaded in the background from the
  // moment they are added, while the vendor fills in the rest of the form, so
  // Submit only has to wait for whatever is still in flight - usually
  // nothing. Keyed by the exact File, so a photo swapped for its cleaned
  // version (or back) uploads again and nothing else does. A failed upload
  // drops out of the cache and is retried at Submit.
  const uploadsRef = React.useRef(new Map<File, Promise<string>>());
  // Photos whose upload has finished, so each one can show it is ready.
  const [uploaded, setUploaded] = React.useState<Set<File>>(() => new Set());
  // The photo examples have been read and acknowledged. Here rather than in
  // PhotosStep because it also decides whether the form shows Back and
  // Continue: until the gate is answered there is nowhere to continue to.
  // Someone who already has photos on the step has been through it.
  const [photoRulesRead, setPhotoRulesRead] = React.useState(false);
  // Answering the gate swaps a tall preface for the upload slots. Without
  // this you are left wherever the button was, which is most of a screen
  // below the first empty box.
  const readPhotoRules = () => { setPhotoRulesRead(true); scrollToTop(); };
  const uploadPhoto = React.useCallback((file: File): Promise<string> => {
    const existing = uploadsRef.current.get(file);
    if (existing) return existing;
    const job = (async () => {
      if (!user) throw new Error('Sign in first.');
      return uploadListingPhoto(file, user.id);
    })();
    uploadsRef.current.set(file, job);
    job.then(() => setUploaded((prev) => new Set(prev).add(file)), () => {});
    job.catch((err) => {
      uploadsRef.current.delete(file);
      slog.warn('background upload failed, will retry at submit', err);
    });
    return job;
  }, [user]);

  // Every photo starts uploading the moment it is added, without waiting for
  // its background removal: if a cleaned version arrives it uploads too, and
  // if the vendor submits first, the original (already up) is what is used.
  // That keeps Get my offer close to instant instead of waiting on the
  // slowest background removal.
  const submittingRef = React.useRef(false);
  React.useEffect(() => {
    imageFiles.forEach((file) => { void uploadPhoto(file).catch(() => {}); });
  }, [imageFiles, uploadPhoto]);

  const [title, setTitle] = React.useState('');
  const [brand, setBrand] = React.useState('');
  const [gender, setGender] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState('');
  const [sizeType, setSizeType] = React.useState('');
  const [sizeDetail, setSizeDetail] = React.useState('');
  const [measurements, setMeasurements] = React.useState<Partial<Record<MeasureKey, string>>>({});
  // Inches by default: it is what most people's tape and most tag charts read
  // in here. Stored in centimetres either way (see toCm).
  const [unit, setUnit] = React.useState<MeasureUnit>('in');
  const [description, setDescription] = React.useState('');
  // Optional and non-binding, both of them. See the note on the section in
  // DetailsStep: these are context for us, never a number the vendor sets.
  const [paidAmount, setPaidAmount] = React.useState('');
  const [hopedAmount, setHopedAmount] = React.useState('');

  const [condition, setCondition] = React.useState('');
  const [hasFlaws, setHasFlaws] = React.useState<boolean | null>(null);
  // The vendor's answer only. Whether the listing page says "Confirmed" is
  // decided by an operator in the admin portal.
  const [confirmsAuthentic, setConfirmsAuthentic] = React.useState<boolean | null>(null);
  const [flawsDescription, setFlawsDescription] = React.useState('');

  const [shippingCategories, setShippingCategories] = React.useState<ShippingCategory[]>([]);
  const [shippingCategory, setShippingCategory] = React.useState('');
  // Seller-funded free shipping: buyer pays no shipping line, and the real
  // courier cost is deducted from the seller's payout instead of the buyer's
  // total (see migration shipping_reprice_and_seller_free_shipping). Off by
  // default - it's a choice, not the default cost to the vendor.
  // Always 'platform': our courier on our prepaid label, with free_shipping
  // deciding who absorbs the cost. 'self_ship' is no longer offered.
  // Always our courier on our label. Kept as a constant so the column keeps
  // its shape without offering a choice that is not the vendor's to make.
  const shippingMode: ShippingMode = 'platform';
  const freeShipping = true;
  // Set once the vendor picks a shipping category themselves, so a later
  // category change stops overwriting their deliberate choice.
  const shippingCategoryTouched = React.useRef(false);
  // LastStep is a separate component, so the override flag is set here and
  // handed down as the setter rather than reaching into a ref from outside.
  const pickShippingCategory = React.useCallback((key: string) => {
    shippingCategoryTouched.current = true;
    setShippingCategory(key);
  }, []);

  // The state this item ships from. Asked here rather than inherited from the
  // pickup address, because that address is only collected at the seller's
  // first sale - a brand new seller has none, and a listing with no state
  // cannot be shown to the right buyers at all. Sticky across listings: it is
  // an account fact, not an item fact, so resetForm deliberately leaves it.
  // The pincode is the supply origin that actually counts. The state below is
  // kept for display and for the seller to sanity-check what they typed - if
  // the two disagree, the pincode is what any rule reads.

  const [declarations, setDeclarations] = React.useState<Declarations>(noDeclarations);

  React.useEffect(() => { getShippingCategories().then(setShippingCategories); }, []);

  // Prefill what repeats across a seller's own listings, from their most
  // recent one: gender, category and shipping choice. Condition, flaws, title,
  // price and size are never prefilled - those genuinely differ per item, and a stale value there would
  // be a false claim about the garment rather than a saved keystroke. Free
  // shipping is left out for the same reason: it costs the seller money, so it
  // gets decided per listing rather than inherited.
  const prefilledFromLast = React.useRef(false);
  React.useEffect(() => {
    if (!user || prefilledFromLast.current) return;
    supabase
      .from('listings')
      .select('gender, category, shipping_category, pickup_state, pickup_pincode')
      .eq('seller_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        prefilledFromLast.current = true;
        if (data.gender) setGender((prev) => prev || data.gender);
        if (data.category) setSelectedCategory((prev) => prev || data.category);
        if (data.shipping_category) setShippingCategory((prev) => prev || data.shipping_category);
      });
  }, [user]);

  // Follow the item category. Falls back to the first option only when the
  // item category maps to nothing, which no current category does.
  React.useEffect(() => {
    if (shippingCategories.length === 0) return;
    if (shippingCategoryTouched.current) return;
    const derived = CATEGORY_TO_SHIPPING[selectedCategory];
    setShippingCategory((prev) => derived ?? prev ?? shippingCategories[0].key);
  }, [shippingCategories, selectedCategory]);


  // Photos picked on a phone or dragged in from a computer, however many at
  // once. The first ones up to the limit are kept and the rest left out with
  // a note, never a refusal. Each is decoded and resized here
  // (normalizePhoto), one at a time, so an iPhone HEIC, a 20 MB original or a
  // pick with no file type all just work, and background removal and upload
  // handle a small JPEG, not the original.
  const addPhotos = async (picked: File[]) => {
    if (picked.length === 0 || adding) return;
    setPhotoNote(null);

    const remaining = MAX_IMAGES - imageFiles.length;
    if (remaining <= 0) {
      setPhotoNote(`That is ${MAX_IMAGES} photos already. Remove one to add another.`);
      return;
    }
    const candidates = picked.filter((f) => !f.type || f.type.startsWith('image/'));
    const notPhotos = picked.length - candidates.length;
    const overLimit = Math.max(0, candidates.length - remaining);

    setAdding(true);
    const accepted: File[] = [];
    let unreadable = 0;
    try {
      for (const f of candidates.slice(0, remaining)) {
        try {
          accepted.push(await normalizePhoto(f));
        } catch (err) {
          slog.warn('could not read a photo', err);
          unreadable++;
        }
      }
    } finally {
      setAdding(false);
    }

    const notes: string[] = [];
    if (notPhotos > 0) notes.push(notPhotos === 1 ? 'One file is not a photo, so it was left out.' : `${notPhotos} files are not photos, so they were left out.`);
    if (overLimit > 0) notes.push(`${MAX_IMAGES} photos is the most, so the first ${remaining === 1 ? 'one was' : `${remaining} were`} added.`);
    if (unreadable > 0) notes.push(`${unreadable === 1 ? 'One photo' : `${unreadable} photos`} could not be opened. Try a screenshot of ${unreadable === 1 ? 'it' : 'them'} instead.`);
    if (notes.length) setPhotoNote(notes.join(' '));
    if (accepted.length === 0) return;

    const added: SellPhoto[] = accepted.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file, preview: URL.createObjectURL(file), cleaning: true,
    }));
    setPhotos((prev) => [...prev, ...added]);
    const patch = (id: string, fn: (p: SellPhoto) => SellPhoto) =>
      setPhotos((prev) => prev.map((p) => (p.id === id ? fn(p) : p)));

    // Strip the background in the background, so to speak. The photo is
    // already usable and already on screen; this swaps it if and when it
    // succeeds. It can never block, never rejects a photo, and every
    // failure quietly leaves the vendor's original in place.
    added.forEach(({ id, file, preview: originalPreview }) => {
      void atMost(removeBackground(file), CLEAN_TIMEOUT_MS, { processed: null }).then(({ processed }) => {
        // Once Get my offer is pressed the photos are fixed: a late cleaned
        // version is dropped rather than swapped in under the submit.
        if (processed && !submittingRef.current) {
          const preview = URL.createObjectURL(processed);
          patch(id, (p) => ({ ...p, file: processed, preview, original: { file, preview: originalPreview } }));
        }
      }).finally(() => patch(id, (p) => ({ ...p, cleaning: false })));
    });
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const picked: File[] = input.files ? Array.from(input.files) : [];
    // Cleared straight away, so the same photo can be picked again.
    input.value = '';
    void addPhotos(picked);
  };

  const removeImage = (index: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  // Drag to reorder, or Make cover: the first photo is the cover.
  const movePhoto = (from: number, to: number) => {
    setPhotos((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  // Put back exactly what the vendor uploaded. Their photo is always one tap
  // away: we suggest a cleaner version, we never impose one.
  const useOriginal = (index: number) => {
    setPhotos((prev) => prev.map((p, i) => (i === index && p.original
      ? { ...p, file: p.original.file, preview: p.original.preview, original: undefined }
      : p)));
  };

  // What must be true for each step. Navigation between steps is free - this
  // only gates the final Publish, so sellers can jump ahead, fill things out
  // of order, and come back. If anything's missing at Publish time, we jump
  // to the first incomplete step and show what's needed there.
  const validateStep = (s: number): string | null => {
    if (s === 0) {
      // Counted rather than checked slot by slot: the grid labels are a guide
      // to what to shoot, and someone who uploads four good photos in a
      // different order has done the thing we actually need.
      if (imageFiles.length < REQUIRED_PHOTOS) {
        return `Add ${REQUIRED_PHOTOS} photos: the front, the back and the size tag. We cannot price an item we cannot identify.`;
      }
    }
    if (s === 1) {
      if (!title.trim()) return 'Tell us what the item is.';
      if (!brand.trim()) return 'Add the brand.';
      if (!gender) return 'Choose who the item is for.';
      if (!selectedCategory) return 'Choose a category.';
      if (!sizeType) return 'Choose a size.';
      const { required, optional } = measurementsFor(selectedCategory);
      const missing = required.find((m) => !(Number(measurements[m.key]) > 0));
      if (missing) {
        return `Add the ${missing.label.toLowerCase()} measurement in ${unit}. ${missing.how}`;
      }
      const tooBig = [...required, ...optional].find((m) => {
        const cm = toCm(measurements[m.key] ?? '', unit);
        return cm != null && cm > MAX_CM[m.key];
      });
      if (tooBig) {
        const limit = unit === 'cm'
          ? `${MAX_CM[tooBig.key]} cm`
          : `${Math.floor(MAX_CM[tooBig.key] / CM_PER_INCH)} in`;
        return `That ${tooBig.label.toLowerCase()} measurement is over ${limit}. Check the number and the unit.`;
      }
      if (description.trim().length < 20) return 'Add a description: a sentence or two on the material, the cut and how it wears.';
      const banned = findBannedPhrase(`${title} ${brand} ${description}`);
      if (banned) return `Remove "${banned}" - each listing is one item, not a batch or store catalogue.`;
    }
    if (s === 2) {
      if (!condition) return 'Choose a condition.';
      // Only checkable here: the description is written a step earlier, before
      // a grade exists to disagree with. A listing that grades itself twice is
      // what a "not as described" claim is made of, so this one stops a submit.
      const clash = blockingOverlap({ description, condition, brand });
      if (clash) return `${clash.message} Go back a step to edit it.`;
      if (hasFlaws === null) return 'Say whether this item has any flaws.';
      if (confirmsAuthentic === null) return 'Say whether this item is confirmed authentic.';
      if (hasFlaws && !flawsDescription.trim()) return 'Describe the flaw, or answer No.';
      if (hasFlaws && imageFiles.length <= REQUIRED_PHOTOS) return 'Add a close-up of the flaw as an extra photo.';
    }
    return null;
  };

  const goToStep = (s: number) => {
    setStepError(null);
    setStep(Math.max(0, Math.min(s, STEP_LABELS.length - 1)));
    scrollToTop();
  };
  const goNext = () => goToStep(step + 1);
  const isLastStep = step === STEP_LABELS.length - 1;
  const goBack = () => goToStep(step - 1);

  const undeclared = PUBLISH_CONFIRMATIONS.filter((c) => !declarations[c.key]).length;
  const allDeclared = undeclared === 0;

  // The last step needs both its validator and the two confirmations: unlike
  // the others it carries something the vendor agrees to, not just fills in.
  const stepComplete = (s: number) =>
    s === STEP_LABELS.length - 1 ? allDeclared && validateStep(s) === null : validateStep(s) === null;

  const handlePublish = async () => {
    setStepError(null);
    if (!user) { setStepError('Sign in first.'); return; }
    if (!user.email && !profile?.email) {
      setNeedsEmail(true);
      setStepError('We need an email before you send this in. Our offer goes there.');
      return;
    }
    if (profile?.is_admin) { setStepError('Admin accounts cannot send items. Use a vendor account to test selling.'); return; }

    for (let s = 0; s <= 2; s++) {
      const err = validateStep(s);
      if (err) { setStep(s); setStepError(err); scrollToTop(); return; }
    }
    if (!allDeclared) { setShowRequired(true); return; }

    setLoading(true);
    const tFull = slog.time('full submit');
    try {
      // Already resized and uploading since each photo was added (see
      // uploadPhoto); this only waits for anything still in flight.
      submittingRef.current = true;
      const total = imageFiles.length;
      let done = imageFiles.filter((f) => uploaded.has(f)).length;
      if (done < total) setUploadProgress({ done, total });
      const uploadedUrls = await Promise.all(imageFiles.map((f) => {
        const job = uploadPhoto(f);
        if (!uploaded.has(f)) void job.then(() => { done += 1; setUploadProgress({ done: Math.min(done, total - 1), total }); }, () => {});
        return job;
      }));
      setUploadProgress(null);

      // Zero, and deliberately so. A vendor no longer names a number at all:
      // the one that matters is the amount we offer them, and the one a buyer
      // sees is set by an operator when the item is priced. Nothing goes live
      // before that happens, so the placeholder is never shown to anyone.
      const price = 0;
      const sale_price = null;

      const { data: created, error } = await supabase.from('listings').insert({
        title: title.trim(),
        brand: brand.trim(),
        price,
        sale_price,
        category: selectedCategory,
        gender,
        size_type: sizeType,
        size: sizeDetail.trim() || null,
        // Numbers, not a sentence in the description, so they can drive a size
        // filter later instead of being re-parsed out of prose.
        pit_to_pit_cm: toCm(measurements.pit_to_pit_cm ?? '', unit),
        length_cm: toCm(measurements.length_cm ?? '', unit),
        sleeve_cm: toCm(measurements.sleeve_cm ?? '', unit),
        waist_cm: toCm(measurements.waist_cm ?? '', unit),
        inseam_cm: toCm(measurements.inseam_cm ?? '', unit),
        outseam_cm: toCm(measurements.outseam_cm ?? '', unit),
        condition,
        description: description.trim() || null,
        image_url: uploadedUrls[0],
        image_urls: uploadedUrls,
        seller_id: user.id,
        // A phone-first account has no auth email: the completion step put
        // the address on the profile instead. listings.seller_email is NOT
        // NULL and every vendor email goes to it.
        seller_email: user.email ?? profile?.email,
        // Payout identity and pickup address are collected at first sale and
        // backfilled onto this row by submit_seller_payout_details(). For a
        // seller who already has them on file, they are copied in here so the
        // order snapshot chain has them from the moment the item sells.
        seller_display_name: profile?.full_name || null,
        seller_instagram: profile?.instagram ?? null,
        seller_upi_vpa: profile?.default_upi_vpa ?? null,
        // Collected here now, not at first sale. Approval requires a complete
        // pickup address, so a new seller's listing used to be unapprovable
        // until they had already sold something - which they could not do.
        // Collected when the vendor accepts our offer, not here. Asking for a
        // collection address before we have told them a number is four fields
        // spent on an item we may not take. accept_acquisition_offer refuses
        // to record an acceptance without one, so nothing can be agreed with
        // nowhere to collect from.
        pickup_address: profile?.pickup_address ?? null,
        // Filled in at acceptance alongside the address, from the pincode the
        // vendor gives there. Stored on the listing rather than read through
        // the profile, so a vendor who later moves does not silently relocate
        // every item they have already listed.
        pickup_state: null,
        pickup_pincode: null,
        pickup_state_code: null,
        shipping_category: shippingCategory,
        free_shipping: freeShipping,
        has_flaws: !!hasFlaws,
        flaws_description: hasFlaws ? flawsDescription.trim() : null,
        // Left unanswered on purpose. We open the parcel before any of this
        // reaches a buyer, so these are ours to record at check-in rather than
        // four more questions asked of someone who is still deciding whether to
        // bother. The columns stay for the rows that already carry answers.
        original_tags_attached: null,
        original_packaging: null,
        item_altered: null,
        wear_frequency: null,
        // The vendor's answer. authenticity_confirmed, which puts
        // "Authenticity: Confirmed" on the listing page, is ours to set in
        // the admin portal, and the database keeps it off for anyone else.
        vendor_confirms_authentic: confirmsAuthentic,
        // Optional context, never a price. Blank stays null rather than
        // becoming 0, because "I paid nothing" and "I did not answer" are
        // different facts and only one of them is useful later.
        vendor_paid_amount: toAmount(paidAmount),
        vendor_hoped_amount: toAmount(hopedAmount),
        seller_declared_at: new Date().toISOString(),
        status: 'pending',
      }).select('id').single();
      if (error) throw error;

      // The acquisition record, carrying nothing but the link to the vendor.
      // The offer, the expected resale and every part of the spread are
      // server-set, and the insert policy refuses a row that names any of them.
      // The lane and the shipping method are defaulted by the database, since
      // neither is the vendor's to choose.
      //
      // Not fire-and-forget. Without this row the item can never be priced and
      // can never go live, so a failure here has to surface as one.
      const listingId = (created as { id: string }).id;
      const { error: acqError } = await supabase.from('listing_acquisitions').insert({
        listing_id: listingId,
        vendor_id: user.id,
      });
      if (acqError) {
        // The two inserts are separate requests, so a failure here would leave
        // a pending listing that can never be priced. Take it back out, so a
        // retry starts clean instead of stranding a duplicate each time.
        await supabase.from('listings').delete().eq('id', listingId);
        throw acqError;
      }

      tFull.end({ outcome: 'success' });
      // Seller-side conversion. Compared against sell_started, this is the
      // completion rate of the listing form.
      trackEvent('listing_submitted', {
        category: selectedCategory,
        shipping_category: shippingCategory,
        free_shipping: freeShipping,
        photo_count: imageFiles.length,
      });
      setSubmitted(true);
      scrollToTop();
    } catch (err: any) {
      slog.error('handlePublish THREW', err);
      tFull.end({ outcome: 'error' });
      setStepError(err?.message || 'Failed to submit listing');
      submittingRef.current = false;
    } finally {
      setLoading(false);
      setUploadProgress(null);
    }
  };


  if (submitted) {
    return <SellSubmitted onItems={() => navigate('/account/items')} onAnother={() => navigate('/sell')} />;
  }

  // One centred column, the same as the intro before it: three steps, one at
  // a time. What happens after the form is shown after the form, once the
  // item is in, rather than in a sidebar competing with every step of it.
  return (
    /* The column arrives; the fields inside it do not. BrandKit: the moment
       someone is doing a task the interface becomes calm, prefilled and
       precise, and a form that assembles itself in front of the person
       filling it in is none of those. */
    <motion.div
      initial={fadeRise.initial}
      animate={fadeRise.animate}
      transition={fadeRise.transition}
      className="shell-form pt-24 sm:pt-32 pb-16 sm:pb-20"
    >
      <div className="min-w-0">
        {/* Someone on this page has already decided to list something. The
            hero only has to confirm they are in the right place, so it is a
            headline and one sentence. Everything else that used to sit here
            either attaches to a specific field further down or is gone.

            On later steps there is no heading at all: the stepper below names
            the step, and naming it twice is what made this feel long. */}
        {step === 0 && (
          <div className="mb-12 flex flex-col gap-4">
            <h1 className="text-4xl sm:text-5xl font-black tracking-tighter uppercase leading-[0.95]">
              What are you selling?
            </h1>
            {/* Said outright: with no price field anywhere, people wondered
                whether they had missed one. They had not; we set the number. */}
            <p className="body-longform measure">
              Add your item. No need to price it. We look at it and make you an offer.
            </p>
            {/* A new tab: this form keeps nothing if you leave it, and a
                vendor who has started adding photos should not lose them to
                a question. */}
            <Link to="/how-it-works" target="_blank" rel="noopener" className={cn(ui.link, 'self-start text-sm font-bold')}>
              How selling works
            </Link>
          </div>
        )}

        {/* One track, not three bars.
        
            Three separate rounded segments with a label under each read as
            three unrelated things rather than as one journey, and they carried
            the step name a second time next to the heading that already said
            it. This is a single rule that fills, with the count and the current
            step named once, on one line. The steps stay individually reachable
            for anyone going back to fix something. */}
        <div className="mb-12 flex flex-col gap-3">
          <div className="flex items-baseline gap-2 text-sm">
            <span>Step {step + 1} of {STEP_LABELS.length}</span>
            <span aria-hidden>·</span>
            <span className="font-bold">{STEP_LABELS[step]}</span>
          </div>

          <div
            className="relative h-1 w-full bg-black/10"
            role="progressbar"
            aria-valuenow={step + 1}
            aria-valuemin={1}
            aria-valuemax={STEP_LABELS.length}
            aria-label={`Step ${step + 1} of ${STEP_LABELS.length}, ${STEP_LABELS[step]}`}
          >
            <span
              className="absolute inset-y-0 left-0 bg-black transition-[width] duration-300"
              style={{ width: `${((step + 1) / STEP_LABELS.length) * 100}%` }}
            />
            {/* Invisible hit areas over the track, so a completed step is still
                one tap away without drawing three competing shapes. */}
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${STEP_LABELS.length}, minmax(0, 1fr))` }}>
              {STEP_LABELS.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => goToStep(i)}
                  aria-label={`Go to step ${i + 1}, ${label}${stepComplete(i) ? ', done' : ''}`}
                  className="h-full w-full -my-3 py-3"
                />
              ))}
            </div>
          </div>
        </div>

        {/* One step of the form replacing another. It was already animated,
            with its own 12px and its own 0.2s, written before lib/motion
            existed; it uses the shared stepForward now, so this travels the
            same distance at the same speed as the sign-in's steps. */}
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            {...stepForward}
            className="flex flex-col gap-10"
          >
            {step === 0 && (
              <PhotosStep
                photos={photos} onUseOriginal={useOriginal} onMove={movePhoto}
                onAdd={handleImageChange}
                onDropFiles={(files) => { void addPhotos(files); }}
                ready={imageFiles.map((f) => uploaded.has(f))}
                onRemove={(i) => { setPhotoNote(null); removeImage(i); }}
                adding={adding}
                note={photoNote}
                understood={photoRulesRead || photos.length > 0}
                onUnderstood={readPhotoRules}
              />
            )}

            {step === 1 && (
              <DetailsStep
                title={title} setTitle={setTitle}
                brand={brand} setBrand={setBrand}
                gender={gender} setGender={setGender}
                selectedCategory={selectedCategory} setSelectedCategory={setSelectedCategory}
                sizeType={sizeType} setSizeType={setSizeType}
                sizeDetail={sizeDetail} setSizeDetail={setSizeDetail}
                description={description} setDescription={setDescription}
                paidAmount={paidAmount} setPaidAmount={setPaidAmount}
                hopedAmount={hopedAmount} setHopedAmount={setHopedAmount}
                measurements={measurements} setMeasurements={setMeasurements}
                unit={unit} setUnit={setUnit}
              />
            )}

            {step === 2 && (
              <LastStep
                condition={condition} setCondition={setCondition}
                hasFlaws={hasFlaws} setHasFlaws={setHasFlaws}
                confirmsAuthentic={confirmsAuthentic} setConfirmsAuthentic={setConfirmsAuthentic}
                flawsDescription={flawsDescription} setFlawsDescription={setFlawsDescription}
                declarations={declarations} setDeclarations={setDeclarations}
                showRequired={showRequired}
              />
            )}
          </motion.div>
        </AnimatePresence>

        {needsEmail && (
          <div className="mt-6 flex flex-col gap-2 border border-black/15 p-5">
            <label htmlFor="vendor-email" className="text-[11px] font-black uppercase tracking-widest">
              Your email
            </label>
            <div className="flex items-center border-b border-black/10 transition-colors focus-within:border-black">
              <input
                id="vendor-email"
                type="email"
                autoFocus
                value={vendorEmail}
                onChange={(e) => { setVendorEmail(e.target.value); setStepError(null); }}
                placeholder="you@example.com"
                autoComplete="email"
                className="min-w-0 flex-1 py-2.5 text-sm font-bold focus:outline-none placeholder:font-normal placeholder:text-black/40"
              />
            </div>
            <p className="text-[11px] font-normal leading-snug text-black/60">
              We make you an offer in rupees, and it goes here. Payout updates
              follow the same way.
            </p>
            <button
              type="button"
              disabled={savingEmail || !EMAIL_RE.test(vendorEmail.trim())}
              onClick={async () => {
                const address = vendorEmail.trim().toLowerCase();
                setSavingEmail(true);
                setStepError(null);
                try {
                  const { error } = await supabase
                    .from('profiles')
                    .update({ email: address })
                    .eq('id', user!.id);
                  if (error) {
                    slog.warn('vendor email save failed', error);
                    setStepError(
                      error.code === '23505'
                        ? 'That email is already on another zarketplace account.'
                        : 'We could not save that. Please try again.',
                    );
                    return;
                  }
                  await refreshProfile();
                  setNeedsEmail(false);
                } finally {
                  setSavingEmail(false);
                }
              }}
              /* The label used to vanish and leave a spinner where a sentence
                 had been, which is the pattern BrandKit rules out twice over:
                 loading is "spinner icon + present-progressive label", and
                 "never change a button's size while loading". Both stay. */
              className="press mt-1 flex items-center justify-center gap-3 self-start bg-black px-6 py-3 text-[11px] font-black uppercase tracking-[0.3em] text-white transition-colors hover:bg-zinc-800 disabled:opacity-40"
            >
              {savingEmail && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
              {savingEmail ? 'Saving' : 'Save and continue'}
            </button>
          </div>
        )}

        {stepError && (
          <ErrorText className="mt-6">{stepError}</ErrorText>
        )}

        {uploadProgress && (
          <p className="mt-6 text-sm font-bold">
            Finishing photo {uploadProgress.done + 1} of {uploadProgress.total}
          </p>
        )}

        {/* Back and Continue are a pair, so they sit as a pair: outlined Back
            on the left, black Continue beside it, same height, one row.

            They were stacked, with Continue full width and Back as an
            underlined text link below it. That made Back look like a footnote
            about the button rather than the other half of the same choice, and
            it put the two controls you use most on every step in two different
            registers. Back keeps the quieter treatment, an outline against a
            fill, because it is the secondary action. It is not a different
            KIND of thing.

            Back holds its slot on step 0 rather than disappearing, so the
            primary action does not jump sideways between the first step and
            the second. */}
        {/* Hidden, not disabled, while the photo gate is unanswered: a
            greyed-out Continue invites a click on a thing that cannot work,
            and the gate's own button is the only way forward from there. */}
        <div className={cn('mt-12 flex flex-col gap-4', step === 0 && !(photoRulesRead || photos.length > 0) && 'hidden')}>
          <div className="flex items-stretch gap-3">
            <button
              type="button"
              onClick={goBack}
              disabled={step === 0}
              className="press shrink-0 inline-flex items-center justify-center gap-1.5 border border-black/20 px-6 sm:px-10 text-xs font-black uppercase tracking-[0.2em] text-black transition-colors hover:border-black disabled:opacity-25 disabled:hover:border-black/20"
            >
              <ChevronLeft className="h-4 w-4" /> Back
            </button>
            <button
              type="button"
              onClick={isLastStep ? handlePublish : goNext}
              disabled={isLastStep && loading}
              className="press-wide flex-1 bg-black py-5 text-xs font-black uppercase tracking-[0.2em] text-white transition-colors hover:bg-zinc-800 disabled:bg-black/25 disabled:hover:bg-black/25 flex items-center justify-center gap-3"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {isLastStep ? (loading ? 'Sending' : 'Get my offer') : 'Continue'}
              {!isLastStep && <ChevronRight className="h-4 w-4" />}
            </button>
          </div>

        </div>

        {/* What happens after "Get my offer" is said after it, on the
            confirmation screen, not here as well. */}
        <div className="mt-12 pt-6 border-t border-black/10 flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-normal leading-relaxed">
            Something not working?{' '}
            <Link to="/contact" className="underline underline-offset-4 text-black">Tell us</Link>
            {' or '}
            <a href="https://wa.me/918505927538" target="_blank" rel="noreferrer" className="underline underline-offset-4 text-black">WhatsApp us</a>.
          </p>
        </div>
      </div>
    </motion.div>
  );
}

// After "Get my offer": what we are doing now, and then the whole sequence
// from offer to payout, told once the item is in rather than beside the form.
// Numbered because it is a sequence: the most common mistake is posting the
// item the day the offer is accepted.
export function SellSubmitted({ onItems, onAnother }: { onItems: () => void; onAnother: () => void }) {
  return (
    <motion.div
      initial={fadeRise.initial}
      animate={fadeRise.animate}
      transition={fadeRise.transition}
      className="shell-form pt-24 sm:pt-32 pb-16 sm:pb-20 flex flex-col gap-10"
    >
      {/* Two sentences, because that is all there is to know now: an offer is
          coming, and saying yes to it puts the item on sale. Everything else
          is said on the offer itself, when it matters. */}
      <div className="flex flex-col items-center gap-5 text-center">
        {/* The moment the form is for. It arrived already drawn; it settles
            into place now, the same beat as the sign-in's Verified and
            checkout's Order placed. */}
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: DUR.step, ease: EASE }}
          className="flex h-14 w-14 items-center justify-center bg-black text-white"
        >
          <Check aria-hidden className="h-7 w-7" strokeWidth={3} />
        </motion.div>
        <h1 className={ui.pageTitle}>Item sent</h1>
        <p className="max-w-md text-[15px] leading-relaxed">
          You will get an offer from us within 24 hours.<br />
          If you accept it, your item goes on sale.
        </p>
        <p className="text-sm">It comes by email, so check your spam folder too.</p>
      </div>

      <div className="flex flex-col items-center gap-6 text-center">
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <button type="button" onClick={onAnother} className={ui.btnPrimary}>
            Sell another item
          </button>
          <button type="button" onClick={onItems} className={ui.btnSecondary}>
            Your items
          </button>
        </div>
        <p className="text-sm">
          Questions?{' '}
          <a href="https://wa.me/918505927538" target="_blank" rel="noreferrer" className={cn(ui.link, 'font-bold')}>WhatsApp us</a>.
        </p>
      </div>
    </motion.div>
  );
}

// A select that looks like the inputs beside it and still says it opens:
// the native control (so the phone's own picker), with the arrow drawn back.
function SelectBox({ id, value, onChange, disabled, children }: {
  id?: string; value: string; onChange: (v: string) => void; disabled?: boolean; children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={cn(ui.input, 'appearance-none bg-white pr-8 disabled:opacity-50')}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-0 top-1/2 h-4 w-4 -translate-y-1/2" />
    </div>
  );
}

// Two columns, named items, no hedging. Yes on the left, because the page is
// recruiting a seller rather than scolding one.
function WhatWeBuy() {
  return (
    <div className="flex flex-col gap-5 border-b border-black/10 pb-8">
      <h2 className={ui.sectionTitle}>What we buy</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
        <div className="flex flex-col gap-3">
          <span className="text-[11px] font-black uppercase tracking-[0.3em]">Yes</span>
          <ul className="flex flex-col gap-2">
            {WHAT_WE_BUY.map((item) => (
              <li key={item} className="flex gap-2.5 text-sm leading-snug">
                <Check aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={3} />
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-3">
          {/* black/60, not black/40. At 11px the lighter tint measures 2.85:1
              against white and the contrast test wants 4.5:1, so the quieter
              of the two columns still has to clear AA. The hierarchy is
              carried by the black/60 items under it either way. */}
          <span className="text-[11px] font-black uppercase tracking-[0.3em] text-black/60">
            Not right now
          </span>
          <ul className="flex flex-col gap-2">
            {WHAT_WE_DONT_BUY.map((item) => (
              <li key={item} className="flex gap-2.5 text-sm leading-snug text-black/60">
                <X aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={3} />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Note>
        Brands that do well here: {BRANDS_WE_WANT}. Not sure? Submit it and we will tell you.
      </Note>
    </div>
  );
}

// The written rules always render. The example images render only if their
// files exist in public/: an img that fails to load drops out, and if none of
// them load the grid is not drawn at all. That way the step degrades to the
// written rules rather than to a row of broken-image icons, and BT can add
// the assets one at a time without a code change each time.
//
// Two sets of three, -m and -w. A good photo is read against whatever the
// vendor owns, and one set alone quietly says which wardrobe we are after.
// Both good shots lead, so the first thing on the step is what to do rather
// than four ways of getting it wrong.
//
// Served from public/seller-photos as 800px jpgs: the women's originals are
// ~1240px PNGs at about 2 MB each, which is a fifth of the page budget spent
// on thumbnails that render at roughly 150px.
//
// Sentences, and short enough to sit on one line under a third of the
// column.
const PHOTOROOM_URL = 'https://www.photoroom.com/tools/background-remover';

const PHOTO_EXAMPLES: Array<{ src: string; caption: string; good: boolean }> = [
  // Good, the four ways it goes wrong, good. A garment at a time: the grey
  // jacket right and then twice wrong, then the cream hoodie twice wrong and
  // then right. Grouping both good ones together read as a gallery of two
  // nice photographs followed by a telling-off; this way each garment is
  // shot well and badly in front of you, and the row opens and closes on
  // what we actually want.
  { src: '/seller-photos/photo-good-m.jpg', caption: 'Lay it flat in daylight.', good: true },
  { src: '/seller-photos/photo-bad-clutter-m.jpg', caption: 'Not crumpled in dim light.', good: false },
  { src: '/seller-photos/photo-bad-selfie-m.jpg', caption: 'Not a mirror selfie.', good: false },
  { src: '/seller-photos/photo-bad-bed-w.jpg', caption: 'Not among other things.', good: false },
  { src: '/seller-photos/photo-bad-selfie-w.jpg', caption: 'Not worn, not in a mirror.', good: false },
  { src: '/seller-photos/photo-good-w.jpg', caption: 'Plain background, whole item.', good: true },
];

// "We will ask again", not "we will reject you". MODEL.md section 9 rejects
// for a missing angle and never for bad lighting, so the heading promises
// exactly that and nothing harsher.
//
// One component rather than a child per image: the repo's JSX types do not
// accept `key` on a component, and a single `failed` set keeps the "hide the
// whole grid" decision in one place instead of spread across seven children.
function PhotoExamples() {
  const [failed, setFailed] = React.useState<Set<string>>(() => new Set());
  const shown = PHOTO_EXAMPLES.filter((ex) => !failed.has(ex.src));
  const markFailed = (src: string) =>
    setFailed((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));

  return (
    <div className="flex flex-col gap-5">
      {shown.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shown.map((ex) => (
            <figure key={ex.src} className="flex flex-col gap-2">
              {/* 3:4, not square. BrandKit fixes the product ratio at 3:4
                  portrait, the upload slots below are 3:4, and every card in
                  the shop is 3:4, so an example shown square was teaching the
                  wrong frame in the one place we are teaching the frame. */}
              <div className="relative aspect-[3/4] w-full overflow-hidden bg-zinc-50">
                <img
                  src={ex.src}
                  alt={ex.caption}
                  loading="lazy"
                  onError={() => markFailed(ex.src)}
                  className="h-full w-full object-cover"
                />
                <span
                  className={cn(
                    'absolute top-2 left-2 px-2 py-1 text-[10px] font-black uppercase tracking-[0.2em]',
                    ex.good ? 'bg-black text-white' : 'bg-white text-black',
                  )}
                >
                  {ex.good ? 'Good' : 'Bad'}
                </span>
                <span
                  aria-hidden
                  className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: ex.good ? '#00875A' : '#C62828' }}
                >
                  {ex.good
                    ? <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
                    : <X className="h-3.5 w-3.5" strokeWidth={3.5} />}
                </span>
              </div>
              <figcaption className="text-xs leading-snug text-center">{ex.caption}</figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

// htmlFor is optional: several of these head a group of buttons (Who is it
// for?, Category, Size) rather than a single control, and those need a
// labelled group instead, which is a bigger change than naming a field.
function FieldLabel({ children, optional, htmlFor }: { children: React.ReactNode; optional?: boolean; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn('flex items-baseline gap-2', ui.label)}>
      {children}
      {optional && <span className="font-normal">(optional)</span>}
    </label>
  );
}

// One step above a field label and clearly not one of them. Every section used
// to be set in the same register as the fields under it, so nothing told you
// where one group ended and the next began.
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-l-2 border-black pl-5 text-sm font-normal leading-relaxed text-black">
      {children}
    </p>
  );
}

function SectionHeading({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={ui.sectionTitle}>{children}</h3>
      {/* No width of its own. This was capped at .measure while ui.help
          under the very next field ran the full column, so Item details and
          Description disagreed about where the text stops. */}
      {note && <p className="text-sm font-normal leading-relaxed text-black">{note}</p>}
    </div>
  );
}

// Guidance attached to a field. Body size, black, sitting directly under the
// thing it describes.
//
// This and Note used to be 13px grey, which is a fourth type size and a second
// ink doing the job of the one above it. Hierarchy here comes from weight and
// position, not from fading the words out: guidance someone needs in order to
// answer correctly is content, and content is full ink.
function TrustNote({ children, full }: { children: React.ReactNode; full?: boolean }) {
  // `full` drops the measure cap for a note that closes a section rather than
  // sitting beside a field: at the foot of a full-width block, text stopping
  // short of the edge reads as a mistake rather than as a line length.
  return (
    <p className={cn('text-sm font-normal leading-relaxed text-black', !full && 'measure')}>
      {children}
    </p>
  );
}

interface SellPhoto {
  id: string;
  file: File;
  preview: string;
  /** What the vendor uploaded, kept when background removal replaced it. */
  original?: { file: File; preview: string };
  cleaning: boolean;
}

// Drag a photo onto another's place to reorder. Pointer events, so one path
// covers a mouse and a finger; on touch the drag starts after a short hold,
// so a swipe over the photos still scrolls the page.
function usePhotoReorder(count: number, onMove: (from: number, to: number) => void) {
  const [dragging, setDragging] = React.useState<number | null>(null);
  const draggingRef = React.useRef<number | null>(null);
  const start = React.useRef<{ x: number; y: number; index: number; touch: boolean; timer?: number } | null>(null);

  React.useEffect(() => {
    // iOS only lets a page stop a scroll from a non-passive touchmove.
    const block = (e: TouchEvent) => { if (draggingRef.current !== null) e.preventDefault(); };
    window.addEventListener('touchmove', block, { passive: false });
    return () => window.removeEventListener('touchmove', block);
  }, []);

  const begin = (index: number) => {
    draggingRef.current = index;
    setDragging(index);
    if (start.current?.touch) navigator.vibrate?.(10);
  };
  const end = () => {
    if (start.current?.timer) window.clearTimeout(start.current.timer);
    start.current = null;
    draggingRef.current = null;
    setDragging(null);
  };

  // Moves and the release are followed on the window, not the tile: the tile
  // itself moves in the DOM as photos reorder, which would drop a capture.
  const countRef = React.useRef(count);
  countRef.current = count;
  const moveRef = React.useRef(onMove);
  moveRef.current = onMove;

  const handlers = (index: number) => ({
    'data-photo-index': index,
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button') || e.button > 0 || countRef.current < 2) return;
      const touch = e.pointerType !== 'mouse';
      start.current = { x: e.clientX, y: e.clientY, index, touch };
      if (touch) start.current.timer = window.setTimeout(() => begin(index), 250);

      const move = (ev: PointerEvent) => {
        const st = start.current;
        if (!st) return;
        if (draggingRef.current === null) {
          const moved = Math.hypot(ev.clientX - st.x, ev.clientY - st.y);
          // A finger that moves before the hold is a scroll, not a drag.
          if (st.touch) { if (moved > 8) stop(); return; }
          if (moved < 6) return;
          begin(st.index);
        }
        ev.preventDefault();
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-photo-index]') as HTMLElement | null;
        const to = el ? Number(el.dataset.photoIndex) : NaN;
        const from = draggingRef.current!;
        if (Number.isInteger(to) && to !== from && to < countRef.current) {
          moveRef.current(from, to);
          draggingRef.current = to;
          setDragging(to);
        }
      };
      const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        end();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    },
  });

  return { dragging, handlers };
}

function PhotosStep({ photos, onAdd, onDropFiles, onRemove, onUseOriginal, onMove, adding, note, ready, understood, onUnderstood }: {
  photos: SellPhoto[];
  /** Per photo: already uploaded, so Submit will not wait on it. */
  ready: boolean[];
  onAdd: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDropFiles: (files: File[]) => void;
  onRemove: (i: number) => void;
  onUseOriginal: (i: number) => void;
  onMove: (from: number, to: number) => void;
  adding: boolean;
  note: string | null;
  /** The examples have been read. Held by the form: it hides Back and
      Continue until then, so the gate is the only thing on the screen. */
  understood: boolean;
  onUnderstood: () => void;
}) {
  const imagePreviews = photos.map((p) => p.preview);
  const reorder = usePhotoReorder(photos.length, onMove);
  const slotCount = Math.max(PHOTO_SLOT_LABELS.length, imagePreviews.length + 1);
  const slots = Array.from({ length: Math.min(slotCount, MAX_IMAGES) }, (_, i) => i);
  // Photos dropped anywhere on this step are added, in the order dropped.
  const drop = usePhotoDrop(onDropFiles, adding);

  return (
    <div className="flex flex-col gap-12" {...drop.bind}>
      {/* No heading. This step contains one thing, and the stepper directly
          above already calls it Photos.

          Past the gate this is the upload slots and the count, nothing else.
          The examples and a reminder of the rules both used to stay on
          screen, so answering "Yes, I understand" left you looking at the
          same page with a sentence removed, reading the argument you had
          just agreed with for a second time. */}
      {!understood && <PhotoExamples />}

      {/* A gate, not a tick box buried in a form. The examples are the whole
          quality control on a listing, and they were scrollable past: people
          reached the upload slots without having read what we ask for, then
          sent a mirror selfie and waited a day to be asked again.

          So until it is answered, this is the only thing under the examples.
          The slot grid, the "0 of 6 uploaded" count and the form's own Back
          and Continue were all still on screen behind the gate, which both
          gave away that it could be ignored and had the page counting photos
          nobody had been invited to add yet.

          Centred, because it is the one action on the screen rather than a
          field in a column of fields. */}
      {!understood ? (
        <div className="flex flex-col gap-8">
          {/* The examples above have already said what a good photo looks
              like. This is the ask, not a second description of them. */}
          <p className="text-sm leading-relaxed">
            Please take your time over the photos. Bad ones usually mean a lower
            offer, and better photos lead to better payouts.{' '}
            <a
              href={PHOTOROOM_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="font-bold underline underline-offset-4"
            >
              Photoroom
            </a>{' '}
            clears the background for free.
          </p>

          {/* What we buy was on the intro page, which a returning vendor goes
              straight past. Both questions a submission can fail on, is the
              photograph right and is the item something we take, are answered
              here on the same screen, before a single upload slot. */}
          <WhatWeBuy />

          <button
            type="button"
            onClick={onUnderstood}
            className={cn(ui.btnPrimary, 'press-wide self-center')}
          >
            Yes, I understand
          </button>
        </div>
      ) : (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        {slots.map((i) => {
          const slot = PHOTO_SLOTS[i];
          const label = slot?.label ?? `Photo ${i + 1}`;
          const required = slot?.required ?? false;
          const photo = photos[i];
          const preview = photo?.preview;
          const cleaning = photo?.cleaning ?? false;
          const dragged = reorder.dragging === i;
          return preview ? (
            <div key={photo.id} {...reorder.handlers(i)}
              className={cn(
                'relative aspect-[3/4] w-full overflow-hidden bg-zinc-100 group select-none [-webkit-touch-callout:none] transition-[opacity,transform]',
                photos.length > 1 && 'cursor-grab',
                dragged && 'z-10 scale-[1.03] opacity-80 shadow-xl outline outline-2 outline-black cursor-grabbing',
              )}>
              <img src={preview} alt={label} draggable={false} className="pointer-events-none h-full w-full object-cover" />
              {i === 0 ? (
                <span className="absolute top-2 left-2 bg-black px-2 py-1 text-xs font-bold text-white">Cover</span>
              ) : (
                <button type="button" onClick={() => onMove(i, 0)}
                  className="absolute top-2 left-2 bg-white/90 px-2 py-1 text-xs font-bold text-black hover:bg-white">
                  Make cover
                </button>
              )}
              <button type="button" onClick={() => onRemove(i)}
                className="absolute top-2 right-2 bg-black/70 p-2 text-white hover:bg-black transition-all">
                <X className="h-3 w-3" />
              </button>
              {cleaning && (
                <span className="absolute bottom-2 left-2 bg-black px-2 py-1 text-xs font-bold text-white">
                  Tidying…
                </span>
              )}
              {/* Uploaded while the rest of the form is filled in, so the
                  last step has nothing left to wait for. */}
              {ready[i] && !cleaning && (
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 bg-white px-2 py-1 text-xs font-bold text-black">
                  <Check className="h-3 w-3" strokeWidth={3} /> Ready
                </span>
              )}
              {photo.original && (
                <button
                  type="button" onClick={() => onUseOriginal(i)}
                  className="absolute bottom-2 left-2 bg-white px-2 py-1 text-xs font-bold text-black"
                >
                  Use original
                </button>
              )}
            </div>
          ) : (
            <label key={i} className={cn(
              'relative flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 border border-dashed p-3 text-center transition-colors',
              'has-[:focus-visible]:border-solid has-[:focus-visible]:border-black',
              drop.over ? 'border-solid border-black bg-black/[0.04]' : 'border-black/25',
              !adding && 'hover:border-black',
            )}>
              {adding ? (
                <>
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
                  <span className="text-sm font-bold leading-snug">Adding photos</span>
                </>
              ) : (
                <>
                  <Plus className="h-5 w-5 shrink-0" />
                  {/* Two lines, one size. This box had three stacked texts at three
                      sizes - name at 11px, hint at 10px, required/optional at 9px -
                      which is three type decisions inside a thumbnail. The second
                      line says whichever of the two is actually worth knowing. */}
                  <span className="text-sm font-bold leading-snug">{label}</span>
                  <span className="text-xs leading-snug">
                    {slot?.hint ?? (required ? 'Required' : 'Optional')}
                  </span>
                </>
              )}
              {/* Every empty box opens the same picker, which takes several
                  photos at once. The file input itself covers the whole box,
                  invisibly, so a tap lands on it directly. Hidden inside the
                  box and reached through the label, iOS Safari did not open
                  the picker at all. */}
              <input
                type="file" accept="image/*" multiple onChange={onAdd} disabled={adding}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 file:cursor-pointer disabled:cursor-wait"
              />
            </label>
          );
        })}
      </div>
      )}

      {understood && (
        <div className="flex flex-col gap-1">
          {photos.length > 1 && (
            <p className="text-sm">The first photo is the cover. Drag photos to reorder them{' '}
              <span className="pointer-fine:hidden">(hold, then drag)</span>, or tap Make cover.</p>
          )}
          <p className="text-sm font-bold text-black">
            {imagePreviews.length}/{MAX_IMAGES} uploaded.
            {imagePreviews.length < REQUIRED_PHOTOS && ` At least ${REQUIRED_PHOTOS} needed.`}
          </p>
          {/* Only where there is a mouse to drag with. */}
          <p className="hidden text-sm pointer-fine:block">You can also drag photos from your computer onto the boxes.</p>
          {note && <p role="status" className="text-sm">{note}</p>}
        </div>
      )}
    </div>
  );
}

// The one-item rule lives here, on the step that enforces it. The
// banned-phrase check runs against these fields, so the rule and the thing
// that rejects it are finally on the same screen.
function DetailsStep(props: {
  title: string; setTitle: (v: string) => void;
  brand: string; setBrand: (v: string) => void;
  gender: string; setGender: (v: string) => void;
  selectedCategory: string; setSelectedCategory: (v: string) => void;
  sizeType: string; setSizeType: (v: string) => void;
  sizeDetail: string; setSizeDetail: (v: string) => void;
  description: string; setDescription: (v: string) => void;
  paidAmount: string; setPaidAmount: (v: string) => void;
  hopedAmount: string; setHopedAmount: (v: string) => void;
  measurements: Partial<Record<MeasureKey, string>>;
  setMeasurements: React.Dispatch<React.SetStateAction<Partial<Record<MeasureKey, string>>>>;
  unit: MeasureUnit;
  setUnit: (u: MeasureUnit) => void;
}) {
  const {
    title, setTitle, brand, setBrand, gender, setGender,
    selectedCategory, setSelectedCategory, sizeType, setSizeType, sizeDetail, setSizeDetail,
    description, setDescription, paidAmount, setPaidAmount, hopedAmount, setHopedAmount,
    measurements, setMeasurements, unit, setUnit,
  } = props;
  const uid = React.useId();
  const measures = measurementsFor(selectedCategory);
  const guide = MEASURE_GUIDES[selectedCategory] ?? null;
  // No condition on this step, so nothing here can contradict a grade yet.
  // Two notes at a time: a wall of them reads as a telling-off.
  const overlaps = React.useMemo(
    () => findOverlaps({ description, brand }).slice(0, 2),
    [description, brand],
  );

  return (
    <div className="flex flex-col gap-12">
      {/* The one-item rule sits on this heading rather than in a warning
          panel above the whole step. It was the first thing on the step and
          the loudest, an alert triangle over a rule that applies to almost
          nobody, above the first field. Here it is attached to the fields
          where the rule is actually broken, which is also where the
          banned-phrase check reads from: "3 hoodies bundle" is typed into
          What is it. */}
      <div className="flex flex-col gap-6">
        <SectionHeading note="One item per form. Five of the same thing means five submissions: we price each one on its own.">
          Item details
        </SectionHeading>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-8">
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-title`}>What is it?</FieldLabel>
            <input id={`${uid}-title`} value={title} onChange={(e) => setTitle(e.target.value)} type="text" placeholder="e.g. Vintage 90s Biker Jacket"
              className={ui.input} />
          </div>
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-brand`}>Brand</FieldLabel>
            <input id={`${uid}-brand`} value={brand} onChange={(e) => setBrand(e.target.value)} type="text" placeholder="e.g. Levi's"
              className={ui.input} />
          </div>
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-gender`}>Who is it for?</FieldLabel>
            <SelectBox id={`${uid}-gender`} value={gender} onChange={setGender}>
              <option value="">Choose one</option>
              <option value="Men">Men</option>
              <option value="Women">Women</option>
              <option value="Unisex">Unisex</option>
            </SelectBox>
          </div>
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-category`}>Category</FieldLabel>
            <SelectBox id={`${uid}-category`} value={selectedCategory} onChange={(v) => { setSelectedCategory(v); setSizeType(''); }}>
              <option value="">Choose a category</option>
              <option value="Tops">Tops</option>
              <option value="Bottoms">Bottoms</option>
              <option value="Outerwear">Outerwear</option>
              <option value="Accessories">Accessories</option>
              <option value="Shoes">Shoes</option>
            </SelectBox>
          </div>
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-size`}>Size</FieldLabel>
            <SelectBox id={`${uid}-size`} value={sizeType} onChange={setSizeType} disabled={!selectedCategory}>
              <option value="">{selectedCategory ? 'Choose a size' : 'Choose a category first'}</option>
              {selectedCategory && CATEGORY_SIZES[selectedCategory]?.map((t) => (<option key={t} value={t}>{t}</option>))}
            </SelectBox>
          </div>
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-sizedetail`} optional>Size detail</FieldLabel>
            <input id={`${uid}-sizedetail`} value={sizeDetail} onChange={(e) => setSizeDetail(e.target.value)} type="text" placeholder="e.g. 34x30 or Oversized fit"
              className={ui.input} />
          </div>
        </div>
      </div>

      {/* Measurements and Description are sections in their own right, beside
          Item details rather than inside it. They were nested in its group, so
          two h3s sat inside a third one's block at 24px while the section
          after them got 48px: a flat hierarchy drawn as a nested one, and the
          reason the step read as one long undifferentiated column.

          Not hidden behind a toggle, because a listing without measurements is
          the one most likely to come back. The "how" line under each field is
          there because most people have genuinely never measured a garment. */}
        {(measures.required.length > 0 || measures.optional.length > 0) && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <SectionHeading note="Lay the item flat and use a tape. This is the single best thing you can do to stop it coming back.">
                Measurements
              </SectionHeading>
              {/* Whichever tape someone owns. Stored in centimetres either way,
                  so a listing measured in inches and one measured in cm are the
                  same number in the database and filter identically later. */}
              <span role="group" aria-label="Measurement unit" className="flex shrink-0 items-baseline gap-1.5 text-sm">
                {(['in', 'cm'] as MeasureUnit[]).map((u, i) => (
                  <React.Fragment key={u}>
                    {i > 0 && <span aria-hidden>/</span>}
                    <button
                      type="button"
                      onClick={() => setUnit(u)}
                      aria-pressed={unit === u}
                      className={cn('min-h-[44px]', unit === u ? 'font-bold' : ui.link)}
                    >
                      {u}
                    </button>
                  </React.Fragment>
                ))}
              </span>
            </div>
            {/* Fields on the left, the drawing on the right. On a phone the two
                stack, drawing first, so a seller sees what to measure before
                they reach the box for it.

                A real two-column grid rather than a floated image. A float lets
                the drawing run down past the fields and over whatever follows,
                which is what cut the "Tag sizes" note off mid-word. In a grid
                each column owns its own space, and the note below spans both.

                Legibility, measured on the assets: the legend under each
                drawing is 26px cap height at 1024px wide. In the 272px desktop
                column that is about 7px with 18px number circles, and at the
                280px phone cap about 7px with 19px circles. The words are
                printed large on the card itself, so this reads at these sizes
                where the previous single drawing did not. */}
            <div className={cn(
              'grid grid-cols-1 gap-8',
              guide && 'sm:grid-cols-2 sm:items-start',
            )}>
              {guide && (
                <figure className="mx-auto w-full max-w-[280px] sm:order-2 sm:mx-0 sm:max-w-none">
                  <picture>
                    <source srcSet={`/images/${guide.src}.webp`} type="image/webp" />
                    <img
                      src={`/images/${guide.src}.png`}
                      alt={guide.alt}
                      width={720}
                      height={1080}
                      loading="lazy"
                      decoding="async"
                      className="block h-auto w-full"
                    />
                  </picture>
                </figure>
              )}
              <div className="flex flex-col gap-8 sm:order-1">
                {[...measures.required, ...measures.optional].map((m) => {
                  const isRequired = measures.required.some((r) => r.key === m.key);
                  return (
                    <div key={m.key} className="flex flex-col gap-3">
                      <FieldLabel htmlFor={`${uid}-m-${m.key}`} optional={!isRequired}>
                        {m.step != null && guide && (
                          // Same mark as the drawing: a filled black circle with
                          // the number reversed out. Hidden from screen readers,
                          // which get the whole mapping from the image's alt text.
                          <span
                            aria-hidden
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-full bg-black text-[11px] font-black leading-none text-white"
                          >
                            {m.step}
                          </span>
                        )}
                        {m.label}
                      </FieldLabel>
                      <div className="flex items-baseline gap-2">
                        <input
                          id={`${uid}-m-${m.key}`}
                          type="number" inputMode="decimal" min="1" step="any"
                          value={measurements[m.key] ?? ''}
                          onChange={(e) => setMeasurements((prev) => ({ ...prev, [m.key]: e.target.value }))}
                          placeholder={unit === 'cm' ? '52' : '20.5'}
                          className={ui.input}
                        />
                        <span className="text-sm">{unit}</span>
                      </div>
                      <span className="text-sm font-normal leading-relaxed">{m.how}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          <TrustNote full>
            Tag sizes are not always accurate, especially on vintage. Measurements are what
            stop someone buying the wrong thing and sending it back.
          </TrustNote>
        </div>
      )}

      {/* Required: it becomes the listing's description, and buyers ask
          about material and season more than anything else a photo leaves
          out.

          This used to ask for "the brand, material, condition", and the brand
          is the field two rows up while the condition is the next step.
          Asking for them here is why half the catalogue says everything twice
          and a fifth of it grades the same item two different ways. The ask
          now names only what no column can hold.

          The heading IS the label. Every other section on this step is headed
          by an h3 and this one was headed by a field label, which is what
          made it look like a stray field hanging off the end of Item details.
          A label inside the h3 gives it the same weight as its neighbours and
          still points at the textarea. */}
      <div className="flex flex-col gap-3">
        <h3 className={ui.sectionTitle}>
          <label htmlFor={`${uid}-description`}>Description</label>
        </h3>
        {/* Two lines, not five. The long version spent three of them
            explaining which fields exist and where they appear on the page,
            which is the form's job and not this paragraph's. */}
        <p className={ui.help}>
          The material, the cut, how it wears, where you got it. The more we know, the
          closer our offer lands.
        </p>
        <RichTextArea
          id={`${uid}-description`}
          value={description}
          onChange={setDescription}
          rows={6}
          placeholder="e.g. Heavy loopback cotton, cut boxy through the body. Bought in Tokyo in 2019 and worn through two winters."
        />
          {/* Live, specific and never in the way: each note quotes the words it
              found and says what to do. None of these stops a submit. The one
              that does, a description grading the item differently from the
              grade chosen, can only be checked on the step that holds the
              grade. */}
        {overlaps.length > 0 && (
          <ul className="flex flex-col gap-2 border-l-2 border-black/15 pl-4">
            {overlaps.map((o) => (
              <li key={o.kind} className="text-sm leading-relaxed text-black/60">{o.message}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Both optional, both non-binding, and neither is a price.
          MODEL.md section 2 hard rule 1 and COPY_RULES: a vendor sets nothing,
          and a vendor naming a figure is the single behaviour that makes us
          look like an agent rather than a principal. So the heading says
          curious, the note says it changes nothing, and no wording here
          invites a number for this sale.

          Why collect them at all: MODEL.md section 4 says the long-term asset
          is a dataset mapping brand x type x size x condition to a clearing
          price, and we have none of it yet. What someone paid, and what they
          had in mind, are the two cheapest signals toward it.

          Where they go: both columns sit on listings, whose select policy is
          (seller_id = auth.uid() OR is_admin()), so only the vendor and an
          operator can read them. public_listings has an explicit column list
          and deliberately does not carry either. They are never an input to
          the offer engine. */}
      <div className="flex flex-col gap-6">
        {/* No note on the heading. It said "both optional, skip them and
            nothing changes", which the (optional) on each field and the
            TrustNote under them both already say, so it was the third time
            in one screen. */}
        <SectionHeading>
          Two things we are curious about
        </SectionHeading>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-8">
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-paid`} optional>What you paid for it</FieldLabel>
            <div className="flex items-baseline gap-2">
              <span className="text-sm">Rs.</span>
              <input id={`${uid}-paid`}
                type="number" inputMode="numeric" min="0" max="1000000" step="1"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                placeholder="2500"
                className={ui.input}
              />
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <FieldLabel htmlFor={`${uid}-hoped`} optional>What you were hoping for</FieldLabel>
            <div className="flex items-baseline gap-2">
              <span className="text-sm">Rs.</span>
              <input id={`${uid}-hoped`}
                type="number" inputMode="numeric" min="0" max="1000000" step="1"
                value={hopedAmount}
                onChange={(e) => setHopedAmount(e.target.value)}
                placeholder="900"
                className={ui.input}
              />
            </div>
          </div>
        </div>
        <TrustNote full>
          Neither affects your offer. We ask because it helps us price better, and because
          we would rather know what you had in mind.
        </TrustNote>
      </div>
    </div>
  );
}

// Yes before No: the question is "any flaws?", and a Yes/No question reads
// Yes-then-No everywhere else. Leading with No also nudged vendors toward the
// answer that hides flaws, which is the one answer that costs us a dispute.
function YesNo({ value, onChange }: { value: boolean | null; onChange: (v: boolean) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 max-w-xs">
      {([true, false] as const).map((answer) => (
        <button key={String(answer)} type="button" onClick={() => onChange(answer)} aria-pressed={value === answer}
          className={cn('border py-3.5 text-sm font-bold transition-colors',
            value === answer ? 'bg-black text-white border-black' : 'border-black/15 hover:border-black')}>
          {answer ? 'Yes' : 'No'}
        </button>
      ))}
    </div>
  );
}

function ConditionStep({
  condition, setCondition, hasFlaws, setHasFlaws, confirmsAuthentic, setConfirmsAuthentic,
  flawsDescription, setFlawsDescription,
}: {
  condition: string; setCondition: (v: string) => void;
  hasFlaws: boolean | null; setHasFlaws: (v: boolean) => void;
  confirmsAuthentic: boolean | null; setConfirmsAuthentic: (v: boolean) => void;
  flawsDescription: string; setFlawsDescription: (v: string) => void;
}) {
  const uid = React.useId();
  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-6">
        <SectionHeading note="Be honest here. We check the item against this when it reaches us.">Condition</SectionHeading>
        {/* Numerals rather than stars: the same labels render on product pages,
            where one star out of five reads as a bad listing instead of a worn
            one. The definitions are short enough to sit on the card, so nothing
            hides behind a tip here. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {CONDITIONS.map((c) => {
            const chosen = condition === c.name;
            return (
              <button key={c.name} type="button" onClick={() => setCondition(c.name)}
                className={cn('border p-5 text-left transition-colors flex flex-col gap-1.5',
                  chosen ? 'bg-black text-white border-black' : 'border-black/15 hover:border-black')}>
                {/* The same mark the buyer will see on the card, so the
                    grade a vendor picks here and the bars it becomes are
                    visibly one thing. White on a chosen card: the tints are
                    all but invisible on black and their order inverts. */}
                <span className="flex items-center gap-2 text-[15px] font-bold">
                  <ConditionBars condition={c.name} size="md" onDark={chosen} />
                  {c.label}
                  <span className="text-sm font-normal">{c.grade}</span>
                </span>
                <span className="text-sm leading-relaxed">{c.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Two yes-or-no questions, side by side where there is room. On a
          phone they stack, and a flaw's description stays right under the
          flaws question rather than under the next one. */}
      <div className="grid grid-cols-1 gap-y-6 sm:grid-cols-2 sm:gap-x-10">
        <div className="flex flex-col gap-6">
          <SectionHeading>Any flaws?</SectionHeading>
          <YesNo value={hasFlaws} onChange={setHasFlaws} />
        </div>

        {/* A disclosure, not an entrance: DUR.step rather than the
            MotionConfig default of DUR.entrance, which at 0.6s makes a field
            you asked for feel slow to arrive. */}
        <AnimatePresence>
          {hasFlaws && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: DUR.step, ease: EASE }}
              className="overflow-hidden sm:order-last sm:col-span-2"
            >
              <div className="flex flex-col gap-3">
                <FieldLabel htmlFor={`${uid}-flaw`}>Describe the flaw</FieldLabel>
                <textarea id={`${uid}-flaw`} value={flawsDescription} onChange={(e) => setFlawsDescription(e.target.value)} rows={3}
                  placeholder="e.g. small stain on the left cuff, loose stitching on the hem"
                  className="w-full border border-black/20 p-4 text-sm focus:border-black focus:outline-none resize-none transition-colors placeholder:text-black/35" />
                <TrustNote>Add a close-up in Photos. Undisclosed flaws are what disputes are made of.</TrustNote>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* The vendor's answer. Whether the listing page says "Confirmed"
            is decided by us, in the admin portal. */}
        <div className="mt-6 flex flex-col gap-6 sm:mt-0">
          <SectionHeading>Confirmed authentic?</SectionHeading>
          <YesNo value={confirmsAuthentic} onChange={setConfirmsAuthentic} />
        </div>
      </div>
    </div>
  );
}


// The last step: condition, how the item reaches us, and the two lines a
// vendor confirms. It was called PriceStep when it held an asking price, and
// holds none now - a vendor names no number anywhere in this form.
//
// The confirmations live here rather than on a Review screen of their own.
// Review restated what the form already showed and asked for six ticks; the
// consent that binds anyone is the agreement at offer acceptance, which is
// where money is promised. Two lines here, three clauses there.
function LastStep({
  condition, setCondition, hasFlaws, setHasFlaws, confirmsAuthentic, setConfirmsAuthentic,
  flawsDescription, setFlawsDescription, declarations, setDeclarations, showRequired,
}: {
  condition: string; setCondition: (v: string) => void;
  hasFlaws: boolean | null; setHasFlaws: (v: boolean) => void;
  confirmsAuthentic: boolean | null; setConfirmsAuthentic: (v: boolean) => void;
  flawsDescription: string; setFlawsDescription: (v: string) => void;
  declarations: Record<string, boolean>;
  setDeclarations: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  showRequired: boolean;
}) {
  return (
    <div className="flex flex-col gap-12">
      <ConditionStep
        condition={condition} setCondition={setCondition}
        hasFlaws={hasFlaws} setHasFlaws={setHasFlaws}
        confirmsAuthentic={confirmsAuthentic} setConfirmsAuthentic={setConfirmsAuthentic}
        flawsDescription={flawsDescription} setFlawsDescription={setFlawsDescription}
      />

      {/* Three lines, all load-bearing. One item is the rule that makes a
          listing a listing; accuracy carries flaws and authenticity; and the
          third is the one the patient lane actually runs on. */}
      {/* gap-6 to the heading like every other section, and nothing between
          the rows: each one draws its own rule, so a gap put a 4px gutter
          through the middle of the list and left the heading sitting on top
          of the first line. */}
      <div className="flex flex-col gap-6">
        <SectionHeading>Three things to confirm</SectionHeading>
        <div className="flex flex-col">
        {PUBLISH_CONFIRMATIONS.map((item) => {
          const on = !!declarations[item.key];
          const missing = showRequired && !on;
          return (
            <button
              key={item.key} type="button"
              onClick={() => setDeclarations((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
              aria-pressed={on}
              aria-invalid={missing || undefined}
              className="group flex items-start gap-4 py-4 text-left border-b border-black/5 last:border-b-0"
            >
              <span className={cn(
                'mt-px flex h-5 w-5 shrink-0 items-center justify-center border transition-colors',
                on ? 'border-black bg-black text-white'
                  : missing ? 'border-2 border-red-600'
                  : 'border-black/25 group-hover:border-black',
              )}>
                {on && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-sm font-medium leading-relaxed text-black">{item.label}</span>
                {missing && <span className={ui.error}>Required</span>}
              </span>
            </button>
          );
        })}
        </div>
      </div>
    </div>
  );
}

/**
 * The sell page for someone without an account yet. It used to be a sign-up
 * form over a blank page: a password and a phone number asked for before the
 * visitor had seen what we buy or what happens next. This says both first.
 */
function SellIntro({ onStart }: { onStart: () => void }) {
  return (
    <motion.div
      initial={fadeRise.initial}
      animate={fadeRise.animate}
      transition={fadeRise.transition}
      className="shell-form pt-24 sm:pt-32 pb-24 flex flex-col gap-8"
    >
      {/* The heading, one line, then the steps. The steps already say it is
          free (the label is prepaid) and what the payout is, so a second
          paragraph up here only repeated them. */}
      <div className="flex flex-col gap-4">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tighter uppercase leading-[0.95]">
          How it works
        </h1>
        <p className="body-longform measure">
          Add your item. We'll make you an offer within 24 hours.
        </p>
      </div>

      <ol className="flex flex-col gap-5 border-b border-black/10 pb-8">
        {WHAT_HAPPENS_NEXT.map((step, i) => (
          <li key={step.title} className="flex gap-4">
            <span
              aria-hidden
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black text-xs font-black leading-none text-white"
            >
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-[15px] font-bold text-black">{step.title}</h2>
              <p className="text-sm leading-relaxed">{step.points[0]}</p>
            </div>
          </li>
        ))}
      </ol>

      {/* What we buy moved to the first step of the form, beside the photo
          examples, so the two things a submission fails on are answered in
          one place. This page is the four steps and the way in, nothing
          else.

          Start selling is full width at every size now. It was the only
          thing on the page you can actually do and it sat centred and
          auto-width under a list, reading as a footnote to the steps. */}
      <div className="flex flex-col gap-5">
        <button
          type="button"
          onClick={onStart}
          className="press-wide w-full bg-black px-10 py-6 text-sm font-black uppercase tracking-[0.3em] text-white transition-colors hover:bg-zinc-800"
        >
          Start selling
        </button>
        <p className="text-sm leading-relaxed text-center">
          Confused? Read{' '}
          <Link to="/how-it-works" className={cn(ui.link, 'font-bold')}>How selling works</Link>.
        </p>
      </div>
    </motion.div>
  );
}
