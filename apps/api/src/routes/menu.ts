import { z } from 'zod';
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import {
  branch,
  discountDefinition,
  modifierGroup,
  modifierOption,
  product,
  productCategory,
} from '@oto/db';
import {
  branchToday,
  DiscountDefinitionBodySchema,
  MenuCategoryBodySchema,
  MenuItemBodySchema,
  ModifierGroupBodySchema,
  ModifierSelectionTypeSchema,
  PrepStationSchema,
  ProductKindSchema,
  TaxableCategorySchema,
  newId,
} from '@oto/shared';
import type { App } from '../app';
import { errors } from '../lib/errors';
import { nullableResponseEnumTransform } from '../lib/nullable-response-enum';
import { queryFlag } from '../lib/query-flag';
import { audit } from '../services/audit';
import {
  assertCategoryCodeFree,
  assertCategoryDepth,
  assertItemCodeFree,
  assertLibraryGroups,
  assertTopLevelHasTaxableArea,
  categoryDependants,
  clearModifierGroupLinks,
  loadDiscountDefinition,
  loadMenuCategory,
  loadMenuItem,
  loadModifierGroup,
  presentMenu,
  readMenu,
  setItemModifierGroups,
  soldVoucherCodes,
} from '../services/menu';
import {
  applyMenuImport,
  assertPreviewStillTrue,
  buildMenuWorkbook,
  menuDigest,
  parseMenuWorkbook,
  planMenuImport,
} from '../services/menu-sheet';
import {
  assertBarcodesFree,
  assertVariantsWellFormed,
  normaliseVariants,
} from '../services/product-variants';
import {
  productStockLinks,
  releaseStaleStockShares,
  setProductStockLinks,
  setProductStockShare,
  sharedStockOf,
} from '../services/stock';
import { opCtx, withTx } from '../services/tx';

/**
 * The menu, the shared modifier library and the discount codes (SCRUM-232,
 * SCRUM-204, SCRUM-230), plus the spreadsheet the owner asked for at the first
 * demo: an Export whose output doubles as the Import's template.
 *
 * **Which routes take a branch, and why.** An ITEM is branch-owned —
 * `product.branch_id` — because a price is what one park charges, so every
 * item route hangs off `/branches/:branchId/…` and declares that branch as its
 * scope target. A CATEGORY, a shared modifier group and a discount definition
 * are operator-wide: `product_category` and `modifier_group` carry no branch
 * column at all, and a discount's branch is nullable with null meaning every
 * branch. Those routes declare no target and each loads the row inside the
 * caller's operator first, which is the other half of SCRUM-290.
 *
 * The import is branch-scoped for the same reason: its items land on that
 * branch. Its Categories sheet writes operator-wide rows, and the preview says
 * so before anything is written.
 */

const BranchParams = z.object({ branchId: z.string().uuid() });
const IdParams = z.object({ id: z.string().uuid() });

