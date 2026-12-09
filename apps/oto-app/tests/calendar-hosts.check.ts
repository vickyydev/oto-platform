import assert from "node:assert/strict";
import { calendarHostGroups, calendarHostsOf, eventHostList, type BeoHostPerson } from "../shared/beoSupportingHosts";

const employee = (id: string): BeoHostPerson => ({ type: "employee", id });
const names = new Map([["employee:a", "Ann"], ["employee:b", "Bob"], ["user:c", "Cal"]]);
const lead = {
  assignedEmployeeId: "a", assignedUserId: null, resolvedUserId: null, backupEmployeeId: null,
  backupUserId: "c", supportingHosts: null,
};
const hosts = calendarHostsOf(calendarHostGroups({
  ...lead, supportingHosts: { birthday: [employee("a"), employee("b")], activity: [employee("b")] },
}), names);
assert.deepEqual(hosts.map(h => [h.name, h.role]), [
  ["Ann", "host"], ["Bob", "host"], ["Cal", "entertainment"], ["Bob", "activity"],
]);
assert.deepEqual(calendarHostsOf(calendarHostGroups(lead), names).map(h => h.name), ["Ann", "Cal"]);
const old = { ...lead, assignedEmployeeId: "missing", resolvedUserId: "c", backupUserId: null };
assert.deepEqual(calendarHostsOf(calendarHostGroups(old), names).map(h => h.name), ["Cal"]);
assert.equal(eventHostList.safeParse([employee("a"), employee("a")]).success, false);
assert.equal(eventHostList.safeParse([]).success, true);
console.log("Calendar host groups, legacy assignments, duplicate and empty selections passed.");
