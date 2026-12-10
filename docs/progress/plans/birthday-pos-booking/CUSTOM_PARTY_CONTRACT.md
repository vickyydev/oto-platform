# Custom Party at the POS: hand-over contract

Ticket: SCRUM-1200 (phase F of `PLAN.md`). Written against main `91574148e`.
Two build lanes build to this file: **APP** (everything under `apps/oto-app` and
the set-up script) and **TILL** (`packages/shared`, `apps/api`, `apps/pos`). Where
this file and `PLAN.md` differ, this file wins for the Custom Party. `CONTRACT.md`
(wave 1) and `INFLOW_CONTRACT.md` (the booking inside the till) stay in force; this
file only adds to them.

Every decision below is marked **[owner]** (the owner's own words), **[park]** (the
park's description of the Custom Party) or **[lead]** (the lead's reading, for the
owner to confirm; section 9 asks each one).

## 0. The rule behind every decision

The Custom Party is built as **a party like the three fixed ones**, made from a
fourth birthday package whose prices are set per party. Nothing in the calendar,
the BEO, arrivals, deposits, approvals, the settlement or the reports learns a new
kind of record. Where the park's description and how the park really runs could
differ, or the description says a point is unconfirmed, the build gives staff a
field they can correct and lists the point; it never builds a refusal or an
automatic money rule on it.

## 1. What a Custom Party is in the data

**D1.1 [lead] A Custom Party is a birthday party with the Custom Party package.**
- `core_events.event_type = 'birthday'`, made by the same `POST /api/directory/party-bookings`
  as the fixed packages (`CONTRACT.md` 3.1), so the overlap count, the fourth-party
  approval, the booking number, the "who pays for guests' orders" answer, the
  required phone, Pending deposit / Confirmed, the deposit and its slip work with
  no change.
