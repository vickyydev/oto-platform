# Tickets sold through Klook and GetYourGuide: how the POS takes them

**Status: proposal, 2 December 2026. Nothing is built. Every step waits for the owner's go.**

## 1. What was asked

The park will list two tourist tickets (2 hours and full day) on Klook and GetYourGuide once the
POS is live. At the counter, staff check the guest's voucher in the partner's own app, then issue
the ticket in the POS and choose "Klook" or "GetYourGuide" as the way it was paid.

## 2. How these partners work, in short

1. The park lists a ticket on the partner's site with its options and prices.
2. The guest buys there and pays the partner. The guest receives a voucher with a QR code and a
   booking reference.
3. At the park, staff check the voucher in the partner's own tool, which marks it as used so it
   cannot be shown twice. Then the park hands over its own ticket (here: the bands).
4. The partner keeps the guest's money, and later pays the park the ticket price less its
   commission by bank transfer, with a statement listing the bookings it is paying for.

A deeper connection exists (the partner's voucher scanned straight into the park's own system,
which reports the use back). It needs a technical partnership with each partner and is not
proposed now.

## 3. What exists in the POS today (read from the code, 2 December)

- The till's payment types are a list per operator, shown on the Console's **Tenders** page.
  The kinds behind them are fixed: cash, card, QR, wallet, voucher, transfer, other.
- End of Day groups money by kind, and knows which kinds are in the drawer and which are not.
- A sale already carries a "paid online" kind of payment for bookings made on the booking site,
  which takes no money at the till. A partner ticket is the same idea with a different payer.
- **Not checked yet on staging:** whether a new payment type can be added from the Tenders page
  today, and how End of Day would show it. That check is step 1.

## 4. Proposal

1. **Two payment types, "Klook" and "GetYourGuide"**, of a new kind "paid through a partner":
   no money at the till, no drawer, never counted as cash, card or transfer.
2. **The booking reference is asked for and must be new.** Choosing either payment type asks
   for the voucher's booking reference; the same reference is refused a second time, at any
   till. Typed at first; scanned with the till's scanner if a real voucher's code turns out to
   hold the reference (seen on one sample voucher from each partner).
3. **Only the tickets the park lists there.** In the Console, each ticket says whether a partner
   payment may pay for it. The payment type covers those tickets in full and nothing else: no
   food and drink, no credit ticket, no part payment. Anything else in the same visit is a
   normal sale.
4. **The sale is recorded at the ticket's listed price**, and each partner carries its
   commission percentage in the Console, so reports show the listed price, the commission and
   the amount the partner is expected to pay.
5. **End of Day** shows Klook and GetYourGuide on their own lines, outside the drawer count.
6. **A partner report** for any period: date, receipt number, booking reference, ticket,
   listed price, commission, expected payment. It is what the park holds against the partner's
   statement, and it exports as a file.
7. **Receipt and bands as any sale.** The receipt says "Paid through Klook" with the reference.
   Gates and time on the band work as for a counter sale.
8. **Mistakes and refunds.** A same-day mistake is voided as today, which frees the reference.
   A guest's refund is the partner's to give; the till never pays one out of the drawer.

## 5. The counter, step by step

1. The guest shows the voucher.
2. Staff check it in the partner's app: it is marked used there.
3. In the POS: the ticket (2 hours or full day) and the number of guests.
4. Pay → Klook or GetYourGuide → the booking reference.
5. The bands print; the guest goes in.

## 6. What is needed from the park

- A supplier account and agreement with each partner, and each one's commission percentage.
- A phone or tablet at reception with both partner apps signed in on a shared park login.
- One sample voucher from each partner (a test booking is enough).
- The accountant's word on the tax invoice for a partner sale (who issues it, on which amount).

## 7. Decisions for the owner

- **D1.** Partner sales as payment types, as asked (recommended), or as a separate sales channel.
- **D2.** Which tickets a partner payment may pay for (asked: 2 hours and full day, tourist).
- **D3.** Record the listed price with the commission per partner (recommended), or record only
  what the partner pays.
- **D4.** The booking reference required and refused when repeated (recommended).
- **D5.** The accountant's answer on the tax invoice, before the receipt wording is fixed.
- **D6.** When: beside the current build, or after it.

## 8. Size

Small to medium: one new payment kind through the till, End of Day and reports, one Console
setting per ticket, one report. Staging first, proved with cash-free test sales.
