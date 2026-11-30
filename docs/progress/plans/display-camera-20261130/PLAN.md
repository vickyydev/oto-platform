# SCRUM-1088 — Till button takes the guest photo with the customer display camera

Plan, 30 November 2026. Branch `lane/display-camera-20261130` (from `origin/main` b5c6af872).
Status: **built on the branch, not pushed** (30 Nov). Every decision in §2 is applied as
recommended, decision 2 in its narrower form (the phone board only watches the displays and
takes the station for a photo alone, see §2). After the review of 30 Nov: the till says "no
camera" in the photo frame itself; a lock takes the photo request off the display before the
platform hears of the lock; a camera that is there but would not start is its own reason
(`failed`); the display's copy of each picture is deleted a day after it was stored. §8 lists
the files as built.

The request (30 Nov): staff press a button on the till, and the customer display's webcam
takes the photo. Scope: every staff screen on the till that takes a guest photo today.

---

## 1. What exists (read from the code)

**The channel between till and display.** One station session document per station, held
by the station's box (the platform's virtual box, or a counter Pi), defined in
`packages/shared/src/station-session.ts` and applied by `StationSessionManager` in
`packages/box-agent/src/station-session.ts` (the API imports the same class for the
virtual box: `apps/api/src/services/station-session.ts`).

- The till holds the station's **lease** and publishes what the display shows with one
  intent, `session.publish_display` (stage, step, cart, member, totals, payment, prompt,
  theme). Publisher: `useStationDisplay` in `apps/pos/src/lib/displaySession.ts`, through
  `bridgeApi` (`apps/pos/src/api/bridge.ts`). It claims the lease only when a display is
  connected, publishes on every change, reads the document back by stream or a 0.5–1.5 s
  poll.
- The display answers with lease-free `display.*` intents (`display.identify`,
  `display.consent`, `display.child_review`, …) sent with its own credential
  (`POST /display/intents`, or `/box/v1/station/:id/display/intents`). The box writes the
  answer into `prompt.answer` with the intent's `actionId`, advances the sequence and
  broadcasts. A second, different answer to the same prompt is refused ("The till is still
  handling the answer already sent"); an exact resend (same `actionId` and payload) is
  answered again — that is the idempotency.
- The till reads answers with `readDisplayAnswer(document, requestId)`; each answer's
  `actionId` is handled once (`channel.handled`). A prompt's `requestId` is minted by the
  publisher whenever its presentation key changes.
- **Hand-over**: `useStationDisplay` returns `handover(state)`, which puts a temporary
  presentation on the display (used today for the QR/card tender) and gives back a cleanup
  that restores the page's own presentation. It has no way to hear answers yet.
- Pages that publish: the till (`pages/Till.tsx`, `useTicketDisplay`), the drop-off board
  (`pages/DropOff.tsx`, `useTenderDisplay(station, !locked)` — the welcome screen plus the
  hand-over), F&B, merch, history, parties. **The phone drop-off board
  (`components/mobile/dropoff/MobileDropOffBoard.tsx`) has no publisher.**
- Pairing: a display pairs to a till or kiosk station that has a box (`claimDisplay`,
  `apps/api/src/services/display.ts`); up to three per station (SCRUM-1041). The till lists
  them with `GET /stations/:id/displays` (`id` = the display's credential id, `connected`
  = called within ten seconds). The display knows its own id as `session.device.id` (the
  same credential id).

**The display's own photo today (SCRUM-857/943).** On the drop-off/nanny form
(`PublicConsentCapture` → `DisplayChildPhoto`), the family takes each child's photo with
`CameraCapture`: `useCameraPresence` asks `enumerateDevices` once (no permission asked);
the frame is scaled to at most `DISPLAY_CONSENT_PHOTO_EDGE` = 720 px, JPEG 0.7; sent with
the display's credential to `POST /display/consent-photos`
(`{ id, visitorId, slotId, contentType, data }`, `id` minted once per picture);
`storeDisplayConsentPhoto` (`apps/api/src/services/display-consent-photo.ts`) keeps it
only while the display's own station document is the step-7 consent form for that visitor
asking that slot's photo, private in the photo bucket (`file_object` owner
`display.consent_photo`, owner id = station), audited `display.consent_photo`. The display
then names the file to the till (`photo` action); the till collects it with
`GET /stations/:id/consent-photos/:fileId?visitorId&slotId` (staff session standing at
that station, `pos:checkin:update`, audited `file.read`) and keeps it on the child's slot
exactly as a staff photo. A counter box has no route for the picture, so
`consentSlotPhoto` asks the display only when the till does not publish through a box
bridge (`hasBridgeOrigin()`); the box's own display copy cannot send it
(`docs/ops/BOX_QUICKSTART.md` part I, "The camera").