- Its package is one `birthday_package_templates` row per tenant, made by the set-up
  script (section 2.3): name `Custom Party`, `pricing_mode = 'custom'` (a value the
  OTO App's package settings already offer: "Custom"), `base_price`,
  `price_weekday`, `price_weekend` = 0, `kids_included = 0`, `adults_included = 0`,
  `socks_included = 0`, `hours = 3`, no set menu, `branch_id null`. A template is
  a Custom Party template **only** by `pricing_mode = 'custom'`, never by its name.
- Applied with `applyPackageSnapshot` as every package is, so the party has a
  `beo_package_snapshots` row: the BEO's package module, `otoapp_v.event_packages`,
  the kitchen plan and the settlement read it at once.
- Reason: the settlement composer, arrivals, the plan view and the BEO already
  carry a party with a package snapshot of any prices. A party with no package
  cannot be settled (`PARTY_NO_PACKAGE`), so "no package and its own lines" would
  mean a second settlement path. This choice changes the least.

**D1.2 [lead] Where each kind of line is stored (one store per kind, never two).**

| Category (the park's word) | Stored in | How the settlement reads it today |
|---|---|---|
| Admission: kids | the snapshot: `extra_child_weekday` = `extra_child_weekend` = the kid's unit price; `kids_included 0`; `core_events.num_children` | every kid is an `extra_children` admission line at that price: a ticket line, so bands |
| Admission: adults | the snapshot: `extra_adult_weekday` = `extra_adult_weekend` = the adult unit price; `adults_included` = the free adults; `core_events.num_adults` | the `guests` line: free adults at ฿0, the rest at the adult unit price |
| Programs | `beo_entertainment_selections` (one row per programme; `template_id` = the programme in `entertainment_package_templates`, `price` = the line's agreed or catalogue price) | `entertainment` lines, and their extra children as today |
| Decoration, Reservations, Shop (not socks), anything typed | `beo_package_snapshot_items`: `included false, billable true` for a paid line; `included true, unit_price 0` for a line "free as agreed" | `add_on` lines at `qty × unit_price`; a free line prints as a ฿0 included line |
| Shop: socks | the snapshot's `socks_included` (free pairs as agreed); paid pairs are counted at settlement as for every party | the existing socks rule (Regular Socks shelf) |
| Food & Drinks | the BEO kitchen plan, as EXTRA lines with the till product's code and an entered price (the same `add` change the till's kitchen-plan editor sends, `tillKitchenChangeSchema`) | `partyExtraChargesOf`: an EXTRA line is charged at its entered price (SCRUM-906) and printed on the kitchen and bar slips |

Socks are never a shop add-on line, so they can never be charged twice (once as an
add-on and once by the settlement's socks count).

**D1.3 [lead] The line shape** (`packages/shared/src/custom-party.ts`, new):

```ts
export const CUSTOM_PARTY_CATEGORIES = ['admission', 'programme', 'decoration', 'food', 'reservation', 'shop', 'other'] as const;
export const CUSTOM_PARTY_SOURCE_KINDS = [
  'ticket_package',          // a kid's admission: pos.ticket_package.id
  'adult_entry',             // an adult's admission: the kid ticket's adult rule (ref = the same ticket_package.id)
  'entertainment_template',  // a programme: entertainment_package_templates.id
  'package_line_template',   // a decoration or a reservation: package_line_item_templates.id of the Custom Party template
  'menu_product',            // food or drink: the till product's id (its code goes to the kitchen plan)
  'shop_product',            // a shop item: the till product's id
  'typed',                   // a line with no catalogue item: ref null
] as const;
export const CUSTOM_PARTY_PRICE_BASES = ['catalogue', 'agreed', 'free'] as const;

export const CustomPartyLineSchema = z.object({
  /** Minted by the till; the same id again is the same line (replay and later changes). */
  id: z.string().uuid(),
  category: z.enum(CUSTOM_PARTY_CATEGORIES),
  /** For admission only: who the line is for. */
  audience: z.enum(['kids', 'adults']).optional(),
  source: z.object({ kind: z.enum(CUSTOM_PARTY_SOURCE_KINDS), ref: z.string().min(1).max(200).nullable() }).strict(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(0).max(10_000),
  /** What one costs on this party, satang. */
  unitSatang: z.number().int().min(0).max(CUSTOM_PARTY_UNIT_MAX_SATANG),
  priceBasis: z.enum(CUSTOM_PARTY_PRICE_BASES),
  /** The catalogue's price for the party's date and rate when the line was priced; null for a typed line. */
  catalogueUnitSatang: z.number().int().min(0).nullable(),
  /** quantity × unitSatang; checked by the api, never trusted. */
  totalSatang: z.number().int().min(0),
  note: z.string().trim().max(500).nullable().optional(),
  /** Read only: who set an agreed or free price (the POS account's name, or the BEO user's). */
  priceSetByName: z.string().nullable().optional(),
}).strict();
```

- `CUSTOM_PARTY_UNIT_MAX_SATANG = 20_000_000` (฿200,000 per unit) and a whole
  party's lines at most ฿2,000,000: bounds against a typo, nothing more.
- `priceBasis 'catalogue'`: the api prices the line itself from the catalogue for
  the party's date and guest rate and refuses a different `unitSatang`
  (`CUSTOM_PARTY_PRICE_CHANGED`, 409, with the api's figure, so the till shows it).
  `'agreed'`: staff typed the price; the api keeps it and records who typed it.
  `'free'`: `unitSatang` must be 0.
- **Agreed prices are kept on the booking and never re-priced** [park]: every price
  is copied onto the party's own rows (the snapshot, its items, the selections, the
  kitchen lines). A later catalogue change touches no booked party. A party moved to
  another date keeps its prices; staff change a line if the price should follow.

**D1.4 [lead] Additive columns that hold where a line came from** (APP, migration
`apps/oto-app/migrations/0076_custom_party_lines.sql`; null on every other party):

```sql
ALTER TABLE beo_package_snapshots ADD COLUMN IF NOT EXISTS custom_party jsonb;
ALTER TABLE beo_package_snapshot_items
  ADD COLUMN IF NOT EXISTS pos_line_id uuid,
  ADD COLUMN IF NOT EXISTS line_category text,
  ADD COLUMN IF NOT EXISTS source_kind text,
  ADD COLUMN IF NOT EXISTS source_ref text,
  ADD COLUMN IF NOT EXISTS price_basis text CHECK (price_basis IS NULL OR price_basis IN ('catalogue','agreed','free')),
  ADD COLUMN IF NOT EXISTS catalogue_unit_price integer CHECK (catalogue_unit_price IS NULL OR catalogue_unit_price >= 0),
  ADD COLUMN IF NOT EXISTS price_set_by_name text;
ALTER TABLE beo_entertainment_selections
  ADD COLUMN IF NOT EXISTS pos_line_id uuid,
  ADD COLUMN IF NOT EXISTS price_basis text CHECK (price_basis IS NULL OR price_basis IN ('catalogue','agreed','free')),
  ADD COLUMN IF NOT EXISTS catalogue_unit_price integer CHECK (catalogue_unit_price IS NULL OR catalogue_unit_price >= 0),
  ADD COLUMN IF NOT EXISTS price_set_by_name text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_beo_snapshot_items_pos_line ON beo_package_snapshot_items (snapshot_id, pos_line_id) WHERE pos_line_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_beo_entertainment_selections_pos_line ON beo_entertainment_selections (event_id, pos_line_id) WHERE pos_line_id IS NOT NULL;
```

`beo_package_snapshots.custom_party` holds the admission and the guest rate:

```json
{
  "guestRate": "thai | expat | tourist (a crm tier code)",
  "rateMode": "weekday | weekend (the party date's, when priced)",
  "kids":   { "lineId": "uuid", "ticketPackageId": "uuid", "name": "Full Day Pass", "unitSatang": 72000, "priceBasis": "catalogue", "catalogueUnitSatang": 72000, "priceSetByName": null },
  "adults": { "lineId": "uuid", "name": "Adult entry", "unitSatang": 50000, "priceBasis": "catalogue", "catalogueUnitSatang": 50000, "freePerKid": 1, "priceSetByName": null },
  "foodLineIds": ["uuid of each kitchen line the booking added"]
}
```

No migration in `packages/db`: the platform stores no new rows (the party is the
OTO App's; the audit row is the api's). The view `otoapp_v.event_packages` is
**not** changed.

## 2. The builder's steps on the till

**D2.1 [park] The steps**, inside the existing booking (`BirthdaySaleFlow.tsx`):
Date and time → Package (Custom Party is the fourth card, after the three fixed ones;
it comes from the same package list because its template is active) → **Build** (new
step, only when the chosen package has `pricingMode 'custom'`) → Host and guests →
Summary → Booked (and the optional deposit, unchanged). `BirthdaySaleStep` gains
`'build'`; the step bar shows "Build the party" between Package and Host and
guests for a Custom Party only.

**D2.2 [park] The guest rate comes first** in the Build step: three buttons, Thai,
Expat, Tourist (the till's tier codes and names, read from the tiers the till
already loads; the default is Tourist, as at the counter). Changing the rate
re-prices every `catalogue` line and leaves `agreed` and `free` lines as they are.

**D2.3 What each category offers tonight.** The Build step is a category list on the
left and the chosen category's items on the right (as the till's menu), with the
party's lines in the right-hand order panel (`BirthdayOrderPanel.tsx`). Items:

| Category | From data that EXISTS | Needs new catalogue data (set-up script, 2.4) |
|---|---|---|
| Admission: kids [park] | the branch's ticket packages `Full Day Pass` and `Eat & Play Kids Pass` (the till's loaded catalogue): the kid price for the guest rate and the party date (`priceForTier`). One kid ticket per party in this version [lead] | nothing |
| Admission: adults | the chosen kid ticket's own adult rule for the guest rate (`resolveAdultLine`'s rule): Full Day gives ฿350 weekday / ฿500 weekend for Tourist and Expat, and for Thai one free adult with the rest at ฿350 / ฿500, which is what the park's description says [park]. Eat & Play's rule today is ฿350 at every rate and day, with no free adult (section 9, Q3) | nothing: the 350 / 500 price already exists as the Full Day adult rule. The adult unit price is a field staff can change ("agreed") |
| Programs | `entertainment_package_templates` of the tenant (games, shows, workshops, their category, price, unit and `price_is_from`), read through the directory (7.4). A programme marked "from" opens with the price box empty and must be typed | nothing; a programme that is missing is added in the OTO App's entertainment settings as today |
| Decoration | — | the Custom Party template's add-on lines `Decoration Classic` ฿4,000 and `Decoration PRO` ฿8,900 |
| Food & Drinks | the till's menu: the Party tab first, then Food, Drinks, Special (the products the till already sells, with their codes and prices for the date) | nothing |
| Reservations | — | the Custom Party template's add-on lines `Table Reservation` ฿3,000, `Private Zone` ฿3,000, `Adult Table` ฿5,000 (description "up to 10 adults"). No F&B credit on them (D4) |
| Shop | socks (free pairs as agreed; paid pairs at settlement as for every party); the till's shop products (balloons and other items) at their price | nothing |
| Other | a typed line: name, quantity, price | nothing |

