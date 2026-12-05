import { useQuery } from "@tanstack/react-query";

type FormerPeriod = {
  startDate: string;
  lastWorkingDay: string;
  contracts: { id: string | null; title: string | null; signed: boolean; downloadable: boolean }[] | null;
  openings: { name: string; days: number }[] | null;
  leave: { type: string; from: string; to: string }[] | null;
  punches: { when: string; type: string; branch: string }[] | null;
};

export function FormerEmploymentHistory({ employeeId, canViewSalary }: { employeeId: string; canViewSalary: boolean }) {
  const history = useQuery<FormerPeriod[]>({ queryKey: ["/api/employees", employeeId, "former-employments"] });
  if (history.isError) return <p role="alert">Former employment history could not be loaded.</p>;
  if (!history.data?.length) return null;
  return <section className="rounded-md border p-4" aria-label="Former employment" data-testid="former-employment-history">
    <h3 className="font-medium">Former employment</h3>
    {history.data.map(period => <details key={period.startDate} className="mt-2">
      <summary className="cursor-pointer">{period.startDate} to {period.lastWorkingDay} · Read only</summary>
      <div className="mt-3 space-y-3 text-sm">
        {period.contracts?.map((contract, index) => <p key={contract.id ?? index}>
          {contract.title || "Former contract"}{contract.signed && " · Signed"}
          {contract.signed && contract.downloadable && contract.id && canViewSalary && <a className="ml-2 underline" href={`/api/contracts/${contract.id}/download-signed-pdf-auth`}>Download signed contract</a>}
        </p>)}
        {!!period.openings?.length && <details><summary>Former leave opening balances</summary><ul>
          {period.openings.map(item => <li key={item.name}>{item.name} · {item.days} days</li>)}</ul></details>}
        {!!period.leave?.length && <details><summary>Leave records ({period.leave.length})</summary><ul>
          {period.leave.map((item, index) => <li key={index}>{item.from} – {item.to} · {item.type}</li>)}</ul></details>}
        {!!period.punches?.length && <details><summary>Attendance ({period.punches.length} punches)</summary><ul>
          {period.punches.map((item, index) => <li key={index}>{item.when} · {item.type} · {item.branch}</li>)}</ul></details>}
      </div>
    </details>)}
  </section>;
}
