import { describe, expect, it } from 'vitest';
import { extrasAdded, partyExtrasOf, type BeoPartyExtra } from '../../oto-app/shared/beoPartyExtras';

describe('SCRUM-1170 approval of extra charges', () => {
  const row: BeoPartyExtra = { id: 'first', label: 'ZZ TEST ticket', qty: 2, total: 40000, unitPrice: 20000 };

  it('keeps the count, unit price and total independently of a package', () => {
    expect(partyExtrasOf({ extras: [row], partyDetails: { items: [] } })).toEqual([row]);
  });

  it('keeps two identical charges and a differently priced group, once each on repeat approval', () => {
    const pair = [row, { ...row, id: 'second' }, { ...row, id: 'group', qty: 4, unitPrice: 10000 }];
    expect(extrasAdded([], pair)).toEqual(pair);
    expect(extrasAdded([row], pair)).toEqual(pair.slice(1));
    expect(extrasAdded(pair, pair)).toEqual([]);
  });
});
