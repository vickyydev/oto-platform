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
