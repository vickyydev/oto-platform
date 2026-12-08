**8 December 2026, Central staffed session closed.** Both park Pis reported the three-second reconnect release `c245e7d4e`. Both local print queues were empty, and Till 1 was listening for the gates. The park completed a real 1-baht PromptPay payment and five regular, full-price food-and-drink cash sales with pickup codes 721 to 725. All fifteen jobs for those five sales completed. SCRUM-1194 covers the deployed retry. SCRUM-1195 remains open for intermittent kitchen/bar print-port availability and a post-update physical order. The old POS stayed running. [Session report, payment and printer timings, and next physical checks](plans/park-live-test/PARK_CHECKPOINT_2026-12-08.md).

# Live testing phase — the one page to read first

Started 30 November 2026, when the owner began final testing at the park with the real
counter, printers, displays and gates, still pointed at **staging** as if it were production.
This page replaces re-reading the whole record. Detail lives in the files it links.
Jira: **SCRUM-1085** (the phase ticket) holds the same lists and the open questions.

## 1. Where things stand (read 30 Nov 2026, 12:30 Bangkok)

| What | Version | Note |
|---|---|---|
| main | `01abb81a0` (29 Nov) | main's checks pass since `54d8ad8f7` |
| Staging API, till (2 services), Console, launcher, booth, inbox | `54d8ad8f7` | = main by code |
| Staging HR app | `9ad2418f7` | = main by code |
| Staging Radar `2696de697`, QA worker `81c7642a` | older | QA worker is behind main |
| Production HR app | `6cd1569d7` (28 Nov) | the BEO and payroll fixes are live |
| Production API `5b9bf5b9a`, launcher `669e1c00f` | 25 / 22 Nov | sign-in change SCRUM-1061 not live |
| Counter box `oto-till` (Pi 5) | `0.1.0-20261126-f19b5c496` | offline on Tailscale since 27 Nov |
| Newest box release | `0.1.0-20261126-0a1bf8fc6` | adds Console gate wording + guest language; not installed |
| Booth box `oto-booth` | online on Tailscale | |

Releases are packed in `C:/oto-lanes/closing-checklist-20261125/packages/box-agent/dist/`.
Nothing in box code changed on main after `0a1bf8fc6`, so no fresh pack is needed.

## 2. Rules for every test day

- **Staging takes real money** (live payment gateway). Test sales in **cash** only. No QR or card
  payment unless the owner says so himself. Cancel an unpaid attempt at once.
- Never press Close Day. Never void or refund a sale older than today.
- A sale on a station of the real counter box prints **real wristbands** at the park.
- Never send a message from the staging inbox: it can reach real guests.
- The Pi, the gates and staging settings change **one step at a time, on the owner's yes**
  (his ruling at the park, 26 Nov).
- Never plug the Pi's Ethernet socket into the park network when the box was installed with
  `--printer-direct`: its address server would hand out addresses to park devices.
- Every install or update needs the Pi on the internet (`npm ci`).
- Keep wristband QR codes private. Name test records "ZZ TEST".

## 3. The kit and how it fits

- **One Pi drives one screen.** Two Pis = two kiosk screens. The third 10-inch monitor needs its
  own computer.
- **Keep both gate stations on one box** (`oto-till`): the no-pass-back state is per box.
- **Kitchen and bar tickets print on the selling till's box**: each till station needs its own
  kitchen and bar printer rows and jobs. No printer in the job = the ticket is silently skipped.
  There is no kitchen display screen.
- Printers are reached by `host:port` (9100): a LAN address on the park network, the Pi's own
  cable (`192.168.192.168:9100` with `--printer-direct`), or a USB bridge on `127.0.0.1:9100/9101`.
  The USB bridges on `oto-till` are hand-made services: **a second box does not have them**.
- The Console cannot set a band printer's width, height, darkness or speed. Park stock:
  25 × 246 mm, black mark 4 mm, print window from 50 mm for 80 mm. A new band-printer row needs
  these set through the API.
