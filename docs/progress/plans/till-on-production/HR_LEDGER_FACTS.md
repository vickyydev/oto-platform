# The HR app's migrations on production and staging: the facts (11 Dec 2026, 07:56)

This corrects the migration section of [HR_JOIN_BRIEF.md](HR_JOIN_BRIEF.md). It was read from this morning's backup of production (taken 07:45) and from a copy of staging (07:34), by content hash of every migration file.

## What is true

- The migrator applies every journal entry whose `when` is later than the newest `created_at` in `otoapp.__drizzle_migrations`. It does not compare the whole ledger with the journal. The brief's claim that it does was wrong.
- The two lines do NOT hold different SQL under the same numbers. For every tag both lines have, the file content is identical. Only the `when` stamps differ for 0069, 0070 and 0072 (the live line stamped them earlier).
- **Staging** has applied every entry of main's journal (79 rows, newest `created_at` 1796870019535, tag 0078). Every migration of the live line is already applied there by content.
- **Production** has applied exactly the live line's journal (64 rows, newest `created_at` 1796716800001, tag 0073_beo_supporting_hosts).
- Main's journal has thirteen entries whose SQL production has never run:

| Tag | `when` | With main's journal on production |
|---|---|---|
| 0062_payroll_booth_bonus | 1795864844225 | skipped: older than production's newest |
| 0063_staging_face_clock | 1796030693050 | skipped |
| 0064_beo_parts_data | 1796161031928 | skipped |
| 0065_otoapp_v_event_packages_adults_mode | 1796223156065 | skipped |
| 0066_beo_steps_release | 1796227258445 | skipped |
| 0067_workshop_booking_roster | 1796247981668 | skipped |
| 0068_otoapp_v_event_packages_same_dish_two_lines | 1796279415540 | skipped |
| 0071_live_nanny_roster | 1796648400000 | skipped |
| 0074_core_events_pos_booking | 1796716800002 | runs |
| 0075_approval_requests | 1796805572999 | runs |
| 0076_custom_party_lines | 1796832669590 | runs |
| 0077_otoapp_v_event_packages_custom_party | 1796843722772 | runs |
| 0078_party_slips_ten | 1796870019535 | runs |

So main's journal, deployed to production as it stands, would silently leave eight migrations out and then run five that were written on top of them.

## What the join needs

1. Keep main's migration files and journal as they are: staging must see nothing new to run.
2. Get the eight skipped migrations onto production, in their own order, before 0074 to 0078 run there. Two ways; choose the one you can prove, and say which:
   - a step run once against production before the release (a script that applies 0062 to 0068 and 0071 in journal order and records each in the ledger with its own hash and `when`), after which the app's own migrator runs 0074 to 0078; or
   - new journal entries stamped later than staging's newest, written so that each statement is safe to run where it already exists, and ordered so that nothing 0074 to 0078 need is missing when they run. This is harder, because 0074 to 0078 run first on production.
3. Check each of the eight against what production already has from 0069, 0070, 0072 and 0073, which ran there BEFORE them (on main they ran after): a view or column one of the eight re-creates must not undo what those four made.
4. Prove it on two databases and compare the result: after the whole sequence, the `otoapp` schema built from production's shape must equal the one built from staging's shape (structure dump, no differences), and the app must start on each.

## Material for the proof runs

Structure-only dumps of both databases, with no rows except the two migration ledgers, are on the work laptop outside the repository:

- `C:\oto-data\work\hr-join\prodtoday-schema.sql` (production, 11 Dec 07:45)
- `C:\oto-data\work\hr-join\stagecopy-schema.sql` (staging, 11 Dec 07:34)

Load each into its own disposable database. They hold no personal data. Do not connect to the real databases.

## Order of work

Settle the code conflicts and this migration plan first, push, and report. The lead session rehearses the production step on a full copy of production before anything is released.