Every item can be added free ("Free as agreed") or at a typed price ("Agreed price"),
beside its catalogue price, so "free or paid as agreed" needs no rule [park].

**D2.4 The set-up script** (APP lane writes it, nobody runs it tonight):
`tools/data/custom-party-setup.mjs`, against the OTO App database named by
`--database-url` (never a default), `--tenant <id>` required, `--dry-run` prints
what it would do and writes nothing. Safe to run twice: it finds the tenant's
template with `pricing_mode = 'custom'` and name `Custom Party` and updates it,
else creates it (D1.1 values), and upserts its five add-on lines by label:
`category` `decoration` / `reservation`, `included false`, `qty_default 0`,
`qty_editable true`, `billable_by_default true`, `default_unit_price` in satang
(400000, 890000, 300000, 300000, 500000), `fnb_credit NULL`, `prints_voucher false`,
`price_is_from false`. It refuses (and the dry run reports) a tenant that already
has another active template with `pricing_mode = 'custom'`. Prices stay editable
in the OTO App's package settings afterwards.

**D2.5 [owner] Host and guests, Summary.** The Host and guests step is the existing one
(phone required, the required "Who pays for what guests order during the party?",
host, child, note). For a Custom Party the kids and adults counts are the
admission lines' quantities, set in Build and shown read-only here with a "Change"
link back to Build. The Summary lists every line (name, quantity × unit, total) and
Total, Paid, Balance as today; the display gets the same lines through the
existing `lines: [{ label, amountSatang }]` of `birthdayDisplayCartOf` (no new
display kind, no box change).

