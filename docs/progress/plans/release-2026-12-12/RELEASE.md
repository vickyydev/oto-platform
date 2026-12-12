# 12 December release

**12 December 2026, 11:19 Bangkok. Six of eight morning fixes passed their staging walkthroughs.** Both staging tills serve `b67f19dbdb5a5010ae32df3bb2d081adbe519f55`. The staging API serves `d493d34379acaeddc81d2916e73e67180dcc698a` on Render deploy `dep-dcecc359fdbs73ekicv0`. Both API health checks returned 200. These revisions include evening work. Agent A made no morning production deployment.

SCRUM-1262, 1271, 1272, 1274, 1283 and 1285 passed on staging. Tapping the agreement wording worked on both staff and guest screens. The language choices retained the English heading. A cash ticket sale showed the English thank-you for 5.006 seconds and then the English waiting screen. SCRUM-1279 has focused phone and tablet layout coverage. The staging payment screen requires F&B Charge, which the park prohibited. SCRUM-1284 accepted typed digits in the staging discount field. The owner checks the native park iPad keyboard and window placement after release.

Agent B staged SCRUM-1273 and 1280 at `127f5a3a7` and checked the older till against its API. That revision predates the corrected phone History layout and SCRUM-1285. Today's later staging source also contains refunds, nanny care and migration 0164. The ten morning and guest-form fixes alone require API, POS and POS web, with no migration or Pi update. Their combined daytime production release has no verified, isolated staging revision.

Section 6 staging proof now includes the corrected SCRUM-1276 receipt and stock movements: one pair of grip socks sold, refunded once for THB 80 including THB 5.23 VAT, and restored to the same stock item. SCRUM-1275 grouped the family's receipts and opened the correct order. SCRUM-1281 opened Add time from the test band's code on phone History and at the reception till. SCRUM-1278 rejected age 18 and opened the nanny form for age 12. The no-child case has focused local coverage. SCRUM-1277 preserved the three custom translations through a staging configuration save and reopen; the temporary item was removed and earlier wording verified. The central Admin editing screen still needs proof. SCRUM-1282 had no on-shift ZZ TEST nanny for a staging assignment. Its band was verified through the template renderer. No actual reprint was requested.

Agent B recorded the guest photo and guest contact staging results on its two tickets. The 18:00 cut, ten-service staging alignment and final release scope are pending. [Staging evidence and deployment record](../../STATUS.md)

## Schema, boxes and data

- The till lane adds migration `0164_confirmation_translations.sql`. It adds one nullable JSON column to `pos.confirmation_item`, with no index or backfill. Old confirmation wording stays usable.
- SCRUM-1282 requires the matching box package at G3 if included. The rendered template shows a long nickname clipped inside the band window. No box was installed and no physical reprint was requested. [Template proof](../../../qa/jira-comments/attachments/SCRUM-1282/2026-12-12-nanny-band-template.png)
- The till lane requires no production data update. Agent B records the HR migration-ledger conditions and voucher mapping before the cut. Voucher data work is assigned to G4.
- Production rollback deploy IDs remain unverified pending G0 after Close Day on both tills and a release-specific owner go. Agent A has made no daytime production lookup for this record. The morning till rollback source was `09576cd73`.

## Cut and final walk

Record the full main commit, its CI outcome, the ten staging service revisions, the included and held tickets, and the ticket walkthrough results here at the cut. Record production deploy IDs and the exact approvals in the gate record when the owner opens those gates. [Release order](../../../handover/CODEX_RELEASE_PLAN_2026-12-12.md)
