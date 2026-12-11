# Old flyer discounts at Central

11 December 2026 · SCRUM-1242 · Local rehearsal on `prodtoday_oldv`

All 12 printed promotion QRs matched the expected 11 types and values. Google and Instagram share one. The three restaurant offers and the automatic one-child and once-per-visit limits remain open.

## At the counter

Select the guest’s tier, focus **Redeem voucher** on the online ticket till, then scan the original flyer. Use this field for the longer flyer codes. A “one-child sale” below contains just that child’s admission. Ring other tickets separately and attach the flyer to the receipt where required. [Voucher field](../../../../../apps/pos/src/components/till/RedeemVoucher.tsx#L135) · [Scanner routing](../../../../../apps/pos/src/lib/pageScan.ts#L195)

| PDF page | Printed offer | Setup on the rehearsal copy | Cashier action |
|---|---|---|---|
| 1 | TOPS 10% off one child | 10% off tickets, lookup matched | Scan on a one-child sale. |
| 1 | TOPS 20% off one child | 20% off tickets, lookup matched | Scan on a one-child sale. |
| 2 | Central Department Store 10% off one child | 10% off tickets, lookup matched | Scan on a one-child sale. |
| 2 | Central Department Store 20% off one child | 20% off tickets, lookup matched | Scan on a one-child sale. |
| 3 | Airport ฿250 off admission or restaurant, once per visit | ฿250 off tickets, lookup matched | Check the visit and scan for admission. Refer restaurant claims to the lead. |
| 3–4 | School ฿250 off admission or restaurant, once per visit | ฿250 off tickets, lookup matched | Check the visit and scan for admission. Refer restaurant claims to the lead. |
| 4 | Google review ฿100 off admission or restaurant | Shared ฿100 ticket type, lookup matched | Check the reward and scan for admission. Refer restaurant claims to the lead. |
| 5 | Sale booth 10% off one child | Left caption, 10% off tickets, lookup matched | Scan on a one-child sale. |
| 5 | Sale booth 20% off one child | Middle caption, 20% off tickets, lookup matched | Scan on a one-child sale. |
| 5 | Sale booth 50% off one child | Right caption, 50% off tickets, lookup matched | Scan on a one-child sale. |
| 5 | Sale booth ฿200 off a child ticket | Existing ฿200 booth prize | Verify the issued slip and redeem it on a one-child sale. |
| 5 | Sale booth ฿150 off a child ticket | Existing ฿150 booth prize | Verify the issued slip and redeem it on a one-child sale. |
| 5 | Sale booth ฿100 off a child ticket | Existing ฿100 booth prize | Use the existing booth voucher on a one-child sale. |
| 5 | Sale booth buy one child ticket, get one | Existing booth offer is for 1 Hour Play | Check the issued slip and qualifying package. |
| 6 | Thai child, two hours, ฿200 including one adult | **Thai Kid Voucher 2 Hours** exists at ฿200. Its adult is priced separately. | Check the adult charge before taking payment. Retain the flyer. |
| 6 | Instagram tag, ฿100 off one child after activation | Same ฿100 ticket type as Google | Verify the tag and guest activation, then scan on a one-child sale. |
| 7 | Mascot, ฿150 off one child after activation | ฿150 off tickets, lookup matched | Verify guest activation, then scan on a one-child sale. |
| 8 | Chalong Thai child and adult, one hour, ฿200 | Not set up | Chalong only. |
| 8 | Chalong Thai one-hour buy-one-get-one, ฿350 | Not set up | Chalong only. |
| 9 | Chalong dinner invitation | Not set up | Marketing flyer. |
| 9 | Chalong free coffee or ice cream for Russian guests | Not set up | Chalong only. |
| 10 | Chalong weekday free coffee or ice cream for foreign guests | Not set up | The pictured QR opens a web link. |
| 10 | Chalong Department Store 10% off one child | Not set up | The PDF marks this offer finished. |
| 10 | Chalong Department Store 20% off one child | Not set up | Chalong only. |

## Open points

- **One child.** The percentage applies to **all paid child and adult tickets on the bill**. Putting extra tickets on separate lines still discounts them. The PDF’s TOPS backup button and Department Store button removal are checkout changes outside this import. [Ticket row matching](../../../../../packages/shared/src/discount.ts#L386) · [Pricing across the bill](../../../../../packages/shared/src/cart-totals.ts#L816)
- **Restaurant and visits.** A voucher has one target. Airport and school use their admission option here. The Google/Instagram type uses admission because a child ticket qualifies under both offers. One scan cannot distinguish the two campaigns. The owner needs to decide how to honour restaurant claims for all three flyers. The available limits count total uses or uses by an identified member. Staff still need to check airport and school use per visit. [Available targets](../../../../../packages/shared/src/voucher-promo.ts#L47) · [Limits](../../../../../apps/api/src/services/voucher-promotions.ts#L237)
- **Activation.** The original Radar in `imports/oto-radar` and the current Radar both serve reception’s existing-voucher screen at `/redeem`. It accepts a guest’s legacy six-character code from `campaign_qrs.short_code`, records redemption once and shows the campaign promotion. The till accepts the shared flyer independently. Keep the staff tag check for Instagram and require successful Radar redemption for Instagram and Mascot before scanning. Confirm the campaign pairing at the counter. [Radar screen](../../../../../apps/radar/client/src/pages/qr-redeem.tsx#L172) · [Stored guest codes](../../../../../apps/radar/shared/schema.ts#L63) · [Reuse check](../../../../../apps/radar/server/storage/campaigns.ts#L248)
- **Two vouchers.** A second scan on the same bill is refused. The first stays on the cart until removed. Combining a voucher with a promo code is also refused. The PDF’s manager exception has no override in this flow. [Till hold](../../../../../apps/pos/src/lib/tillVoucher.ts#L511) · [Second-voucher refusal](../../../../../apps/api/src/services/vouchers.ts#L1943) · [Combination check](../../../../../apps/api/src/services/vouchers.ts#L2355)
- **Booth and Thai offers.** Page 5 illustrates four additional offers with one dated booth slip. Its QR matched zero issued vouchers, fixed types or legacy print values on the copy. The four reusable flyer mappings are unverified. The Thai two-hour button exists and requires a voucher. It charges ฿200 for the child plus ฿350 weekday or ฿500 weekend for an adult. The printed offer includes that adult. [Adult pricing](../../../../../packages/shared/src/pricing.ts#L178)
- **Branch reach.** Central and Robinson Chalong share an operator. The fixed lookup filters by operator, so a future Chalong till could recognise the Central flyers. [Till lookup](../../../../../apps/api/src/services/vouchers.ts#L1621)

## Local rehearsal

Cloned `prodtoday_booth` into `prodtoday_oldv`. Each type copies the booth reference’s ฿100 cost, single-use setting, stored offline policy and empty limits and date window. The definition stores a 30-day expiry setting. The fixed-redemption path gives each new instance no expiry and the printed flyer remains reusable. [Fixed voucher issuance](../../../../../apps/api/src/services/vouchers.ts#L1651)

| Run | New types | New audit rows | Types afterwards |
|---|---:|---:|---:|
| Dry run | 11 rolled back | 11 rolled back | 9 |
| Apply | 11 | 11 | 20 |
| Second apply | 0 | 0 | 20 |

The till’s read-only query found **11/11** expected types and values, covering all 12 appearances in the PDF. All 11 audit snapshots redacted the redeemable value. All nine original definitions matched before and after, including timestamps. A changed value, another slug claiming a flyer, and a duplicated input each refused the whole batch with zero writes. Physical scans, payments and receipts were outside this database rehearsal.
