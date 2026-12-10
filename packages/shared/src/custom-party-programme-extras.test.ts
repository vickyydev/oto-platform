import { describe, expect, it } from 'vitest';
import {
  customPartyExtraChildrenOf,
  customPartyLinesProblemOf,
  customPartyProgrammeExtrasOf,
  customPartyTotalsOf,
  type CustomPartyLine,
} from './custom-party';

/**
 * SCRUM-1200 — a Custom Party's programme charges its extra children: the kids above the
 * programme's limit, at its extra-child price, as a line of its own under the programme, shown
 * in the total from the start and kept in step with the kids.
 */

const KIDS = '00000000-0000-4000-8000-000000000001';
const ADULTS = '00000000-0000-4000-8000-000000000002';
const SHOW = '00000000-0000-4000-8000-000000000003';
const TICKET = '00000000-0000-4000-8000-0000000000aa';
const MAGIC = '00000000-0000-4000-8000-0000000000bb';

const line = (over: Partial<CustomPartyLine> & Pick<CustomPartyLine, 'id' | 'category' | 'source' | 'name'>): CustomPartyLine => ({
  quantity: 1,
  unitSatang: 0,
  priceBasis: 'catalogue',
  catalogueUnitSatang: 0,
  totalSatang: 0,
  ...over,
});

const base = (kids: number, show: Partial<CustomPartyLine> = {}): CustomPartyLine[] => [
  line({ id: KIDS, category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: TICKET }, name: 'Full Day Pass', quantity: kids, unitSatang: 50_000, catalogueUnitSatang: 50_000 }),
  line({ id: ADULTS, category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: TICKET }, name: 'Adult entry', quantity: 2, unitSatang: 35_000, catalogueUnitSatang: 35_000 }),
  line({ id: SHOW, category: 'programme', source: { kind: 'entertainment_template', ref: MAGIC }, name: 'Magic Show', unitSatang: 400_000, catalogueUnitSatang: 400_000, ...show }),
];

const limits = { [MAGIC]: { maxKids: 10, extraChildSatang: 15_000 } } as Record<string, { maxKids: number | null; extraChildSatang: number | null }>;
let n = 0;
const mint = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '9')}`;
const sync = (lines: CustomPartyLine[], table = limits) => customPartyProgrammeExtrasOf(lines, (t) => table[t] ?? null, mint);

describe('a programme of a Custom Party charges its extra children', () => {
  it('12 kids on a show for up to 10: one line under the show, 2 at the extra-child price, in the total', () => {
    const lines = sync(base(12));
    expect(lines.map((l) => l.name)).toEqual(['Full Day Pass', 'Adult entry', 'Magic Show', 'Magic Show: extra child']);
    const extra = lines[3]!;
    expect(extra).toMatchObject({
      category: 'programme',
      source: { kind: 'programme_extra_child', ref: SHOW },
      quantity: 2,
      unitSatang: 15_000,
      priceBasis: 'catalogue',
      catalogueUnitSatang: 15_000,
    });
    const totals = customPartyTotalsOf(lines, 0);
    expect(totals.lines[3]!.totalSatang).toBe(30_000);
    expect(totals.totalSatang).toBe(12 * 50_000 + 2 * 35_000 + 400_000 + 30_000);
    expect(customPartyLinesProblemOf(lines)).toBeNull();
  });

  it('follows the kids: 14 kids makes it 4, back to 10 removes it', () => {
    const at12 = sync(base(12));
    const id = at12[3]!.id;
    const at14 = sync(at12.map((l) => (l.id === KIDS ? { ...l, quantity: 14 } : l)));
    expect(at14[3]).toMatchObject({ id, quantity: 4 });
    const at10 = sync(at14.map((l) => (l.id === KIDS ? { ...l, quantity: 10 } : l)));
    expect(at10.some((l) => l.source.kind === 'programme_extra_child')).toBe(false);
  });

  it('a price staff set stays with the line; free as agreed bills nothing; the count still follows the kids', () => {
    const at12 = sync(base(12));
    const agreed = at12.map((l) => (l.source.kind === 'programme_extra_child' ? { ...l, priceBasis: 'agreed' as const, unitSatang: 10_000, priceSetByName: 'ZZ TEST Staff' } : l));
    const at13 = sync(agreed.map((l) => (l.id === KIDS ? { ...l, quantity: 13 } : l)));
    expect(at13[3]).toMatchObject({ quantity: 3, unitSatang: 10_000, priceBasis: 'agreed', catalogueUnitSatang: 15_000, priceSetByName: 'ZZ TEST Staff' });
    const free = sync(at13.map((l) => (l.source.kind === 'programme_extra_child' ? { ...l, priceBasis: 'free' as const, unitSatang: 0 } : l)));
    expect(free[3]).toMatchObject({ quantity: 3, unitSatang: 0, priceBasis: 'free' });
    expect(customPartyTotalsOf(free, 0).lines[3]!.totalSatang).toBe(0);
  });

  it('a programme marked free as agreed does not make its extra children free', () => {
    const lines = sync(base(12, { priceBasis: 'free', unitSatang: 0 }));
    expect(lines[3]).toMatchObject({ quantity: 2, unitSatang: 15_000, priceBasis: 'catalogue' });
  });

  it('a programme with a limit but no extra-child price, or no limit, adds no line', () => {
    expect(sync(base(30), { [MAGIC]: { maxKids: 10, extraChildSatang: null } }).length).toBe(3);
    expect(sync(base(30), { [MAGIC]: { maxKids: null, extraChildSatang: 15_000 } }).length).toBe(3);
    expect(sync(base(30), {}).length).toBe(3);
    expect(customPartyExtraChildrenOf(30, { maxKids: 10, extraChildSatang: null })).toBe(0);
  });

  it('goes with its programme', () => {
    const at12 = sync(base(12));
    const without = sync(at12.filter((l) => l.id !== SHOW));
    expect(without.map((l) => l.name)).toEqual(['Full Day Pass', 'Adult entry']);
  });

  it('the checks refuse an extra-child line of no programme on the party, or two for one programme', () => {
    const at12 = sync(base(12));
    const orphan = at12.filter((l) => l.id !== SHOW);
    expect(customPartyLinesProblemOf(orphan)?.message).toContain('does not belong to a programme');
    const twice = [...at12, { ...at12[3]!, id: mint() }];
    expect(customPartyLinesProblemOf(twice)?.message).toContain('does not belong to a programme');
  });
});
