# State of play

Working document, 9 December 2026. Everything here was checked against the
live database, the running site or the repo on the day. MODEL.md still
governs the business; this records where we actually are and what is open.

---

# Part 1. The business question: cash, credit and custody

## 1.1 Does store credit break the model?

No. Both numbers are ours, both are fixed in rupees, both are locked at
acceptance and neither is derived from the final resale price. Hard rules 1
to 4 survive intact. A seller choosing between Rs 500 cash and Rs 650 credit
is not setting a price, and is not receiving a percentage of anything.

One GST question decides whether credit is cheap or expensive, and it needs
counsel. Under the margin scheme the tax is on selling price minus purchase
price. If we pay in credit, **is the purchase price the face value of the
credit, or nil?** On a Rs 800 resale bought for Rs 600 of credit, the answer
is either a Rs 200 margin or a Rs 800 margin. That is the whole question.

Supporting ground, verified: CBIC Circular 243/37/2024-GST (31 December 2024)
holds that dealing in vouchers is itself neither a supply of goods nor of
services, and that goods bought with a voucher remain taxable in the normal
way. Where an instrument is an RBI-recognised prepaid instrument it is
treated as money under s.2(75). Consideration under s.2(31) expressly
includes non-monetary consideration, so paying in credit is consideration;
the open point is only its valuation for Rule 32(5).

## 1.2 The wrinkle: credit and the patient lane are incompatible

This is the part that has not been thought through, and it decides the answer.

In the patient lane the seller keeps the item at home until a buyer pays. The
lane is safe precisely because **we pay after the sale.** Store credit
destroys that protection, because credit is spendable the moment it is
issued. A seller can accept Rs 650 of credit, spend it on a jacket we ship
them that week, and then never hand over the jeans. We would have given away
real goods and hold nothing.

There are only three ways out:

1. Issue credit but freeze it until the item sells and ships. The appeal of
   credit is being paid now, so this removes the entire point.
2. Issue credit only on items we physically hold. That is custody, which is
   the instant lane.
3. Issue credit at acceptance and absorb the fraud. Reasonable with a proven
   repeat seller, reckless with a stranger, and strangers are the cohort we
   have never served.

**So credit is not a patient-lane feature. It is the natural payment method
for the lane where we take the item first.**

## 1.3 Which is why credit makes the instant lane affordable

MODEL.md defers the instant lane for one reason: capital. Paying cash on
receipt ties up working capital we do not have.

Paying in **credit** on receipt costs almost no cash. We take the jeans,
issue Rs 650 of credit, and our cash outflow is zero. We hold saleable
inventory immediately. When the credit is redeemed we give up an item whose
cost basis might be Rs 300. The capital objection largely dissolves.

That is the real answer to "should we do instant, or credit, or both": they
are the same decision. Credit is what makes instant cheap, and custody is
what makes credit safe.

## 1.4 Why not Buffalo's ratio, and not yet

Buffalo Exchange runs roughly 25% cash or 50% in trade credit of their retail
price. Copying that here fails on three counts.

**It breaks our own floor.** MODEL.md sets minimum resale at Rs 750 and
minimum offer at about Rs 300. A flat 25% cash rule at Rs 750 resale gives
Rs 188, below our stated minimum offer. The Buffalo ratio is incompatible
with the bottom half of our price range as currently specified.

**It makes the cash offer insulting before we know the acceptance curve.** We
have never had a single external seller accept an offer, so we have no idea
what acceptance rate any offer level produces. Deliberately worsening the
cash number before measuring it is spending a currency we have not counted.
Buffalo can afford to lowball because the seller is standing in the shop and
the alternative is carrying the bag home. Our seller is on a sofa and the
alternative is closing a tab.

**Credit is only worth taking if there is something to spend it on.** We have
20 live listings, every one of them one of a kind. The chance that a given
seller wants one of 20 items, in their size, is small. Buffalo works because
a store holds thousands of pieces and the seller browses on the spot. Credit
without catalogue depth is a promise that cannot be spent.

