import { expect, it } from 'vitest';
import { apiBranchToBranch } from '@/api/mappers';
import { prepareCatalog, restorePreparedCatalog } from '@/api/catalogBridge';
import { getCatalogSnapshot, getDropOffPricing, getSupervisionPolicy, hydrateFromApi, setActiveBranch } from '@/store/catalogStore';

it('a prepared till restores its own care fees and agreements after another park has loaded', () => {
  const a = { id: 'a', code: 'zz-test-care-a', name: 'ZZ TEST A', archived: false, timezone: 'Asia/Bangkok', country: 'TH' };
  const b = { ...a, id: 'b', code: 'zz-test-care-b', name: 'ZZ TEST B' };
  const policy = getSupervisionPolicy();
  const saved = { ...getCatalogSnapshot(), supervisionPolicy: { ...policy, confirmations: [
    { id: 'a-pickup', required: true, order: 0, text: 'Park A guardian check' },
  ] }, dropOffPricing: { ...getDropOffPricing(), oneTimeFeeTHB: { weekday: 225, weekend: 255 } } };
  restorePreparedCatalog({ branch: a, catalog: saved });
  const prepared = prepareCatalog(a.code);
  expect(prepared).not.toBeNull();
  hydrateFromApi({ branches: [a, b].map(apiBranchToBranch), activeBranchId: b.code, perBranch: {
    [b.code]: { dropOffPricing: { ...saved.dropOffPricing, oneTimeFeeTHB: { weekday: 150, weekend: 190 } },
      supervisionPolicy: { ...policy, confirmations: [] } },
  } });
  expect(getDropOffPricing().oneTimeFeeTHB.weekday).toBe(150);
  expect(getSupervisionPolicy().confirmations).toEqual([]);
  setActiveBranch(a.code);
  expect(getDropOffPricing().oneTimeFeeTHB).toEqual({ weekday: 225, weekend: 255 });
  restorePreparedCatalog(prepared!);
  expect(getCatalogSnapshot().dropOffPricing).toEqual(saved.dropOffPricing);
  expect(getSupervisionPolicy().confirmations).toEqual(saved.supervisionPolicy.confirmations);
});
