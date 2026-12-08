-- Two optional, informational numbers a vendor may volunteer at submission:
-- what they originally paid, and what they are hoping to get.
--
-- These are NOT prices and must never behave like prices. MODEL.md section 2,
-- hard rule 1: the vendor sets nothing. The offer is ours, computed backwards
-- from our own resale estimate, and these two columns are not an input to it.
-- They exist because MODEL.md section 4 says the long-term asset is a dataset
-- mapping brand x type x size x condition to a clearing price, and what
-- sellers think their things are worth is the cheapest signal we can collect
-- toward it. Nothing more.
--
-- Safe to put on listings: listings_public_select is
-- (seller_id = auth.uid() OR is_admin()), so a row is readable only by the
-- vendor who owns it and by admins. Buyers read public_listings, which has an
-- explicit column list these are deliberately absent from.

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS vendor_paid_amount numeric
    CHECK (vendor_paid_amount IS NULL OR (vendor_paid_amount >= 0 AND vendor_paid_amount <= 1000000)),
  ADD COLUMN IF NOT EXISTS vendor_hoped_amount numeric
    CHECK (vendor_hoped_amount IS NULL OR (vendor_hoped_amount >= 0 AND vendor_hoped_amount <= 1000000));

COMMENT ON COLUMN public.listings.vendor_paid_amount IS
  'Optional, vendor-declared: what they say they originally paid, in rupees. Informational only. Never an input to the offer engine, never shown to a buyer, never presented back to the vendor as a price or an expectation. See MODEL.md section 2.';

COMMENT ON COLUMN public.listings.vendor_hoped_amount IS
  'Optional, vendor-declared: what they say they are hoping to get, in rupees. Informational only, and explicitly non-binding: the form states it does not affect the offer. Not a reserve, not a floor, not an asking price, and must never be treated as one. See MODEL.md section 2.';
