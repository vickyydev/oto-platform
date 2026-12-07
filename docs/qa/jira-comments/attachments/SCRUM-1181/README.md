# Event host assignments

## Camp

On staging, the existing mobile Camp editor saved three hosts on 19 December
and showed all three after reopening. Adding a fourth kept the first three
and showed all four after reopening. The next day's host selection stayed
empty. The test camp and four invented staff records were removed.

Staging revision `d222a522549846589e2adf9bced118d9a4fcd135`.
Fixture cleanup `job-dcb8hem8bjmc73citp8g`.

## Birthday

Open the birthday in Events, then use **Event → Edit**. Staff can add or
remove people in Birthday Host, Program Host and Activity Host. The existing
Party Host remains the lead Birthday Host. The existing Entertainment Host
remains the lead Program Host. The saved BEO and Staff BEO PDF group names
under the role they cover.

The local migration added one nullable column for the extra assignments.
The Event window, Event record, and Event save tests passed. The Birthday
release branch starts from the staging build with the existing BEO preview
and the restaurant shift picker.

Staging revision `3ca5a5c9991be2603cf76417bc52a695fbf51459`,
deployment `dep-dcb8lk7iu5ks73879340`.

The browser saved and reopened three people in each group, including two
existing lead assignments. Removing a person from Activity Hosts kept them
in Birthday Hosts. The Event route refused a stale save, a duplicate choice
and a missing staff record. An unrelated AI Fill approval updated the adult
count and kept all host assignments. The Staff BEO PDF showed the final
three Birthday Hosts, three Program Hosts and two Activity Hosts under
their respective labels.

The test event and five invented staff records were removed. The cleanup
readback found zero test records. Cleanup `job-dcb8ollg1s2s73b2la8g`.
[Reopened Birthday host groups](birthday-hosts-staging.png).
