import { and, asc, eq, inArray } from "drizzle-orm";
import { scheduleAssignments, scheduleShiftRows, shiftGroups, type TimeEvent } from "@shared/schema";
import { db } from "./db";

export async function rosterShifts(tenantId: string, branchIds: string[], date: string, employeeId?: string) {
  if (!branchIds.length) return [];
  return db.select({
    employeeId: scheduleAssignments.employeeId, branchId: scheduleShiftRows.branchId,
    startTime: scheduleShiftRows.startTime, endTime: scheduleShiftRows.endTime,
    shiftLabel: scheduleShiftRows.label, groupName: shiftGroups.name,
  }).from(scheduleAssignments)
    .innerJoin(scheduleShiftRows, and(eq(scheduleShiftRows.id, scheduleAssignments.shiftRowId), eq(scheduleShiftRows.tenantId, tenantId)))
    .innerJoin(shiftGroups, and(eq(shiftGroups.id, scheduleShiftRows.shiftGroupId), eq(shiftGroups.tenantId, tenantId)))
    .where(and(eq(scheduleAssignments.tenantId, tenantId), eq(scheduleAssignments.shiftDate, date),
      inArray(scheduleShiftRows.branchId, branchIds), employeeId ? eq(scheduleAssignments.employeeId, employeeId) : undefined))
    .orderBy(asc(scheduleShiftRows.startTime), asc(scheduleAssignments.id));
}

type RosterShift = Awaited<ReturnType<typeof rosterShifts>>[number];

export function branchAttendance(events: TimeEvent[], shifts: RosterShift[]) {
  const rows = new Map<string, { employeeId: string; branchId: string; events: TimeEvent[]; shift?: RosterShift }>();
  function row(employeeId: string, branchId: string) {
    const key = employeeId + "/" + branchId;
    let entry = rows.get(key);
    if (!entry) {
      entry = { employeeId, branchId, events: [] };
      rows.set(key, entry);
    }
    return entry;
  }
  for (const shift of shifts) {
    if (shift.employeeId) row(shift.employeeId, shift.branchId).shift ??= shift;
  }
  for (const event of events) row(event.employeeId, event.branchId).events.push(event);
  return Array.from(rows.values());
}
