import { describe, expect, it } from 'vitest';
import { mergePartyExtras, partyExtrasOf, type BeoPartyExtra } from '../../oto-app/shared/beoPartyExtras';

describe('SCRUM-1170 approval of extra charges', () => {
  const row: BeoPartyExtra = { id: 'first', label: 'ZZ TEST ticket', qty: 2, total: 40000, unitPrice: 20000 };

  it('keeps the count, unit price and total independently of a package', () => {
    expect(partyExtrasOf({ extras: [row], partyDetails: { items: [] } })).toEqual([row]);
  });

  it('keeps two identical charges and a differently priced group, once each on repeat approval', () => {
    const pair = [row, { ...row, id: 'second' }, { ...row, id: 'group', qty: 4, unitPrice: 10000 }];
    expect(mergePartyExtras([], pair)).toEqual({ lines: pair, changed: 3 });
    expect(mergePartyExtras([row], pair)).toEqual({ lines: pair, changed: 2 });
    expect(mergePartyExtras(pair, pair)).toEqual({ lines: pair, changed: 0 });
  });
  it('keeps the stored ID after matching a legacy row and then reading a paraphrase', () => {
    const keyed = { ...row, id: 'next', confirmationLineKey: 'a'.repeat(32) + '-4' };
    const first = mergePartyExtras([row], [keyed]);
    const adopted = { ...keyed, id: row.id };
    expect(first).toEqual({ lines: [adopted], changed: 1 });
    const repeated = { ...keyed, id: 'last', label: 'ZZ TEST admission for two', notes: 'credit included' };
    const manual = { ...row, id: 'manual', label: repeated.label, notes: repeated.notes };
    const changed = { ...repeated, id: row.id };
    expect(mergePartyExtras([manual, adopted], [repeated])).toEqual({ lines: [manual, changed], changed: 1 });
    expect(mergePartyExtras([manual, changed], [repeated])).toEqual({ lines: [manual, changed], changed: 0 });
  });
});
