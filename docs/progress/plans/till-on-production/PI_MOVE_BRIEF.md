# Brief: the runbook for moving the two counter boxes to production (11 Dec 2026)

Owner's go (11 Dec): the two counter tills sell on production today; the boxes are re-pointed between 09:00 and 10:00 at the park. Relayed questions never narrow it.

## The one job

Write an exact, checked runbook for moving one counter box (a Raspberry Pi 5 running the box agent, a till kiosk and a customer display) from the staging api to the production api, and for moving it back within minutes if production fails. Research and writing only.

Hard limits: do not connect to either Pi, do not run anything against staging or production, do not change code. The lead session runs the runbook on the hardware, one till at a time, on the owner's word.

## What is known

- Two boxes at the park: slot `till-1` and slot `till-2`, both claimed on staging, both on box release `0.1.0-20261210-22a31b22b`. Till 2 is moved first; Till 1 only after Till 2 has sold, printed and opened the gate on production.
- The production api will be at the commit staging runs. The stations, devices and print routing of both boxes will already exist on production as rows copied from staging, with each box row UNCLAIMED. The till's web address on production will be `https://pos.otoplay.org`.
- Never run the installer from `/opt/oto-box/current/pi/install.sh`: use an unpacked release or `push-release.sh`.
- Both customer displays use `--display-rotate 90`. Both boxes use `--printer-direct`.
- Three things on the boxes were installed by hand and are outside the installer. They must survive untouched: the USB printer bridges on Till 1, the keepalived stand-by that moves the gate address between the two boxes, and the wired printer routes in the network profile `printer-link`.
- What options each box was last installed with is NOT recorded. The runbook must start with read-only commands that show them on the box.

## What the runbook must contain

1. **What ties a box to one backend.** Every file, unit, environment value and stored record on the box that names the api, the till or display address, the box's identity (secret, sync key, epoch), allowed origins and the bridge. Paths and the code that reads each one.
2. **The box's local store.** What it holds (catalogue copy, unsent sales, band codes, cash day), and what happens to each part when the api address changes. State plainly whether a box re-claimed on a different backend starts with a clean store or carries old records over, and cite the code.
3. **Before the move, on staging:** how to see that nothing is waiting to upload, and what must be closed (cash day, held sales) so nothing is stranded.
4. **Keep the way back.** Which files to copy aside so that returning to staging is a restore of the old identity and store, not a new claim. Exact commands.
5. **The move, per till,** as numbered commands with the expected output of each: read the present options, stop what must stop, copy aside, install with the production api address and the claim code, set the kiosk and customer display addresses, pair the customer display, start, and the checks that show the box online on production. Carry every option found in step one; never drop the display rotation or the direct printing.
6. **After the move:** how to confirm from the box that printers, the scanner and the gate listener are reachable, without printing: status queries to receipt printers only, connect-only to band, kitchen and bar printers, never a feed, cut or calibration command to a band printer.
7. **The way back,** as numbered commands, with how long it takes.
8. **What the production api and the till's web service must allow** for a box and its kiosk to work: allowed origins, bridge origins, any setting that names a host.
9. **Open risks,** each with the file and line that raises it, and everything you could not confirm from the code.

## Rules

- The repository is public: no Tailscale names or addresses, no LAN addresses, no passwords, no people's names. Write `<box address>` and `<claim code>`.
- Write to `docs/progress/plans/till-on-production/PI_MOVE_RUNBOOK.md` on branch `codex/pi-move-runbook-20261211`. Push after each section is finished so the lead session can follow. Commits per `CONTRIBUTING.md`, no attribution lines.
- Needed by 08:45. Sections 1, 2, 4, 5 and 7 first.
- Work efficiently: read the code that answers the question, write the answer. Do not run test suites, do not wait on CI, do not open pull requests.