**Where the till takes a guest photo today** (every `CameraCapture` on a staff screen):

| Place | File | Photo | Saved through |
|---|---|---|---|
| Step 7, Private child details | `pages/Till.tsx` → `ConsentCapture staffScreen` | child with guardian, per child | slot `childPhotoUrl` → `checkinApi.uploadPhoto` when the registration is written |
| Step 7, Edit details | same | same | same |
| Drop-off board, booked family check-in | `components/dropoff/CheckInBookedModal.tsx` (desktop and phone boards) | child with guardian, per child | `checkinApi.uploadPhoto` |
| Drop-off board, check-out, someone added on the spot | `components/dropoff/CheckOutModal.tsx` | collector | `releaseApi.uploadPhoto` (`upload` prop) |
| Drop-off board, check-out, pickup photo | `components/dropoff/CheckOutModal.tsx` | collector | `releaseApi.uploadPhoto` |
| Pickup list, add a person | `components/shared/AuthorizedPickupSheet.tsx` (both boards) | collector | `releaseApi.uploadPhoto` |
| Phone board, check-out (both photos) | `components/mobile/dropoff/MobileCheckOutView.tsx` | collector | `releaseApi.uploadPhoto` |

Not staff screens, so left as they are: the till's own customer half (`ConsentCapture`
without `staffScreen`), the phone till's handed-over form (`MobileTill` → `ConsentCapture`),
`MobileCheckInConsent` (the phone handed to the parent), the booking site (`pages/Book.tsx`)
and the display's own form camera (`DisplayChildPhoto`), which stays as it is.

---

## 2. Decisions for the owner (recommended answer first)

1. **Places.** The seven staff places in the table above get the choice; the customer
   halves and the booking site do not. *Alternative:* leave step 7 out (the family's form
   on the display already has its own camera button there).
2. **Phone drop-off board.** It reads its station's displays (`useTenderDisplay(station,
   !locked, watchOnly)`), so it can ask one for the photo. *As built:* it only watches — it
   takes the station (the lease) for the photo request alone and gives it back as soon as the
   request ends, so a phone signed in to a counter till's station (Reception Till 1) never
   keeps that till from its own display. While the counter till holds the station, the phone's
   request is not answered and staff read "did not answer" with the phone's camera beside it.
   On a phone whose station has no display nothing changes. *Alternative:* the phone board
   keeps the phone camera only.
3. **Knowing the display has a camera.** Learned when staff press the button: the display
   answers "no camera" or "not allowed" within about a second, and the till then hides that
   display's button for 10 minutes on that screen. Nothing new is stored. *Alternative:*
   the display reports its camera with every poll and the platform keeps it with the
   pairing (a database change), so the button is never offered for a display without one.
4. **Countdown.** 3 seconds after the camera opens, then the photo is taken by itself. The
   family can press Cancel; there is no retake on the display — staff keep or retake on the
   till.
5. **No names on the display.** The title says whose photo it is ("Photo of child with
   parent / guardian", "Photo of the person collecting the child"); staff say the name.
6. **At step 7** the photo screen replaces the family's form for those few seconds; the
   form comes back as they left it (their draft is kept on the display, SCRUM-874).
7. **Through a counter box** (a till with a saved bridge, or the box's own display copy)
   the button is not offered, as for SCRUM-857. Till 1's display at the park opens the web
   address, so this needs an API and web deploy only, no box release.
8. **Two or three displays** at one station: one button per connected display, by the
   name the till lists ("Take it on Customer display 2"); only that display opens its
   camera.
9. **The Playwright proof** runs by name on the isolated harness; it is not added to the
   CI "Till end-to-end" list (lean build rule). *Alternative:* one line in that list.

---

## 3. The till (staff wording, English)

Shown wherever the place's `CameraCapture` gets a display offer: a station is chosen, the
till does not publish through a box bridge and is not on the box lane
(`!hasBridgeOrigin() && currentLane() !== 'box'`), and at least one display is connected.
"tablet" reads "phone" on the phone layout.

**Before a photo** (the frame shows "No photo yet" as today), two buttons side by side:

- `Take it on the customer display` — or, with two or three connected displays, one
  button each: `Take it on Customer display 1`, `Take it on Customer display 2`.
- `Use this tablet's camera` — today's "Start camera", same behaviour.

