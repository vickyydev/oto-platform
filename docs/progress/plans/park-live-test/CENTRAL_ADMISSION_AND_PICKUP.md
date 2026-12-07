# Central counter admission and child pickup

The park confirmed these changes during the 7 December 2026 staging floor test.

| At the park | Required behaviour | Field evidence and work |
| --- | --- | --- |
| Drop-off form | When a missing or invalid guardian mobile blocks payment, the cashier sees why beside Continue and can open the contact editor. The guest sees that reception must correct the number. Preserve the photo, agreements and other children when the number changes. | Till 1 reported the form complete while the mobile failed validation. SCRUM-1182 passed a local test with two browser screens. Staging proof is pending. |
| Guest camera | Staff or the guest can capture the photo and the cashier can see that it arrived. | Till 1 received a real Fantech frame using direct USB in Chromium. The kiosk uses that driver and has a permission grant limited to the staging origin. Recheck the driver setting after a box installation because the installer replaces the kiosk script. A saved photo through the physical form is pending. |
| Arriving family | A successful admission payment issues the receipt and bands at the counter. The first accepted Entrance scan checks the visitor in. For supervised children it starts the stay timer. A duplicate print, scan or payment retry must not create another stay. | At 19:26 the receipt and one child band printed. The cashier's Check in now action had already set the child in park and started the timer. SCRUM-1183. |
| Future drop-off | Keep Leave as booked. Payment for a future stay keeps the child booked and defers band issue until arrival. | Confirmed by the park on 7 December. SCRUM-1183. |
| Entrance and Exit | A valid paid child band opens Entrance. A child band alone must always refuse Exit. Retain the existing pickup verification. Preserve ticket gate entitlements, expiry, refunds, repeat-scan protection and accurate counts. | The installed gate rule refuses child bands in both directions. Till 1 reported no reader heartbeats at 19:36. Verify the documented reader-to-box destination in the park's test window. SCRUM-1183. |
| Child-only pickup | For a child-only counter ticket, with or without drop-off, print a separate QR pickup slip on the receipt printer. Include all children on the sale in one staff lookup. An accompanying adult ticket, including a free adult ticket, makes it a mixed order. | SCRUM-1184. The QR should carry a lookup reference. Staff see the recorded child details and available visit or supervision status after sign-in. No physical position is inferred from the sale. Scanning for lookup leaves the gate, payment and child release unchanged. |

## Floor acceptance

Use Till 2 for cashier testing. Confirm a missing and an invalid mobile, correct each in Edit details and reach payment with the same form. With Till 1 free, capture a photo through its guest display and verify that reception receives it.

Run one arriving child with drop-off, one child without drop-off, siblings without an adult ticket, a mixed child and adult order and a future booking. Match the receipt, band count and pickup slip to the order. Scan the pickup slip as signed-in staff and compare every child to the order. Check that closing the lookup preserves any sale under way.

During an agreed physical gate test, verify the Entrance and Exit heartbeats before scanning. Check first entry, repeated entry, child-only Exit refusal and the usual supervised collection. Compare the times of payment, first entry and release with the stay and headcount.
