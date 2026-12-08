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

const hostList = z.array(personSchema)
  .refine((people) => new Set(people.map(beoHostKey)).size === people.length, "Each host can be added once per role");

export const supportingHostsSchema = z.object({
  birthday: hostList.optional(),
  program: hostList.optional(),
  activity: hostList.optional(),
}).strict();

export type BeoSupportingHosts = z.infer<typeof supportingHostsSchema>;
export type BeoSupportingHostNames = Partial<Record<BeoHostGroup, string[]>>;

export function beoHostNames(lead: string | null | undefined, additional: string[] | undefined): string {
  return [lead, ...(additional ?? [])].filter(Boolean).join(", ");
}
