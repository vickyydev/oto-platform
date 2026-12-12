import { describe, expect, it } from 'vitest';
import { groupVisitSales } from '../src/services/family-history';

describe('family visits for one authorized park', () => {
  it('joins explicit links transitively to the same member phone and keeps different days and walk-ins separate', () => {
    const rows = [
      { id: 'ticket', day: '2026-12-12', phone: 'member-one' },
      { id: 'return', day: '2026-12-12', phone: 'member-one' },
      { id: 'care', day: '2026-12-12', phone: null }, { id: 'lunch', day: '2026-12-12', phone: null },
      { id: 'walkin', day: '2026-12-12', phone: null }, { id: 'yesterday', day: '2026-12-11', phone: 'member-one' },
    ];
    const links = [{ source: 'ticket', added: 'care' }, { source: 'care', added: 'lunch' },
      { source: 'lunch', added: 'yesterday' }, { source: 'outside-park', added: 'walkin' }];
    const groups = groupVisitSales(rows, links);
    expect([...groups.values()]).toEqual([['ticket', 'return', 'care', 'lunch'], ['walkin'], ['yesterday']]);
  });
});