// This is the existing read projection, not the write schema: stored language
// and variant metadata must survive serialization without trims or defaults.
const MenuTimestampSchema = z.preprocess(
  (value) => value instanceof Date ? value.toISOString() : value,
  z.string().datetime(),
);
const MenuReadTranslationsSchema = z.record(z.string(), z.object({
  name: z.string().optional(), description: z.string().optional(),
}).passthrough());
const MenuResponseSchema = z.object({
  categories: z.array(z.object({
    id: z.string().uuid(), code: z.string().nullable(), name: z.string(), parentId: z.string().uuid().nullable(),
    taxableCategory: TaxableCategorySchema.nullable(), defaultPrepStation: PrepStationSchema.nullable(),
    effectiveTaxCategory: TaxableCategorySchema.nullable(), effectivePrepStation: PrepStationSchema.nullable(),
    sortOrder: z.number().int(), translations: MenuReadTranslationsSchema.nullable(), archivedAt: MenuTimestampSchema.nullable(),
  }).passthrough()),
  modifierGroups: z.array(z.object({
    id: z.string().uuid(), productId: z.string().uuid().nullable(), name: z.string(), required: z.boolean(),
    selectionType: ModifierSelectionTypeSchema, minSelect: z.number().int().nullable(), maxSelect: z.number().int().nullable(),
    sortOrder: z.number().int(), translations: MenuReadTranslationsSchema.nullable(),
    options: z.array(z.object({
      id: z.string().uuid(), name: z.string(), priceSatang: z.number().int(), priceWeekendSatang: z.number().int().nullable(),
      costSatang: z.number().int().nullable(), sortOrder: z.number().int(), translations: MenuReadTranslationsSchema.nullable(),
    }).passthrough()),
  }).passthrough()),
  products: z.array(z.object({
    id: z.string().uuid(), kind: ProductKindSchema, code: z.string().nullable(), name: z.string(),
    description: z.string().nullable(), categoryId: z.string().uuid().nullable(), branchId: z.string().uuid().nullable(),
    priceSatang: z.number().int(), priceWeekendSatang: z.number().int().nullable(), effectiveWeekendSatang: z.number().int(),
    costSatang: z.number().int().nullable(), prepStationOverride: PrepStationSchema.nullable(),
    taxCategoryOverride: TaxableCategorySchema.nullable(), effectivePrepStation: PrepStationSchema,
    effectiveTaxCategory: TaxableCategorySchema, sku: z.string().nullable(),
    variants: z.array(z.object({
      id: z.string(), label: z.string(), sku: z.string().nullish(), barcode: z.string().nullish(),
    }).passthrough()),
    stockItemId: z.string().uuid().nullable(), sortOrder: z.number().int(), active: z.boolean(),
    /** SCRUM-828 — made by the BEO, sold only inside a party. Only in an `includeBeoOnly` read. */
    beoOnly: z.boolean(),
    /** SCRUM-1203 — sold from the till's Campaigns door, not listed on the Shop tab. */
    campaignOnly: z.boolean(),
    /**
     * SCRUM-1203 — the code of the voucher type a sale of this item mints
     * (`promo.voucher_sale_item`; the Golden Ticket's is `golden-ticket`), or
     * null for an item that mints none.
     */
    soldVoucherCode: z.string().nullable(),
    translations: MenuReadTranslationsSchema.nullable(), archivedAt: MenuTimestampSchema.nullable(),
    linkedModifierGroupIds: z.array(z.string().uuid()),
    stockLinks: z.array(z.object({ variantId: z.string().nullable(), stockItemId: z.string().uuid() }).passthrough()),
    /** SCRUM-799 — the one-size stock item at this branch this item takes stock from; null when none. */
    stockShareItemId: z.string().uuid().nullable(),
  }).passthrough()),
}).passthrough();
const MenuOkResponseSchema = z.object({ ok: z.literal(true) });
const MenuCreatedResponseSchema = z.object({ id: z.string().uuid() });
const DiscountListResponseSchema = z.object({ discounts: z.array(z.object({
  id: z.string().uuid(), operatorId: z.string().uuid(), branchId: z.string().uuid().nullable(),
  code: z.string(), label: z.string(), kind: z.enum(['percent', 'fixed', 'free_item']),
  valueBp: z.number().int().nullable(), valueSatang: z.number().int().nullable(),
  freeProductId: z.string().uuid().nullable(),
  // This JSONB read is not reparsed through the stricter discount write shape.
  target: z.unknown().nullable(), validFrom: z.string().nullable(), validUntil: z.string().nullable(),
  usageLimit: z.number().int().nullable(), perCustomerLimit: z.number().int().nullable(),
  stackable: z.boolean(), active: z.boolean(), createdAt: MenuTimestampSchema, updatedAt: MenuTimestampSchema,
  archivedAt: MenuTimestampSchema.nullable(), usedCount: z.number().int().nonnegative(),
})) });
const MenuImportCountsResponseSchema = z.object({
  create: z.number().int().nonnegative(), update: z.number().int().nonnegative(),
  archive: z.number().int().nonnegative(), unchanged: z.number().int().nonnegative(),
});
const MenuImportPreviewResponseSchema = z.object({
  previewToken: z.string(), filename: z.string(),
  counts: MenuImportCountsResponseSchema.extend({ ignored: z.number().int().nonnegative() }),
  categories: MenuImportCountsResponseSchema,
  rows: z.array(z.object({
    sheet: z.string(), row: z.number().int(), code: z.string().nullable(), name: z.string(),
    action: z.enum(['create', 'update', 'archive', 'unchanged']),
    changes: z.array(z.object({ field: z.string(), from: z.string().nullable(), to: z.string().nullable() })),
  })),
  errors: z.array(z.object({ sheet: z.string(), row: z.number().int(), column: z.string().nullable(), message: z.string() })),
  notice: z.string(),
});
const MenuImportResultResponseSchema = z.object({
  created: z.number().int().nonnegative(), updated: z.number().int().nonnegative(),
  archived: z.number().int().nonnegative(), categoriesCreated: z.number().int().nonnegative(),
  categoriesUpdated: z.number().int().nonnegative(), categoriesArchived: z.number().int().nonnegative(),
});

/** A workbook of a few hundred rows, base64, with room to spare. */
const IMPORT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * The branch in the URL belongs to the caller's operator, or it is not found.
 *
 * The same door `routes/catalog.ts` opens with, and for the reason written
 * there: an operator-scoped grant matches on the operator alone, so the guard
 * says yes to whatever branch id the path happens to name.
 */
async function loadMenuBranch(app: App, branchId: string, operatorId: string) {
  const [row] = await app.db
    .select()
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId)))
    .limit(1);
  if (!row) throw errors.notFound('Branch not found');
  return row;
}

const ImportBody = z.object({
  /** What the file was called, for the audit row. */
  filename: z.string().min(1).max(255),
  /** The .xlsx itself. There is no multipart parser on this api, and a menu
   *  workbook is small enough that adding one would be the larger change. */
  contentBase64: z.string().min(1),
});

