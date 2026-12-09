import { and, eq, inArray, sql } from "drizzle-orm";
import { BEO_HOST_GROUPS, beoHostKey, type BeoSupportingHosts, type BeoSupportingHostNames } from "@shared/beoSupportingHosts";
import { beoPartyHostAssignments, employees, operators, users } from "@shared/schema";
import type { DbExecutor } from "./packageSnapshot";

export async function writeBeoHosts(
  ex: DbExecutor,
  eventId: string,
  primary: Omit<Partial<typeof beoPartyHostAssignments.$inferInsert>, "supportingHosts">,
  supporting?: BeoSupportingHosts,
) {
  await ex.insert(beoPartyHostAssignments).values({ ...primary, supportingHosts: supporting, eventId })
    .onConflictDoUpdate({
      target: beoPartyHostAssignments.eventId,
      set: {
        ...primary,
        ...(supporting === undefined ? {} : {
          supportingHosts: sql`coalesce(${beoPartyHostAssignments.supportingHosts}, '{}'::jsonb) || ${JSON.stringify(supporting)}::jsonb`,
        }),
        updatedAt: new Date(),
      },
    });
}

export async function supportingHostDirectory(ex: DbExecutor, held: BeoSupportingHosts, tenantId: string, operatorId?: string | null) {
  const people = BEO_HOST_GROUPS.flatMap((group) => held[group] ?? []);
  const employeeIds = [...new Set(people.filter((person) => person.type === "employee").map((person) => person.id))];
  const userIds = [...new Set(people.filter((person) => person.type === "user").map((person) => person.id))];
  const employeeRows = employeeIds.length
    ? await ex.select({ id: employees.id, preferred: employees.nickname, fullName: employees.fullName })
        .from(employees).where(and(eq(employees.tenantId, tenantId), inArray(employees.id, employeeIds)))
    : [];
  const userRows = userIds.length && operatorId !== null
    ? await ex.select({ id: users.id, preferred: users.preferredName, fullName: users.fullName })
        .from(users).innerJoin(operators, eq(users.operatorId, operators.id))
        .where(and(eq(operators.tenantId, tenantId), inArray(users.id, userIds),
          operatorId === undefined ? undefined : eq(operators.id, operatorId)))
    : [];
  return new Map([
    ...employeeRows.map((row) => [`employee:${row.id}`, row.preferred || row.fullName] as const),
    ...userRows.map((row) => [`user:${row.id}`, row.preferred || row.fullName] as const),
  ]);
}

export async function supportingHostsAreInScope(ex: DbExecutor, held: BeoSupportingHosts, tenantId: string, operatorId: string | null) {
  const names = await supportingHostDirectory(ex, held, tenantId, operatorId);
  return BEO_HOST_GROUPS.every((group) => (held[group] ?? []).every((person) => names.has(beoHostKey(person))));
}

export async function supportingHostNamesOf(ex: DbExecutor, held: BeoSupportingHosts | null | undefined, tenantId: string): Promise<BeoSupportingHostNames> {
  if (!held) return {};
  const names = await supportingHostDirectory(ex, held, tenantId);
  return Object.fromEntries(BEO_HOST_GROUPS.map((group) => [
    group, (held[group] ?? []).map((person) => names.get(beoHostKey(person)) || "Unavailable staff member"),
  ]));
}