**Recommended shape instead:** keep the cash offer exactly where the formula
puts it, because that is our honest number, and make credit a premium on top
rather than a cut below. Cash Rs 500 or credit Rs 650. The seller reads a
bonus, not a penalty, the economics are identical, and nobody is insulted on
first contact. Widen the gap later, once catalogue depth makes credit feel
like money and the acceptance data says what the traffic will bear.

Set a 12-month expiry on credit. Unredeemed credit is a liability until it
lapses, and lapsed credit is margin, but no business should be built on
people forgetting.

## 1.5 The sequence that follows

1. Keep patient plus cash as the default. It is working as designed and costs
   no capital.
2. Add credit only where we hold the item. Call that lane what it is.
3. Do not widen the cash-to-credit gap until the catalogue is deep enough
   that credit is obviously spendable.
4. Ask counsel the Rule 32(5) valuation question before issuing any credit.

---

# Part 2. Photo quality at intake

The concern is right and the current design cannot deliver cohesion, for two
reasons found in the code.

**The background removal fails open.** `src/pages/Sell.tsx:593` wraps
`removeBackground` in a timeout and, on timeout, passes the **original**
photo through untouched. So a slow phone silently produces a listing shot
against someone's bedroom floor while a fast one produces a clean cutout.
The inconsistency is invisible to the seller and to us.

**`object-cover` crops whatever does not fit.** Cards use a 3:4 box and the
product page uses 545x726. A vertical phone photo is cropped to fit, which is
how heads and shoes disappear.

What a state-of-the-art intake does instead:

- Ask for a **named shot list**, not "upload photos": front, back, label,
  and one frame per flaw. A named slot is answered better than a file picker.
- Show a **framing guide** on the camera view so the garment lands in the
  same place every time. This does more for cohesion than any processing.
- Check **resolution and blur at upload**, and reject immediately with a
  reason. Rejecting at review, days later, is the same silence problem we
  have everywhere else.
- Make background handling **deterministic**. Either it succeeds or the photo
  is held, never silently passed through.
- Enforce the aspect ratio at intake rather than cropping at render.

---

# Part 3. Site audit

## 3.1 Shipped this session

- Phone OTP sign-in, live and working end to end.
- Maintenance gate removed. The site had never actually been publicly
  reachable; both custom domains rewrote to a 503 screen.
- Account menu rebuilt: the black box-shadow replaced, "Signed in as" and the
  stray sign-out removed, "Your account" now goes to the account page.
- UPI ID double confirmation on the profile, so a payout address cannot be
  changed by one unconfirmed keystroke.
- Grid widened to five and six across.
- Copy audit: removed "a person answers" and the promise never to send
  marketing messages, neither of which we can keep.
- `ops_email` set and alert delivery proven end to end.
- Filters reordered to price, category, gender, condition, size, brand.
- Migration filenames reconciled with the production ledger.

## 3.2 What makes it look vibe coded

Ordered by how much it costs us.

**Condition is nowhere on the listing card.** Every one of the 20 live items
has a grade. The card shows brand, title, price, size and a badge, and no
grade at all. On a resale site condition is the first thing a buyer looks
for. This is the largest single gap between us and a credible marketplace.

**Catalogue junk is visible on the shelf.** One live card reads "Kardo
@thisiskardo kardo.co Blue Denim Dual Zip Jacket" because a seller's
Instagram handle and web address sit in the title field, and that string is
in the canonical URL too. Another reads "FA (F*cking Awesome) F*cking Awesome
Fecke": doubled brand, asterisked profanity, and a typo for Fleece. Two more
typos are live, "Vingage" and "Tabacco".

**Brand stripping only half works.** `titleWithoutBrand()` removes an exact
prefix, so "Vans Authentic Low Top Sneakers" renders correctly. It fails
whenever the brand field and the title disagree, as in "Madhappy USA" against
a title beginning "Madhappy", or Ralph Lauren where the brand sits at the end
of the title. Thirteen of 21 titles repeat the brand, so this is most of the
catalogue.