/**
 * An item belongs to a category, and the API says so rather than storing one
 * that cannot be reached.
 *
 * `product.category_id` is nullable — the sale ledger points at rows that
 * predate the menu, and a withdrawn category has to leave its items
 * referenceable — but the sell surface is built from the category tree: an item
 * with none appears under no tab on the till, in no section of the shop and in
 * no export row, so creating one through the form was a silent way of making an
 * item nobody could find. The import has always required it
 * (`menu-sheet.ts`: "A category is required on a new item"); this is the same
 * rule on the other door.
 */
function requireItemCategory(categoryId: string | null | undefined): string {
  if (!categoryId) {
    throw errors.badRequest(
      'An item needs a category — it is the tab it appears under on the till, ' +
        'and an item without one is on no tab at all',
      { field: 'categoryId' },
    );
  }
  return categoryId;
}

/**
 * SCRUM-799 — an item counts its own stock (`stockLinks`) or takes stock from
 * another item's shelf (`stockShareItemId`), never both in one write: which
 * shelf a sale takes from would depend on the order they were applied in.
 */
function assertOneStockSource(body: { stockLinks?: readonly unknown[]; stockShareItemId?: string | null }): void {
  if ((body.stockLinks?.length ?? 0) > 0 && body.stockShareItemId) {
    throw errors.badRequest(
      'An item counts its own stock or takes stock from another item — not both. Send one of them.',
      { fields: ['stockLinks', 'stockShareItemId'] },
    );
  }
}

function decodeWorkbook(contentBase64: string): Buffer {
  const file = Buffer.from(contentBase64, 'base64');
  if (file.length === 0) throw errors.badRequest('That file is empty');
  // `PK` — every .xlsx is a zip archive. A .csv or a .xls saved with the wrong
  // extension is the likely case, and it deserves the sentence rather than a
  // parser stack trace.
  if (file[0] !== 0x50 || file[1] !== 0x4b) {
    throw errors.badRequest(
      'That file is not an .xlsx workbook. Export the menu, edit that file and save it as .xlsx — a .csv will not do.',
    );
  }
  return file;
}

