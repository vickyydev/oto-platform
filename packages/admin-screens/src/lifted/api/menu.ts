import type { ApiBody, ApiResponse } from '@oto/api-types';
// The menu, the shop, the ticket add-ons and the discount codes — the half of
// the catalogue that `product`, `product_category`, `modifier_group`,
// `modifier_option`, `product_modifier_group` and `discount_definition` hold
// (SCRUM-232, SCRUM-230).
//
// The row shapes below mirror `packages/db/src/schema/catalog.ts` column for
// column, because that is what makes this file a contract rather than a guess:
// the API slice implements these routes and this file is what it has to
// satisfy. Where the schema is nullable, so is the type, and each null carries
// the same meaning it does in the column's comment — most importantly
// `priceWeekendSatang: null`, which means "the same as the weekday price"
// (the prototype's `wwp`), and is NOT the same as zero.
//
// Money crosses the wire in satang and is turned into the prototype's whole
// baht here, in the mappers, the way `mappers.ts` already does for a ticket
// package. Nothing downstream of this file sees satang.

import { idemKey } from './client';
import type { LiftedAdminApi } from '../../api/lifted-api';
import type { AdminApi } from '../../api/admin-api';
import type { CatalogHydration } from '../model/catalog';
import type {
  AddOn,
  Discount,
  DiscountTarget,
  MenuCategoryDef,
  MenuItem,
  MerchItem,
  MerchVariant,
  ModifierGroup,
  ModifierOption,
  TaxableCategory,
} from '../model/types';




/** `pos.product.kind` — one table, three things it can be. */
export type ProductKind = 'menu' | 'merch' | 'addon';


type MenuRead = ApiResponse<'/branches/{branchId}/menu', 'get'>;
// The native consumers also accept older catalogue answers without resolved fields.
// Actual HTTP calls below use the complete generated response contract.
export type ApiMenuCategory = Pick<MenuRead['categories'][number],
  'id' | 'code' | 'name' | 'parentId' | 'taxableCategory' | 'defaultPrepStation' | 'sortOrder' | 'translations' | 'archivedAt'> &
  Partial<Pick<MenuRead['categories'][number], 'effectiveTaxCategory' | 'effectivePrepStation'>>;


export type ApiModifierOption = Pick<MenuRead['modifierGroups'][number]['options'][number],
  'id' | 'name' | 'priceSatang' | 'priceWeekendSatang' | 'costSatang' | 'sortOrder'> &
  Partial<Pick<MenuRead['modifierGroups'][number]['options'][number], 'translations'>>;


export type ApiModifierGroup = Pick<MenuRead['modifierGroups'][number],
  'id' | 'productId' | 'name' | 'required' | 'selectionType' | 'minSelect' | 'maxSelect' | 'sortOrder'> &
  { options: ApiModifierOption[] } & Partial<Pick<MenuRead['modifierGroups'][number], 'translations'>>;


export type ApiProduct = Pick<MenuRead['products'][number],
  'id' | 'kind' | 'code' | 'categoryId' | 'name' | 'description' | 'priceSatang' | 'priceWeekendSatang' | 'costSatang' |
  'prepStationOverride' | 'taxCategoryOverride' | 'translations' | 'sku' | 'stockItemId' | 'sortOrder' | 'active' |
  'archivedAt' | 'linkedModifierGroupIds'> & Partial<Pick<MenuRead['products'][number],
  'branchId' | 'effectiveWeekendSatang' | 'effectivePrepStation' | 'effectiveTaxCategory' | 'variants' | 'stockLinks' |
  'stockShareItemId' | 'beoOnly' | 'campaignOnly'>>;


/** S2-14b — one size's stock item at the branch (`ProductStockLink` in `@oto/shared`). */
export type ApiProductStockLink = MenuRead['products'][number]['stockLinks'][number];


/** One size, as the platform stores it — `ProductVariant` in `@oto/shared`. */
export type ApiProductVariant = MenuRead['products'][number]['variants'][number];


/**
 * The body an item WRITE sends, which is not the row an item read answers.
 *
 * The links go up under a different name from the one they come back under:
 * `MenuItemBodySchema` asks for `modifierGroupIds` and the read answers
 * `linkedModifierGroupIds` (`services/menu.ts:presentMenu`). A body that sends
 * the read's name has its links dropped by the route's schema without a word,
 * which is how an item could be linked to a group on screen and to nothing in
 * the database.
 */
export type ApiProductBody = ApiBody<'/branches/{branchId}/menu/products', 'post'>;
export type ApiModifierGroupBody = ApiBody<'/menu/modifier-groups', 'post'>;


export interface ApiMenu {
  categories: ApiMenuCategory[];
  modifierGroups: ApiModifierGroup[];
  products: ApiProduct[];
}


/**
 * `pos.discount_definition` — the rule typed or scanned at the till (SCRUM-230).
 *
 * Operator-wide, so there is no branch in the path; `branchId` null means every
 * park. Distinct from `promo.voucher_definition`, which is an issued instrument
 * with a lifecycle of its own. The columns are money in satang and percentages
 * in BASIS POINTS — 1000 is ten per cent — and both are turned into the
 * prototype's whole numbers in the mappers below.
 */
type DiscountRead = ApiResponse<'/menu/discounts', 'get'>['discounts'][number];
export type ApiDiscount = Omit<DiscountRead, 'usedCount' | 'operatorId' | 'createdAt' | 'updatedAt'> &
  Partial<Pick<DiscountRead, 'usedCount' | 'operatorId' | 'createdAt' | 'updatedAt'>>;


// --- Import -----------------------------------------------------------------
// Two steps, and nothing is written between them. The preview parses and
// validates, returns the counts and a per-row diff, and writes nothing; the
// commit takes the token the preview issued, plus the same file again, and
// applies it in one transaction. The token carries a hash of BOTH the file and
// the menu it was computed against, so a commit of a different file, or against
// a menu that moved underneath, is refused rather than applying numbers that
// are no longer true.
//
// The shapes are the platform's own (`@oto/shared/menu-shapes`), re-exported
// rather than restated. They were restated once and drifted within the sprint —
// the counts grew an `ignored`, the rows grew a `sheet`, the preview grew the
// `notice` this dialog is supposed to show — and a copy cannot be wrong about
// the wire if there is no copy.

export type {
  MenuImportAction,
  MenuImportChange,
  MenuImportCounts,
  MenuImportPreview,
  MenuImportResult,
  SheetIssue,
  SheetRowChange,
} from '@oto/shared';


