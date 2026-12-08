# Our own app on the gate screens: findings and proposed plan

**Status: proposal, 2 December 2026. Nothing is built, installed or changed. Every step below
waits for the owner's go.** Parent work: SCRUM-68 (gate control and status).

**8 December field check.** The 23 November visit identifies the photographed Exit board. Its Android browser can display a page from Till 1. The park normally scans while BingdieGateMac is visible. The next on-site comparison uses the same non-ticket QR with the supplier app visible, then with the browser visible. Correlate the two Exit scan requests on Till 1 and return the reader to the supplier app. A heartbeat alone cannot establish that scans still arrive. Success would establish background scan delivery in this test. Installation, a non-focusable overlay and restart behaviour each require their own test.

## 1. What the owner asked for

The gate's Android screen should show our own layout, full screen, with our logo and our own
messages, and it should come up by itself whenever the gate is switched on. Today the
supplier's app shows our message in a narrow white column on half the screen, and a refusal is
wrapped in a Java error text. The end state he describes is our app in place of the supplier's
app, working with our own till system.

## 2. What we know (verified)

| Fact | Where it comes from |
|---|---|
| Each gate has an Android board with a 600 × 1024 screen: Android 7.1.2, Rockchip RK3126C / RK3128, Wi-Fi and a network socket | Seen on the Exit gate, 23 Nov (`docs/qa/proof-2026-11-23/SCRUM-68/gate-visit.md`) |
| The supplier's app is "BingdieGateMac" (package `com.bingdie.appgatemac`). On every scan it asks a server "open or not" and shows the server's text | The supplier's two-page interface note; the error text on the screen, 26 Nov |
| Pointed at Till 1's box, both gates scan, our box decides, and **the supplier's app opens the barrier itself** on our yes | Both gates, 26 Nov |
| The screen shows plain text only: line breaks, Thai, the baht sign and emoji work; bold, colour, pictures and layout do not. About 12 to 17 characters a line. A refusal always carries the app's own "java.lang.Exception:" line | 26 Nov photos |
| The Android settings are reachable with a USB mouse, and the gate's own browser can open a page served by Till 1's box | 23 Nov |
| Ticking Android's "Connect to PC" froze the gate's remote until a mouse cleared it | 23 Nov |
| The barrier's controller board (HX-X1) and its command list (open left, open right, passage reports) are documented | `docs/architecture/DEVICE_INVENTORY.md` §6 |
| The park still runs the gates on the supplier's server for daily operation; the readers are pointed at our box only for a test and set back afterwards | 1 Dec |

## 3. What we do not know

1. **No customisation instructions exist.** The supplier's documents cover the server contract
   and the controller board only. Nothing describes changing the app's layout or logo, or
   installing another app. Earlier questions to the supplier came back half answered.
2. **How a scan reaches Android.** The first scan after typing an address on 26 Nov carried
   stray keyboard characters in front, which suggests the scanner types like a keyboard. Not
   confirmed.
3. **How the supplier's app opens the barrier.** A relay on the Android board, or a serial
   line to the controller. Not known. A full replacement app must do the same thing.
4. **Whether the board accepts another app.** "Unknown sources", developer options and
   network debugging have not been looked at. Most boards of this kind allow all three.
5. **How the supplier's app starts at power-on** (as the Home app, or by a start-up hook).

Points 2 to 5 are answered by one short, read-only look at one gate (step 1 below).

## 4. The routes

### Route A: our screen on top, the supplier's app keeps working underneath (recommended first)

A small app of ours covers the whole screen with our layout. The supplier's app stays
installed and keeps doing the two things it already does well: reading the scan and opening
the barrier. Our box already makes every decision, so the box tells our screen what to show
(welcome, thank you, each refusal, time left, credit) at the same moment it answers the
supplier's app.

- Gives everything visible that was asked for: full screen, logo, our layout, colours, the
  guest's language, and a clean refusal with no Java text.
