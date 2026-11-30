# SCRUM-1088 — staging proof (30 November 2026)

Main `3bc80d77c` deployed by name to `oto-api-staging`, `oto-pos-staging` and
`oto-pos-web-staging`; all three read live at that commit before and after the
run (`receipt.json` → `deployments`, `deploymentsAfter`).

Run: `node proof.mjs 3bc80d77c9add947d8bc22d457c1638cc5eabe52` from the lane
checkout. Both pages ran in Chromium with `--use-fake-device-for-media-stream
--use-fake-ui-for-media-stream`: the only picture anywhere is Chromium's
synthetic green test pattern. Only an own ZZ TEST till (new, on the platform's
Virtual box 1, no printers) and an own ZZ TEST display paired to it were used;
never Till 1, Till 2, the counter Pi or the booth. No payment, no registration,
no Close Day, nothing from the Inbox.

What it showed (attempt 03, passed):

1. `s1088-1-till-choice.png` — the till's Private child details: "Take it on the
   customer display" beside "Use this tablet's camera".
2. `s1088-2-display-countdown.png` — the display: the photo title, the camera
   view and the 3-second countdown.
3. `s1088-3-till-taken.png` — the picture back on the till about 5 seconds after
   the press, with "Taken on the customer display. Keep it, or take it again."
4. `s1088-4-display-back-to-form.png` — the display back on the family's form,
   the child's name as typed.
5. `s1088-5-till-kept.png` — the dialog closed and opened again: the picture is
   kept; the display is offered again beside the tablet's Retake.
6. `s1088-6-till-no-camera.png` — the display reporting no camera (its device
   list emptied in the page): "The customer display has no camera. Use this
   tablet's camera.", only the tablet's button, and the family's form unchanged.

Clean-up, read back (`receipt.json` → `cleanup`): no sale on the till; the
display revoked and gone from the till's list; the till session signed out
(`/me` 401); the till archived with no devices; the ZZ TEST member archived and
its number finds nobody; the administrator signed out (401). Each passing run
left one synthetic display photo in storage; the platform's retention job
deletes the display's copies 24 hours after they were stored.

Earlier attempts: 01 was refused at the till's creation (a seven-character
receipt prefix; the limit is six) and made nothing; 02 passed steps 1–5 and
stopped at step 6 because the proof looked for the "Take it again" label, which
reads "Take it on the customer display" once the dialog is opened again (its
receipt and two screens are in `attempt-02/`; its clean-up passed in full).
