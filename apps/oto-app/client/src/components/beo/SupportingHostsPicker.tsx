import AssignmentSearchBar from "@/components/core/AssignmentSearchBar";
import { beoHostKey, type BeoHostPerson } from "@shared/beoSupportingHosts";

type Staff = { id: string; fullName?: string | null; nickname?: string | null };

export function SupportingHostsPicker({ label, staff, source, lead, value, saved, names, onChange }: {
  label: string;
  staff: Staff[];
  source: BeoHostPerson["type"];
  lead?: string;
  value: BeoHostPerson[];
  saved?: BeoHostPerson[];
  names?: string[];
  onChange: (value: BeoHostPerson[]) => void;
}) {
  const savedNames = new Map(saved?.map((person, index) => [beoHostKey(person), names?.[index]]));
  const available = staff.flatMap((person) => `${source}:${person.id}` === lead ? [] : [{
    ...person, fullName: person.fullName || person.nickname || "Unnamed staff member",
  }]);
  return (
    <fieldset className="min-w-0 space-y-1">
      <legend className="text-xs font-medium">{label}</legend>
      <AssignmentSearchBar
        employees={source === "employee" ? available : undefined}
        advisors={source === "user" ? available.map((person) => ({ ...person, preferredName: person.nickname })) : undefined}
        showEveryone={false}
        placeholder={`Add ${label.toLowerCase()}…`}
        value={value.map((person) => {
          const option = person.type === source ? staff.find((candidate) => candidate.id === person.id) : undefined;
          return {
            type: person.type === "employee" ? "employee" : "advisor",
            id: person.id,
            label: option?.nickname || option?.fullName || savedNames.get(beoHostKey(person)) || "Unavailable staff member",
          };
        })}
        onChange={(people) => onChange(people.map((person) => ({
          type: person.type === "advisor" ? "user" : "employee",
          id: person.id,
        })))}
      />
    </fieldset>
  );
}
