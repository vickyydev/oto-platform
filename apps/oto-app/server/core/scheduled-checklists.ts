type ChecklistAudience = {
  name: string;
  checklistType: string;
  assignedEmployeeId?: string | null;
  assignedEmployeeIds?: string[];
  assignedRoleId?: string | null;
  assignedRoleName?: string | null;
  assignedDepartmentId?: string | null;
  assignedDepartmentName?: string | null;
};

type Shift = { groupName: string; shiftLabel: string | null };

const normalize = (text?: string | null) => text?.trim().toLowerCase() ?? "";

/** Extra visibility for staff covering a team's opening or closing shift. */
export function scheduledChecklistMatches(template: ChecklistAudience, shifts: Shift[], branchName?: string | null) {
  if (template.checklistType !== "operational" || template.assignedEmployeeId || template.assignedEmployeeIds?.length) return false;

  const match = /^(waiter|reception) (opening|closing) checklist$/.exec(normalize(template.name));
  if (!match) return false;
  const [, team, duty] = match;
  const roleMatches = template.assignedRoleId && !template.assignedDepartmentId && normalize(template.assignedRoleName) === team;
  const departmentMatches = template.assignedDepartmentId && !template.assignedRoleId && normalize(template.assignedDepartmentName) === team;
  if (!roleMatches && !departmentMatches) return false;

  const group = team === "waiter" ? "service" : "reception";
  const robinson = normalize(branchName) === "oto play park, robinson chalong";
  return shifts.some(shift => {
    const teamOnRoster = normalize(shift.groupName);
    const shiftLabel = normalize(shift.shiftLabel);
    if (teamOnRoster === group && shiftLabel === duty) return true;
    // Robinson's rota uses Waitress and Reception with Morning and Evening duties.
    const robinsonTeam = team === "waiter" ? "waitress" : "reception";
    const robinsonDuty = duty === "opening" ? "morning" : "evening";
    return robinson && teamOnRoster === robinsonTeam && shiftLabel === robinsonDuty;
  });
}