/**
 * The fields the platform holds that the prototype's types have nowhere to put.
 *
 * `MenuItem` and `MenuCategoryDef` carry no code, no archive flag and no `active`
 * — the prototype deletes outright and has no stable key. Rather than widen the
 * shared types (and every screen that reads them) this keeps the platform's
 * extra columns beside the row, keyed by id, filled on hydration, so a write
 * can send back unchanged the columns its form has no field for.
 */
interface ServerFields {
  kind: ProductKind;
  /** Missing on older reads; live write offers fail closed for an unknown owner. */
  branchId: string | null | undefined;
  code: string | null;
  sku: string | null;
  active: boolean;
  sortOrder: number;
  description: string | null;
  /** S2-14b — the item's stock links at this branch, as last read. */
  stockLinks: ApiProductStockLink[];
  /** S2-14b — the sizes the catalogue sells it in, as last read (`[]` for one size). */
  sizes: Array<{ id: string; label: string }>;
  /** SCRUM-799 — the stock item it takes stock from at this branch, as last read (null = none). */
  stockShareItemId: string | null;
}


/** SCRUM-799 — a shelf an add-on can take stock from: a one-size stock item that stocks another item. */
export interface StockShareOption {
  stockItemId: string;
  /** The item that owns the shelf. */
  productId: string;
  /** That item, as the menu names it ("Regular Socks"). */
  name: string;
}

/**
 * SCRUM-799 — THE SHELVES "Takes stock from" OFFERS, from the menu read alone:
 * every live item at this branch counted in one size (exactly one stock link,
 * with no size), named for that item. A sized item's shelves are not offered —
 * the platform refuses them — and the form leaves out the add-on's own.
 */