**"Instant Ship" sits on ten of the twelve items above the fold.** A badge on
nearly everything carries no information.

**The shelf is thinner than the stock.** 20 approved listings against 58
sitting in `pending`. A sparse grid is the most reliable amateur signal a
marketplace can send, and we have three times the catalogue waiting.

**Typography is inconsistent across titles.** Curly quotes in one, straight
apostrophes in another, both in a third, and "MADE IN ITALY" in caps.

## 3.3 The product page

Measured on the Kardo listing at 1440x900:

- **Ten full-size photos stacked vertically**, each 545x726.
- **Page height 5,903px, which is 6.6 viewports** for a single product.
- **Zero thumbnails**, while arrow controls exist in the DOM. So the page
  carries the furniture of a carousel and the behaviour of a scroll.
- Buy it now at y=702 and Add to cart at y=770 in a 900px viewport, so on a
  laptop with browser chrome **both buy buttons are below the fold.**
- Images are `object-fit: cover`, so any photo that is not 3:4 is cropped.

That combination is the weird feeling. There is no gallery, there is a column
of large images with navigation arrows that imply one. What the category
standard does instead: one main image with a thumbnail rail, or a tight 2-up
grid, the buy column sticky beside it, and a page around two viewports tall.
The info column already uses `lg:sticky` at `ProductPage.tsx:409`, so the
structure is half there.

## 3.4 The footer

The spacing complaint is correct and the cause is one class.
`src/components/Footer.tsx:179` uses `lg:flex lg:justify-between`, which
spreads five columns edge to edge across the full width, so the gaps grow
with the screen instead of staying fixed. A grid with a set gap holds the
columns together at any width.

Grouping is also muddled: Buyer Protection and Returns and Refunds sit under
SHOP while Shipping sits under HELP, and all three are policy pages. There is
no email capture anywhere in the footer, which is a gap given we want to
market.

## 3.5 What exposes Supabase, and how to fix it

Image addresses today look like:

```
https://wfaxtxprngyrxsmahxxa.supabase.co/storage/v1/object/public/listing-images/...
```

because `src/lib/listingPhotos.ts:30` calls `getPublicUrl()` directly.

**First, the reassuring part: this is cosmetic, not a security problem.** The
project ref and the publishable key are in the frontend bundle by design and
are meant to be public. Row-level security is what protects the data. Hiding
the URL is about looking like a company, not about safety.

Three ways to fix it, cheapest first:

1. **A rewrite in `vercel.json`**, mapping `/i/:path*` to the storage URL, and
   building image paths as `/i/...`. Images then come from
   `zarketplace.com/i/...`. Free, entirely in the repo, about twenty lines.
   The cost is that the images proxy through Vercel, so we spend Vercel
   bandwidth and need the cache headers to pass through properly.
2. **A Supabase custom domain**, giving `cdn.zarketplace.com`. Cleanest
   result and keeps Supabase's CDN, but it needs the Pro plan, which we have
   deliberately delayed.
3. **Cloudflare in front** of a subdomain pointed at storage. Free tier works
   and keeps a real CDN in the path.

Recommendation: option 1 now, option 2 when we move to Pro.

## 3.6 Performance

The main bundle is **673KB raw, 203KB gzipped**, with no SSR. Admin, Sell and
the seller portal are already split out, so that weight is on the shop path
itself. On an Indian mobile connection that is the difference between feeling
fast and feeling cheap.

## 3.7 Verified as fine

Worth recording so nobody re-investigates:

- No horizontal overflow and no broken images at 375px. The mobile layout is
  structurally sound.
- All 20 listings with "(Demo)" in the title are archived. No shopper sees
  them.
- The cookie bar is one responsive component, not two, though its mobile
  label says Decline where desktop says Essential only, which are the same
  action under two names.

---

# Part 4. The outside memo, checked

An external advisory memo was commissioned. Its central argument is correct
and most of its alarming numbers are real. Several supporting numbers are
wrong in ways that change its advice.

