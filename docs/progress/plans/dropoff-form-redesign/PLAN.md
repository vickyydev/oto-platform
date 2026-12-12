# Drop-off form redesign (SCRUM-1292; the owner's own screens, 12 December 2026)

**State:** design received 12 Dec 13:50. The form built this morning (SCRUM-1272, 1273, 1280, 1283)
is **rejected** and must not reach production. This page replaces its layout and its checks.
Builder: Codex Agent A, the one owner of the form.

- The design, working in any browser: [owner-design.html](owner-design.html)
- Its screens at three sizes: [screens/](screens/) (counter display 800×1280, iPad 1024×768, phone 390×844)

## The owner's rules

1. Follow the design exactly.
2. WhatsApp is selected by default.
3. The phone check is a **digit count only**. Every other phone check goes.
4. Three steps as drawn: 1 Details & contact, 2 Photo & notes, 3 Agreements.
5. No Done button. What is missing or wrong shows in bold, coloured words at that field, and the
   warning goes by itself the moment it is fixed. The form finishes by itself.

Where this page and the design file differ, this page wins; the differences are listed below with the reason.

## Screen by screen

**Frame.** Logo line, heading, three step pills (current orange, done green with ✓), Help top right,
Back and Continue at the bottom, the design's colours, corners, spacing and type. One child fits
without scrolling on the counter display, the iPad and the phone.

**Step 1.** Child's name, age from the pop-up grid (0–12, then "Ages 13–17"), country button with
search (+66 first), the live "x / 10 digits" counter, and WhatsApp / Telegram / LINE. Choosing LINE
opens the optional LINE ID box.

**Step 2.** One photo of the parent together with all the children, Take / Retake, the camera window
with its consent line, then the optional care notes per child (two boxes).

**Step 3.** The ticks as large rows (tapping the words ticks them), "n of 4", "n boxes left". With the
last tick: "All checked. Submitting…", then it sends. If sending fails: "Could not submit. Please
retry." with Retry. Then the thank-you, and the sale moves on by itself as it does today.

**Warnings.** Continue is never greyed. Pressed too early, it stays on the step and marks **every**
missing answer at once, each in the design's red box under its own field, and brings the first into
view. Fixing one removes its warning at once. The design file shows only one at a time; show all.

## The phone number

Accept a number when its digit count is right for the chosen country, nothing else.

- The count comes from the design's own table (`plans` in the file): Thailand 10 with the first 0, or
  9 without it; other countries as listed; unlisted ones by the table's general limits.
- Remove: the 06/08/09 rule, the repeated-digit rule, the leading-zero rule, the two country-code
  messages, the landline and "valid number" checks, and the "this is my WhatsApp number" tick.
- A pasted number starting with + picks its country in the button by itself instead of showing an error.
- **The server repeats the strict check today** (`validateMessagingPhone`, called twice in
  `apps/api/src/services/checkin.ts`). If only the screen is loosened, the server refuses the family
  at the end. Put the table in `packages/shared` and use it on both sides.
- Do not use the library's `isPossible()` for this. Measured today: it accepts `081234567`, a Thai
  number with a digit missing, and an 11-digit one.
- The same rule applies when staff type the number for the family.

## Where today's form does more than the drawing

| # | Today | What to build |
|---|---|---|
| 1 | The number of children comes from the child tickets on the sale | **Owner to confirm:** rows are ready, one per child ticket, with no "Add child" or "Remove child". A child added here would have no ticket and no price. Reception adds a child on the till. |
| 2 | Extra food credit, and the tick to order with the included credit, are chosen on this form and nowhere else on the till | **Owner to confirm:** a third card "Food credit" on step 2, in the design's style, only where it is offered today. |
| 3 | A returning family gets a short form | **Owner to confirm:** it opens on step 2 with step 1 already green. The saved photo is shown as the design shows a taken one, with "Retake photo"; the saved notes are filled in. Back opens step 1 to correct anything. |
| 4 | The parent's name is required by the server | Use the member's name. Only when the till holds none (or only a number), show one field "Your name" in the mobile card. Staff can still correct the name on the till. |
| 5 | One photo per child | One photo taken, stored against every child on the form. Staff can still replace one child's photo. |
| 6 | A screen with no camera, and a first-time child at a counter with a box: staff take the photo | Same rule. The photo card says "Our team will take your photo at the counter." and does not block Continue. |
| 7 | Date of birth | Age only, as drawn. Keep a saved date of birth when the age still agrees with it. Never invent one. |
| 8 | Tick texts come from the park's settings in Admin, with translations | Keep that source; the counter follows how many there are. The design's four wordings become the new standard texts. Changing the park's own saved texts on production is a separate step on the owner's go. |
| 9 | English, Thai, Chinese, Russian | Keep all of them. The language button sits beside Help. The design's English is the source text. |
| 10 | Emptying a **saved** allergy note asks for one tick | Keep it, for the child's safety. It appears only in that case. |
| 11 | There is nowhere to store a LINE ID | Add one optional field on the registration, with its migration. The form must still send when it is empty. |
| 12 | Badges and fees under each child | Not on the form. The till shows them and the guest sees the price at payment. |

## What must keep working

- The counter displays have no keyboard of their own: the on-screen keyboard and number pad stay, and
  the field being typed stays visible above them.
- Staff follow the form live on the till; the same steps and warnings show there, read-only.
- Nothing typed is lost on a lost connection, a reload or a screen turn. "Connection paused" still shows.
- Photos are sent only through the paired screen or the signed-in till. No family's details stay on the
  screen after the thank-you.
- Nanny and drop-off both use this form. Staff can still finish it, skip it or correct it as today.
- A number that belongs to another member is used for this visit only (SCRUM-1280).
- A till still running the older page can submit its form to the new server.

## Proof before the owner looks

1. Side-by-side pictures, design beside build, for every step at the three sizes, plus the warnings and
   the camera window.
2. A walk on staging at station "ZZ TEST SCRUM-718 path" with made-up data only: first-time family,
   returning family, two children, LINE chosen, a number one digit short, a number one digit long,
   connection lost in the middle, and a screen with no camera.
3. The server accepts every number the form accepts, shown by one test that runs the same list on both.

## Release

Staging first. The owner looks at it there. Production only on his own "go", naming the build, after
Close Day on both tills. The daytime build is not released with the rejected form in it.
