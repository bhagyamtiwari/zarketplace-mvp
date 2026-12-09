# Operating model: the option space

Brainstorm, 2026-12-09. **Not a replacement for MODEL.md.** MODEL.md governs.
This exists to lay out what can and cannot move, so a future session does not
rediscover the same walls.

## 0. The invariant

Zarketplace is a principal. We buy and resell in our own name. MODEL.md §2
lists four hard rules: sellers never set prices, sellers never receive a
percentage, we bear all price risk, and payout is never linked to resale
price.

Everything below is scored against that. The penalty for breaking it is not a
bad quarter. GST misclassification is assessed retroactively on gross value
with interest and penalty, and attaches to directors personally.

## 1. The three instincts that prompted this

**"Customers send images and a price they want."** This breaks hard rule #1
outright, and MODEL.md §12 already anticipates the exact mechanism: displaying
an asking price "invites sellers to negotiate, which breaks hard rule #1".
Reclassified as an e-commerce operator we would owe TCS and GSTR-8, pay GST on
gross rather than margin, and require every seller to hold a GST number or an
enrolment number that restricts them to intrastate supply. The last one alone
ends a pan-India catalogue.

The need underneath it is real: sellers want agency, and want to believe the
number is fair. §4 below is how to give them that without letting them price.

**"Offer both options of ship to us."** That is the instant lane. It is
already specified in MODEL.md §3 and deliberately deferred, and the schema is
already lane-aware as instructed: `lane` exists on `acquisitions`, `offer_log`
and `vendor_offers`. Today all 91 acquisitions are `patient`, 33 accepted.
Nothing needs building to keep the option open. The reason to wait is capital,
not code.

**"Keep 7 days."** Decided. The copy stays, and it matches the enforced rule
(`offer_expires_at`, swept by `sweep_expired_offers`, observed average 7.21
days).

## 2. The real degrees of freedom

The model is not one choice, it is six. Only some are contested.

| Lever | Options | Status |
|---|---|---|
| Custody timing | after sale (patient) / before sale (instant) / mixed | patient only, by choice |
| Pricing evidence | photos / in hand / both | photos only |
| Form of consideration | cash / credit / either | cash only, **underexplored** |
| Payout timing | on sale / on receipt / on acceptance | on sale |
| Who initiates | supply led / demand led | supply led, **underexplored** |
| Assortment control | open / curated / demand targeted | open |

The two marked underexplored are where the unused ideas are. Custody and
pricing are already settled by MODEL.md.

## 3. Named models, scored

**eBay, Depop, Vestiaire.** Pure agent, take rate on gross, no custody, no
price risk. This is the ECO shape. Forbidden, and already rejected in §12.

**ThredUp and consignment generally.** Also agent. The seller retains title
until sale and receives a share. Forbidden for the same reason, and worth
naming because it is the default mental model for resale and someone will
propose it again.

**StockX.** A bid/ask exchange, and a broker rather than an owner. It also
needs an order book, which requires fungible goods. A used jacket in a
specific condition is one of one and has no order book, ever. Unworkable
independent of the tax question. **Worth borrowing:** the post-sale ship
window backed by real penalties, which is what makes a zero-inventory promise
credible to a buyer.

**Buffalo Exchange.** Buy outright over the counter, assess on the spot, pay
immediately, own the item. This is our shape exactly, just with a shop door
instead of a courier, and it is the closest real-world analogue to the instant
lane. **Worth borrowing, and the biggest unused idea in this document:**
Buffalo pays more in store credit than in cash. See §4.

**Rebag, and Clair specifically.** Principal, owned inventory, instant
algorithmic quote from a pricing engine. This is the natural end state of the
offer engine in MODEL.md §4, and the fundable version of this company:
the dataset of offers made, accepted, declined and realised is the asset.

**Trove, Archive, brand-operated resale.** Run resale as a service for brands.
A different company with a different sales motion, GST-clean either as
principal or as software. Real, fundable, and not now.

## 4. Hybrids worth testing, all compliant

Each of these keeps the four hard rules intact. Each needs counsel sign-off
before it ships, consistent with MODEL.md §14.

**H1. Credit above cash.** Offer ₹X in cash or ₹X plus 25 to 35 percent as
zarketplace credit. Both are fixed rupee amounts, both are set by us, neither
is a share of resale, so no hard rule moves. Effects: less cash out per
intake, a seller converted into a buyer at near-zero CAC, and a better
effective margin on anyone who takes credit. This is the single highest
leverage idea here and nothing in the schema supports it yet (no credit table,
no credit column on `profiles`). Open question for counsel: whether credit as
consideration disturbs the Rule 32(5) margin scheme.

**H2. Two fixed offers on one item.** Patient ₹600 or instant ₹400, both ours,
both binding, seller picks. This is the compliant answer to "sellers want
agency": the choice is real and felt, and no price is named by the seller.
MODEL.md already sets the spacing rule, that the gap must be meaningful but
not so wide that patience always wins.

**H3. Valuation as the top of the funnel.** "Find out what we will pay for
this" as a product in its own right, not a checkout step. Fully compliant,
because the number is our offer. It is also the best SEO surface we have, it
matches the brand-name query strategy in §11, and every submission feeds the
pricing dataset whether or not it converts. Zero capital.

**H4. Seller reliability tiers.** The patient lane's actual failure mode is a
seller who does not ship after a buyer has paid. Proven sellers earn better
offers and faster payout. This adjusts our offer, not their share, so it is
compliant, and it is StockX's penalty idea in a positive register. MODEL.md
§13 step 5 wants one deliberate failure observed before buyer ads; this is
what to build with what that teaches.

**H5. Demand-led intake.** Let buyers register what they are hunting, then
target intake and price against real demand. Solves the cold start on both
sides at once and is the genuinely new idea in this list. Also the strongest
answer to "how do we stay fresh" without manufacturing scarcity.

**H6. Drops and capsules.** Curated, editorial, time-bound. Cheap way to make
a one-of-one catalogue feel alive.

## 5. Fundability

Being a principal books gross revenue against a thin margin, which reads worse
than a marketplace take rate on a first glance at the P&L. That is a narrative
problem, not an economics problem, and it is answered with sell-through and
spread rather than GMV.

The patient lane is capital-light, which is the correct shape to raise a first
round against. The instant lane consumes working capital and turns this into
an inventory business, which needs debt rather than equity and should not lead
the story.

Metrics that would actually move a term sheet: sell-through percentage, days
to sale, absolute spread per item against the ~₹450 target in §11, intake CAC,
offer acceptance rate, repeat seller rate, and ship-failure rate.

The honest current position: 111 listings, 35 orders, 91 acquisitions from 38
vendors, and MODEL.md §13 is right that our own listings do not test lane
split, seller reliability or condition mismatch, because we are both parties.
There is not yet enough evidence to choose between these models on data.

## 6. Recommendation

Do not change the model. It is correct, it is defensible, and the constraint
is doing useful work.

In order: H3 because it costs nothing and compounds, H1 because it is the
largest unexplored lever, H4 before any buyer advertising, and the instant
lane only once there are roughly 200 sold listings, as §4 already says.