A display paired but not connected: the tablet button only, and under it
`The customer display is not connected.` No display paired: exactly as today.

**While the display takes it** (frame shows a spinner; one `Cancel` button):

| State | Line under the frame |
|---|---|
| request sent | `Asking the customer display…` |
| display showing it | `The customer display is taking the photo: the camera opens and counts down from 3.` |
| picture arrived on the platform | `Getting the photo from the customer display…` |

**The result**: the picture in the frame (as a tablet photo shows), saved through the
place's own path exactly as a tablet photo (the place's `onCapture`, and `upload` /
`onUploaded` where it has them, with the same "Saving photo…" / "Save again" overlay).
Line: `Taken on the customer display. Keep it, or take it again.` Buttons:
`Take it again on the customer display` and `Use this tablet's camera`. Keeping it is doing
nothing, as with a tablet photo.

**When it cannot** (both buttons come back; the tablet camera is one press away):

| Cause | Line |
|---|---|
| display has no camera | `The customer display has no camera. Use this tablet's camera.` (that display's button is hidden for 10 minutes; the line stays in the frame until staff use the tablet's camera, or the display is offered again) |
| camera refused, or nobody allowed it within 30 s | `The customer display's camera was not allowed. Use this tablet's camera, or allow the camera on the display and try again.` |
| camera there but would not start (busy, interrupted) | `The customer display's camera could not start. Try again, or use this tablet's camera.` (the button stays) |
| picture could not be sent from the display | `The photo could not be sent from the customer display. Try again, or use this tablet's camera.` |
| Cancel pressed on the display | `Cancelled on the customer display.` |
| no answer within 10 s | `The customer display did not answer. Try again, or use this tablet's camera.` |
| no picture within 60 s of "taking the photo" | `No photo came from the customer display. Try again, or use this tablet's camera.` |
| display left the connected list | `The customer display went offline. Use this tablet's camera.` |
| till could not fetch the picture (two tries) | `The photo could not be fetched from the customer display. Try again, or use this tablet's camera.` |
| another photo asked meanwhile | `Stopped: another photo was asked on the customer display.` |