## 3. Prices and rules built now (plain arithmetic)

**D3.1 [park] Kids**: `unitSatang = priceForTier(ticket, guestRate, rateMode(partyDate))`,
`rateMode` by `rateModeOf` (Saturday, Sunday or a branch holiday is the weekend), the
one rule the party settlement already uses. Quantity = kids booked.

**D3.2 [park] Adults**: the kid ticket's adult rule for the guest rate:
`set_price` → that price for the day; `same_as_kid` or no rule → the kid's unit
price; `free_adults` → its overflow price for the paid adults.

**D3.3 [lead] Free adults at the Thai rate.** An **eligible kid** is a kid booked on a
ticket whose adult rule for the guest rate is `free_adults`; each one frees
`freeAdults` adults (1 on the Full Day Pass today). `adults_included` on the snapshot
= `min(adults booked, eligible kids × freeAdults)`. The rule is read from the
ticket's data, never from code, so an administrator changes it in the ticket's
adult rules. A Tourist or Expat party has no free adult unless its ticket's rule
gives one. When the kids or adults change later (5.3), the api works it out again.

**D3.4 [lead] Agreed prices** (programme upgrades, "as agreed" items, any line): staff
type a price in baht; the till sends it as `priceBasis 'agreed'`; the api keeps it,
bounded by D1.3, and records the account that typed it (`price_set_by_name` on the
row, the account id in the audit row). Anyone who may book a party may type one
(`pos:party:book`) in this version (section 9, Q6).

**D3.5 [park] Nothing is charged twice.**
- Admission is only in the snapshot's counts and prices; never also a line.
- Socks only through `socks_included` and the settlement's socks count.
- Food & Drinks only as kitchen-plan EXTRA lines; never also an add-on line.
- The package line is ฿0 (`Custom Party`), so the package fee is never charged.
- The api refuses a build with two lines of the same `id`, or a `menu_product`
  line outside the `food` category (`CUSTOM_PARTY_LINE_INVALID`, 422, naming the line).

## 4. Not automatic in this version

**D4.1 [owner] No food credit is created or spent, no minimum spend is enforced, no
adult charge is waived by restaurant spending.** The owner ruled that food credit
comes from products (reservations, paid adult entry, Eat & Play) and waits for the
accountant.
- The Custom Party template's add-on lines carry `fnb_credit NULL`, so the settlement
  grants no credit for them (`partyLineCreditSatang` reads 0). Note for the lead: the
  view reads `fnb_credit` from the **template line** at settlement time, so setting a
  credit on those lines later would grant it on parties already booked. That is the
  switch the accountant's decision would use; until then nobody sets it.
- The fixed packages keep the credit their add-ons grant today (the reserved table,
  the private zone): unchanged.

**D4.2 [lead] What the till shows instead**, on the Build step's order panel, the
Summary and the party page, in muted text under the total:

> Food credit is not applied yet. These would count once the accountant confirms:
> paid adult entry ฿1,750 · reservations ฿5,000 · Eat & Play ฿0.

The amounts come from `customPartyCreditPreviewOf(lines)` in
`packages/shared/src/custom-party.ts`: the paid adults' total, the reservation
lines' total, and the kids' total on a ticket whose `creditRule` is not null. It is
shown, never stored, never charged. Staff who agree a minimum spend with the host
type it in the booking note, and settle by hand as they do today.

## 5. The day of the party

**D5.1 [owner] Arrivals and wristbands: unchanged.** "Issue Kids Band" and "Issue Adult
Band" on the party page, one band per guest (`party-arrivals.ts`). Booked counts
come from the admission quantities (`core_events.num_children` / `num_adults`). A
kid beyond the booked count is charged at the party's own kid unit price and an
adult at its adult unit price, at settlement, because every kid of a Custom Party is
an `extra_children` line and every paid adult an extra adult [lead]. The bands are
valid the full day (wave 1 decision 7).

**D5.2 [owner] Tab and guest orders: unchanged.** Orders by party band and the party's
tab work as for every party; the stored answer to "Who pays for what guests order
during the party?" is shown and applied as wave 2 says, nothing else.