export function stockShareOptionsOf(
  products: ReadonlyArray<Pick<ApiProduct, 'id' | 'name' | 'archivedAt' | 'stockLinks'>>,
): StockShareOption[] {
  return products
    .filter((p) => !p.archivedAt)
    .flatMap((p) => {
      const links = p.stockLinks ?? [];
      return links.length === 1 && links[0]!.variantId === null
        ? [{ stockItemId: links[0]!.stockItemId, productId: p.id, name: p.name }]
        : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.stockItemId.localeCompare(b.stockItemId));
}


export interface MappedMenu {
  categories: MenuCategoryDef[];
  menuItems: MenuItem[];
  modifierGroups: ModifierGroup[];
  merchItems: MerchItem[];
  addOns: AddOn[];
}
export interface MenuHydrationPort { hydrateFromApi: (snapshot: CatalogHydration) => void; }

export function createMenuCatalogueApi(api: AdminApi, ports?: MenuHydrationPort) {


// --- The routes -------------------------------------------------------------

const menuApi = {
  /** Everything the admin catalogue screens read, in one round trip. */
  load: (branchId: string) => api.get<ApiResponse<'/branches/{branchId}/menu', 'get'>>(`/branches/${branchId}/menu`),
  /**
   * SCRUM-828 — the same, with the items the BEO made (sold only inside a
   * party), which the till's read leaves out: what the Console's menu lists,
   * each marked "BEO only".
   */
  loadWithBeoOnly: (branchId: string) =>
    api.get<ApiResponse<'/branches/{branchId}/menu', 'get'>>(`/branches/${branchId}/menu?includeBeoOnly=true`),

  createCategory: (body: Partial<ApiMenuCategory> & { name: string }) =>
    api.post<ApiResponse<'/menu/categories', 'post'>>('/menu/categories', body, { idempotencyKey: idemKey() }),
  updateCategory: (id: string, body: Partial<ApiMenuCategory>) =>
    api.patch<ApiResponse<'/menu/categories/{id}', 'patch'>>(`/menu/categories/${id}`, body, { idempotencyKey: idemKey() }),
  archiveCategory: (id: string) => api.delete<ApiResponse<'/menu/categories/{id}', 'delete'>>(`/menu/categories/${id}`, { idempotencyKey: idemKey() }),

  createProduct: (branchId: string, body: ApiProductBody, actionId = idemKey()) =>
    api.post<ApiResponse<'/branches/{branchId}/menu/products', 'post'>>(`/branches/${branchId}/menu/products`, body, {
      idempotencyKey: actionId,
    }),
  updateProduct: (branchId: string, id: string, body: Partial<ApiProductBody>, actionId = idemKey()) =>
    api.patch<ApiResponse<'/branches/{branchId}/menu/products/{id}', 'patch'>>(`/branches/${branchId}/menu/products/${id}`, body, { idempotencyKey: actionId }),
  archiveProduct: (branchId: string, id: string) =>
    api.delete<ApiResponse<'/branches/{branchId}/menu/products/{id}', 'delete'>>(`/branches/${branchId}/menu/products/${id}`, { idempotencyKey: idemKey() }),

  createModifierGroup: (body: ApiModifierGroupBody) =>
    api.post<ApiResponse<'/menu/modifier-groups', 'post'>>('/menu/modifier-groups', body, { idempotencyKey: idemKey() }),
  updateModifierGroup: (id: string, body: Partial<ApiModifierGroupBody>) =>
    api.patch<ApiResponse<'/menu/modifier-groups/{id}', 'patch'>>(`/menu/modifier-groups/${id}`, body, { idempotencyKey: idemKey() }),
  archiveModifierGroup: (id: string) => api.delete<ApiResponse<'/menu/modifier-groups/{id}', 'delete'>>(`/menu/modifier-groups/${id}`, { idempotencyKey: idemKey() }),

  /**
   * Discount codes, operator-wide.
   *
   * They do NOT ride in `GET /branches/:id/menu` — that answer is categories,
   * items and the modifier library, and a discount belongs to no branch — so
   * they are fetched alongside it.
   */
  discounts: () => api.get<ApiResponse<'/menu/discounts', 'get'>>('/menu/discounts'),
  createDiscount: (body: Partial<ApiDiscount> & { code: string; label: string }) =>
    api.post<ApiResponse<'/menu/discounts', 'post'>>('/menu/discounts', body, { idempotencyKey: idemKey() }),
  updateDiscount: (id: string, body: Partial<ApiDiscount>) =>
    api.patch<ApiResponse<'/menu/discounts/{id}', 'patch'>>(`/menu/discounts/${id}`, body, { idempotencyKey: idemKey() }),
  archiveDiscount: (id: string) => api.delete<ApiResponse<'/menu/discounts/{id}', 'delete'>>(`/menu/discounts/${id}`, { idempotencyKey: idemKey() }),

  /**
   * Parse and validate; write nothing.
   *
   * The workbook travels as base64 in a JSON body rather than a multipart
   * upload or a presigned object: a menu file is a few hundred rows, the API
   * has no multipart plugin, and the presigned path restricts the owning entity
   * to an account, a member or a child — a menu file fits none of them, and it
   * would inherit the bucket's still-open browser permission problem.
   */
  importPreview: (branchId: string, body: { filename: string; contentBase64: string }) =>
    api.post<ApiResponse<'/branches/{branchId}/menu/import/preview', 'post'>>(`/branches/${branchId}/menu/import/preview`, body),

  /**
   * Apply a preview. One transaction, all rows or none.
   *
   * The FILE goes up a second time, beside the token. The platform holds no
   * uploaded copy between the two calls — the preview writes nothing at all,
   * which is the property the two steps exist for — so the commit re-parses and
   * re-plans, and the token's file half is what proves the bytes it re-parsed
   * are the bytes whose counts were on screen. A commit sent without them is
   * refused by the route's schema, which is exactly what this client used to do.
   */
  importCommit: (
    branchId: string,
    body: { previewToken: string; filename: string; contentBase64: string },
  ) =>
    api.post<ApiResponse<'/branches/{branchId}/menu/import/commit', 'post'>>(`/branches/${branchId}/menu/import/commit`, body, {
      idempotencyKey: idemKey(),
    }),

};



// --- Mapping to the prototype's shapes --------------------------------------

const baht = (satang: number): number => satang / 100;

const satang = (value: number): number => Math.round(value * 100);


const serverFields = new Map<string, ServerFields>();

const categoryCodes = new Map<string, string>();


/**
 * S2-14b — the sizes an item is sold in, from the CATALOGUE, for a till that
 * has no counts to offer them from: an F&B item whose stock is kept in sizes,
 * on a till where `GET stock/sellable` did not load. The counter still asks
 * which size (the platform's guard refuses an unsized line on such an item);
 * the picker offers them uncounted, because "unknown" is not "none left".
 * Empty for an item sold in one size.
 */
function catalogueSizesOf(productId: string): Array<{ id: string; label: string }> {
  const sizes = serverFields.get(productId)?.sizes ?? [];
  return sizes.length > 1 ? sizes : [];
}


/** The catalogue code the branch's Regular Socks were seeded under (`seed/menu.ts`). */
const SOCKS_PRODUCT_CODE = 'AO-SOCKS';


/**
 * S2-14b — whether an add-on id is the branch's Regular Socks: the prototype's
 * `a-socks`, or the platform product it was seeded as. The socks a ticket line
 * counts are that product's stock, whichever id this till holds them under.
 */
function isSocksAddOnId(id: string): boolean {
  return id === 'a-socks' || serverFields.get(id)?.code === SOCKS_PRODUCT_CODE;
}


/**
 * The category tree, kept beside the rows for the same reason `serverFields` is.
 *
 * A `MerchItem` carries `category` as free TEXT — the chip on the shop grid —
 * and `product.category_id` is a uuid the route insists on, so a write has to
 * turn one into the other. The map is filled on hydration from the branch's own
 * categories, so the answer is always this operator's tree and never a guess.
 *
 * One map per taxable AREA, and that is the point of the shape: a name is only
 * ever looked up among the categories of the screen asking. One operator's tree
 * holds a Drinks tab on the menu and an Accessories tab in the shop, and a name
 * matched across the whole tree filed a shop item typed as "Drinks" under the
 * F&B category of that name — `taxableCategory: fnb`, on the menu, off the shop
 * grid, and nothing said.
 */
const categoryIdByArea = new Map<TaxableCategory, Map<string, string>>();

const categoryNameById = new Map<string, string>();

/** Each area's category names, in nav order — what a refusal lists. */
const categoryNamesByArea = new Map<TaxableCategory, string[]>();

/** The first category of a taxable area — where a row with no named one lands. */
const categoryIdByTaxArea = new Map<string, string>();

/** `discount_definition.code` is what the prototype uses as the id. */
const discountIdByCode = new Map<string, string>();

/**
 * Each item's INLINE modifier groups as the platform last answered them.
 *
 * The item form edits inline groups and shared links in the same dialog, and
 * they are written through different routes: a link is a field on the item, an
 * inline group is a `modifier_group` row of its own with `productId` set. The
 * save needs to know which of the groups in the form the platform already
 * holds, which of them changed, and which it held and the form no longer has —
 * see `saveInlineGroups`.
 */
const inlineGroupsByProduct = new Map<string, ApiModifierGroup[]>();
const modifierFields = new Map<string, ApiModifierGroup>();
// An acknowledged create survives a later group refusal or readback failure.
const createdItems = new Map<string, string>();
const completedInlineWrites = new Map<string, Map<string, { id: string; body: string }>>();


const nameKey = (name: string): string => name.trim().toLowerCase();


/** How a refusal names an area — the screen's word for it, not the column's. */
const AREA_LABEL: Record<TaxableCategory, string> = {
  tickets: 'ticket',
  fnb: 'menu',
  bar: 'bar',
  drop_off: 'drop-off',
  parties: 'party',
  addons: 'add-on',
  merch: 'shop',
  stored_value: 'stored value',
};


/**
 * The category id for a name typed into a catalogue form.
 *
 * Only the panel's OWN area is searched: the Merch form offers the shop's
 * categories and nothing else, whatever the menu beside it happens to call its
 * tabs. A name that matches nothing in that area is refused here — the save
 * throws, the toast carries the message and `apiFail` re-reads the branch — so
 * a typo cannot file an item on another screen. It used to land under the
 * area's first category, or worse, under whatever the whole tree matched.
 *
 * Nothing typed is not a typo: an add-on names no category at all and a merch
 * row may leave the field empty, and both land in the area's first category,
 * because the route insists on one and an item in no category is on no tab.
 */
function categoryIdFor(name: string | undefined, area: TaxableCategory): string | null {
  const typed = name?.trim();
  if (!typed) return categoryIdByTaxArea.get(area) ?? null;
  const named = categoryIdByArea.get(area)?.get(nameKey(typed));
  if (named) return named;
  const known = categoryNamesByArea.get(area) ?? [];
  const label = AREA_LABEL[area];
  throw new Error(
    known.length > 0
      ? `There is no ${label} category called “${typed}”. The ${label} categories are: ${known.join(', ')}.`
      : `There is no ${label} category called “${typed}”, and this operator has no ${label} categories at all. Create one first.`,
  );
}


function serverFieldsFor(id: string): ServerFields | undefined {
  return serverFields.get(id);
}


/**
 * S2-14b — THE STOCK LINK, RECEIVED. A product the platform tracks carries its
 * OWN id as the prototype's `inventoryItemId`: the platform keeps one stock
 * item per size, and the selling screens read every size of a product at once
 * through `inventoryFor` (`api/stock.ts`), keyed by the product. Untracked = no
 * key, exactly as the prototype's "absent = no stock tracking".
 */
function stockKeyOf(p: ApiProduct): { inventoryItemId?: string } {
  const tracked = (p.stockLinks?.length ?? 0) > 0 || (p.stockLinks === undefined && !!p.stockItemId);
  return tracked ? { inventoryItemId: p.id } : {};
}


/**
 * S2-14b — THE STOCK LINK, SENT. The links themselves are made where stock
 * items are set up (the stock module, round 2); a catalogue form can only take
 * tracking AWAY. So the body leaves the links alone (absent) unless the form's
 * Track stock switch was turned off on an item the platform tracks, which sends
 * the empty list that stops it. A switch turned ON mints a local id for a row
 * that exists only in this tab (`inv-<item>`) and links nothing — a stock item
 * has to exist first.
 */
function stockLinksBody(id: string, inventoryItemId: string | undefined): { stockLinks?: ApiProductStockLink[] } {
  const held = serverFields.get(id)?.stockLinks ?? [];
  return held.length > 0 && !inventoryItemId ? { stockLinks: [] } : {};
}


/** True once `load` has answered, i.e. the menu on screen came from the database. */
let loaded = false;

const menuIsServerBacked = (): boolean => loaded;


function apiCategoryToDef(c: ApiMenuCategory): MenuCategoryDef {
  return {
    id: c.id,
    name: c.name,
    ...(c.parentId ? { parentId: c.parentId } : {}),
    ...(c.defaultPrepStation ? { defaultPrepStation: c.defaultPrepStation } : {}),
    ...(c.taxableCategory ? { defaultTaxCategory: c.taxableCategory } : {}),
    sortOrder: c.sortOrder,
    ...(c.translations ? { translations: c.translations } : {}),
  };
}


function apiOptionToOption(o: ApiModifierOption): ModifierOption {
  return {
    id: o.id,
    name: o.name,
    price: {
      weekday: baht(o.priceSatang),
      // Null means "the same", which the prototype expresses by writing the
      // weekday number into both halves of the pair.
      weekend: baht(o.priceWeekendSatang ?? o.priceSatang),
    },
    ...(o.costSatang != null ? { cost: baht(o.costSatang) } : {}),
  };
}


function apiGroupToGroup(g: ApiModifierGroup): ModifierGroup {
  return {
    id: g.id,
    name: g.name,
    required: g.required,
    selectionType: g.selectionType,
    ...(g.minSelect != null ? { min: g.minSelect } : {}),
    ...(g.maxSelect != null ? { max: g.maxSelect } : {}),
    options: [...g.options].sort((a, b) => a.sortOrder - b.sortOrder).map(apiOptionToOption),
  };
}


function apiProductToMenuItem(p: ApiProduct, inline: ApiModifierGroup[]): MenuItem {
  return {
    id: p.id,
    name: p.name,
    category: p.categoryId ?? '',
    price: {
      weekday: baht(p.priceSatang),
      weekend: baht(p.priceWeekendSatang ?? p.priceSatang),
    },
    ...(p.costSatang != null ? { cost: baht(p.costSatang) } : {}),
    ...(inline.length ? { modifierGroups: inline.map(apiGroupToGroup) } : {}),
    ...(p.linkedModifierGroupIds.length
      ? { linkedModifierGroupIds: p.linkedModifierGroupIds }
      : {}),
    ...(p.prepStationOverride ? { prepStationOverride: p.prepStationOverride } : {}),
    ...(p.taxCategoryOverride ? { taxCategoryOverride: p.taxCategoryOverride } : {}),
    ...stockKeyOf(p),
    ...(p.translations ? { translations: p.translations } : {}),
    // SCRUM-828 — the "BEO only" badge and switch.
    ...(p.beoOnly ? { beoOnly: true } : {}),
  };
}


/** The body a menu item edit sends. Fields the form cannot set are carried through. */
function menuItemToApiBody(item: MenuItem): ApiProductBody {
  const held = serverFields.get(item.id);
  return {
    kind: 'menu',
    name: item.name,
    code: held?.code ?? null,
    description: held?.description ?? null,
    categoryId: item.category || null,
    priceSatang: satang(item.price.weekday),
    // Write null rather than the same number twice: the column's null IS the
    // "follows the weekday price" rule, and storing a copy would freeze today's
    // weekday price into the weekend one the next time only the weekday changed.
    priceWeekendSatang:
      item.price.weekend === item.price.weekday ? null : satang(item.price.weekend),
    costSatang: item.cost != null ? satang(item.cost) : null,
    prepStationOverride: item.prepStationOverride ?? null,
    taxCategoryOverride: item.taxCategoryOverride ?? null,
    translations: item.translations ?? null,
    // The stock link goes as `stockLinks`, and only to take tracking away —
    // see `stockLinksBody`. `inventoryItemId` itself is never sent: the
    // prototype's switch mints a local id for a row only this tab has.
    ...stockLinksBody(item.id, item.inventoryItemId),
    sortOrder: held?.sortOrder ?? 0,
    active: held?.active ?? true,
    // Under the write's name, not the read's — see `ApiProductBody`. An empty
    // array is sent rather than left out: it is how the last shared group is
    // unlinked, and the route reads an absent field as "leave the links alone".
    modifierGroupIds: item.linkedModifierGroupIds ?? [],
    // SCRUM-828 — sent only when the item says, so an edit from a screen that
    // never read the flag leaves it as the platform holds it.
    ...(item.beoOnly !== undefined ? { beoOnly: item.beoOnly } : {}),
  };
}


function categoryToApiBody(c: MenuCategoryDef): Partial<ApiMenuCategory> & { name: string } {
  return {
    name: c.name,
    code: categoryCodes.get(c.id) ?? null,
    parentId: c.parentId ?? null,
    taxableCategory: c.defaultTaxCategory ?? null,
    defaultPrepStation: c.defaultPrepStation ?? null,
    sortOrder: c.sortOrder,
    translations: c.translations ?? null,
  };
}


// --- The shop, the add-ons and the discount codes (SCRUM-204) ---------------
// One `product` table, three things it can be, so these are the same two
// mappers as `apiProductToMenuItem`/`menuItemToApiBody` with the fields each
// shape actually has. The prototype's `MerchItem` and `AddOn` predate the
// platform and carry no code, no sort order and no archive flag; those ride in
// `serverFields` beside the row and are written back unchanged, so a form with
// no field for a column cannot silently clear it.

function apiProductToMerchItem(p: ApiProduct): MerchItem {
  return {
    id: p.id,
    name: p.name,
    active: p.active,
    price: {
      weekday: baht(p.priceSatang),
      weekend: baht(p.priceWeekendSatang ?? p.priceSatang),
    },
    ...(p.costSatang != null ? { cost: baht(p.costSatang) } : {}),
    ...(p.sku ? { sku: p.sku } : {}),
    // The chip on the shop grid is the category's NAME; the column is its id.
    ...(p.categoryId && categoryNameById.has(p.categoryId)
      ? { category: categoryNameById.get(p.categoryId)! }
      : {}),
    ...(p.taxCategoryOverride ? { taxCategoryOverride: p.taxCategoryOverride } : {}),
    ...stockKeyOf(p),
    ...(p.variants && p.variants.length > 0 ? { variants: p.variants.map(apiVariantToVariant) } : {}),
    // SCRUM-1203 — "Sold from Campaigns": kept off the Shop tab, sold from the till's Campaigns door.
    ...(p.campaignOnly ? { campaignOnly: true } : {}),
  };
}


/** A platform size as the shop screens hold it. */
function apiVariantToVariant(v: ApiProductVariant): MerchVariant {
  return {
    id: v.id,
    label: v.label,
    ...(v.sku ? { sku: v.sku } : {}),
    ...(v.barcode ? { barcode: v.barcode } : {}),
  };
}


function merchItemToApiBody(
  item: MerchItem,
): ApiProductBody {
  const held = serverFields.get(item.id);
  return {
    kind: 'merch',
    name: item.name,
    code: held?.code ?? null,
    description: held?.description ?? null,
    // A merch row whose category nobody typed lands in the shop's first
    // category rather than being refused: the route insists on one, because an
    // item in no category is on no tab. A name typed that no SHOP category
    // answers to throws instead — see `categoryIdFor`.
    categoryId: categoryIdFor(item.category, 'merch'),
    priceSatang: satang(item.price.weekday),
    priceWeekendSatang:
      item.price.weekend === item.price.weekday ? null : satang(item.price.weekend),
    costSatang: item.cost != null ? satang(item.cost) : null,
    // The barcode. `product_sku_unique` is per operator over live rows, so a
    // second row with the same digits is refused rather than saved for the
    // scanner to pick between. What comes back is a 409 `DUPLICATE` — "That
    // value is already taken", with `details.constraint: 'product_sku_unique'`
    // — and NOT the item already holding the code: the constraint name is safe
    // to hand back and the value behind it is not
    // (`packages/telemetry/src/scrub.ts`). Finding which item has it is a
    // search of the catalogue.
    sku: item.sku?.trim() || null,
    // The sizes, as the whole list (S2-09b). Always sent, because this form is
    // where they are edited: an item with none sends `[]`, which is how the
    // last size is taken off. The platform refuses a barcode already on another
    // live item or size with a 409 `BARCODE_IN_USE` that names the holder,
    // and that sentence is what the panel's toast shows.
    variants: (item.variants ?? []).map((v) => ({
      id: v.id,
      label: v.label,
      ...(v.sku ? { sku: v.sku } : {}),
      ...(v.barcode ? { barcode: v.barcode } : {}),
    })),
    taxCategoryOverride: item.taxCategoryOverride ?? null,
    // The stock link: `stockLinksBody`, for the reason written there.
    ...stockLinksBody(item.id, item.inventoryItemId),
    sortOrder: held?.sortOrder ?? 0,
    active: item.active,
    // SCRUM-1203 — sent only when the form holds it, so a form without it changes nothing.
    ...(item.campaignOnly !== undefined ? { campaignOnly: item.campaignOnly } : {}),
  };
}


function apiProductToAddOn(p: ApiProduct): AddOn {
  return {
    id: p.id,
    name: p.name,
    price: {
      weekday: baht(p.priceSatang),
      weekend: baht(p.priceWeekendSatang ?? p.priceSatang),
    },
    ...stockKeyOf(p),
    ...(p.stockShareItemId ? { stockShareItemId: p.stockShareItemId } : {}),
    ...(p.taxCategoryOverride ? { taxCategoryOverride: p.taxCategoryOverride } : {}),
    ...(p.translations ? { translations: p.translations } : {}),
  };
}


/**
 * SCRUM-799 — "TAKES STOCK FROM", SENT only when the form changed it: absent
 * leaves the platform's setting alone, so an edit of the name or the price
 * never touches the shelf a Free Socks takes from, and a read that predates the
 * field cannot clear it.
 */
function stockShareBody(addOn: AddOn): { stockShareItemId?: string | null } {
  const held = serverFields.get(addOn.id)?.stockShareItemId ?? null;
  const want = addOn.stockShareItemId ?? null;
  return want !== held ? { stockShareItemId: want } : {};
}


function addOnToApiBody(
  addOn: AddOn,
): ApiProductBody {
  const held = serverFields.get(addOn.id);
  // The stock link: `stockLinksBody`, for the reason written there.
  return {
    kind: 'addon',
    name: addOn.name,
    code: held?.code ?? null,
    description: held?.description ?? null,
    categoryId: categoryIdFor(undefined, 'addons'),
    priceSatang: satang(addOn.price.weekday),
    priceWeekendSatang:
      addOn.price.weekend === addOn.price.weekday ? null : satang(addOn.price.weekend),
    taxCategoryOverride: addOn.taxCategoryOverride ?? null,
    translations: addOn.translations ?? null,
    ...stockLinksBody(addOn.id, addOn.inventoryItemId),
    ...stockShareBody(addOn),
    sortOrder: held?.sortOrder ?? 0,
    active: held?.active ?? true,
  };
}


/**
 * The body a modifier group sends. `options` replaces the whole list.
 *
 * `sortOrder` is a parameter because an item's INLINE groups are an ordered
 * list — the order the kitchen's questions are asked in — where the shared
 * library is a flat set the Modifiers panel shows alphabetically.
 */
function modifierGroupToApiBody(
  group: ModifierGroup,
  sortOrder = modifierFields.get(group.id)?.sortOrder ?? 0,
): ApiModifierGroupBody {
  const held = modifierFields.get(group.id);
  return {
    name: group.name,
    required: group.required ?? false,
    selectionType: group.selectionType ?? 'single',
    // The column's CHECK allows bounds on a `multi` group only, and the
    // prototype leaves them undefined on a single-choice one.
    minSelect: group.selectionType === 'multi' ? (group.min ?? null) : null,
    maxSelect: group.selectionType === 'multi' ? (group.max ?? null) : null,
    sortOrder,
    ...(held?.translations ? { translations: held.translations } : {}),
    options: group.options.map((o, index) => ({
      id: o.id,
      name: o.name,
      priceSatang: satang(o.price.weekday),
      priceWeekendSatang:
        o.price.weekend === o.price.weekday ? null : satang(o.price.weekend),
      costSatang: o.cost != null ? satang(o.cost) : null,
      sortOrder: index,
      ...(held?.options.find(option => option.id === o.id)?.translations
        ? { translations: held.options.find(option => option.id === o.id)!.translations } : {}),
    })),
  };
}


function apiDiscountToDiscount(d: ApiDiscount): Discount {
  return {
    code: d.code,
    label: d.label,
    type: d.kind,
    // Basis points to whole per cent, satang to baht — the prototype's units.
    value:
      d.kind === 'percent'
        ? (d.valueBp ?? 0) / 100
        : d.kind === 'fixed'
          ? baht(d.valueSatang ?? 0)
          : 0,
    ...(d.freeProductId ? { freeItemId: d.freeProductId, freeItemKind: serverFields.get(d.freeProductId)?.kind === 'merch' ? 'merch' as const : 'menu' as const } : {}),
    ...(d.target ? { target: d.target as DiscountTarget } : {}),
    ...(d.validFrom ? { validFrom: d.validFrom } : {}),
    ...(d.validUntil ? { validUntil: d.validUntil } : {}),
    ...(d.usageLimit != null ? { usageLimit: d.usageLimit } : {}),
    ...(d.perCustomerLimit != null ? { perCustomerLimit: d.perCustomerLimit } : {}),
    ...(d.usedCount != null ? { usedCount: d.usedCount } : {}),
    stackable: d.stackable,
    active: d.active,
  };
}


function discountToApiBody(
  d: Discount,
): Partial<ApiDiscount> & { code: string; label: string } {
  return {
    code: d.code,
    label: d.label,
    kind: d.type,
    valueBp: d.type === 'percent' ? Math.round(d.value * 100) : null,
    valueSatang: d.type === 'fixed' ? satang(d.value) : null,
    freeProductId: d.freeItemId ?? null,
    target: (d.target ?? null) as unknown,
    validFrom: d.validFrom ?? null,
    validUntil: d.validUntil ?? null,
    usageLimit: d.usageLimit ?? null,
    perCustomerLimit: d.perCustomerLimit ?? null,
    stackable: d.stackable ?? false,
    active: d.active ?? true,
  };
}


/**
 * The discount rows, live ones only, with their ids kept for the writes.
 *
 * The prototype addresses a code by its CODE — `deleteDiscount(code)` — and the
 * platform by its id, so the map is what lets an edit find the row it is
 * editing. Rebuilt on every read rather than merged, so a code retired
 * elsewhere stops being addressable here.
 */
function mapDiscounts(rows: ApiDiscount[]): Discount[] {
  discountIdByCode.clear();
  const live = rows.filter((d) => !d.archivedAt);
  for (const d of live) discountIdByCode.set(d.code, d.id);
  return live.map(apiDiscountToDiscount);
}


/** Turn one `GET /branches/:id/menu` into the collections the screens read. */
function mapMenu(menu: ApiMenu): MappedMenu {
  serverFields.clear();
  categoryCodes.clear();
  inlineGroupsByProduct.clear();
  modifierFields.clear();
  categoryIdByArea.clear();
  categoryNameById.clear();
  categoryNamesByArea.clear();
  categoryIdByTaxArea.clear();
  const categoryById = new Map(menu.categories.map((c) => [c.id, c]));
  /**
   * A sub-category leaves `taxableCategory` null and inherits its parent's —
   * the same rule the platform's own resolver applies — and the tree is two
   * levels deep, so one hop up answers it.
   */
  const areaOf = (c: ApiMenuCategory): TaxableCategory | null =>
    c.taxableCategory ??
    (c.parentId ? (categoryById.get(c.parentId)?.taxableCategory ?? null) : null);
  for (const c of menu.categories) {
    if (c.code) categoryCodes.set(c.id, c.code);
    if (c.archivedAt) continue;
    categoryNameById.set(c.id, c.name);
    const area = areaOf(c);
    if (!area) continue;
    // First wins, and the categories arrive in sort order, so "the retail
    // area's default" is the first retail tab rather than whichever row
    // Postgres happened to return last. The same rule settles two tabs of one
    // area sharing a name.
    if (!categoryIdByTaxArea.has(area)) categoryIdByTaxArea.set(area, c.id);
    const byName = categoryIdByArea.get(area) ?? new Map<string, string>();
    categoryIdByArea.set(area, byName);
    const key = nameKey(c.name);
    if (!byName.has(key)) {
      byName.set(key, c.id);
      categoryNamesByArea.set(area, [...(categoryNamesByArea.get(area) ?? []), c.name]);
    }
  }
  for (const p of menu.products) {
    serverFields.set(p.id, {
      kind: p.kind,
      branchId: p.branchId,
      code: p.code,
      sku: p.sku,
      active: p.active,
      sortOrder: p.sortOrder,
      description: p.description,
      stockLinks: p.stockLinks ?? [],
      sizes: (p.variants ?? []).map((v) => ({ id: v.id, label: v.label })),
      stockShareItemId: p.stockShareItemId ?? null,
    });
  }
  loaded = true;

  const inlineByProduct = new Map<string, ApiModifierGroup[]>();
  const library: ApiModifierGroup[] = [];
  for (const g of menu.modifierGroups) {
    modifierFields.set(g.id, g);
    if (g.productId) {
      const list = inlineByProduct.get(g.productId) ?? [];
      list.push(g);
      inlineByProduct.set(g.productId, list);
    } else {
      library.push(g);
    }
  }
  // In the order the questions are asked, not the order the rows arrived: the
  // item form writes each group's position back as its `sortOrder`, so the list
  // it was seeded from has to be the sorted one.
  for (const groups of inlineByProduct.values()) groups.sort((a, b) => a.sortOrder - b.sortOrder);
  for (const [productId, groups] of inlineByProduct) inlineGroupsByProduct.set(productId, groups);

  return {
    categories: menu.categories
      .filter((c) => !c.archivedAt)
      .map(apiCategoryToDef),
    menuItems: menu.products
      .filter((p) => p.kind === 'menu' && !p.archivedAt)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((p) => apiProductToMenuItem(p, inlineByProduct.get(p.id) ?? [])),
    modifierGroups: library
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(apiGroupToGroup),
    merchItems: menu.products
      .filter((p) => p.kind === 'merch' && !p.archivedAt)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(apiProductToMerchItem),
    addOns: menu.products
      .filter((p) => p.kind === 'addon' && !p.archivedAt)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(apiProductToAddOn),
  };
}


// --- Write-through (SCRUM-204) ----------------------------------------------
// The four catalogue panels save the way the ticket and holiday editors already
// do: the in-memory store takes the edit so the screen never waits, the write
// goes to the platform, and the branch's menu is read back so the ids, the
// resolved category and anything the server normalised are the ones on screen.
// A failure re-reads as well, from `apiFail` in `CatalogStoreContext`, so a
// refused save leaves the screen showing what the database actually holds
// rather than the edit that did not land.

/**
 * Re-read the branch's menu and the operator's discount codes into the store.
 *
 * Both every time: a discount may name a free ITEM, so the two answers are read
 * together rather than left to drift apart.
 */
async function reloadMenuInto(branchId: string, branchSlug: string): Promise<void> {
  if (!ports) throw new Error('Catalogue hydration is not available in this host.');
  const [menu, discountRows] = await Promise.all([menuApi.load(branchId), menuApi.discounts()]);
  const mapped = mapMenu(menu);
  ports.hydrateFromApi({
    perBranch: {
      [branchSlug]: {
        menuCategories: mapped.categories,
        menuItems: mapped.menuItems,
        modifierGroups: mapped.modifierGroups,
        merchItems: mapped.merchItems,
        addOns: mapped.addOns,
        discounts: mapDiscounts(discountRows.discounts),
      },
    },
  });
  // Canonical readback finishes these drafts. A later same-name POS item is
  // a new create even when the prototype gives it the same local slug.
  for (const [draft, id] of createdItems) {
    if (draft.startsWith(branchId + ':')) { createdItems.delete(draft); completedInlineWrites.delete(id); }
  }
  for (const product of menu.products) completedInlineWrites.delete(product.id);
}


async function saveMerchItemToApi(
  branchId: string,
  branchSlug: string,
  item: MerchItem,
  exists: boolean,
): Promise<void> {
  const body = merchItemToApiBody(item);
  if (exists) await menuApi.updateProduct(branchId, item.id, body);
  else await menuApi.createProduct(branchId, body);
  await reloadMenuInto(branchId, branchSlug);
}


async function archiveMerchItemInApi(
  branchId: string,
  branchSlug: string,
  id: string,
): Promise<void> {
  await menuApi.archiveProduct(branchId, id);
  await reloadMenuInto(branchId, branchSlug);
}


async function saveAddOnToApi(
  branchId: string,
  branchSlug: string,
  addOn: AddOn,
  exists: boolean,
): Promise<void> {
  const body = addOnToApiBody(addOn);
  if (exists) await menuApi.updateProduct(branchId, addOn.id, body);
  else await menuApi.createProduct(branchId, body);
  await reloadMenuInto(branchId, branchSlug);
}


async function archiveAddOnInApi(
  branchId: string,
  branchSlug: string,
  id: string,
): Promise<void> {
  await menuApi.archiveProduct(branchId, id);
  await reloadMenuInto(branchId, branchSlug);
}


/**
 * A shared modifier group. Operator-wide, so the branch is only where the menu
 * is read back from afterwards.
 */
async function saveModifierGroupToApi(
  branchId: string,
  branchSlug: string,
  group: ModifierGroup,
  exists: boolean,
): Promise<void> {
  const body = modifierGroupToApiBody(group);
  if (exists) await menuApi.updateModifierGroup(group.id, body);
  else await menuApi.createModifierGroup(body);
  await reloadMenuInto(branchId, branchSlug);
}


async function archiveModifierGroupInApi(
  branchId: string,
  branchSlug: string,
  id: string,
): Promise<void> {
  await menuApi.archiveModifierGroup(id);
  await reloadMenuInto(branchId, branchSlug);
}


/**
 * A discount code or promo code.
 *
 * Whether this is an edit is decided by the id this client holds for the CODE
 * rather than by what the store had: the prototype's editor renames a code by
 * deleting the old one and upserting a new, and the platform's row is addressed
 * by id, so the map is the only thing that knows the two are one campaign.
 */
async function saveDiscount(discount: Discount, originalCode?: string): Promise<void> {
  const body = discountToApiBody(discount);
  const held = discountIdByCode.get(originalCode ?? discount.code);
  if (originalCode && !held) {
    throw new Error('The original discount is no longer in the loaded catalogue. Reload before editing.');
  }
  if (held) {
    await menuApi.updateDiscount(held, body);
    if (originalCode) discountIdByCode.delete(originalCode);
    discountIdByCode.set(discount.code, held);
  } else {
    const answer = await menuApi.createDiscount(body);
    discountIdByCode.set(discount.code, answer.id);
  }
}

async function saveDiscountToApi(
  branchId: string,
  branchSlug: string,
  discount: Discount,
): Promise<void> {
  const body = discountToApiBody(discount);
  const held = discountIdByCode.get(discount.code);
  if (held) await menuApi.updateDiscount(held, body);
  else await menuApi.createDiscount(body);
  await reloadMenuInto(branchId, branchSlug);
}


async function archiveDiscountInApi(
  branchId: string,
  branchSlug: string,
  code: string,
): Promise<void> {
  const held = discountIdByCode.get(code);
  // A code the platform never held is a mock-only row: the store has already
  // dropped it and there is nothing to withdraw.
  if (held) await menuApi.archiveDiscount(held);
  await reloadMenuInto(branchId, branchSlug);
}


// --- The F&B item and category forms (SCRUM-341) ----------------------------
// The same shape as the four above — optimistic store write, route, re-read —
// with two things the shop and the add-on list do not have.
//
// One: an ITEM carries its own modifier groups, and they are not a field on it.
// An inline group is a `modifier_group` row with `productId` set, so saving one
// item is a product write and then a write per group it asks.
//
// Two: these writes have an ORDER that matters. Withdrawing a sub-category
// re-homes its items onto the parent first and then withdraws the category, and
// the platform refuses to withdraw a category while items still sit in it. Sent
// together they race, and the loser is the category withdrawal — which comes
// back as "still holds 3 items" about items that have just been moved. So menu
// writes go one at a time, in the order the screen made them.

let menuWrites: Promise<unknown> = Promise.resolve();


/**
 * Run after every menu write already queued has settled, failed ones included.
 *
 * The caller still sees its own rejection — that is what raises the toast and
 * re-reads the branch — but one refused save does not stop the next from being
 * attempted.
 */
function queued<T>(run: () => Promise<T>): Promise<T> {
  const next = menuWrites.then(run, run);
  menuWrites = next.catch(() => undefined);
  return next;
}


/**
 * The item's inline modifier groups, against what the platform last answered.
 *
 * A group the form has and the platform does not is created against this item;
 * one both hold is updated only if something about it changed, because a PATCH
 * is an audit row and opening an item to correct its price should not write one
 * per question the kitchen asks; one the platform holds and the form no longer
 * does is withdrawn.
 */
async function saveInlineGroups(productId: string, groups: ModifierGroup[], isCurrent: () => boolean): Promise<void> {
  const held = inlineGroupsByProduct.get(productId) ?? [];
  const heldById = new Map(held.map((g) => [g.id, g]));
  const completed = completedInlineWrites.get(productId) ?? new Map<string, { id: string; body: string }>();
  completedInlineWrites.set(productId, completed);
  const kept = new Set<string>();
  for (const [index, group] of groups.entries()) {
    if (!isCurrent()) throw new Error('The catalogue changed. Open the editor again.');
    const body = modifierGroupToApiBody(group, index);
    const before = heldById.get(group.id);
    const prior = completed.get(group.id) ?? [...completed.values()].find(value => value.id === group.id);
    const id = prior?.id ?? group.id;
    if (!before && !prior) {
      const answer = await menuApi.createModifierGroup({ ...body, productId });
      completed.set(group.id, { id: answer.id, body: JSON.stringify(body) });
      kept.add(answer.id);
      continue;
    }
    kept.add(id);
    const previous = prior?.body ?? JSON.stringify(modifierGroupToApiBody(apiGroupToGroup(before!), index));
    const moved = before !== undefined && held.findIndex(value => value.id === before.id) !== index;
    if (moved || previous !== JSON.stringify(body)) {
      await menuApi.updateModifierGroup(id, body);
      completed.set(group.id, { id, body: JSON.stringify(body) });
    }
  }
  const removed = new Set([...held.map(group => group.id), ...[...completed.values()].map(value => value.id)]);
  for (const id of removed) {
    if (!isCurrent()) throw new Error('The catalogue changed. Open the editor again.');
    if (!kept.has(id)) {
      await menuApi.archiveModifierGroup(id);
      for (const [draftId, value] of completed) if (value.id === id) completed.delete(draftId);
    }
  }
}


/**
 * An F&B item from the menu panel's form.
 *
 * A new item's id is the platform's, not the form's: the prototype mints a slug
 * from the name (`menuItem.ts:slugId`) and `product.id` is a uuid, so the
 * created row's id is what the inline groups are hung off, and the re-read is
 * what puts it on screen in place of the slug.
 */
async function saveMenuItemToApi(
  branchId: string,
  branchSlug: string,
  item: MenuItem,
  exists: boolean,
): Promise<void> {
  return queued(async () => {
    await saveMenuItem(branchId, item, exists);
    await reloadMenuInto(branchId, branchSlug);
  });
}

/** Confirmed writes only; each host owns its canonical readback and saved-state errors. */
async function saveMenuItem(branchId: string, item: MenuItem, exists: boolean, isCurrent: () => boolean = () => true): Promise<string> {
  if (!isCurrent()) throw new Error('The catalogue changed. Open the editor again.');
  const key = branchId + ':' + item.id;
  let id = createdItems.get(key) ?? item.id;
  const body = menuItemToApiBody(item);
  if (exists || createdItems.has(key)) await menuApi.updateProduct(branchId, id, body);
  else {
    id = (await menuApi.createProduct(branchId, body)).id;
    createdItems.set(key, id);
  }
  if (!isCurrent()) throw new Error('The catalogue changed. Open the editor again.');
  await saveInlineGroups(id, item.modifierGroups ?? [], isCurrent);
  return id;
}


async function archiveMenuItemInApi(
  branchId: string,
  branchSlug: string,
  id: string,
): Promise<void> {
  return queued(async () => {
    await menuApi.archiveProduct(branchId, id);
    await reloadMenuInto(branchId, branchSlug);
  });
}


/**
 * A menu category. Operator-wide, so the branch is only where the menu is read
 * back from afterwards — the same as a modifier group or a discount code.
 */
async function saveMenuCategoryToApi(
  branchId: string,
  branchSlug: string,
  category: MenuCategoryDef,
  exists: boolean,
): Promise<void> {
  return queued(async () => {
    const body = categoryToApiBody(category);
    if (exists) await menuApi.updateCategory(category.id, body);
    else await menuApi.createCategory(body);
    await reloadMenuInto(branchId, branchSlug);
  });
}


async function archiveMenuCategoryInApi(
  branchId: string,
  branchSlug: string,
  id: string,
): Promise<void> {
  return queued(async () => {
    await menuApi.archiveCategory(id);
    await reloadMenuInto(branchId, branchSlug);
  });
}
return { menuApi, catalogueSizesOf, isSocksAddOnId, serverFieldsFor, menuIsServerBacked, apiCategoryToDef, apiGroupToGroup, apiProductToMenuItem, menuItemToApiBody, categoryToApiBody, apiProductToMerchItem, merchItemToApiBody, apiProductToAddOn, addOnToApiBody, modifierGroupToApiBody, apiDiscountToDiscount, discountToApiBody, mapDiscounts, mapMenu, reloadMenuInto, saveDiscount, saveMerchItemToApi, archiveMerchItemInApi, saveAddOnToApi, archiveAddOnInApi, saveModifierGroupToApi, archiveModifierGroupInApi, saveDiscountToApi, archiveDiscountInApi, saveMenuItem, saveMenuItemToApi, archiveMenuItemInApi, saveMenuCategoryToApi, archiveMenuCategoryInApi };
}

/** POS keeps its file download capability beside the shared catalogue ports. */
export function createMenuApi(api: AdminApi & Pick<LiftedAdminApi, 'getFile'>, ports?: MenuHydrationPort) {
async function fetchMenuWorkbook(branchId: string): Promise<{blob: Blob;filename: string}> { const file = await api.getFile(`/branches/${branchId}/menu/export.xlsx`); return {blob:file.blob,filename:file.filename ?? 'oto-menu.xlsx'}; }
const catalogue = createMenuCatalogueApi(api, ports);
return { ...catalogue, menuApi: { ...catalogue.menuApi, exportWorkbook: fetchMenuWorkbook }, fetchMenuWorkbook };
}
