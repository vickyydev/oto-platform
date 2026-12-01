# Park counter: where it stands after 1 December 2026

The checkpoint to resume from on the next park day. Everything here is on **staging**. Passwords,
hardware addresses of devices and remote-access details are **not** in this file: they are in the
lead's local notes on the laptop.

## 1. What is set up

Two counter tills, each a Raspberry Pi 5 on its own SSD with a 10-inch upright customer display,
both on box build `0.1.0-20261126-f19b5c496`, both reachable remotely.

| | Till 1 (Pi) | Till 2 (Pi) |
|---|---|---|
| Box on staging | "HKT till box (Pi 5)", slot `till-1` | "HKT till box 2 (Pi 5)", slot `till-2` (new, 1 Dec) |
| Host | `oto-till` | `oto-till-2` |
| Receipt numbers | PI1 | PI2 (the old "Till 2 (test)" station, moved to the new box and renamed) |
| Receipts | shared Epson, over a stand-in USB network adapter | shared Epson, over its own network socket |
| Kids and adult bands | both band printers over USB | the same two printers over the network |
| Kitchen and bar | the park's own printers, over the park Wi-Fi | the same |
| Customer display | paired, starts by itself | paired, starts by itself |
| Gates | runs the gate service for Entrance and Exit | none (both gates stay on one box) |

### The two networks

- **Park network** (`192.168.88.x`, the park's router): internet for both Pis over Wi-Fi, the gate
  readers, and the park's own order printers.
- **Our printer network** (`192.168.0.x`, our own router and 8-port switch under the counter, the
  router's internet socket left empty on purpose): the Epson receipt printer `192.168.0.100`, the
  kids band printer `192.168.0.104`, the adults band printer `192.168.0.101`, and one cable from
  each Pi. The Pis never use this network for internet (the wired profile is "printers only").
  The Epson has an address reservation in the router; the owner was adding the two band printers'
  reservations as he left.

### The park's order printers (confirmed on paper, 1 Dec)

- **Kitchen: `192.168.88.205`. Bar: `192.168.88.203`.** Read from the labels on the printers and
  proven with a slip on each. Both tills have them as their Kitchen and Bar jobs, so **an F&B sale
  on either Pi till on staging prints in the real kitchen and at the real bar.**
- `docs/architecture/DEVICE_INVENTORY.md` says `.206` kitchen and `.208` bar. **That is wrong**;
  correcting it is part of SCRUM-1110.
- A third **service printer** (label `192.168.88.201`) prints the whole order on one slip. It did
  not answer on the network, and the till has no job for it: SCRUM-1110.

## 2. Proven on 1 December

- Till 2 end to end: sale PI2-000007 (cash, 1 adult + 1 child). The till drove its real display,
  and Till 2's box printed the receipt, the kids band and the adult band over the network.
- Till 1: sale PI1-000039 (cash) printed both bands over USB earlier in the day.
- Test prints from Till 2 on all five printers (receipt, kids band, adults band, kitchen, bar),
  each confirmed by the owner on paper.
- Both band printers take jobs over USB and over the network at the same time.

## 3. Traps found, so nobody steps in them again

1. **A box "test print" command that names a device prints on the till's receipt printer anyway**
   and reports success. Use the station test print by job (`POST /stations/:id/test-print` with
   `kind` and `role`), and read the box log for the device the job really went to.
2. **Band printer position.** The kids band printer prints about 11 mm left of the band on factory
   settings; the adults one does not. The only sideways correction lives inside the printer
   (`SHIFT`): it cannot be read back, every positive value is **added** to the last, zero and
   negative values are ignored, and only factory settings (`INITIALPRINTER`) clear it. State now:
   factory settings, then one `SHIFT 88,0`. **Never send that printer another correction by hand.**
   Measure with a ruler band (numbered lines across the band), never by eye. SCRUM-1111 moves this
   setting into the Console.
3. **Band printers join our network only after a power cycle.** Out of the box they sit on a
   factory address in another range; after a restart they take an address from the router.
4. **A new wired network on a Pi takes over its internet** unless the wired profile is set to
   "printers only" first. Both Pis now refuse automatic wired profiles.
5. **Till 1's own network socket is dead** (hardware). It reaches the printer network through a
   USB-C network adapter on a small USB-A converter, which drops when a cable is moved. A proper
   USB-A adapter replaces it.
6. **A station with a real paired display hides the till's own customer half**: a scripted sale
   needs the number typed on the Pi's screen (by a person, or by remote taps).
7. **The old device record is not the truth about the park.** The label on the device is.

## 4. Open, in the order to pick them up

1. **Gates.** Till 1's box is ready (gate service on port 8790, Entrance and Exit). Both readers
   are switched on but were **not calling our box** on 1 Dec evening: their server address appears
   to be set back to the supplier's program for the park's daily operation. To test: point each
   reader at `http://192.168.88.12:8790/`, scan the adult band of a fresh sale (entrance opens,
   second scan refused, exit opens; a kids band is refused at both by design), then **set the
   readers back**. The Console's gate wording and the guest's language (SCRUM-1078 and
   SCRUM-1077) are not on the boxes yet; the band design release in item 2 contains them, so one
   install covers both.
2. **New band design** (SCRUM-1109). Landed on main `b1382f708` and live on staging the same
   evening. The band shows a large K or A, the ticket plan, the date, the start and end time on
   one line, then on kids bands the care badge, allergy, party and diet, then the QR and its short
   code. It carries **no name, no nanny's name and no phone number** (the owner's word after the
   first previews). The box draws the band, so the new look prints only after box release
   `0.1.0-20261201-b1382f708` is installed on **both** Pis, on the owner's yes; until then the
   printers keep the old layout, already without those three lines. Then print one kids and one
   adults band per printer, photograph them and attach the photos to the ticket. Previews:
   `docs/qa/proof-2026-12-01/SCRUM-1109/`.
3. **Proper USB-A network adapter for Till 1**, then its bands and receipts go network-only and the
   two USB band cables come out.
4. **Router reservations** for the two band printers, if not finished.
5. **Service printer** (SCRUM-1110) and **band position in the Console** (SCRUM-1111).
6. From earlier the same day (SCRUM-1108): the placeholder tax ID on receipts, stale print jobs on
   Till 1's box, the band time that wraps (covered by SCRUM-1109).
7. Camera permission on both displays once the second webcam is in.

## 5. Tickets touched on 1 December

SCRUM-1085 (the phase, comments with the state), SCRUM-1108 (Till 1 counter check findings),
SCRUM-1109 (band design), SCRUM-1110 (service printer, wrong device record), SCRUM-1111 (band
position per printer in the Console).