- **Fixed addresses**: the gate box (`192.168.88.12`, reserved), every LAN printer, and the second
  box if gates or printers ever point at it. Readers and tablets need none.
- **Certificates**: none needed while tills and displays use the staging web addresses. The one
  thing that needs a real certificate is the tablet-to-box offline bridge (Caddy, a park DNS
  zone, question Q736-3), never run on a Pi. **So tablet tills cannot sell with the internet
  down yet.** Gate decisions for known bands and the booth do keep working offline.
- Gate readers call the box: `http://192.168.88.12:8790/`. Entrance serial 6658 (reader 0),
  Exit 6661 (reader 1). A refusal shows inside the supplier app's Java error text.
- Tickets are whole hours, so an over-time test means waiting or shortening a test sale.

## 4. Commands

- Reach the counter box: `ssh -i ~/.ssh/oto_till_ed25519 oto@oto-till` (Tailscale) or
  `oto@192.168.88.12` on the park Wi-Fi.
- Update it (keeps the display set-up):
  `sh scripts/agent/push-release.sh oto-till <dist>/oto-box-0.1.0-20261126-0a1bf8fc6.tgz -- --printer-direct --kiosk-url "https://oto-pos-web-staging.onrender.com/display?keyboard=screen" --kiosk-scale 1 --rotate off`
  Roll back: relink `/opt/oto-box/current` to `0.1.0-20261126-f19b5c496`.
- A new box: `docs/ops/BOX_QUICKSTART.md` part C, then I2 for the upright 10-inch screen:
  `sudo bash oto-box/pi/install.sh --api https://oto-api-staging.onrender.com --kiosk-url "https://oto-pos-web-staging.onrender.com/display?keyboard=screen" --kiosk-scale 1 --rotate off --display-rotate 270 --display-output HDMI-A-2`
  then Console → Devices → Add a box (slot `till-2`, code valid 1 hour) → `sudo oto-box claim` →
  reboot → Console → Pair a display. Join Tailscale by hand: `sudo tailscale up --ssh --hostname <name>`.
- Health: `oto-box status` on the Pi; Console → Devices shows each box's version and devices.

## 5. What is waiting (full lists on SCRUM-1085)

- **Needs the park** (18 tickets): gates 68, 1077, 705; box 223, 700, 701, 711, 713, 780; display
  895, 896, 928, 929; printers 687, 688, 689, 1051; Thai type 919.
- **Waiting for the owner** (35 tickets). The first one: SCRUM-1061 — Codex declined the owner's
  final sign-in decision of 29 Nov twice and built only the "could not send" message.
- **Waiting for others** (10): SCB credential for the card terminal (709, 497), Maria (984), staff
  sign-ins (1065, 922), domain (923), legacy dumps (426, 675), Thai text (937), Twilio tester (908).
- **Staff face clock (1056)** has owner approval for isolated staging tests with a US$45 monthly allowance. The park's staff continue using the usual attendance method. The physical tablet comparison needs its own go-ahead. [Staging checks and proposed trial](../qa/proof-2026-11-30/SCRUM-1056/verification.md)
- **Parked by the owner**: staging auto-deploy 1079, 1057, 649, till go-live 925.

## 6. Today

**Newest checkpoint: `docs/progress/plans/park-live-test/PARK_CHECKPOINT_2026-12-01.md`** (1 December:
both counter tills on their own Pi boxes, the shared printer network, the park's kitchen and bar
printers at `192.168.88.205` and `192.168.88.203`, the traps found, and the open list). Where this
page and that file differ on the counter set-up, that file is newer.

The step-by-step plan for 30 November is `docs/progress/plans/park-live-test/PARK_DAY_2026-11-30.md`.
Test sources it reuses: `docs/qa/proof-2026-11-23/SCRUM-68/gate-visit.md` (ten gate checks),
`docs/ops/PLAYTEST_GUIDE.md`, `docs/ops/COUNTER_VOUCHERS.md`, `docs/ops/BOX_QUICKSTART.md`.