## 4.1 Confirmed against the database

- One delivered order, Rs 499, on 30 September 2026. Nothing since.
- 34 cancelled orders carrying Rs 65,042, seven of them paid and reversed.
- 55 items in `acquisition_queue`, averaging 404 hours, worst 590, with 53
  of 55 flagged overdue against a 168-hour offer window.
- Zero payouts ever created. Zero acquisitions with `received_at`. Zero with
  `paid_at`. **Nothing has ever physically moved from a seller**, so the
  ship-fail rate MODEL.md §6 calls decisive cannot be computed at all.
- `offer_log` has 33 rows and `days_to_sell` is populated on one.
- The GST point is real: apparel is 5% up to Rs 2,500 per piece and 18%
  above, effective 22 September 2025, and the offer formula at MODEL.md:115
  contains no GST term.
- BrandKit.md:348 does tell vendors to "price honestly", which is hard rule 1
  written into our own brand document. BrandKit.md:351 carries an uncited
  market stat under a pillar labelled "cited". The 72-hour handoff in
  BrandKit contradicts 5 days and 48 hours in MODEL.md.

## 4.2 Worse than the memo said

It reports three bulk suppliers holding the 33 accepted offers. There is one,
and it is `btiwarinine@gmail.com`.

**Every accepted offer in the system is us selling to ourselves.** So the
memo's framing, that supply works and only demand is untested, is wrong.
Neither has been tested. Thirty-seven other people have submitted items and
not one has completed an offer loop, because 55 of them are still waiting.
MODEL.md §13's caveat about being both parties applies to one hundred percent
of accepted supply.

## 4.3 Wrong, and it matters

| Memo | Actual |
|---|---|
| 46 live listings | 20 approved and unsold |
| Median live price Rs 3,100 | Rs 1,820 |
| Live items average 84 days | 65 days |
| 3 bulk suppliers | 1 account, ours |
| 0 of 8 expired in Rs 1,500 to 2,500 | 8 expired, 4 under Rs 1,500 and 4 in band |

Two of these change its advice.

**The GST hole is real but smaller than claimed.** The memo says the
catalogue "sits entirely in the 18% band". Twelve of 20 live items are at or
under Rs 2,500, so most of it is in the 5% band.

**Its "go cheaper" recommendation is contradicted by our own data.** It
advises concentrating new buying under Rs 1,500. Four items under Rs 1,500
have already expired unsold, and ten of 20 live items are already under
Rs 1,500 and have not sold. Cheap has been tried. Price is not the
demonstrated problem. What has never been tried is traffic.

## 4.4 What survives from it

Worth doing: the GST term in the offer formula, a 24-hour offer latency
requirement with an honest automatic no, "price honestly" out of BrandKit
pillar 2, and the 72-hour contradiction resolved to 48.

Worth considering: renaming the lanes to doorstep and remote, since custody
is the real variable; making geography explicit; a published markdown ladder.

Not yet: the bale purchase and the aggressive markdown. Both spend something
real against a demand question that a small traffic test would answer more
cheaply.

---

# Part 5. Open list

**Business**
- Ask counsel the Rule 32(5) question on credit as purchase price, alongside
  the existing §14 title-transfer question and the margin-scheme rate.
- Decide the credit premium and the expiry.
- Decide whether custody-plus-credit becomes a named lane now or later.

**Catalogue**
- 55 queued submissions waiting an average of 17 days against a 7-day promise.
- 58 listings pending against 20 approved.
- Title and brand cleanup, and the slug that carries an Instagram handle.

**Build**
- Condition on the listing card.
- Product page gallery: thumbnails, fewer stacked images, buy buttons above
  the fold.
- Footer: fixed gaps instead of `justify-between`, and regroup the policy
  links.
- Image URLs behind our own domain.
- Intake: shot list, framing guide, upload-time checks, deterministic
  background handling.
- Bundle weight on the shop path.
- Turnstile keys, so the OTP form is not publicly reachable without a captcha.
