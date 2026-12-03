# Customer forms evidence and publication manifest

The independent cashiers, guest displays and the public website used staging. The customer forms observer used one reception login on the Forms till, a separate administrator account, and unauthenticated public and customer browsers. The role grants and retirement receipts are in the cleanup record. The local hosted gateway and kiosk scenarios used a disposable park at the same application version; the database was removed after the browser run.

[Full form matrix](FORM-MATRIX.md) · [Staging financial records](staging-receipts.json) · [Form timings](staging-form-timings.json) · [Booking and cancellation records](staging-public-booking.json) · [Public form and display measurements](staging-public-ux.json) · [Cleanup and role readback](staging-cleanup.json) · [Local kiosk evidence](local-native-booking-fallback.json) · [File inventory and SHA-256 hashes](artifact-sha256.tsv)

## Verified Jira evidence

Every issue below was read back under SCRUM-1117 in To Do. Attachment counts are the counts on Jira at readback. The first two tickets were filed by the overall audit lead with these Forms screenshots.

| Issue | Finding | Jira images | Evidence comment(s) |
| --- | --- | ---: | --- |
| [SCRUM-1141](https://oto-suite-dev.atlassian.net/browse/SCRUM-1141) | Cashier refresh loses active drop-off draft | 3 | 15625 |
| [SCRUM-1142](https://oto-suite-dev.atlassian.net/browse/SCRUM-1142) | Guest refresh clears the pending help indicator | 3 | 15626 |
| [SCRUM-1144](https://oto-suite-dev.atlassian.net/browse/SCRUM-1144) | A resumed sale hides the ฿225 drop-off line | 2 | 15629 |
| [SCRUM-1145](https://oto-suite-dev.atlassian.net/browse/SCRUM-1145) | A resumed family is directed to reprint instead of the paid check-in choices | 3 | 15630 |
| [SCRUM-1146](https://oto-suite-dev.atlassian.net/browse/SCRUM-1146) | Staff cannot see the field or progress during family identification | 2 | 15631 |
| [SCRUM-1152](https://oto-suite-dev.atlassian.net/browse/SCRUM-1152) | A seven-year-old’s prepaid care menu accepted a bar item | 1 | 15638 |
| [SCRUM-1154](https://oto-suite-dev.atlassian.net/browse/SCRUM-1154) | Prepaid bottled water prevents a public booking and gives no recovery guidance | 3 | 15640, 15643 |
| [SCRUM-1158](https://oto-suite-dev.atlassian.net/browse/SCRUM-1158) | An administrator can disconnect an operating kiosk with one click | 1 | 15648 |
| [SCRUM-1161](https://oto-suite-dev.atlassian.net/browse/SCRUM-1161) | Refreshing the public website discards a completed family care form | 1 | 15652 |
| [SCRUM-1162](https://oto-suite-dev.atlassian.net/browse/SCRUM-1162) | The public payment action extends beyond narrow phone screens | 1 | 15653 |

## Publishing scope

Only the evidence files in this directory and the corresponding images under the named Jira attachment directories are intended for the audit. Images were visually reviewed. Guest and staff identifiers in these captures are synthetic labels. Contact values, sign-in material, pairing codes, booking references that can be scanned, actual admission QR images, band codes and private photo regions are excluded or obscured. The numerical readbacks omit personal contact details, payment instrument data and signing material. Device screenshots use cropped native labels and harmless interface icons.

The three completed staging receipts total ฿3,435. Two external public payment controls expired unpaid after cancellation. Positive public payment to self-service kiosk issuance was observed on the local simulator. No physical scanner, gate, printer, bank transfer, delivery to a real messaging account or camera image of a person forms part of this proof.

The SHA-256 inventory covers evidence files and the form matrix. This manifest and its inventory exclude themselves from the hash list.