**D5.3 [park] Changing lines until the bill is settled.** The party page shows
"Change lines" for a Custom Party (a party whose plan's package `templateId` is the
Custom Party template, read through 7.3). It opens the same Build screen on the
party's lines. Staff add, change and remove programme, decoration, reservation,
shop and typed lines and change the admission (kid ticket, guest rate, counts,
unit prices) until the party's settlement is live (`partySettlementLive`): then the
api refuses with `PARTY_CUSTOM_LINES_SETTLED` (409, "This party's bill is settled.
Add anything more on an additional bill.") and the existing additional bill takes
over. Every change is one audit row (`party.custom_lines.change`, the lines before
and after, who, where). Food & Drinks after booking change through the existing
kitchen-plan editor (a manager's, `pos:party:kitchen_update`) or are ordered on the
party's tab, as for every party [lead]: this keeps the kitchen plan's own
permission.

**D5.4 [owner] The settlement: the bill is the lines, minus the deposits.** Settle
party works as today: the package line `Custom Party ฿0`, the admission lines, the
programmes, the add-ons, the kitchen plan's EXTRA lines, the deposit recorded as
paid in advance, the balance taken at the till. One change of words only, in
`party-settlement.ts`: for a package with `kidsIncluded 0` and a ฿0 package price
(the Custom Party; no fixed package matches), the admission labels read
`{ kids: 'Child', adultsFree: 'Adult (free with a child)', adultsPaid: 'Adult' }`
instead of the package words. No other line, amount or rule of the settlement changes.

**D5.5 [owner] The deposit slip and the receipt** name the party as
`Custom Party` (the package name both already print) and the receipt names each line
by its own name, as the settlement's lines already are. No change to the slip.

## 6. The OTO App side

**D6.1 [lead] The calendar** shows the event's title, so a Custom Party is titled
`"<child>'s Custom Party"`, else `"Custom Party – <host>"`, else `"Custom Party"`
(`bookingTitleOf` gains `custom?: boolean`; the three fixed packages keep their
titles). Its Pending deposit / Confirmed marker is unchanged.

**D6.2 [lead] The BEO** shows a Custom Party as any party: its package module shows the
package `Custom Party` and its lines (snapshot items with quantity and price), the
programmes in its entertainment selections, the food and drinks in its kitchen plan
(EXTRA lines), and the slips print them as any party's. One addition, read-only: a
line with `price_basis 'agreed'` or `'free'` shows "Agreed price, set by <name>" or
"Free as agreed" under it.

**D6.3 [lead] Corrections in the BEO: only what the BEO already allows** (the smaller
choice). A manager changes a line's quantity, price or billable flag through the
existing `PATCH /api/beo/events/:eventId/package-snapshot/items/:itemId`, and a
programme through the existing entertainment selection routes. When such a change
alters the price of a Custom Party line, the route sets `price_basis 'agreed'` and
`price_set_by_name` to the BEO user's name (a few lines in
`birthday-package-routes.ts`). Adding or removing lines is done at the POS (5.3).
The BEO must never re-apply the package on a Custom Party: re-applying it would wipe
its lines, so the package module's "apply package" is refused for a party whose
snapshot has `custom_party` set (409, "This Custom Party was built at the POS.
Change its lines there.").

**D6.4 [lead] The kitchen plan** gets a Custom Party's food and drinks as EXTRA lines
with the till product's code and the entered price, through the same function the
till's kitchen-plan edit uses (`applyTillKitchenEdit` in `server/lib/tillKitchenEdit.ts`,
`by = { name: <createdByName>, role: 'Booking at the POS' }`), inside the create
transaction. The kitchen slips, the BEO's food window and the settlement read them
as they read any EXTRA line. A Custom Party's adults' food mode starts `unset`, as
any new party's.

## 7. The seam

### 7.1 Packages: the Custom Party in the list (APP → TILL)

`GET /api/directory/birthday-packages` (`CONTRACT.md` 3.2): each package gains
`"pricingMode": "fixed" | "custom"` (`custom` when `pricing_mode = 'custom'`, else
`fixed`) and `"addOns": [{ "templateLineId", "label", "category", "unitSatang", "priceIsFrom" }]`
(the template's lines with `included false`, ordered by `sort_order`; `[]` for the
fixed packages is allowed). The api's `GET /parties/booking/packages` passes both
through: `PartyBookingPackageSchema` gains `pricingMode: z.enum(['fixed','custom']).default('fixed')`
and `addOns: z.array(...).default([])`, so an app without the change reads as today.

### 7.2 Create (TILL → APP)

POS → api: `POST /parties/bookings` (unchanged route, permission, idempotency by `id`,
audit `party.booking.create`). `PartyBookingBodySchema` gains, optional:

```json
"custom": {
  "guestRate": "thai",
  "lines": [ CustomPartyLine, ... ]
}
```

- Required when the package's `pricingMode` is `custom` (`PARTY_CUSTOM_BUILD_REQUIRED`,
  422); refused with a fixed package (`PARTY_CUSTOM_BUILD_NOT_CUSTOM`, 422).
- Exactly one admission line with `audience 'kids'` (quantity ≥ 1, source
  `ticket_package`) and one with `audience 'adults'` (quantity ≥ 0, source `adult_entry`).
  `kids` and `adults` of the body are ignored for a Custom Party: the counts are the
  admission quantities.
- The api reads each `catalogue` line's price itself (the ticket package and tier for
  admission; `pos.product` for menu and shop products; the app's list for
  programmes and template add-ons), applies D3.1 to D3.3, checks the bounds, works
  out `adultsIncluded` and `totalSatang`, and sends the app the priced build.

