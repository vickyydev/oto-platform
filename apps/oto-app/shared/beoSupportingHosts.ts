import { z } from "zod";

export const BEO_HOST_GROUPS = ["birthday", "program", "activity"] as const;
export type BeoHostGroup = typeof BEO_HOST_GROUPS[number];

export const BEO_HOST_LABELS: Record<BeoHostGroup, string> = {
  birthday: "Birthday Host",
  program: "Program Host",
  activity: "Activity Host",
};

const personSchema = z.object({
  type: z.enum(["employee", "user"]),
  id: z.string().min(1).max(100),
}).strict();
export type BeoHostPerson = z.infer<typeof personSchema>;
export const beoHostKey = (person: BeoHostPerson): `${BeoHostPerson["type"]}:${string}` => `${person.type}:${person.id}`;

export const eventHostList = z.array(personSchema)
  .refine((people) => new Set(people.map(beoHostKey)).size === people.length, "Each host can be added once per role");

export const supportingHostsSchema = z.object({
  birthday: eventHostList.optional(),
  program: eventHostList.optional(),
  activity: eventHostList.optional(),
}).strict();

export type BeoSupportingHosts = z.infer<typeof supportingHostsSchema>;
export type BeoSupportingHostNames = Partial<Record<BeoHostGroup, string[]>>;

export function beoHostNames(lead: string | null | undefined, additional: string[] | undefined): string {
  return [lead, ...(additional ?? [])].filter(Boolean).join(", ");
}

export type CalendarHost = BeoHostPerson & { name: string; role: "host" | "entertainment" | "activity" };

type CalendarAssignment = {
  assignedEmployeeId: string | null; assignedUserId: string | null; resolvedUserId: string | null;
  backupEmployeeId: string | null; backupUserId: string | null; supportingHosts: BeoSupportingHosts | null;
};

export function calendarHostGroups(row: CalendarAssignment) {
  const candidates = (employee: string | null, user: string | null, resolved?: string | null): BeoHostPerson[] => [
    ...(employee ? [{ type: "employee" as const, id: employee }] : []),
    ...(user ? [{ type: "user" as const, id: user }] : []),
    ...(resolved ? [{ type: "user" as const, id: resolved }] : []),
  ];
  return [
    { role: "host" as const, lead: candidates(row.assignedEmployeeId, row.assignedUserId, row.resolvedUserId), others: row.supportingHosts?.birthday ?? [] },
    { role: "entertainment" as const, lead: candidates(row.backupEmployeeId, row.backupUserId), others: row.supportingHosts?.program ?? [] },
    { role: "activity" as const, lead: [], others: row.supportingHosts?.activity ?? [] },
  ];
}

export function calendarHostsOf(groups: ReturnType<typeof calendarHostGroups>, names: ReadonlyMap<string, string>) {
  const hosts: CalendarHost[] = [];
  for (const { lead, others, role } of groups) {
    const primary = lead.find(person => names.has(beoHostKey(person)));
    for (const person of [...(primary ? [primary] : []), ...others]) {
      if (hosts.some(host => host.role === role && beoHostKey(host) === beoHostKey(person))) continue;
      hosts.push({ ...person, role, name: names.get(beoHostKey(person)) || "Unavailable staff member" });
    }
  }
  return hosts;
}
