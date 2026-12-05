type Identified = { id: string };

type ShiftRow = Identified & {
  assignments: Identified[];
  breaks?: Identified[];
};

function mergeById<T extends Identified>(first: T[], next: T[]): T[] {
  const items = new Map(first.map(item => [item.id, item]));
  for (const item of next) items.set(item.id, item);
  return Array.from(items.values());
}

/** Each week repeats the shared row with its own assignments and dated breaks. */
export function mergeMonthShiftRows<T extends ShiftRow>(weeks: { shiftRows: T[] }[]): T[] {
  const rows = new Map<string, T>();
  for (const week of weeks) {
    for (const row of week.shiftRows) {
      const previous = rows.get(row.id);
      rows.set(row.id, previous ? {
        ...previous,
        assignments: mergeById(previous.assignments, row.assignments),
        breaks: mergeById(previous.breaks ?? [], row.breaks ?? []),
      } : row);
    }
  }
  return Array.from(rows.values());
}