api → app: `POST /api/directory/party-bookings` (unchanged route) gains, optional:

```json
"custom": {
  "guestRate": "thai",
  "rateMode": "weekday",
  "kids":   { "lineId", "ticketPackageId", "name", "quantity", "unitSatang", "priceBasis", "catalogueUnitSatang", "priceSetByName" },
  "adults": { "lineId", "name", "quantity", "unitSatang", "priceBasis", "catalogueUnitSatang", "freePerKid", "included", "priceSetByName" },
  "socksFree": 0,
  "items": [ { "lineId", "category", "sourceKind", "sourceRef", "label", "quantity", "unitSatang", "priceBasis", "catalogueUnitSatang", "note", "priceSetByName" } ],
  "programmes": [ { "lineId", "templateId", "name", "unitSatang", "priceBasis", "catalogueUnitSatang", "note", "priceSetByName" } ],
  "food": [ { "lineId", "list": "food" | "bar", "name", "productCode", "quantity", "unitSatang", "note" } ]
}
```

The app, in the create transaction: refuses `custom` unless the template's
`pricing_mode = 'custom'` (`422 custom_not_custom_package`) and refuses a custom
template without `custom` (`422 custom_build_required`); applies the snapshot;
writes the snapshot's admission fields (D1.2), `custom_party` (D1.4),
`num_children` / `num_adults` from the quantities; one snapshot item per `items`
entry (a `package_line_template` entry also sets `source_template_line_item_id`);
one entertainment selection per programme (one row per session: a programme
booked twice is two lines); the food lines through `applyTillKitchenEdit`. A
replay with the same body answers the stored party as today; the same id with
another `custom` is `409 id_in_use`.

The response is unchanged (`CONTRACT.md` 3.1); the api's answer gains
`"totalSatang"`, the lines' total, so the deposit step shows Balance.

### 7.3 Read the lines (TILL → APP)

POS → api: `GET /parties/:id/custom-lines?branchId=` (permission `pos:event:read`,
the party page's own) → `200 { "eventId", "guestRate", "rateMode", "lines": [CustomPartyLine], "totalSatang", "settled": boolean, "creditPreview": { "adultsSatang", "reservationsSatang", "eatAndPlaySatang" } }`,
`404 PARTY_NOT_CUSTOM` for a party that is not a Custom Party.

api → app: `GET /api/directory/party-bookings/:id/custom-lines` (auth `events:write`,
tenant-bound) → `200 { "custom": <the same shape as 7.2's custom, read back from the
rows, with each row's current quantity and price and its price_set_by_name> }`,
`404 event_not_found`, `404 not_custom_party`. Food lines are read back from the
kitchen plan by the ids in `custom_party.foodLineIds`; a food line a manager since
removed is absent.

### 7.4 Programmes to choose from (TILL → APP)

`GET /api/directory/entertainment-options` (auth `events:write`, tenant-bound) →
`200 { "options": [{ "templateId", "name", "category", "unitSatang", "unit": "session|piece|hour|null", "priceIsFrom", "durationMinutes", "maxKids", "extraChildSatang" }] }`,
active rows of the tenant ordered by `sort_order, name`. The api serves it to the POS
as `GET /parties/booking/programmes?branchId=` (permission `pos:party:book`).

### 7.5 Change lines (TILL → APP)

POS → api: `PUT /parties/:id/custom-lines` (permission `pos:party:book`, target the
body's `branchId`; idempotent by `changeId`; audit `party.custom_lines.change` with
the lines before and after):

```json
{ "branchId": "uuid", "changeId": "uuid", "guestRate": "thai",
  "lines": [ CustomPartyLine, ... ] }
```

The body is the party's **whole** set of non-food lines after the change (admission
included); a line absent from it is removed. The api refuses when the settlement is
live (`PARTY_CUSTOM_LINES_SETTLED`, 409), prices the lines as 7.2, and answers
`200` with 7.3's shape.

api → app: `PUT /api/directory/party-bookings/:id/custom-lines` with
`{ "changeId", "custom": <7.2's custom without "food">, "by": { "name" } }`: in one
transaction it rewrites the snapshot's admission fields and `custom_party`, the
snapshot items that carry a `pos_line_id` (upsert by it; delete those absent; items
without a `pos_line_id` are never touched), the entertainment selections that carry a
`pos_line_id` (the same), and `num_children` / `num_adults`; a replay of the same
`changeId` answers the stored state. `404 not_custom_party`.

### 7.6 The api's directory client

`OtoAppDirectory` gains, in its own block at the end (optional as the neighbours):
`listEntertainmentOptions?()`, `readCustomPartyLines?(eventId)`,
`changeCustomPartyLines?(eventId, body)`. `DirectoryBirthdayPackage` gains
`pricingMode?` and `addOns?`.

