/** Frozen admission-line classifications in the platform summary. All money here is satang. */
export interface AdmissionCustomerType {
  type: string;
  kids: number;
  adults: number;
  paidKids: number;
  freeKids: number;
  paidAdults: number;
  freeAdults: number;
  paidGuests: number;
  freeGuests: number;
  kidRevenueSatang: number;
  adultRevenueSatang: number;
  revenueSatang: number;
}

export type CustomerTypesCoverage = "complete" | "partial" | "unavailable";

const amounts = [
  "kids", "adults", "paidKids", "freeKids", "paidAdults", "freeAdults", "paidGuests", "freeGuests",
  "kidRevenueSatang", "adultRevenueSatang", "revenueSatang",
] as const;

export function combineAdmissionTypes(parts: readonly (readonly AdmissionCustomerType[] | undefined)[]) {
  const byType = new Map<string, AdmissionCustomerType>();
  for (const rows of parts) {
    for (const row of rows ?? []) {
      const prior = byType.get(row.type);
      if (prior) {
        for (const key of amounts) prior[key] += row[key];
      } else {
        byType.set(row.type, { ...row });
      }
    }
  }
  return [...byType.values()].sort((a, b) => b.revenueSatang - a.revenueSatang || a.type.localeCompare(b.type));
}

const typeLabels = new Map([
  ["thai", "Thai"], ["tourist", "Tourist"], ["expat", "Expat"], ["eat_and_play", "Eat & Play Package"],
  ["unknown", "Unclassified"],
]);

export function customerTypeCards(rows: readonly AdmissionCustomerType[]) {
  return rows.map(row => ({
    type: typeLabels.get(row.type) ?? row.type,
    tierCode: row.type,
    kidTickets: row.kids, adultTickets: row.adults, totalGuests: row.kids + row.adults,
    paidKids: row.paidKids, freeKids: row.freeKids, paidAdults: row.paidAdults, freeAdults: row.freeAdults,
    paidGuests: row.paidGuests, freeGuests: row.freeGuests, revenue: row.revenueSatang / 100,
  }));
}
