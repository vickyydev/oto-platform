import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { LiftedAdminApi } from '../src/api/lifted-api';
import { createMenuCatalogueApi, type ApiMenu, type ApiProduct } from '../src/lifted/api/menu';
import type { MerchItem } from '../src/lifted/model/types';

/**
 * SCRUM-1203 — the Console's half of "Sold from Campaigns": a shop item kept
 * off the Shop tab and sold from the till's Campaigns door (the Golden Ticket
 * gift sale). The shop item reads the flag, the form's switch carries it, and
 * an ordinary item's save never names it.
 */

const BRANCH = '01900000-0000-7000-8000-000000000001';

function product(over: Partial<ApiProduct>): ApiProduct {
  return {
    id: 'zz-item', kind: 'merch', code: null, categoryId: 'zz-shop', name: 'ZZ TEST item', description: null,
    priceSatang: 150_000, priceWeekendSatang: null, costSatang: null, prepStationOverride: null, taxCategoryOverride: null,
    translations: null, sku: null, stockItemId: null, sortOrder: 0, active: true, archivedAt: null, linkedModifierGroupIds: [],
    ...over,
  };
}

const MENU: ApiMenu = {
  categories: [{ id: 'zz-shop', code: 'SHOP', name: 'ZZ TEST Shop', parentId: null, taxableCategory: 'merch', defaultPrepStation: null, sortOrder: 0, translations: null, archivedAt: null }],
  modifierGroups: [],
  products: [
    product({ id: 'zz-gift', name: 'ZZ TEST Gift Voucher', code: 'ZZ-GIFT', campaignOnly: true }),
    product({ id: 'zz-plush', name: 'ZZ TEST Plush', code: 'ZZ-PLUSH', priceSatang: 35_000, campaignOnly: false }),
  ],
};

function catalogue() {
  const api = {
    get: async () => MENU,
    post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), deleteWithBody: vi.fn(),
    href: (path: string) => path, getBlob: vi.fn(), postBlob: vi.fn(), getFile: vi.fn(),
  } as unknown as LiftedAdminApi;
  return createMenuCatalogueApi(api);
}

describe('SCRUM-1203 — "Sold from Campaigns" in the Console', () => {
  it('a flagged shop item reads campaignOnly; an ordinary one carries no flag', async () => {
    const menu = catalogue();
    const mapped = menu.mapMenu(await menu.menuApi.load(BRANCH));
    expect(mapped.merchItems.find((i) => i.id === 'zz-gift')).toMatchObject({ name: 'ZZ TEST Gift Voucher', campaignOnly: true });
    expect(mapped.merchItems.find((i) => i.id === 'zz-plush')).not.toHaveProperty('campaignOnly');
  });

  it('a save sends the flag only when the item says: on, off, or not at all', async () => {
    const menu = catalogue();
    menu.mapMenu(await menu.menuApi.load(BRANCH));
    const base: MerchItem = { id: 'zz-gift', name: 'ZZ TEST Gift Voucher', active: true, price: { weekday: 1500, weekend: 1500 } };
    expect(menu.merchItemToApiBody({ ...base, campaignOnly: true })).toMatchObject({ kind: 'merch', campaignOnly: true, code: 'ZZ-GIFT' });
    expect(menu.merchItemToApiBody({ ...base, campaignOnly: false })).toMatchObject({ campaignOnly: false });
    expect(menu.merchItemToApiBody({ ...base, id: 'zz-plush' })).not.toHaveProperty('campaignOnly');
  });

  it('the shop item form has the switch in plain words, and the list a badge', () => {
    const form = readFileSync(new URL('../src/lifted/components/admin/merch/MerchItemForm.tsx', import.meta.url), 'utf8');
    expect(form).toContain('Sold from Campaigns (not listed in the Shop)');
    expect(form).toContain('campaignOnly: !!m.campaignOnly');
    expect(form).toContain('...(form.campaignOnly || item?.campaignOnly ? { campaignOnly: form.campaignOnly } : {})');
    const panel = readFileSync(new URL('../src/lifted/components/admin/merch/MerchPanel.tsx', import.meta.url), 'utf8');
    expect(panel).toContain('{item.campaignOnly && (');
    expect(panel).toContain('Sold from Campaigns');
  });
});
