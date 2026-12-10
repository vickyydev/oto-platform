# OTO App check-ins: scan a child's wristband (SCRUM-1221)

The owner's go, 11 Dec 2026: "you can write the plan and build now". Read only.

## What the till reads today
- Wristband window (Tickets tab, a band scanned): `GET /sales/band-holder?branchId&band`
  (`pos:checkin:read`) → `readBandHolder` in `apps/api/src/services/bands.ts`: child or adult,
  band status, name, play started at, play ends at, short code, discarded.
- Child pick-up window (`ChildPickupLookup`, the receipt's sale `GET /sales/:id`): the
  drop-off or nanny stay (`checkin` row): service, nanny, age, status, entry time, booked
  time, time in park, remaining time, pickup due, and the receipt number.

## How the app reads it
- Platform: `GET /otoapp/bands/scan?branchId&band`, the app's provisioning key (as the
  BEO's billing read). It calls `readBandHolder` as the till does, then the band's own
  stay (`checkin.band_id`) and its ticket (receipt number, ticket line, hours). No write,
  no migration. The branch must be the key's operator's.
- App server: `GET /api/core/band-scan?branchId&band` in `server/checkin-routes.ts`,
  guarded as the check-ins list is (signed in, or a kiosk with `core.checkin.read`; the
  park the person may open). The park's `core_branch_id` names the platform branch.
  Answers why there is nothing when the park is not linked, the deployment has no key,
  or the platform does not answer.

## Where it shows
- Check-ins page (`client/src/pages/core/checkins.tsx`), its header: a "Scan wristband"
  button opens a window. The scan arrives three ways: the phone's back camera reads the
  band's QR (`html5-qrcode`, as the kiosk page does); the code printed under the QR
  (T1-XXXXXX) is typed; a USB or Bluetooth scanner types into the same field and ends
  with Enter.
- Shown: the name; child or adult; band status; play started, play ends. For a child on
  drop-off or nanny: the service, the nanny, age, stay status, entry time, booked time,
  time in park, remaining time, pickup due. The ticket: receipt number, ticket line, hours.
- Every "nothing to show" says why and what to do (no band, two bands, not linked).

## Left out
- Every action: sell, refund, add time, check out, release, discard, allow exit.
- The drop-off photo: the platform's file needs its own signed access; a later step.
- Who dropped the child off and who may pick up: the till's windows do not show it
  either (reception verifies the guardian at pick-up). For the owner to decide.
- Allergies and medical notes: not in the till's wristband window.