Staff's Cancel, closing the dialog, a lock or leaving the page ends the request at once:
the display goes back to what the page shows (welcome, or the family's form). A locked
session may publish nothing, so at a lock the page's own screen goes to the display first and
the platform hears of the lock after it (at most 2 s later; `displayFarewellsBeforeLock`,
`lib/displayLockFarewell.ts`, called by `lockNow`). With no photo request on the display the
lock goes at once, as before.

---

## 4. The display (customer wording)

A full-screen photo screen, only on the display the request names; any other display at
the station shows its idle screen meanwhile (`display.idle.title`). Heading, one line of
instructions, the camera frame (4:3), a big countdown digit over it, one `Cancel` button.

| Part | Key | en | th | ru |
|---|---|---|---|---|
| title, child | `superviseConsent.photoTitle` (exists) | Photo of child with parent / guardian | ภาพถ่ายเด็กพร้อมผู้ปกครอง | Фото ребёнка с родителем/опекуном |
| instructions, child | `superviseConsent.photoInstructions` (exists) | One photo with both of you in the shot — we use it to verify pickup. | ถ่ายภาพเดียวที่มีทั้งสองคนอยู่ในภาพ — เราจะใช้เพื่อยืนยันตอนรับกลับ | Одна фотография вместе — мы используем её для проверки при заборе. |
| title, collector | `displayPhoto.collectorTitle` (new) | Photo of the person collecting the child | ภาพถ่ายของผู้มารับเด็ก | Фото человека, который забирает ребёнка |
| instructions, collector | `displayPhoto.collectorInstructions` (new) | Please look at the camera. We use this photo to check who collects the child. | กรุณามองกล้อง เราใช้ภาพนี้เพื่อยืนยันผู้มารับเด็ก | Пожалуйста, посмотрите в камеру. По этому фото мы проверяем, кто забирает ребёнка. |
| camera starting | `camera.starting` (exists) | Starting camera… | กำลังเปิดกล้อง… | Запуск камеры… |
| countdown | `displayPhoto.countdown` (new) | Photo in {{seconds}}… | ถ่ายภาพใน {{seconds}}… | Фото через {{seconds}}… |
| sending | `camera.saving` (exists) | Saving photo… | กำลังบันทึกรูปภาพ… | Сохранение фото… |
| sent | `superviseConsent.photoReceived` (exists) | The team has this photo. | ทีมงานได้รับรูปภาพนี้แล้ว | Команда получила это фото. |
| no camera | `camera.none` + `displayPhoto.byTeam` | No camera available · The team will take the photo at the counter. | ไม่มีกล้องให้ใช้งาน · ทีมงานจะถ่ายภาพที่เคาน์เตอร์ | Камера недоступна · Сотрудники сделают фото у стойки. |
| refused | `camera.blocked` + `displayPhoto.byTeam` | Camera access blocked · The team will take the photo at the counter. | การเข้าถึงกล้องถูกบล็อก · ทีมงานจะถ่ายภาพที่เคาน์เตอร์ | Доступ к камере заблокирован · Сотрудники сделают фото у стойки. |
| not sent | `camera.saveFailed` + `displayPhoto.byTeam` | The photo did not save. · The team will take the photo at the counter. | บันทึกรูปภาพไม่สำเร็จ · ทีมงานจะถ่ายภาพที่เคาน์เตอร์ | Фото не сохранилось. · Сотрудники сделают фото у стойки. |
| would not start | `camera.notStarted` (new) + `displayPhoto.byTeam` | The camera could not start · The team will take the photo at the counter. | ไม่สามารถเปิดกล้องได้ · ทีมงานจะถ่ายภาพที่เคาน์เตอร์ | Не удалось включить камеру · Сотрудники сделают фото у стойки. |
| button | `displayPhoto.cancel` (new) | Cancel | ยกเลิก | Отмена |

The dictionary needs every language (`Record<SupportedLang, string>`), so the six new keys
also carry zh and fr: collectorTitle 接孩子的人的照片 / Photo de la personne qui vient
chercher l'enfant; collectorInstructions 请看向镜头。我们用这张照片核实接孩子的人。 / Merci de
regarder la caméra. Cette photo nous sert à vérifier qui vient chercher l'enfant.;
countdown {{seconds}} 秒后拍照… / Photo dans {{seconds}}…; byTeam 工作人员会在柜台拍照。 /
L'équipe prendra la photo au comptoir.; cancel 取消 / Annuler; notStarted 相机无法启动 / La
caméra n'a pas pu démarrer. The Thai and Russian lines go to the park for a native read with
the release note.

Behaviour: the camera starts by itself; the countdown runs once the picture is live; the
frame is taken at 0, scaled to 720 px on its longest edge (JPEG 0.7, the SCRUM-857 path),
and the camera switches off at once. The camera is also switched off on Cancel, when the
request leaves the document, when the screen unmounts, and 30 s after the screen appeared
if it never went live (an unanswered permission prompt), which answers "refused". The screen
answers "no camera" only when its own device check (`useCameraPresence`) found none; a camera
it found that then will not start (busy, `NotReadableError`; interrupted, `AbortError`)
answers `failed`.

---

## 5. The message protocol

New shared module `packages/shared/src/display-photo.ts` (exported from the index).

**The request** — the till's hand-over presentation, published with
`session.publish_display` under its lease:

```
stage: 'input', step: null, cart: null, member: null, totals: null, payment: null,
prompt: {
  kind: 'photo',
  requestId,              // the publisher's id for this presentation (≤ 64)
  photoId,                // uuid, minted by the till per press; a retake is a new one
  deviceId,               // uuid, the credential id of the display that takes it
  subject,                // 'child_with_guardian' | 'collector'
  countdownSeconds: 3,
}
```

`DisplayPhotoPromptSchema` (strict). No name, no visitor details. The box keeps a `photo`
prompt only at stage `input` and only when it parses (as it does for `consent` and
`child_review`); `redactForCustomer` passes the parsed prompt through.

**The answers** — the display's lease-free intent `display.photo`, `actionId` minted per
answer, `payload`:

```
{ requestId, photoId, action: 'started' }                       // the screen is showing it
{ requestId, photoId, action: 'taken', fileId }                 // picture stored on the platform
{ requestId, photoId, action: 'unavailable', reason: 'none' | 'refused' | 'not_sent' | 'failed' }
{ requestId, photoId, action: 'cancelled' }
```

Stored by the box as `prompt.answer = { type: 'photo', actionId, payload }` with
`answeredAt`, sequence advanced (`advanceSequence: true`). The box refuses
(`not_permitted`) an answer whose `requestId`/`photoId` do not match the prompt, one from
any other display (`deviceId` must equal the sending credential — `IntentContext` gains
`deviceId`, which `applyIntent` already receives), and any second answer except
`started` → `taken | unavailable | cancelled`. An exact resend of an answer already stored
is answered again (idempotent). `display.answer_prompt` refuses a `photo` prompt like the
other typed ones.

**The picture** — the existing route, unchanged in shape: `POST /display/consent-photos`
with `{ id, visitorId: photoId, slotId: subject, contentType, data }`, `id` minted once per
picture on the display (a resend is the same file, `claimClientId`). `formAsksPhoto` gains
one case: the display's station document is at stage `input` with a `photo` prompt whose
`photoId` = `visitorId`, `subject` = `slotId`, `deviceId` = the sending credential, and
whose answer is not `cancelled` or `unavailable`. Everything else (size, bytes check,
private bucket, `display.consent_photo` audit) is as today. The till collects with the
existing `GET /stations/:id/consent-photos/:fileId?visitorId=<photoId>&slotId=<subject>`.

**Till side** — `StationDisplayState` gains an optional `onAnswer`; while a hand-over is
held the publisher hands answers to the held state's `onAnswer` (today: none).
`readDisplayAnswer` reads a `photo` answer for the current `requestId` and the prompt's
`photoId`. The answer handler only records the answer and returns; the collect runs beside
it, so the publisher never waits on it. One request at a time per page; a new press stops
the one running.

**Timeouts and retries**

| Where | Value | On expiry |
|---|---|---|
| till: publish → first answer | 10 s (`DISPLAY_PHOTO_HEARD_MS`) | "did not answer" |
| till: `started` → final answer | 60 s (`DISPLAY_PHOTO_TAKEN_MS`) | "No photo came…" |
| till: collect | 2 tries, 1 s apart | "could not be fetched" |
| display: countdown | 3 s (`DISPLAY_PHOTO_COUNTDOWN_S`) | photo taken |
| display: camera never live | 30 s (`DISPLAY_PHOTO_CAMERA_MAX_MS`) | `unavailable: refused` |
| display: upload | 2 tries, 2 s apart (8 s each, `displayRequest`) | `unavailable: not_sent` |
| display: answers | one at a time, queued in the photo screen; each is sent by the display page itself (`sendPhotoAnswer`, `pages/Display.tsx`) up to 6 times under its one `actionId`: a lost reply again after 2 s, a `STATION_STALE` refusal again at once on the newer document it carries; any other refusal is quiet (the till moved on). `lib/displaySendQueue.ts` is unchanged | — |
| the publish itself | the publisher's existing loop | — |

A late upload after a cancel is refused before anything is stored when the cancel reached
the box first; if it landed just before, the file stays unused in the photo bucket until the
day's purge below takes it.

---

## 6. Camera availability

Per decision 3: no signal ahead of the press. The display answers `unavailable: none` as
soon as `useCameraPresence` finds no video input (no permission asked), `refused` when the
browser refuses or nobody allows it, `failed` when the camera it found will not start,
otherwise `started`. The till keeps a "no camera" answer (only that one) per display id in
memory for 10 minutes and offers that display's button again after it, or after the page
reloads. Meanwhile the offer stays with that display left out, so the frame that asked still
shows the "no camera" line beside the tablet's camera; the line goes when the display is
offered again.

---

## 7. Permissions, audit, privacy

- **No permission changes.** The display uses its credential's existing `display:intents`
  scope for the intent and the upload. Publishing needs the staff session's lease at that
  station, as today. Collecting keeps `pos:checkin:update` at the branch plus "the staff
  session standing at this station"; every system role that checks in or releases a child
  holds it (`branch_manager`, `reception`; admins hold all). The final save keeps each
  place's own route and permission.
- **Audit, all existing:** the box's station events for the publish and each
  `display.photo` (payload keys only, with the device id); `display.consent_photo` for the
  stored picture (device, station, `slotId` = subject); `file.read` for the till's collect;
  then the place's own save rows (registration photo, release photo, pickup person).
- **No new storage.** The picture lives where SCRUM-857 pictures live, then goes through the
  place's own upload. No names on the display; only the named display can store a picture,
  and only while the station's request asks for it.
- **The display's copy is a hand-over, not a record.** It belongs to the station under a
  random id, linked to no child, registration or pickup person, and the till never reads it
  again once collected. `job:housekeeping.retention` (hourly) deletes every display copy
  (`display.consent_photo`, the family's SCRUM-857 form photo too) 24 hours after it was
  stored, collected or not: row and object together, one `display.consent_photo.purge` audit
  row per file (`purgeOldDisplayPhotos`, `services/display-consent-photo.ts`).
- **Children's photos stay private.** Nothing real is committed, attached or printed. Unit
  tests use tiny generated JPEG bytes and canvas frames; the Playwright proof and the
  staging proof use Chromium's fake camera (`--use-fake-device-for-media-stream
  --use-fake-ui-for-media-stream`), whose test pattern is the only thing in a screenshot.

---

## 8. Files that change (as built)

| File | Change |
|---|---|
| `packages/shared/src/display-photo.ts` (new) | subjects, prompt/action/answer schemas (reasons `none`, `refused`, `not_sent`, `failed`), `displayPhotoActionAllowed`, the timing constants |
| `packages/shared/src/index.ts` | export it |
| `packages/box-agent/src/station-session.ts` | `photo` prompt in `session.publish_display` and `redactForCustomer`; `display.photo` intent; `IntentContext.deviceId`; `display.answer_prompt` refuses `photo` |
| `apps/api/src/services/display-consent-photo.ts` | `formAsksPhoto` accepts the photo request (and its header comment); `purgeOldDisplayPhotos`, the display copies' 24-hour purge |
| `apps/api/src/services/jobs.ts` | `job:housekeeping.retention` runs that purge (`displayPhotosDeleted`) |
| `apps/pos/src/lib/displaySession.ts` | `StationDisplayState.onAnswer` and `endsOnLock`; held state's answers; `readDisplayAnswer` reads `photo`; `useStationDisplay(…, watchOnly)`; the lock farewell of a request on the display |
| `apps/pos/src/lib/displayLockFarewell.ts` (new) | the farewells a lock runs before the platform hears of it (`displayFarewellsBeforeLock`) |
| `apps/pos/src/auth/OperatorContext.tsx` | `lockNow` runs them first when there are any; otherwise the lock goes at once, as before |
| `apps/pos/src/lib/tenderDisplay.ts` | `useTenderDisplay(…, watchOnly)` |
| `apps/pos/src/lib/displayPhoto.ts` (new) | `useDisplayPhoto(stationId, display, { active, device })` → the offer; the request state machine, timers, collect, the 10-minute "no camera" memory (the offer kept with that display left out); the staff lines of §3 |
| `apps/pos/src/components/shared/DisplayPhotoChoice.tsx` (new) | the staff buttons and status line (English, staff only) |
| `apps/pos/src/components/shared/CameraCapture.tsx` | `display?` offer (renders the choice, kept while it has a line to say; a display picture goes through the same accept → `onCapture` → `store` path as a tablet frame); display-side `autoStart`, `countdownSeconds`, `retakeAllowed` |
| `apps/pos/src/components/till/DisplayPhotoRequest.tsx` (new) | the display's photo screen (§4), its answers, the upload |
| `apps/pos/src/pages/Display.tsx` | the `photo` branch (before tender), idle on the displays it does not name; `sendPhotoAnswer` sends and resends the `display.photo` answers itself |
| `apps/pos/src/i18n/dictionary.ts` | the six new keys |
| `apps/pos/src/components/till/ConsentCapture.tsx` | `displayPhoto` prop, passed to the camera on `staffScreen` only |
| `apps/pos/src/pages/Till.tsx` | `useDisplayPhoto` on `linkedDisplay`; the offer into Private child details and Edit details |
| `apps/pos/src/pages/DropOff.tsx` | `useDisplayPhoto` on its `linkedDisplay`; offers into the three components |
| `apps/pos/src/components/dropoff/CheckInBookedModal.tsx`, `CheckOutModal.tsx`, `components/shared/AuthorizedPickupSheet.tsx`, `components/mobile/dropoff/MobileCheckOutView.tsx` | optional `displayPhoto` prop into each `CameraCapture` |
| `apps/pos/src/components/mobile/dropoff/MobileDropOffBoard.tsx` | decision 2: `useTenderDisplay(…, watchOnly)`, `useDisplayPhoto`, offers (phone wording) into its check-out, booked check-in and pickup list |
| `apps/pos/e2e/smoke.spec.ts` | the two Private-child-details presses of "Start camera" with a display paired become "Use this tablet's camera" |
| `apps/pos/e2e/display-camera.spec.ts` (new) | the Playwright proof (§9) |
| `docs/ops/BOX_QUICKSTART.md` part I | one paragraph: staff can ask the display for the photo; web address only |

`lib/displaySendQueue.ts` is not changed. No migration, no route schema change, so no
`api-types` regeneration.

---

## 9. Tests

**Shared** — `packages/shared/test/s1088-display-photo.test.ts`: prompt accepted as the
till builds it, refused with extra keys, a wrong subject, a countdown out of 1–5, non-uuid
ids; each action's shape; `displayPhotoActionAllowed`: ids must match, the transitions
(none → any; `started` → final; final → nothing).

**Box** — `packages/box-agent/test/station-session.test.ts` (new cases): a valid `photo`
prompt kept at stage `input`, refused at another stage or when invalid; `display.photo`
from the named display stored and the sequence advanced; from another display or from a
till refused; `started` then `taken` accepted, `taken` then `cancelled` refused, an exact
resend accepted; the customer view carries the prompt unchanged; `display.answer_prompt`
refused on it.

**API integration** — `apps/api/test/s1088-display-camera.test.ts` (modelled on
`s857-display-photo.test.ts`, synthetic JPEG bytes, in-memory storage): the named display
stores a picture for the published request; a resend is the same file; audited with device
and subject; refused for another display at the station, a wrong `photoId` or subject,
after the till published without the request, after a `cancelled` answer, for an unpaired
screen; `started` and `taken` through `/display/intents` reach the till's staff view; the
till at that station collects it (`file.read` row), another station's staff are refused, a
wrong subject is 404; a display copy older than 24 hours is purged (row, object, audit row),
a fresher one and another owner's file are not. `s857-display-photo.test.ts` stays green
unchanged.

**Till unit** — `apps/pos/test/s1088-display-photo.test.ts`: `readDisplayAnswer` reads a
photo answer only for the current request and photo; the publisher gives a held state's
answers to its `onAnswer` (pattern of `s710-publisher`/`s964-display-handover`); the offer
appears only with a station, the platform lane and a connected display, one button per
display, phone wording on the phone; the request state machine with fake timers (asking →
started → collecting → taken; 10 s no answer; 60 s no picture; cancelled; none hides the
button for 10 minutes; offline; collect failure; superseded; staff Cancel runs the
hand-over cleanup; a lock puts the page's screen back on the display before it pauses, again
on the box's latest copy when the first try is stale; the phone board's watch-only publisher
takes the station for the photo alone; a late answer for an older photo ignored); the real
`useDisplayPhoto` and `CameraCapture` together: a "no camera" answer keeps the frame's line
and the tablet's button, and the line goes when the display is offered again; `CameraCapture` with an
offer: both buttons with the exact labels, a display picture reaches `onCapture` and the
caller's `upload`/`onUploaded` exactly as a tablet frame, the two retake buttons after it;
without an offer it renders as before ("Start camera", "Retake"); display side: autostart,
countdown, one capture at 0 scaled to 720, tracks stopped, no retake;
`DisplayPhotoRequest`: none / refused / not sent answers and lines, upload body
`{ visitorId: photoId, slotId: subject }` sent once per picture, Cancel, answers one at a
time, nothing on a display the prompt does not name. `s729-customer-display-language`
lists `DisplayPhotoRequest.tsx` in both of its file lists.

**Playwright proof** — `apps/pos/e2e/display-camera.spec.ts`, isolated harness: a display
context launched with Chromium's fake camera and fake permission prompt, paired as in
`display-order-hold.spec.ts`; the till runs a drop-off walk-in to the form step
(`walk-in.ts`, as the smoke does), opens Private child details and presses
`Take it on the customer display`: the display shows the title and the countdown, the till
then shows the picture and `Taken on the customer display. Keep it, or take it again.`, and
the family's form comes back with the child's name as typed; again, with Cancel pressed on
the display → `Cancelled on the customer display.`, and a food note the family typed whose
send was held back until the photo screen was up is still on their form and reaches the
till after; again
with the display's `getUserMedia` refusing (`NotAllowedError`) → the "not allowed" line.
Screens kept with `POS_E2E_SHOTS` (fake pattern only). Run:
`POS_E2E_BROWSER=chromium pnpm --filter @oto/pos e2e e2e/display-camera.spec.ts`.

---

## 10. Gates (unpiped, or with `set -o pipefail`)

```
pnpm --filter @oto/shared typecheck
pnpm --filter @oto/box-agent typecheck
pnpm --filter @oto/api typecheck
pnpm --filter @oto/pos typecheck
pnpm exec eslint <every changed .ts/.tsx file>
pnpm --filter @oto/shared test
pnpm --filter @oto/box-agent test
pnpm --filter @oto/api exec vitest run --pool=forks s1088-display-camera s857-display-photo s1041-multi-display
pnpm --filter @oto/api exec vitest run --pool=forks review      # every *review* text pin (s801, s802, s807, s847, s982 read Till.tsx, ConsentCapture.tsx, displaySession.ts)
pnpm --filter @oto/pos test                                                     # the touched areas cover ~90 suites: run all
pnpm --filter @oto/pos build && POS_E2E_BROWSER=chromium POS_E2E_BUILT=1 pnpm --filter @oto/pos e2e   # the smoke, as CI runs it
POS_E2E_BROWSER=chromium pnpm --filter @oto/pos e2e e2e/display-camera.spec.ts
pnpm api-types:check                                                            # only if a route schema changed (none planned)
```

No hosted-CI watching.

---

## 11. Staging proof (staging takes real money — read first)

Cash only, never QR or card; never Close Day; never send anything from the Inbox; never
the park's Till 1, Till 2, counter Pi or booth. Use a ZZ TEST station on the platform's
box and a ZZ TEST display: a desktop Chromium window started with the fake-camera flags,
paired in the Console to that station. On a ZZ TEST member: a drop-off line to the form
step → Private child details → `Take it on the customer display` → picture back on the
till; then Back and clear the sale (no registration, no payment). If a ZZ TEST child is
checked in on the board, the same on its check-out pickup photo, then close the dialog
without releasing. Screenshots of the till and the display (fake pattern only) for the
ticket. Clean-up: revoke the ZZ TEST display pairing, clear the sale, archive any ZZ TEST
station made for this.

## 12. Only at the park, with the real webcam

- Till 1's till publishes through the platform (no saved bridge) — check in the Console
  before the visit; with a bridge the button does not appear (decision 7).
- The display's camera is allowed (`--display-camera allow`, or one tap of Allow on the
  screen, kept in the kiosk profile).
- Placement and framing on the 10-inch monitor standing on its end: a child and a parent
  both in the shot at the counter, the camera's height and angle, the light. A stand
  depends on the Brio model: the Brio 4K, Brio 500 and MX Brio have a standard 1/4-inch
  tripod thread and sit on any small camera stand; the Brio 100 named on the ticket has
  only its fixed monitor clip and no thread (checked 30 November 2026), so on a stand it
  needs a clip-on adapter or a stand with a clamp. Check the model in hand.
- Time from the press to the picture on the till over the park's Wi-Fi; the exposure has
  settled by the end of the 3-second countdown; the 720 px picture is sharp enough to
  recognise a face at pickup.
- The camera light goes off after each photo; the screen returns to the family's form or
  the welcome screen; a Wi-Fi drop mid-photo ends in a plain line on the till.
- Whether families find the un-mirrored preview natural (today's camera is not mirrored).

## 13. Build order (one lane, small commits, `Refs: SCRUM-1088`)

1. `feat(shared)`: the photo request schemas and their tests.
2. `feat(box)`: the `photo` prompt and `display.photo` intent, with box tests.
3. `feat(api)`: the platform keeps the requested picture, with the integration test.
4. `feat(pos)`: the display's photo screen, translations, the send queue.
5. `feat(pos)`: the till's choice — publisher answers, `useDisplayPhoto`, `CameraCapture`,
   the seven places, the phone board publisher; unit tests and the smoke's two labels.
6. `test(pos)`: the Playwright proof. 7. `docs(ops)`: the quickstart paragraph.

Out of scope: the box's own display copy and a till on a box bridge (needs the photo route
on the box), a stored camera flag (decision 3), names on the display (decision 5).