export async function menuRoutes(app: App): Promise<void> {
  // --- The menu, whole ------------------------------------------------------
  app.get(
    '/branches/:branchId/menu',
    {
      config: { permission: 'catalog:menu:read', target: { branchId: 'params.branchId' },
        swaggerTransform: nullableResponseEnumTransform('menu') },
      schema: {
        description:
          'The branch menu: categories, items and the modifier library. The items the BEO made (sold only inside a party) are left out unless includeBeoOnly is set: the till sells from this read, the Console menu asks for them.',
        params: BranchParams,
        querystring: z.object({
          includeArchived: queryFlag().default(false),
          /** SCRUM-828 — the BEO-only items too (the Console's menu); the till never asks. */
          includeBeoOnly: queryFlag().default(false),
        }),
        response: { 200: MenuResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const snapshot = await readMenu(app.db, {
        operatorId: auth.operatorId,
        branchId: req.params.branchId,
        includeArchived: req.query.includeArchived,
        excludeBeoOnly: !req.query.includeBeoOnly,
      });
      const menu = presentMenu(snapshot);
      // S2-14b — each item's stock links at THIS branch, both ways: the item
      // names the stock items that stock it, one per size.
      const links = await productStockLinks(
        app.db,
        req.params.branchId,
        menu.products.map((p) => p.id),
      );
      // SCRUM-799 — and the shelf an item takes stock from, when it shares
      // another item's (a retired shelf included: the setting is still there).
      const shares = await sharedStockOf(app.db, req.params.branchId, {
        productIds: menu.products.filter((p) => p.stockItemId !== null).map((p) => p.id),
      });
      // SCRUM-1203 — the voucher type each item's sale mints, so the till's
      // Campaigns door finds the Golden Ticket gift sale by that link.
      const sold = await soldVoucherCodes(app.db, auth.operatorId, menu.products.map((p) => p.id));
      return MenuResponseSchema.parse({
        ...menu,
        products: menu.products.map((p) => ({
          ...p,
          stockLinks: links.get(p.id) ?? [],
          stockShareItemId: shares.get(p.id)?.id ?? null,
          soldVoucherCode: sold.get(p.id) ?? null,
        })),
      });
    },
  );

  // --- Categories (operator-wide) -------------------------------------------
  app.post(
    '/menu/categories',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: { description: 'Create a menu category', body: MenuCategoryBodySchema, response: { 200: MenuCreatedResponseSchema } },
    },
    async (req) => {
      const auth = req.requireAuth();
      const body = req.body;
      assertTopLevelHasTaxableArea(body);
      await assertCategoryDepth(app.db, auth.operatorId, null, body.parentId ?? null);
      await assertCategoryCodeFree(app.db, auth.operatorId, body.code);
      const id = newId();
      return withTx(app.db, opCtx(req), 'menu_category.create', async (tx) => {
        await tx.insert(productCategory).values({
          id,
          operatorId: auth.operatorId,
          code: body.code ?? null,
          name: body.name,
          parentId: body.parentId ?? null,
          taxableCategory: body.taxableCategory ?? null,
          defaultPrepStation: body.defaultPrepStation ?? null,
          sortOrder: body.sortOrder,
          translations: body.translations ?? null,
        });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'menu_category.create',
          entityType: 'product_category',
          entityId: id,
          after: body,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  app.patch(
    '/menu/categories/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Update a menu category',
        params: IdParams,
        body: MenuCategoryBodySchema.partial(),
        response: { 200: MenuOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const before = await loadMenuCategory(app.db, auth.operatorId, req.params.id);
      const body = req.body;
      const parentId = body.parentId === undefined ? before.parentId : (body.parentId ?? null);
      assertTopLevelHasTaxableArea({
        parentId,
        taxableCategory:
          body.taxableCategory === undefined ? before.taxableCategory : body.taxableCategory,
      });
      if (body.parentId !== undefined) {
        await assertCategoryDepth(app.db, auth.operatorId, before.id, parentId);
      }
      if (body.code !== undefined) {
        await assertCategoryCodeFree(app.db, auth.operatorId, body.code, before.id);
      }
      return withTx(app.db, opCtx(req), 'menu_category.update', async (tx) => {
        const [after] = await tx
          .update(productCategory)
          .set({
            ...(body.code !== undefined ? { code: body.code } : {}),
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.parentId !== undefined ? { parentId } : {}),
            ...(body.taxableCategory !== undefined
              ? { taxableCategory: body.taxableCategory }
              : {}),
            ...(body.defaultPrepStation !== undefined
              ? { defaultPrepStation: body.defaultPrepStation }
              : {}),
            ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
            ...(body.translations !== undefined ? { translations: body.translations } : {}),
          })
          .where(eq(productCategory.id, before.id))
          .returning();
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'menu_category.update',
          entityType: 'product_category',
          entityId: before.id,
          before,
          after,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.delete(
    '/menu/categories/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Withdraw a menu category (refused while items still sit in it)',
        params: IdParams,
        response: { 200: MenuOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const before = await loadMenuCategory(app.db, auth.operatorId, req.params.id);
      const held = await categoryDependants(app.db, auth.operatorId, before.id);
      if (held.items > 0 || held.children > 0) {
        throw errors.conflict(
          'CATEGORY_IN_USE',
          `"${before.name}" still holds ${held.items} item${held.items === 1 ? '' : 's'} and ` +
            `${held.children} sub-categor${held.children === 1 ? 'y' : 'ies'} — move or withdraw those first`,
          held,
        );
      }
      return withTx(app.db, opCtx(req), 'menu_category.archive', async (tx) => {
        await tx
          .update(productCategory)
          .set({ archivedAt: new Date() })
          .where(eq(productCategory.id, before.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'menu_category.archive',
          entityType: 'product_category',
          entityId: before.id,
          before,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  // --- Items (branch-owned) -------------------------------------------------
  app.post(
    '/branches/:branchId/menu/products',
    {
      config: { permission: 'catalog:menu:manage', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Create a menu item, shop item or ticket add-on',
        params: BranchParams,
        body: MenuItemBodySchema,
        response: { 200: z.object({ id: z.string().uuid() }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const body = req.body;
      const categoryId = requireItemCategory(body.categoryId);
      await loadMenuCategory(app.db, auth.operatorId, categoryId);
      await assertItemCodeFree(app.db, auth.operatorId, body.code);
      await assertLibraryGroups(app.db, auth.operatorId, body.modifierGroupIds ?? []);
      // The sizes (S2-09b): the rules about the item itself first, then — in
      // the transaction, behind the barcode lock — whether a barcode on it is
      // already on another live item.
      const variants = normaliseVariants(body.variants ?? []);
      assertVariantsWellFormed(body.name, variants, body.sku ?? null);
      assertOneStockSource(body);
      const id = newId();
      return withTx(app.db, opCtx(req), 'menu_item.create', async (tx) => {
        await assertBarcodesFree(tx, auth.operatorId, { id: null, sku: body.sku ?? null, variants });
        await tx.insert(product).values({
          id,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          categoryId,
          kind: body.kind,
          code: body.code ?? null,
          name: body.name,
          description: body.description ?? null,
          priceSatang: body.priceSatang,
          priceWeekendSatang: body.priceWeekendSatang ?? null,
          costSatang: body.costSatang ?? null,
          prepStationOverride: body.prepStationOverride ?? null,
          taxCategoryOverride: body.taxCategoryOverride ?? null,
          translations: body.translations ?? null,
          sku: body.sku ?? null,
          variants,
          sortOrder: body.sortOrder,
          active: body.active,
          beoOnly: body.beoOnly ?? false,
          campaignOnly: body.campaignOnly ?? false,
        });
        if (body.modifierGroupIds) {
          await setItemModifierGroups(tx, auth.operatorId, id, body.modifierGroupIds);
        }
        const stockScope = { operatorId: auth.operatorId, branchId: req.params.branchId, accountId: auth.accountId, requestId: req.id };
        if (body.stockLinks) {
          const [created] = await tx.select().from(product).where(eq(product.id, id)).limit(1);
          await setProductStockLinks(tx, stockScope, created!, body.stockLinks);
          await releaseStaleStockShares(tx, stockScope);
        }
        // SCRUM-799 — "takes stock from", after its own links (which win).
        if (body.stockShareItemId !== undefined) {
          const [created] = await tx.select().from(product).where(eq(product.id, id)).limit(1);
          await setProductStockShare(tx, stockScope, created!, body.stockShareItemId);
        }
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'menu_item.create',
          entityType: 'product',
          entityId: id,
          after: body,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  app.patch(
    '/branches/:branchId/menu/products/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Update a menu item',
        params: BranchParams.extend({ id: z.string().uuid() }),
        body: MenuItemBodySchema.partial(),
        response: { 200: MenuOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const before = await loadMenuItem(app.db, auth.operatorId, req.params.id, req.params.branchId);
      // SCRUM-606 — an item with no branch is on every park's menu.
      if (before.branchId === null) {
        await req.requirePermission('catalog:menu:manage', { operatorOnly: true });
      }
      const body = req.body;
      // The same rule as the create: an item may be MOVED between categories,
      // never emptied out of one, because an item in no category is on no tab.
      if (body.categoryId !== undefined) {
        await loadMenuCategory(app.db, auth.operatorId, requireItemCategory(body.categoryId));
      }
      if (body.code !== undefined) {
        await assertItemCodeFree(app.db, auth.operatorId, body.code, before.id);
      }
      if (body.modifierGroupIds) {
        await assertLibraryGroups(app.db, auth.operatorId, body.modifierGroupIds);
      }
      // The sizes and the item's own barcode are checked as the row WILL be:
      // what the body changes, over what the row already holds. Either one
      // changing can make a barcode name two things, so either triggers it.
      const variants = body.variants !== undefined ? normaliseVariants(body.variants) : null;
      const barcodesMove = variants !== null || body.sku !== undefined;
      const skuAfter = body.sku !== undefined ? (body.sku ?? null) : before.sku;
      const variantsAfter = variants ?? before.variants;
      if (barcodesMove) {
        assertVariantsWellFormed(body.name ?? before.name, variantsAfter, skuAfter);
      }
      assertOneStockSource(body);
      return withTx(app.db, opCtx(req), 'menu_item.update', async (tx) => {
        if (barcodesMove) {
          await assertBarcodesFree(tx, auth.operatorId, {
            id: before.id,
            sku: skuAfter,
            variants: variantsAfter,
          });
        }
        const [after] = await tx
          .update(product)
          .set({
            // Always set, so a body carrying only modifierGroupIds is still a
            // statement with a column in it: Drizzle refuses an empty SET with a
            // 500, and the row WAS touched — its links changed.
            updatedAt: new Date(),
            ...(body.kind !== undefined ? { kind: body.kind } : {}),
            ...(body.code !== undefined ? { code: body.code } : {}),
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
            ...(body.priceSatang !== undefined ? { priceSatang: body.priceSatang } : {}),
            ...(body.priceWeekendSatang !== undefined
              ? { priceWeekendSatang: body.priceWeekendSatang }
              : {}),
            ...(body.costSatang !== undefined ? { costSatang: body.costSatang } : {}),
            ...(body.prepStationOverride !== undefined
              ? { prepStationOverride: body.prepStationOverride }
              : {}),
            ...(body.taxCategoryOverride !== undefined
              ? { taxCategoryOverride: body.taxCategoryOverride }
              : {}),
            ...(body.translations !== undefined ? { translations: body.translations } : {}),
            ...(body.sku !== undefined ? { sku: body.sku } : {}),
            ...(variants !== null ? { variants } : {}),
            ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
            // SCRUM-828 — the Console's "BEO only" switch.
            ...(body.beoOnly !== undefined ? { beoOnly: body.beoOnly } : {}),
            // SCRUM-1203 — the Console's "Sold from Campaigns" switch.
            ...(body.campaignOnly !== undefined ? { campaignOnly: body.campaignOnly } : {}),
          })
          .where(eq(product.id, before.id))
          .returning();
        if (body.modifierGroupIds) {
          await setItemModifierGroups(tx, auth.operatorId, before.id, body.modifierGroupIds);
        }
        // S2-14b — the stock links at this branch, when the body carries them;
        // checked against the sizes the row holds now.
        const stockScope = { operatorId: auth.operatorId, branchId: req.params.branchId, accountId: auth.accountId, requestId: req.id };
        if (body.stockLinks && after) {
          await setProductStockLinks(tx, stockScope, after, body.stockLinks);
          // SCRUM-799 — a shelf this item stopped stocking may be another's source.
          await releaseStaleStockShares(tx, stockScope);
        }
        // SCRUM-799 — "takes stock from", read as the row is now (sizes and
        // links included), after its own links, which win.
        if (body.stockShareItemId !== undefined && after) {
          const [now] = await tx.select().from(product).where(eq(product.id, after.id)).limit(1);
          await setProductStockShare(tx, stockScope, now!, body.stockShareItemId);
        }
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'menu_item.update',
          entityType: 'product',
          entityId: before.id,
          before,
          after,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.delete(
    '/branches/:branchId/menu/products/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Withdraw a menu item — it stays readable by the orders that sold it',
        params: BranchParams.extend({ id: z.string().uuid() }),
        response: { 200: MenuOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const before = await loadMenuItem(app.db, auth.operatorId, req.params.id, req.params.branchId);
      // SCRUM-606 — an item with no branch is on every park's menu.
      if (before.branchId === null) {
        await req.requirePermission('catalog:menu:manage', { operatorOnly: true });
      }
      return withTx(app.db, opCtx(req), 'menu_item.archive', async (tx) => {
        await tx
          .update(product)
          .set({ archivedAt: new Date(), active: false })
          .where(eq(product.id, before.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'menu_item.archive',
          entityType: 'product',
          entityId: before.id,
          before,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  // --- The shared modifier library (operator-wide) --------------------------
  app.post(
    '/menu/modifier-groups',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Create a modifier group and its options',
        body: ModifierGroupBodySchema,
        response: { 200: MenuCreatedResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const body = req.body;
      if (body.productId) await loadMenuItem(app.db, auth.operatorId, body.productId);
      const id = newId();
      return withTx(app.db, opCtx(req), 'modifier_group.create', async (tx) => {
        await tx.insert(modifierGroup).values({
          id,
          operatorId: auth.operatorId,
          productId: body.productId ?? null,
          name: body.name,
          required: body.required,
          selectionType: body.selectionType,
          minSelect: body.minSelect ?? null,
          maxSelect: body.maxSelect ?? null,
          sortOrder: body.sortOrder,
          translations: body.translations ?? null,
        });
        await replaceOptions(tx, auth.operatorId, id, body.options ?? []);
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'modifier_group.create',
          entityType: 'modifier_group',
          entityId: id,
          after: body,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  app.patch(
    '/menu/modifier-groups/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Update a modifier group; `options` replaces the whole answer list',
        params: IdParams,
        body: ModifierGroupBodySchema,
        response: { 200: MenuOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const before = await loadModifierGroup(app.db, auth.operatorId, req.params.id);
      const body = req.body;
      return withTx(app.db, opCtx(req), 'modifier_group.update', async (tx) => {
        const [after] = await tx
          .update(modifierGroup)
          .set({
            name: body.name,
            required: body.required,
            selectionType: body.selectionType,
            minSelect: body.minSelect ?? null,
            maxSelect: body.maxSelect ?? null,
            sortOrder: body.sortOrder,
            translations: body.translations ?? null,
          })
          .where(eq(modifierGroup.id, before.id))
          .returning();
        if (body.options) await replaceOptions(tx, auth.operatorId, before.id, body.options);
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'modifier_group.update',
          entityType: 'modifier_group',
          entityId: before.id,
          before,
          after,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.delete(
    '/menu/modifier-groups/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: { description: 'Withdraw a modifier group', params: IdParams, response: { 200: MenuOkResponseSchema } },
    },
    async (req) => {
      const auth = req.requireAuth();
      const before = await loadModifierGroup(app.db, auth.operatorId, req.params.id);
      return withTx(app.db, opCtx(req), 'modifier_group.archive', async (tx) => {
        const now = new Date();
        await tx
          .update(modifierGroup)
          .set({ archivedAt: now })
          .where(eq(modifierGroup.id, before.id));
        await tx
          .update(modifierOption)
          .set({ archivedAt: now })
          .where(and(eq(modifierOption.modifierGroupId, before.id), eq(modifierOption.operatorId, auth.operatorId)));
        // The links are configuration rather than a business record, so they go
        // rather than linger pointing at a group no screen will offer. Keyed on
        // the GROUP: `setItemModifierGroups` deletes `where product_id = …`, so
        // handing it a group id matched nothing and every link stayed.
        await clearModifierGroupLinks(tx, auth.operatorId, before.id);
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'modifier_group.archive',
          entityType: 'modifier_group',
          entityId: before.id,
          before,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  // --- Discount codes (operator-wide) ---------------------------------------
  app.get(
    '/menu/discounts',
    {
      config: { permission: 'catalog:menu:read' },
      schema: {
        description:
          'Discount code definitions, each with `usedCount`: the finalised sales that carried the code since the ' +
          'definition was created — the count its usage limit is held to.',
        querystring: z.object({ includeArchived: queryFlag().default(false) }),
        response: { 200: DiscountListResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const d = discountDefinition;
      const rows = await app.db
        .select({
          ...getTableColumns(d),
          // S2-15b round 6 closing sweep: the prototype's catalog counter
          // (`Discount.usedCount`), which the Wallet & Promo report shows beside
          // the limit. Counted from the sales as the limit is
          // (`promo-codes.ts` finalisedUses), never kept as a counter.
          // Named in full: drizzle writes a column of a one-table select
          // unqualified, which the subquery's own tables would capture.
          usedCount: sql<number>`(
            select count(distinct sd.sale_id)::int
              from pos.sale_discount sd
              join pos.sale s on s.id = sd.sale_id
             where sd.operator_id = "discount_definition"."operator_id"
               and sd.kind = 'promo'
               and sd.code = "discount_definition"."code"
               and sd.created_at >= "discount_definition"."created_at"
               and s.status = 'finalised')`.mapWith(Number),
        })
        .from(d)
        .where(
          req.query.includeArchived
            ? eq(d.operatorId, auth.operatorId)
            : and(eq(d.operatorId, auth.operatorId), isNull(d.archivedAt)),
        );
      return { discounts: rows };
    },
  );

  app.post(
    '/menu/discounts',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: { description: 'Create a discount code', body: DiscountDefinitionBodySchema, response: { 200: MenuCreatedResponseSchema } },
    },
    async (req) => {
      const auth = req.requireAuth();
      const body = req.body;
      if (body.branchId) await loadMenuBranch(app, body.branchId, auth.operatorId);
      if (body.freeProductId) await loadMenuItem(app.db, auth.operatorId, body.freeProductId);
      const id = newId();
      return withTx(app.db, opCtx(req), 'discount_definition.create', async (tx) => {
        await tx.insert(discountDefinition).values({
          id,
          operatorId: auth.operatorId,
          branchId: body.branchId ?? null,
          code: body.code,
          label: body.label,
          kind: body.kind,
          valueBp: body.valueBp ?? null,
          valueSatang: body.valueSatang ?? null,
          freeProductId: body.freeProductId ?? null,
          target: body.target ?? null,
          validFrom: body.validFrom ?? null,
          validUntil: body.validUntil ?? null,
          usageLimit: body.usageLimit ?? null,
          perCustomerLimit: body.perCustomerLimit ?? null,
          stackable: body.stackable,
          active: body.active,
        });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'discount_definition.create',
          entityType: 'discount_definition',
          entityId: id,
          after: body,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  app.patch(
    '/menu/discounts/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Update a discount code',
        params: IdParams,
        body: DiscountDefinitionBodySchema,
        response: { 200: MenuOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const before = await loadDiscountDefinition(app.db, auth.operatorId, req.params.id);
      const body = req.body;
      if (body.branchId) await loadMenuBranch(app, body.branchId, auth.operatorId);
      if (body.freeProductId) await loadMenuItem(app.db, auth.operatorId, body.freeProductId);
      return withTx(app.db, opCtx(req), 'discount_definition.update', async (tx) => {
        const [after] = await tx
          .update(discountDefinition)
          .set({
            branchId: body.branchId ?? null,
            code: body.code,
            label: body.label,
            kind: body.kind,
            valueBp: body.valueBp ?? null,
            valueSatang: body.valueSatang ?? null,
            freeProductId: body.freeProductId ?? null,
            target: body.target ?? null,
            validFrom: body.validFrom ?? null,
            validUntil: body.validUntil ?? null,
            usageLimit: body.usageLimit ?? null,
            perCustomerLimit: body.perCustomerLimit ?? null,
            stackable: body.stackable,
            active: body.active,
          })
          .where(eq(discountDefinition.id, before.id))
          .returning();
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'discount_definition.update',
          entityType: 'discount_definition',
          entityId: before.id,
          before,
          after,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.delete(
    '/menu/discounts/:id',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: { description: 'Withdraw a discount code', params: IdParams, response: { 200: MenuOkResponseSchema } },
    },
    async (req) => {
      const auth = req.requireAuth();
      const before = await loadDiscountDefinition(app.db, auth.operatorId, req.params.id);
      return withTx(app.db, opCtx(req), 'discount_definition.archive', async (tx) => {
        await tx
          .update(discountDefinition)
          .set({ archivedAt: new Date(), active: false })
          .where(eq(discountDefinition.id, before.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'discount_definition.archive',
          entityType: 'discount_definition',
          entityId: before.id,
          before,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  // --- Export ---------------------------------------------------------------
  /**
   * Guarded by `manage` rather than `read`: the workbook carries the `cost`
   * column, which is the park's margin on every line, and it exists to be
   * edited. Reading the menu to sell from it is `GET …/menu` above, which
   * reception holds.
   */
  app.get(
    '/branches/:branchId/menu/export.xlsx',
    {
      config: { permission: 'catalog:menu:manage', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'The menu as an .xlsx workbook — and, on an empty menu, the blank template',
        params: BranchParams,
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const br = await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const snapshot = await readMenu(app.db, {
        operatorId: auth.operatorId,
        branchId: req.params.branchId,
      });
      const file = await buildMenuWorkbook(snapshot);
      const slug = br.code || 'menu';
      // The branch's own calendar day, not UTC. A download at 8am in Phuket is
      // still the previous date in UTC, so two mornings' exports would land in
      // the same folder under one filename and the second would overwrite the
      // first — and the file would be dated the day before the menu it holds.
      const day = branchToday(br.timezone);
      return reply
        .header('content-disposition', `attachment; filename="oto-menu-${slug}-${day}.xlsx"`)
        .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .send(file);
    },
  );

  // --- Import, in two steps -------------------------------------------------
  /**
   * Step one. Parses, validates and diffs, and **writes nothing** — which is
   * why this route is named in the no-write list of
   * `test/route-write-conformance.test.ts` beside the cart quote and the print
   * preview. Nothing is applied without the second call.
   */
  app.post(
    '/branches/:branchId/menu/import/preview',
    {
      bodyLimit: IMPORT_MAX_BYTES,
      config: { permission: 'catalog:menu:import', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'What this workbook would do to the menu. Writes nothing.',
        params: BranchParams,
        body: ImportBody,
        response: { 200: MenuImportPreviewResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const file = decodeWorkbook(req.body.contentBase64);
      const parsed = await parseMenuWorkbook(file);
      const snapshot = await readMenu(app.db, {
        operatorId: auth.operatorId,
        branchId: req.params.branchId,
        includeArchived: true,
      });
      const plan = planMenuImport(
        parsed,
        snapshot,
        { operatorId: auth.operatorId, branchId: req.params.branchId },
        req.body.filename,
      );
      return plan.preview;
    },
  );

  /**
   * Step two. The same file, plus the token the preview answered with.
   *
   * A bad row refuses the whole file: a menu is one document, and a
   * half-applied import leaves nobody able to say which four prices landed and
   * which three did not.
   */
  app.post(
    '/branches/:branchId/menu/import/commit',
    {
      bodyLimit: IMPORT_MAX_BYTES,
      config: { permission: 'catalog:menu:import', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Apply a previewed workbook, in one transaction',
        params: BranchParams,
        body: ImportBody.extend({ previewToken: z.string().min(1).max(128) }),
        response: { 200: MenuImportResultResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadMenuBranch(app, req.params.branchId, auth.operatorId);
      const file = decodeWorkbook(req.body.contentBase64);
      const parsed = await parseMenuWorkbook(file);
      const scope = { operatorId: auth.operatorId, branchId: req.params.branchId };
      const snapshot = await readMenu(app.db, { ...scope, includeArchived: true });
      const plan = planMenuImport(parsed, snapshot, scope, req.body.filename);

      if (plan.preview.errors.length > 0) {
        throw errors.badRequest(
          `This workbook has ${plan.preview.errors.length} problem${
            plan.preview.errors.length === 1 ? '' : 's'
          }, so none of it was applied. Fix the rows listed and import it again.`,
          { errors: plan.preview.errors },
        );
      }
      assertPreviewStillTrue(req.body.previewToken, plan.preview.previewToken);

      // Categories are shared by every park. The importer also applies an
      // edited shared item to the path's branch; retain that as-built effect,
      // but require operator-wide import authority for either shared mutation.
      // An omitted or unchanged category/shared item adds no write authority.
      const changesOperatorCatalogue = plan.categories.some(row => row.effect !== 'unchanged') ||
        plan.items.some(row => row.effect !== 'unchanged' && row.before?.branchId === null);
      if (changesOperatorCatalogue) {
        await req.requirePermission('catalog:menu:import', { operatorOnly: true });
      }

      return withTx(app.db, opCtx(req), 'menu.import', async (tx) => {
        // Re-read inside the transaction and check the menu again: between the
        // read above and this line somebody else's write can land, and the
        // counts being confirmed would then describe a menu that no longer
        // exists. `MENU_CHANGED` is the honest answer to that, not a merge.
        const fresh = await readMenu(app.db, { ...scope, includeArchived: true });
        if (menuDigest(fresh) !== menuDigest(snapshot)) {
          assertPreviewStillTrue(
            req.body.previewToken,
            planMenuImport(parsed, fresh, scope, req.body.filename).preview.previewToken,
          );
        }
        const result = await applyMenuImport(
          tx,
          {
            operatorId: auth.operatorId,
            branchId: req.params.branchId,
            actorAccountId: auth.accountId,
            requestId: req.id,
            filename: req.body.filename,
          },
          plan,
          snapshot,
        );
        return result;
      });
    },
  );
}

/** A group's answers are edited as a set, the way the prototype's form does. */
async function replaceOptions(
  tx: Parameters<Parameters<App['db']['transaction']>[0]>[0],
  operatorId: string,
  groupId: string,
  options: Array<{
    name: string;
    priceSatang: number;
    priceWeekendSatang?: number | null;
    costSatang?: number | null;
    sortOrder: number;
    translations?: unknown;
  }>,
): Promise<void> {
  await tx
    .update(modifierOption)
    .set({ archivedAt: new Date() })
    .where(
      and(eq(modifierOption.modifierGroupId, groupId), eq(modifierOption.operatorId, operatorId), isNull(modifierOption.archivedAt)),
    );
  if (options.length === 0) return;
  await tx.insert(modifierOption).values(
    options.map((o, index) => ({
      id: newId(),
      operatorId,
      modifierGroupId: groupId,
      name: o.name,
      priceSatang: o.priceSatang,
      priceWeekendSatang: o.priceWeekendSatang ?? null,
      costSatang: o.costSatang ?? null,
      sortOrder: o.sortOrder || index,
      translations: (o.translations ?? null) as never,
    })),
  );
}
