# Walk-in at a newly configured park

**Local browser verification on 4 December 2026.** Source `5103721791423995b9c24ac5acbb4dfca9229359`. A receptionist and a guest used two independent Chromium sessions. The disposable database had a newly created park with the standard admissions package, the park's supervision bands and a required agreement unique to that park.

1. The guest entered the child's age as seven on the paired customer display. The display presented the park's agreement and required an acknowledgment. The receptionist used the supported cashier camera with a synthetic frame.
2. Staff checks showed **Drop-off required**. Completing the guest form registered one child for drop-off with the required agreement. The platform accepted the registration.
3. The customer display showed the THB 225 service charge. The cashier used Cash and saw **THB 915 paid** for the admission and supervision. Choosing **Check in now** issued one child's band in the local system.

| Moment | Cropped native screen |
| --- | --- |
| Required guest agreement | [Guest agreement](guest-required-agreement.png) |
| Receptionist's decision | [Cashier care requirement](cashier-required-drop-off.png) |
| Guest sees the fee | [Drop-off fee](guest-original-fee.png) |
| Recorded payment and door choice | [Till receipt and check-in choice](paid-check-in-choice.png) |

The local browser replay passed in 28.5 seconds. The local database, virtual box and synthetic camera provided the fixtures. Physical printing, live money and guest file storage were outside this run.