### 7.7 Files each lane creates (one creator per file)

| Lane | New files |
|---|---|
| APP | `apps/oto-app/migrations/0076_custom_party_lines.sql` (+ its `meta` journal entry, `when` = the current time in ms); `apps/oto-app/server/directory/customPartyLines.ts` (build, read and change services); `apps/oto-app/server/directory/customPartyRoutes.ts` (7.3, 7.4, 7.5 routes, mounted in `server/routes.ts` after the party booking router); `apps/oto-app/shared/customPartyTitle.ts` only if `bookingTitleOf` cannot take the flag in place; `tools/data/custom-party-setup.mjs`; its checks `apps/oto-app/tests/custom-party*.check.ts` |
| TILL | `packages/shared/src/custom-party.ts` (+ its export line in `packages/shared/src/index.ts`) and `packages/shared/src/custom-party.test.ts`; `apps/api/src/services/custom-party.ts` (pricing and the two calls); `apps/api/src/routes/custom-party.ts` (7.3, 7.4, 7.5 routes); `apps/api/test/custom-party*.test.ts`; `apps/pos/src/components/parties/booking/custom/CustomPartyBuilder.tsx`, `custom/CustomPartyCategoryList.tsx`, `custom/CustomPartyLineRow.tsx`, `custom/customPartyDraft.ts` (+ test), `custom/customPartyApi.ts`; `apps/pos/src/components/parties/CustomPartyLinesWindow.tsx` (Change lines on the party page) |

### 7.8 Existing files that change (one owner each)

| File | Owner | Change |
|---|---|---|
| `apps/oto-app/server/directory/partyBookings.ts` | APP | `createPartyBooking` takes `custom`; `listBirthdayPackages` adds `pricingMode` and `addOns`; `bookingTitleOf` takes `custom` |
| `apps/oto-app/server/directory/partyBookingRoutes.ts` | APP | the create body's schema gains `custom` (strict) |
| `apps/oto-app/server/db/coreSchema.ts` | APP | the D1.4 columns on the three tables, appended to each table's columns |
| `apps/oto-app/server/birthday-package-routes.ts` | APP | D6.3: the item PATCH records the basis; apply-package refuses a Custom Party |
| `apps/oto-app/server/routes.ts` | APP | one `app.use(...)` line |
| BEO package module component under `apps/oto-app/client/src/components/beo/` that lists snapshot items | APP | the D6.2 read-only line |
| `packages/shared/src/party-booking.ts` | TILL | `custom` on the body, `pricingMode` / `addOns` on the package, `totalSatang?` on the answer, the new refusal words |
| `apps/api/src/services/party-booking.ts` | TILL | the custom path of `createPartyBooking` and `packageAtRate` |
| `apps/api/src/services/otoapp-directory.ts` | TILL | 7.6, its own block |
| `apps/api/src/services/party-settlement.ts` | TILL | D5.4 labels only |
| `apps/api/src/routes/party-bookings.ts` | TILL | nothing beyond the schema it imports |
| `apps/pos/src/components/parties/booking/BirthdaySaleFlow.tsx` | TILL | the `build` step entry and its render branch: a small, local insert |
| `apps/pos/src/components/parties/booking/birthdaySaleStore.ts` | TILL | `'build'` in `BirthdaySaleStep`, `custom` on the state |
| `apps/pos/src/components/parties/booking/bookingDraft.ts` | TILL | `bookingBodyOf` carries `custom`; `bookingSummaryOf` lists the lines |
| `apps/pos/src/components/parties/booking/BirthdayOrderPanel.tsx` | TILL | lists the custom lines and the D4.2 line |
| `apps/pos/src/components/parties/PartyDetail.tsx` | TILL | the "Change lines" button and the D4.2 line |
| generated api types (`pnpm api-types:generate`) | TILL | regenerated and committed |

The iPad mini lane edits the booking components tonight: TILL's edits in them are
additive and local (new files for the new step; no reformatting, no moving code).
Every new screen fits and scrolls inside its own areas at 1133 × 660.

### 7.9 Permissions

No new permission. Book and change lines: `pos:party:book`. Read lines:
`pos:event:read`. Food after booking: `pos:party:kitchen_update` (existing).

## 8. What must not change, and the tests that prove it

Unchanged, each by its existing tests (run by the lane that touches the module):

