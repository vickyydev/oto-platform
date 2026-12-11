import React from "react";
import type { CustomerTypesCoverage, customerTypeCards } from "../../../shared/customerTypes";

export type RecordedCustomerType = ReturnType<typeof customerTypeCards>[number];

const accents = new Map([
  ["tourist", "bg-blue-500"], ["thai", "bg-emerald-500"], ["expat", "bg-orange-500"],
  ["eat_and_play", "bg-violet-500"],
]);

const baht = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

export function RecordedCustomerTypes({ rows, coverage, onSelect, comparison }: {
  rows: RecordedCustomerType[];
  coverage: CustomerTypesCoverage;
  onSelect?: (row: RecordedCustomerType) => void;
  comparison?: (row: RecordedCustomerType) => React.ReactNode;
}) {
  const revenue = rows.reduce((sum, row) => sum + Math.round(row.revenue * 100), 0);
  const note = coverage === "unavailable" ? "Customer types were not recorded for this period." :
    coverage === "partial" ? "Customer types are available for only part of this selection." :
    rows.length === 0 ? "No ticket admissions in this period." : null;
  return <section className="space-y-2" aria-label="Customer Types">
    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Customer Types</h3>
    {note && <p data-testid="customer-types-coverage" className="text-xs text-muted-foreground">{note}</p>}
    <div className="grid grid-cols-2 gap-2">
      {rows.map(row => {
        const share = revenue !== 0 ? Math.round(Math.round(row.revenue * 100) * 100 / revenue) : null;
        const accent = accents.get(row.tierCode) ?? "bg-slate-500";
        const Card = onSelect ? "button" : "div";
        return <Card key={row.tierCode} type={onSelect ? "button" : undefined} onClick={onSelect ? () => onSelect(row) : undefined}
          className={`neu-card rounded-lg border p-2.5 space-y-1.5 text-left ${onSelect ? "cursor-pointer hover:ring-2 hover:ring-white/20 focus-visible:ring-2 transition-all" : ""}`} data-testid={`customer-type-${row.type.toLowerCase()}`}>
          <div className="flex items-center justify-between gap-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold"><i className={`w-2 h-2 rounded-full ${accent}`} />{row.type}</span>
            {share !== null && <span className="neu-badge px-1.5 py-0.5 text-[10px]" title="Share of recorded admission revenue">{share}%</span>}
          </div>
          {share !== null && <div className="neu-inset h-2 overflow-hidden rounded-full"><div className={`h-full rounded-full ${accent}`} style={{ width: `${Math.max(0,Math.min(100,share))}%` }} /></div>}
          <div className="text-xs text-muted-foreground">K: {row.kidTickets} &middot; A: {row.adultTickets}</div>
          <div className="text-xs text-muted-foreground">Adults: {row.paidAdults} paid &middot; {row.freeAdults} free</div>
          <div className="text-xs text-muted-foreground">Guests: {row.paidGuests} paid &middot; {row.freeGuests} free</div>
          <div className="text-xs font-bold metric-value">&#3647;{baht.format(row.revenue)}</div>
          {comparison?.(row)}
        </Card>;
      })}
    </div>
  </section>;
}
