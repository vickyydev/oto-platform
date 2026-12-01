# SCRUM-1091 staging proof (1 Dec 2026)

HR app staging, ZZ TEST records only, signed in as the staging admin. The plan
and the full record are in
`docs/progress/plans/offboarding-confirm-20261201/PLAN.md` (sections 10 and 13.5).

| when (UTC) | what |
|---|---|
| 07:52 | main `6880dc60c` pushed; `oto-app-staging` deployed by name at that SHA |
| 07:56:27 | `6880dc60c` live (the app's own version read back the same SHA) |
| 08:02-08:05 | `proof.mjs`: one ZZ TEST employee (Head Office, active, no login); the first run stopped at the Offboarding section (closed by default), so the rerun cancelled that run's offboarding through the app's door first and then ran every step |
| 08:06 | `logbook.mjs`: the logbook picture again, searched by the display name the log lines carry |
| 08:07 | `cleanup.mjs`: the ZZ TEST employee deleted through the app (204, then 404) |

Every picture is of a record made after the 07:56:27 deploy.

## Pictures

1. `01-profile-active.png`: the ZZ TEST profile, Active, with Offboard.
2. `02-step1-details-filled.png`: step 1 filled in (Termination, reason,
   notice 01-12-2026, last working day 20-12-2026, 2 days annual leave), the
   grey "Not started" line. Enter in a field then only moved to step 2.
3. `03-step2-letter.png`: step 2, the letter is a choice: "Make a termination
   letter to sign" or "No letter now"; nothing is made until the confirm.
4. `04-step3-check-and-confirm.png`: step 3, the summary of what will happen;
   "Confirm offboarding" stays off until "I have checked these details." is
   ticked. The profile behind it still reads Active.
5. `05-discard-question.png`: Escape on step 3 asks "Discard this
   offboarding?" and says nothing has been saved.
6. `06-profile-still-active.png`: after Discard, the profile is Active, with
   Offboard.
7. `07-confirmed-with-letter.png`: ticked and confirmed: "Offboarding
   confirmed", the signing link, the profile badge Leaving.
8. `08-profile-leaving.png`: the Offboarding section: "Leaving · Termination on
   20-12-2026", the letter awaiting signature, "Started by mistake?" with
   Cancel offboarding.
9. `09-last-day-asks-first.png`: changing the last working day asks first and
   says which shifts go; "Keep 20-12-2026" was pressed and nothing changed.
10. `10-cancel-offboarding-question.png`: Cancel offboarding says what goes
    back (Active, the dates and reason cleared, the unsigned letter withdrawn,
    the checklist and alerts removed, the log kept) and asks why.
11. `11-profile-active-again.png`: after the cancel, Active, with Offboard.
12. `12-activity-logbook.png`: the logbook: Offboarding Started, the state
    change to Leaving, the letter, Offboarding Cancelled ("Started by
    mistake") and the state change back to Active. The lower rows are the
    first run's, cancelled by the rerun.

## Read back through the app (`receipt.json`)

- After Enter on step 1, on step 3 and after Discard: status active, state
  ACTIVE, no offboarding type, reason, last day or notice date, and no
  offboarding record. The same as before the dialog opened.
- After Confirm offboarding: status active, state LEAVING, type TERMINATION,
  last working day 20-12-2026, an offboarding record; the letter's signing
  link answered 200.
- After Cancel offboarding: exactly the first read again (status active,
  state ACTIVE, the four fields empty, no offboarding record); the letter's
  signing link answered 404.
- The log: `offboarding_started`, `offboarding_letter_created`,
  `offboarding_cancelled` and the two `employment_state_changed` rows.

## Not shown on staging

- The cancel was pressed by an administrator: the staging manager sign-in has
  no HR app account. A manager's cancel (200, the profile back, the log row in
  the manager's name) and another branch's manager refused (404, nothing
  changed) are proven by `apps/oto-app/tests/offboarding-confirm.check.ts`.
- The ZZ TEST employee had no login, so step 3's "Login and face" line read
  "No login." For a profile with a login it reads "Kept and working until
  <last day>. From <next day>, the login opens My pay only and the face no
  longer clocks in." (the SCRUM-794 ruling; covered by the UI check).
