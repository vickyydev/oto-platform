# Central Floresta shift eligibility

The seven shift settings allowed Manager or Party Host in addition to the
teams that normally work those shifts. The picker and the save check each
accept one matching job role. The correction removed the extra roles from
the seven shift settings.

| Shift | Job roles removed in production |
| --- | --- |
| Reception Mid | Manager |
| Event Morning | Party Host |
| Event Evening | Manager, Party Host |
| Barista Opening | Manager |
| Barista Closing | Manager |
| Service Closing | Manager |
| Nanny Opening | Manager |

Staging had an additional Party Host setting on Reception Mid. That setting
was also removed to give the same result at both sites.

## Staging

- The December 22 picker showed all seven extra choices before the correction.
  [Picker before the correction](shift-picker-before.png)
- The same picker showed Management and Birthday Host after the correction.
  The server refused all seven mismatched saves. A qualified Reception worker
  and a qualified Management worker each saved a shift.
  [Picker after the correction](shift-picker-after.png)
- Both invented workers, their test shifts and their role links were removed.
  A fresh read confirmed the corrected settings and all 70 existing roster
  assignments on those shift rows.

HR revision c00c9a4affc4d6c09f63f8a8ddb15e20bec3e62e. Staging settings update job-dcb6h3ou01pc73fcmei0, fresh read job-dcb6higu01pc73fcnnig and test cleanup job-dcb6hb0jo6nc73dk2a8g.


## Production

The settings update removed eight role grants across seven shifts. The live
readback preserved all 253 saved assignments on those shifts. All 63
current or future assignments kept their prior role eligibility. The pictured
case now matches only the six existing
Management and Birthday Host choices for December 22. HR returned a healthy
status after the update.

HR revision a600b4fcef45d62903be6535c0d9994754ad0a5c. Production settings update job-dcb6hoqvcj2c73c8ipcg,
fresh read job-dcb6hrtg1s2s73aruf9g and date-specific eligibility check job-dcb6i1h7lnhs73dpd4f0.
Staging and production use their existing HR builds. The rollout changed
shift settings only.

## Restaurant follow-up, 7 December

Several restaurant shifts listed Barista and Waiter as qualifying roles. This
gave a Waiter-only employee Barista options and a Barista employee Service
options. Barista shifts now require Barista at both branches. Central
Floresta's Service shifts and Robinson Chalong's Waitress shifts require
Waiter. A qualified person with both roles can still cover both kinds of
shift where the department scope permits.

Central Floresta has two Service Opening choices and two Service Closing
choices with the same hours. One choice in each pair allows qualified staff
from any department. The other is specific to the Waiter department. Both
scopes have saved assignments. The picker displays their scope and keeps
their original shifts and duty labels.

### Staging proof

| Branch | Shift settings checked | Eligibility checks | Mismatched saves refused | Qualified saves accepted |
| --- | ---: | ---: | ---: | ---: |
| Central Floresta | 9 | 27 | 2 | 3 |
| Robinson Chalong | 4 | 12 | 2 | 3 |

The Central browser checked Waiter-only, Barista-only and dual-role profiles.
The six invented employees, test shifts, generated breaks and temporary week
plans were removed. A fresh read confirmed all 516 original assignments across
these shifts were preserved.

- [Waiter picker with the two Service scopes](restaurant-waiter-picker.png)
- [Barista picker with the two Barista scopes](restaurant-barista-picker.png)

Staging served `d222a522549846589e2adf9bced118d9a4fcd135` in Render
`dep-dcb7pg2vcj2c73ccgn70`. The settings update was
`job-dcb7ntqvcj2c73ccc4og`, the test cleanup was
`job-dcb7sb3rjlhs73cbc2vg` and the independent read was
`job-dcb7sgu7bikc73cqc2lg`.

### Production settings

The production settings update removed 12 extra role links from 11 shifts.
A fresh read checked 12 restaurant shifts and all 696 existing assignments,
including 81 dated today or later. The five already-scheduled Service cover
assignments stayed on the rota. The reported Waiter profile now matches four
Service choices. The reported Head Barista profile matches three Barista choices.

Settings update `job-dcb7sgp7lnhs73dtibg0`, initial independent read
`job-dcb7t5dg1s2s73b03bs0` and reported-date check
`job-dcb7srjrjlhs73cbdo80`.

Production serves `b81deb66b4962a81cd66913dd6336aed1bd73d52` in Render
`dep-dcb7so5g1s2s73b028g0`. HR returned HTTP 200 and its live scheduling
bundle serves the scope labels. Final settings read `job-dcb7uenlk1mc73cllnrg`.

### Source for the next HR release

The picker change is commit `29e3e80a50cabca3bdeca39ad7224e5ceef1b16d`
on `lane/restaurant-shift-roles-20261207`. The local app build and the
typecheck limit passed. The same picker patch was applied to the running
staging and production base revisions separately. This keeps the BEO preview
in the staging build. Include the picker commit when preparing the next
shared HR release.

## Reported December 21 and 24 cases

The restaurant template checks were correct. One employee in the Waiter
department had only the Barista job role, had five upcoming Service shifts,
and had never been booked as a Barista. Correcting the profile restored the
four Service choices for 21 December and preserved the five scheduled shifts.
The review found no other Waiter or Barista profiles missing their department's
matching job role across the two branches.

For 24 December, the Promotion profile had the intended Sales Booth and
Entertainer roles. Three Central Floresta Nanny settings also allowed
Entertainer. Removing that role from all three keeps the Nanny and Activity Host
roles eligible. All 195 saved Nanny assignments, including 60 upcoming, were
preserved. The two-branch review found no other Nanny templates or saved
scheduling templates with those three role rules.

Staging refused four wrong saves, accepted three qualified saves and had no
test records after cleanup. The settings changes were applied on both
environments. The running app revisions stayed `3ca5a5c9991be2603cf76417bc52a695fbf51459`
on staging and `b81deb66b4962a81cd66913dd6336aed1bd73d52` on production.

[Waiter options](recurrence-waiter.png) · [Promotion options](recurrence-promotion.png).

Staging update `job-dcb92lu7bikc73cts8i0`, cleanup
`job-dcb93d67bikc73ctui3g`, readback `job-dcb93mnlk1mc73cp2pq0`.
Production update `job-dcb93mm7bikc73ctvkcg`, readback
`job-dcb941m8bjmc73cklmqg`, date-specific check `job-dcb941jrjlhs73cfbnrg`.