| Behaviour | Tests |
|---|---|
| The three fixed packages: list, price for the date, booking, title, label | `apps/api/test/party-booking.test.ts`, `party-booking-read.test.ts`, `party-booking-confirmation.test.ts`; `packages/shared/src/party-booking*.test.ts`; `apps/oto-app/tests/directory-party-booking.check.ts`; `apps/pos` booking tests (`bookingDraft`, `birthdaySaleStore`, `birthdayDisplayCart`) |
| Fourth-party approval, approvals | `apps/api/test/approval-requests*.test.ts`; `apps/oto-app/tests/approval-requests.check.ts` |
| Deposits (cash, card, QR), the deposit slip, Pending / Confirmed | `apps/api/test/party-counter-deposit.test.ts`, `party-deposit*.test.ts`, `party-deposit-slip*.test.ts` |
| Arrivals and bands | `apps/api/test/s1200-party-arrivals.test.ts` |
| Settlement, additional bills, receipts, tab, guest orders | `apps/api/test/party-settlement.test.ts`, `s1200-party-settlement-bands.test.ts`, `party-additional-bill*.test.ts`, `party-tab*.test.ts`, `party-guest-order*.test.ts`; `packages/shared/src/party-settlement*.test.ts` |
| The kitchen plan and its slips, the BEO | `apps/api/test/party-kitchen-edit.test.ts`, `party-slips*.test.ts`; `apps/oto-app/tests/till-kitchen-edit.check.ts`, `kitchen-plan-view.check.ts`, `beo-kitchen-lines.check.ts`, `party-deposit-ui.check.ts`; apps/api's text pins that read `apps/oto-app` files (`apps/api/test/*review*.test.ts`) |
| The view `otoapp_v.event_packages` | not changed: no test changes |

New tests each lane adds:
- TILL shared: pricing of D3.1 to D3.3 (Thai Full Day 10 kids 15 adults on a Saturday:
  10 free, 5 at ฿500; Tourist: none free; a rate change re-prices `catalogue` lines
  only); `customPartyCreditPreviewOf`; the schema bounds.
- TILL api: a Custom Party booked end to end against a directory double: the body
  the app receives, the audit row, a replay, a refused stale catalogue price, a build
  sent with a fixed package; Change lines before settlement and refused after it;
  a settlement preview of a Custom Party (labels of D5.4, ฿0 package line, no
  credit, the deposit off the total) and the same preview of a fixed package
  **byte-for-byte as before**.
- APP: the create with `custom` writes the snapshot, items, selections, kitchen
  lines and `custom_party` in one transaction (and nothing on a refusal); the
  view `otoapp_v.event_packages` publishes the party's package, add-ons and
  entertainment; a replay; Change lines upserts and removes only `pos_line_id`
  rows; the BEO PATCH records the basis; apply-package refused on a Custom Party;
  the set-up script's dry run and its second run changing nothing.
- POS: the Build step at 1133 × 660 (a Playwright check beside the booking's own).

## 9. Open points for the owner (one line each)

1. Custom Party as a fourth birthday package whose prices are set per party, so every party screen works unchanged: agreed? (D1.1)
2. One kid ticket per Custom Party (all kids Full Day, or all Eat & Play), mixed tickets later: agreed? (D2.3)
3. Eat & Play adults are ฿350 every day with no free adult in the ticket's data, while the description says ฿350 / ฿500 and "Thai Eat & Play includes one adult": which is right? (D2.3)
4. "Eligible kid" = a kid on a ticket whose Thai adult rule frees an adult (Full Day today), one free adult per such kid: agreed? (D3.3)
5. Kids or adults beyond the booked number pay the party's own kid and adult prices: agreed? (D5.1)
6. May any booking staff type an agreed price or "free as agreed", or should a lower-than-catalogue price need a manager's approval? (D3.4)
7. A programme is one session at its price; per-programme participant counts are written in the note for now: agreed? (D2.3, 7.2)
   **Ruled 10 Dec 2026: charge extra children, and show them in the till's total before booking.** A programme whose limit the kids pass, and which has an extra-child price, carries its own line under it, `"<programme>: extra child" × (kids − limit)` at that price (source kind `programme_extra_child`, ref = the programme's line id; stored by the app as a priced snapshot item of category `programme`). It follows the kids, may be agreed or free as agreed like any line, and a programme marked free keeps its extra children at their price until the line is set. A limit with no extra-child price adds no line. The platform checks the count and the price-list figure and refuses a programme past its limit without the line. At settlement the line is charged once, as the programme's extra children, counted from the kids settled (banded on arrival, else counted at the close).
8. "Program Upgrade" on the three fixed packages (replacing the included show at an agreed price) is not part of this build: build it next? (D2.3)
9. Food credit, minimum spend and the adult charge waived by restaurant spending wait for the accountant; the till only shows the amounts that would count: agreed? (D4)
10. After booking, food and drinks change through the manager's kitchen-plan editor or the party's tab, not through "Change lines": agreed? (D5.3)
11. The BEO can change a line's quantity and price; adding or removing lines is done at the POS only: agreed? (D6.3)
12. The prices to load: Decoration Classic ฿4,000, PRO ฿8,900, Table Reservation ฿3,000, Private Zone ฿3,000, Adult Table ฿5,000 (up to 10 adults, not enforced), and a Custom Party of 3 hours: correct? (D2.4)
13. A Custom Party moved to another date keeps its agreed prices until staff change them: agreed? (D1.3)