- Starts by itself at power-on.
- Needs none of the unknowns 2 and 3: we do not touch scanning or the barrier.
- Falls back by itself: when the box stops hearing from a gate (the reader was pointed back at
  the supplier's server, or the box is off), our screen hides and the supplier's screen shows
  as today. Daily operation on the old system is never blocked.
- Undo: uninstall our app. Nothing of the supplier's is changed.
- Limit: the gate still depends on the supplier's app for the scan and the barrier.

### Route B: our app replaces the supplier's app completely

Our app reads the scan, asks the box, opens the barrier and shows the screen. It is set as the
Home app, so it is what the gate boots into.

- The true end state: no dependence on the supplier's app.
- Needs unknowns 2 and 3 answered first. The practical way is to copy the supplier's app file
  off one gate and read how it scans and opens; the other way is the supplier telling us.
- Higher risk: a mistake here means a gate that does not open. It must be proven on one gate,
  out of opening hours, with the supplier's app kept installed for a one-minute switch back.
- The screens and the box connection built for Route A are reused unchanged; Route B adds the
  scan and the barrier.

### Route C: ask the supplier to change their app

Costs us nothing to build, but depends on a supplier who has answered slowly and partly, and
every later change of wording or layout would go through them. Worth asking in parallel for
one thing only: how their app opens the barrier.

## 5. Proposal

One app, two stages: **Route A now, Route B after it is proven**, both in the same app.

1. **Look at one gate (read-only, with the owner, about 20 minutes).** Android version and
   storage; whether "Unknown sources" and developer options are there; which app is the Home
   app; the list of installed apps; a photo of the cables between the Android board, the
   scanner and the controller. Copy the supplier's app file off the gate if decision D2 is yes.
2. **Screen designs for approval, before any code.** Pictures at the gate's real size
   (600 × 1024): waiting, welcome, thank you, each refusal, time ended. The wording comes from
   the Console's gate messages page that already exists.
3. **Build tools on the laptop.** Java and the Android build tools with an Android 7.1
   emulator (free, about 4 GB). A signing key for the app, kept outside the repository.
4. **Build stage A** and prove it on the emulator at the gate's screen size: the app, and on
   the box a small feed that tells each gate's screen what to show and hands the app file to
   the gate's browser.
5. **Install on the Exit gate first**, on the owner's yes, at the park: open the box's address
   in the gate's browser, install, allow "draw over other apps". Then: adult band, kids band,
   second scan, power the gate off and on (the screen must return by itself), point the reader
   back at the supplier's server (our screen must step aside).
6. **Entrance gate**, same steps.
7. **Stage B**, only after 5 and 6 and only if the scan and barrier methods are known: build,
   test on the Exit gate out of hours, set as Home app, keep the supplier's app for switch-back.

Installing needs no USB cable to a computer. That cable mode is what froze the gate on 23 Nov.
The gate's own browser fetches the app from Till 1's box over the park network; a USB stick is
the fallback.

## 6. Prerequisites

- A USB mouse at each gate for the Android settings (a small USB hub and a stick as fallback).
- Till 1's box switched on and on the park network (it serves the app and feeds the screens).
- The logo file and brand colours to use on the gate.
- A quiet lane and a moment out of busy hours for each install and for every stage B test.

## 7. Risks

| Risk | Answer |
|---|---|
| The board refuses other apps | Found in step 1, before anything is built |
| Our screen hides a message of the supplier's during daily operation | The screen shows only while the box hears from that gate; otherwise it hides |
| The supplier's app needs the scanner's typing to land in its own field | Our screen never takes the keyboard focus; proven in step 5 before the second gate |
| An old Android: modern web layout may not draw | The screens are drawn natively by the app, not as a web page |
| Stage B opens the barrier wrongly or not at all | One gate, out of hours, supplier's app kept, switch-back in a minute |
| The signing key is lost | Without it an update means uninstall and reinstall; the key is kept with the park's other private files |

## 8. Decisions for the owner

- **D1. Route.** A then B in one app (recommended), B directly, or ask the supplier only.
- **D2. The supplier's app file.** May it be copied off one gate and read, to learn how it
  scans and opens the barrier? Needed for stage B only.
- **D3. Build tools on the laptop** (free, about 4 GB).
- **D4. Designs first.** Screen pictures for approval before the build, and which logo file.
- **D5. Remote care.** Switch on network debugging on the gates so the app can be installed,
  updated and photographed from Till 1's box without a visit. Convenient, and one more open
  door on the park network, so it is a choice.
- **D6. Ask the supplier** how their app opens the barrier (the owner's message to send, in
  parallel).
