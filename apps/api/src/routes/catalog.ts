import { z } from 'zod';
import { supervisionConfigOf } from '../services/checkin';
import { and, asc, count, eq, isNull, or } from 'drizzle-orm';
import {
  branch,
  branchHoliday,
  branchTaxConfig,
  member,
  product,
  productCategory,
  sale,
  taxOverride,
  ticketPackage,
  tier,
} from '@oto/db';
import {
  PAYMENT_METHOD_KINDS,
  PublicSupervisionConfigSchema,
  TaxConfigSchema,
  TicketCampaignSchema,
  TicketPackageBodySchema,
  getRateModeForDate,
  businessDate,
  isIsoDate,
  newId,
  parseDayStart,
  type TaxConfigShape,
} from '@oto/shared';
import type { App } from '../app';
import { errors } from '../lib/errors';
import { audit } from '../services/audit';
import { ClientIdSchema, REPLAY_HEADER, claimClientId } from '../services/client-id';
import { categoryTaxCategory } from '../services/menu';
import {
  archivePaymentMethod,
  createPaymentMethod,
  listPaymentMethods,
  movePaymentMethod,
  updatePaymentMethod,
} from '../services/payment-methods';
import { resolveTax } from '../services/tax';
import { readCampaign, ticketOnSale } from '../services/campaigns';
import { opCtx, withTx } from '../services/tx';

/**
 * THE ONE DOOR INTO A BRANCH'S CATALOGUE (SCRUM-248).
 *
 * Every `/branches/:branchId/…` route IN THIS FILE calls this before it
 * touches a row, and it is the only thing in the request that establishes the
 * branch in the URL belongs to the caller's operator.
 *
 * The route guard does not establish it. When the caller's grant is
 * operator-scoped, `grantCovers` matches on the operator alone and says yes to
 * whatever branch id the target happens to name — it is a pure function over
 * ids and has no way to know which operator a branch belongs to. Three write
 * routes skipped this call and filtered by `id AND branchId` instead, which is
 * self-consistent and proves nothing: one operator's administrator renamed and
 * archived another operator's ticket package and deleted its holiday, 200 on
 * each, filing audit rows under their own operator carrying the other's branch
 * id.
 */
async function loadBranch(app: App, branchId: string, operatorId: string) {
  const [br] = await app.db
    .select()
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId)))
    .limit(1);
  if (!br) throw errors.notFound('Branch not found');
  return br;
}

const BranchParams = z.object({ branchId: z.string().uuid() });
const TaxOverrideBodySchema = z.object({
  /** Optional, client-minted (OD-12). Absent, the platform mints one as before. */
  id: ClientIdSchema.optional(),
  categoryId: z.string().uuid().nullable().optional(),
  productId: z.string().uuid().nullable().optional(),
  vatRateBp: z.number().int().min(0).max(10000).nullable().optional(),
  serviceChargeBp: z.number().int().min(0).max(10000).nullable().optional(),
}).refine((b) => b.categoryId || b.productId, { message: 'categoryId or productId required' });
const HolidayListSchema = z.object({ holidays: z.array(z.object({
  id: z.string().uuid(), name: z.string(), startsOn: z.string(), endsOn: z.string(),
  pricedSales: z.number().int().nonnegative(),
})) });

/**
 * A tier code is what a ticket package's price map is keyed by and what
 * `member.tier_code` holds, so it is minted from the name by the admin screen
 * and never changed afterwards — renaming a tier changes its name only.
 */
const TierCodeParams = z.object({ code: z.string().min(1).max(64) });

const TierBody = z.object({
  name: z.string().min(1).max(80),
  isDefault: z.boolean().default(false),
  requiresVerification: z.boolean().default(false),
  sortOrder: z.number().int().min(0).default(0),
});

// Read contracts preserve the stored JSON, including fields introduced by an
// older or newer writer. Input refinements/defaults must not rewrite a read.
const CatalogueTimestampSchema = z.preprocess(
  (value) => value instanceof Date ? value.toISOString() : value,
  z.string().datetime(),
);
const CataloguePriceSchema = z.object({ weekday: z.number().int(), weekend: z.number().int() }).passthrough();
const CatalogueTranslationsSchema = z.record(z.string(), z.object({
  name: z.string(), description: z.string().optional(),
}).passthrough());
const TierListResponseSchema = z.object({ tiers: z.array(z.object({
  id: z.string(), name: z.string(), isDefault: z.boolean(),
  requiresVerification: z.boolean(), sortOrder: z.number().int(),
})) });
const TicketPackageListResponseSchema = z.object({ supervision: PublicSupervisionConfigSchema.optional(), packages: z.array(z.object({
  id: z.string().uuid(), operatorId: z.string().uuid(), branchId: z.string().uuid(),
  name: z.string(), description: z.string().nullable(), durationLabel: z.string(), hours: z.number().int(),
  prices: z.record(z.string(), CataloguePriceSchema),
  tierPricing: z.record(z.string(), z.object({ mode: z.string(), value: z.number() }).passthrough()).nullable(),
  adultRules: z.record(z.string(), z.object({
    kind: z.string(), price: CataloguePriceSchema.optional(), freeAdults: z.number().int().optional(),
    overflow: z.string().optional(),
  }).passthrough()).nullable(),
  freebies: z.array(z.unknown()).nullable(),
  creditRule: z.object({ appliesTo: z.string(), basis: z.string(), value: z.number().optional() }).passthrough().nullable(),
  gateAccess: z.boolean(), translations: CatalogueTranslationsSchema.nullable(), active: z.boolean(),
  /** SCRUM-1203 — null for a regular ticket; the campaign this package is one option of. */
  campaign: TicketCampaignSchema.nullable(),
  createdAt: CatalogueTimestampSchema, updatedAt: CatalogueTimestampSchema, archivedAt: CatalogueTimestampSchema.nullable(),
}).passthrough()) }).passthrough();
const CatalogueOkResponseSchema = z.object({ ok: z.literal(true) });
/**
 * SCRUM-1203 — a campaign as Admin writes it: the shared shape, with its dates
 * as calendar days in order and a Golden Ticket option only on a standard sale.
 */
const CampaignWriteSchema = TicketCampaignSchema.superRefine((c, ctx) => {
  for (const key of ['validFrom', 'validUntil'] as const) {
    const value = c[key];
    if (value !== null && !isIsoDate(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'A campaign date is a day, YYYY-MM-DD' });
    }
  }
  if (c.validFrom && c.validUntil && c.validFrom > c.validUntil) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['validUntil'], message: 'A campaign cannot end before it starts' });
  }
  if (c.mode === 'group' && c.goldenOption !== null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['goldenOption'], message: 'A group ticket has no Golden Ticket option' });
  }
});
const TicketPackageWriteSchema = TicketPackageBodySchema.extend({ campaign: CampaignWriteSchema.nullable().optional() });
const PaymentMethodListResponseSchema = z.object({ methods: z.array(z.object({
  id: z.string(), label: z.string(), kind: z.enum(PAYMENT_METHOD_KINDS),
  enabled: z.boolean(), sortOrder: z.number().int(), attempts: z.number().int().nonnegative(),
})) });
const PaymentMethodCreatedResponseSchema = z.object({ id: z.string().uuid() });
const PaymentMethodMoveResponseSchema = z.object({ ok: z.literal(true), moved: z.boolean() });
// Reads retain fields from older/newer JSON writers without applying write defaults.
const TaxReadModeSchema = z.enum(['inclusive', 'exclusive', 'none']);
const TaxConfigResponseSchema = z.object({ config: z.object({
  rates: z.array(z.object({
    id: z.string(), name: z.string(), percent: z.number(), defaultMode: TaxReadModeSchema.optional(),
  }).passthrough()),
  categoryRules: z.array(z.object({
    category: z.enum(['tickets', 'fnb', 'bar', 'drop_off', 'parties', 'addons', 'merch', 'stored_value']),
    taxRateId: z.string().optional(), taxMode: TaxReadModeSchema,
    serviceChargePercent: z.number().optional(), taxOnServiceCharge: z.boolean().optional(),
    secondaryTaxRateId: z.string().optional(), secondaryTaxMode: TaxReadModeSchema.optional(),
  }).passthrough()),
  discountPlacement: z.enum(['before_tax', 'after_tax']),
}).passthrough().nullable() });

export async function catalogRoutes(app: App): Promise<void> {
  // Tiers (read path — SCRUM-35 packages reference them; writes below, SCRUM-228).
  app.get('/tiers', { config: { permission: 'catalog:package:read' }, schema: { description: 'Operator tier definitions', response: { 200: TierListResponseSchema } } }, async (req) => {
    const auth = req.requireAuth();
    const rows = await app.db
      .select()
      .from(tier)
      .where(and(eq(tier.operatorId, auth.operatorId), isNull(tier.archivedAt)))
      .orderBy(asc(tier.sortOrder));
    return {
      tiers: rows.map((t) => ({
        id: t.code,
        name: t.name,
        isDefault: t.isDefault,
        requiresVerification: t.requiresVerification,
        sortOrder: t.sortOrder,
      })),
    };
  });

  // --- SCRUM-228: tier writes ----------------------------------------------
  // The tier list sets what a visitor can be priced at, so it is operator data
  // like any other and an admin screen that edits it has to reach the database.
  // These carry the package permissions rather than ones of their own: adding a
  // permission string would leave every seeded role without it until the roles
  // are re-seeded, and whoever may price a ticket is who may name the tiers it
  // is priced for.
  app.post(
    '/tiers',
    {
      config: { permission: 'catalog:package:create', target: { operator: true } },
      schema: {
        description: 'Create a customer tier',
        body: TierBody.extend({ code: z.string().min(1).max(64).regex(/^[a-z0-9_]+$/) }),
        response: { 200: z.object({ id: z.string() }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      // Only a live tier holds its code (SCRUM-273, `tier_code_unique` is
      // partial): archiving refuses while any live member is priced at the
      // tier, so a reused code re-points no live member.
      const [clash] = await app.db
        .select()
        .from(tier)
        .where(
          and(
            eq(tier.operatorId, auth.operatorId),
            eq(tier.code, req.body.code),
            isNull(tier.archivedAt),
          ),
        )
        .limit(1);
      if (clash) {
        throw errors.conflict('TIER_CODE_EXISTS', `A tier with the code "${req.body.code}" already exists`, {
          code: req.body.code,
        });
      }
      const id = newId();
      const { code, name, isDefault, requiresVerification, sortOrder } = req.body;
      return withTx(app.db, opCtx(req), 'tier.create', async (tx) => {
        // Exactly one baseline per operator, and the baseline never asks for a
        // document — that is what being the baseline means.
        if (isDefault) {
          await tx.update(tier).set({ isDefault: false }).where(eq(tier.operatorId, auth.operatorId));
        }
        await tx.insert(tier).values({
          id,
          operatorId: auth.operatorId,
          code,
          name,
          isDefault,
          requiresVerification: isDefault ? false : requiresVerification,
          sortOrder,
        });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'tier.create',
          entityType: 'tier',
          entityId: id,
          after: { code, name, isDefault, requiresVerification, sortOrder },
          requestId: req.id,
        });
        return { id: code };
      });
    },
  );

  app.patch(
    '/tiers/:code',
    {
      config: { permission: 'catalog:package:update', target: { operator: true } },
      schema: {
        description: 'Rename or re-rank a customer tier',
        params: TierCodeParams,
        body: TierBody.partial(),
        response: { 200: CatalogueOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const [before] = await app.db
        .select()
        .from(tier)
        .where(
          and(
            eq(tier.operatorId, auth.operatorId),
            eq(tier.code, req.params.code),
            isNull(tier.archivedAt),
          ),
        )
        .limit(1);
      if (!before) throw errors.notFound('Tier not found');

      const b = req.body;
      const becomingDefault = b.isDefault === true;
      if (before.isDefault && b.isDefault === false) {
        throw errors.badRequest(
          'Make another tier the baseline instead — an operator always has exactly one',
        );
      }
      const patch: Partial<typeof tier.$inferInsert> = {};
      if (b.name !== undefined) patch.name = b.name;
      if (b.sortOrder !== undefined) patch.sortOrder = b.sortOrder;
      if (b.requiresVerification !== undefined) patch.requiresVerification = b.requiresVerification;
      if (becomingDefault) {
        patch.isDefault = true;
        patch.requiresVerification = false;
      }
      if (Object.keys(patch).length === 0) return { ok: true as const };

      return withTx(app.db, opCtx(req), 'tier.update', async (tx) => {
        if (becomingDefault) {
          await tx.update(tier).set({ isDefault: false }).where(eq(tier.operatorId, auth.operatorId));
        }
        await tx.update(tier).set(patch).where(eq(tier.id, before.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'tier.update',
          entityType: 'tier',
          entityId: before.id,
          before: {
            name: before.name,
            isDefault: before.isDefault,
            requiresVerification: before.requiresVerification,
            sortOrder: before.sortOrder,
          },
          after: patch,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.delete(
    '/tiers/:code',
    {
      config: { permission: 'catalog:package:update', target: { operator: true } },
      schema: {
        description: 'Archive a customer tier (refused while it prices anyone)',
        params: TierCodeParams,
        response: { 200: CatalogueOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const [before] = await app.db
        .select()
        .from(tier)
        .where(
          and(
            eq(tier.operatorId, auth.operatorId),
            eq(tier.code, req.params.code),
            isNull(tier.archivedAt),
          ),
        )
        .limit(1);
      if (!before) throw errors.notFound('Tier not found');
      if (before.isDefault) {
        throw errors.badRequest(
          'That is the baseline tier — make another tier the baseline before archiving it',
        );
      }
      // A member whose tier_code points at an archived tier would price against
      // a tier the catalog no longer offers, which is the ฿0 state this ticket
      // exists to close.
      const holders = await app.db
        .select({ id: member.id })
        .from(member)
        .where(
          and(
            eq(member.operatorId, auth.operatorId),
            eq(member.tierCode, req.params.code),
            isNull(member.archivedAt),
          ),
        )
        .limit(1);
      if (holders.length > 0) {
        throw errors.conflict(
          'TIER_IN_USE',
          'Members are priced at this tier — move them to another tier before archiving it',
          { code: req.params.code },
        );
      }
      return withTx(app.db, opCtx(req), 'tier.archive', async (tx) => {
        await tx.update(tier).set({ archivedAt: new Date() }).where(eq(tier.id, before.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: auth.branchId,
          action: 'tier.archive',
          entityType: 'tier',
          entityId: before.id,
          before: { code: before.code, name: before.name },
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  // --- SCRUM-206 (S2-10a): the tenders the park takes money in -------------
  //
  // Operator-wide, like the tiers above and for the same kind of reason: the
  // prototype's store says "paymentMethods (same physical tenders everywhere)"
  // (`apps/pos/src/store/catalogStore.ts:71`), so there is no branch in any of
  // these paths. The rules they enforce are in `services/payment-methods.ts`;
  // these five are the thin callers.
  //
  // They carry the MENU permissions rather than ones of their own. The panel
  // that edits them is "Discounts & Payments" — the discount codes beside them
  // already save through `catalog:menu:manage` — and a new permission string
  // would leave every seeded role without it until the roles are re-seeded,
  // which is the argument the tier routes above make in full. Reading is in
  // `READ_CATALOG`, so every counter role can list the tenders its till has to
  // draw.
  const MethodCodeParams = z.object({ code: z.string().min(1).max(40) });
  const MethodKind = z.enum(PAYMENT_METHOD_KINDS);

  app.get(
    '/payment-methods',
    {
      config: { permission: 'catalog:menu:read' },
      schema: { description: 'The operator’s configured tenders, in till order', response: { 200: PaymentMethodListResponseSchema } },
    },
    async (req) => {
      const auth = req.requireAuth();
      return { methods: await listPaymentMethods(app.db, auth.operatorId) };
    },
  );

  app.post(
    '/payment-methods',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Add a tender (refused for a kind the ledger has no word for)',
        body: z.object({
          /**
           * Minted from the label by the admin panel and never changed
           * afterwards — it is the token written onto every sale paid in this
           * tender, so renaming one changes its label and nothing else. The
           * pattern is `payment_method_code_check` in the schema.
           */
          code: z.string().min(1).max(40).regex(/^[a-z0-9_]+$/),
          label: z.string().min(1).max(80),
          kind: MethodKind,
          sortOrder: z.number().int().min(0).optional(),
        }),
        response: { 200: PaymentMethodCreatedResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      // Spelled out rather than spread: the operator on the audit row and the
      // operator the write is scoped to are the same one, and this is where a
      // reader — and `route-scope-target.test.ts` — can see that it is.
      const actor = {
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        requestId: req.id,
      };
      return withTx(app.db, opCtx(req), 'payment_method.create', (tx) =>
        createPaymentMethod(tx, actor, req.body),
      );
    },
  );

  app.patch(
    '/payment-methods/:code',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Rename a tender, change its kind, or tick it on and off',
        params: MethodCodeParams,
        body: z.object({
          label: z.string().min(1).max(80).optional(),
          kind: MethodKind.optional(),
          enabled: z.boolean().optional(),
          sortOrder: z.number().int().min(0).optional(),
        }),
        response: { 200: CatalogueOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const actor = {
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        requestId: req.id,
      };
      return withTx(app.db, opCtx(req), 'payment_method.update', (tx) =>
        updatePaymentMethod(tx, actor, req.params.code, req.body),
      );
    },
  );

  app.post(
    '/payment-methods/:code/move',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Move a tender one place up or down the till’s method grid',
        params: MethodCodeParams,
        body: z.object({ direction: z.enum(['up', 'down']) }),
        response: { 200: PaymentMethodMoveResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const actor = {
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        requestId: req.id,
      };
      return withTx(app.db, opCtx(req), 'payment_method.reorder', (tx) =>
        movePaymentMethod(tx, actor, req.params.code, req.body.direction),
      );
    },
  );

  app.delete(
    '/payment-methods/:code',
    {
      config: { permission: 'catalog:menu:manage', target: { operator: true } },
      schema: {
        description: 'Archive a tender, including one already used; recorded payment history keeps its code',
        params: MethodCodeParams,
        response: { 200: CatalogueOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const actor = {
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        requestId: req.id,
      };
      return withTx(app.db, opCtx(req), 'payment_method.archive', (tx) =>
        archivePaymentMethod(tx, actor, req.params.code),
      );
    },
  );

  // --- SCRUM-35: ticket packages -------------------------------------------
  app.get(
    '/branches/:branchId/ticket-packages',
    {
      config: { permission: 'catalog:package:read', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Ticket packages for a branch',
        params: BranchParams,
        querystring: z.object({ includeArchived: z.coerce.boolean().default(false), includeSupervision: z.literal('1').optional() }),
        response: { 200: TicketPackageListResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const br = await loadBranch(app, req.params.branchId, auth.operatorId);
      const where = and(
        eq(ticketPackage.operatorId, auth.operatorId),
        eq(ticketPackage.branchId, req.params.branchId),
        req.query.includeArchived ? undefined : isNull(ticketPackage.archivedAt),
      );
      const rows = (await app.db.select().from(ticketPackage).where(where).orderBy(asc(ticketPackage.createdAt)))
        .map((row) => ({ ...row, campaign: readCampaign(row.campaign) }));
      /**
       * SCRUM-1203 — the till's read (the one that asks for the supervision
       * settings) offers only what is on sale today: switched on, and a
       * campaign ticket inside its dates on the branch's trading day. Admin's
       * read is unchanged and still lists a switched-off ticket to switch back on.
       */
      const tillRead = req.query.includeSupervision === '1';
      const today = businessDate(new Date(), br.timezone, parseDayStart(br.businessDayStart));
      const packages = tillRead ? rows.filter((row) => ticketOnSale(row, today)) : rows;
      const supervision = req.query.includeSupervision ? await supervisionConfigOf(app.db, req.params.branchId) : undefined;
      return TicketPackageListResponseSchema.parse({ packages, supervision });
    },
  );

  app.post(
    '/branches/:branchId/ticket-packages',
    {
      config: { permission: 'catalog:package:create', target: { branchId: 'params.branchId' } },
      schema: {
        description:
          'Create a ticket package. An optional body id names it (SCRUM-270): the same id again ' +
          'answers with that package under x-oto-replay; an id naming another record — another ' +
          "branch's package included — is refused 409 ID_IN_USE.",
        params: BranchParams,
        body: TicketPackageWriteSchema.extend({
          /** Optional, client-minted (OD-12). Absent, the platform mints one as before. */
          id: ClientIdSchema.optional(),
        }),
        response: { 200: z.object({ id: z.string().uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const { id: sentId, ...fields } = req.body;
      // A package belongs to its branch, which `loadBranch` placed inside the
      // caller's operator — so "this record" is a package of THIS branch.
      const claim = await claimClientId(
        sentId,
        async (id) =>
          (await app.db.select().from(ticketPackage).where(eq(ticketPackage.id, id)).limit(1))[0],
        (row) => row.operatorId === auth.operatorId && row.branchId === req.params.branchId,
      );
      if (claim.replay) {
        reply.header(REPLAY_HEADER, 'true');
        return { id: claim.id };
      }
      const id = claim.id;
      // Catalogue writes carry their audit row in the same transaction: a
      // price the tills start charging that nobody can account for is worse
      // than a price change that never landed.
      return withTx(app.db, opCtx(req), 'ticket_package.create', async (tx) => {
        await tx.insert(ticketPackage).values({
          id,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          ...fields,
          gateAccess: fields.gateAccess ?? false,
          active: fields.active ?? true,
        });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'ticket_package.create',
          entityType: 'ticket_package',
          entityId: id,
          after: fields,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  app.patch(
    '/branches/:branchId/ticket-packages/:id',
    {
      config: { permission: 'catalog:package:update', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Update a ticket package',
        params: BranchParams.extend({ id: z.string().uuid() }),
        body: TicketPackageWriteSchema.partial(),
        response: { 200: CatalogueOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const [before] = await app.db
        .select()
        .from(ticketPackage)
        .where(and(eq(ticketPackage.id, req.params.id), eq(ticketPackage.operatorId, auth.operatorId), eq(ticketPackage.branchId, req.params.branchId)))
        .limit(1);
      if (!before) throw errors.notFound('Ticket package not found');
      return withTx(app.db, opCtx(req), 'ticket_package.update', async (tx) => {
        const [after] = await tx
          .update(ticketPackage)
          .set(req.body)
          .where(eq(ticketPackage.id, req.params.id))
          .returning();
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'ticket_package.update',
          entityType: 'ticket_package',
          entityId: req.params.id,
          before,
          after,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.delete(
    '/branches/:branchId/ticket-packages/:id',
    {
      config: { permission: 'catalog:package:update', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Archive a ticket package (soft delete)',
        params: BranchParams.extend({ id: z.string().uuid() }),
        response: { 200: CatalogueOkResponseSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const [before] = await app.db
        .select()
        .from(ticketPackage)
        .where(and(eq(ticketPackage.id, req.params.id), eq(ticketPackage.operatorId, auth.operatorId), eq(ticketPackage.branchId, req.params.branchId)))
        .limit(1);
      if (!before) throw errors.notFound('Ticket package not found');
      return withTx(app.db, opCtx(req), 'ticket_package.archive', async (tx) => {
        await tx
          .update(ticketPackage)
          .set({ archivedAt: new Date(), active: false })
          .where(eq(ticketPackage.id, req.params.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'ticket_package.archive',
          entityType: 'ticket_package',
          entityId: req.params.id,
          before,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  // --- SCRUM-36: holidays + the pricing-mode resolver ----------------------
  app.get(
    '/branches/:branchId/holidays',
    { config: { permission: 'catalog:holiday:read', target: { branchId: 'params.branchId' } }, schema: { description: 'Holiday (weekend-pricing) ranges', params: BranchParams, response: { 200: HolidayListSchema } } },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      /**
       * `pricedSales` is how many sales were priced by each range, and it is on
       * the LIST because that is where the panel has to know it: the two writes
       * below refuse a range that has traded — DELETE outright, PATCH for its
       * dates — and a screen that cannot see the count can only discover either
       * refusal by attempting it. Counted here rather than per row so the panel
       * asks once for the calendar it is already drawing.
       */
      const rows = await app.db
        .select({
          id: branchHoliday.id,
          name: branchHoliday.name,
          startsOn: branchHoliday.startsOn,
          endsOn: branchHoliday.endsOn,
          pricedSales: count(sale.id),
        })
        .from(branchHoliday)
        .leftJoin(sale, eq(sale.holidayId, branchHoliday.id))
        .where(eq(branchHoliday.branchId, req.params.branchId))
        .groupBy(branchHoliday.id)
        .orderBy(asc(branchHoliday.startsOn));
      return { holidays: rows };
    },
  );

  app.post(
    '/branches/:branchId/holidays',
    {
      config: { permission: 'catalog:holiday:manage', target: { branchId: 'params.branchId' } },
      schema: {
        description:
          'Add a holiday range (inclusive, forces weekend pricing). An optional body id names it ' +
          '(SCRUM-270): the same id again answers with that range under x-oto-replay; an id naming ' +
          'another record is refused 409 ID_IN_USE.',
        params: BranchParams,
        body: z
          .object({
            /** Optional, client-minted (OD-12). Absent, the platform mints one as before. */
            id: ClientIdSchema.optional(),
            name: z.string().min(1),
            startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          })
          .refine((b) => b.startsOn <= b.endsOn, { message: 'startsOn must be <= endsOn' }),
        response: { 200: z.object({ id: z.string().uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const { id: sentId, ...range } = req.body;
      const claim = await claimClientId(
        sentId,
        async (id) =>
          (await app.db.select().from(branchHoliday).where(eq(branchHoliday.id, id)).limit(1))[0],
        (row) => row.branchId === req.params.branchId,
      );
      if (claim.replay) {
        reply.header(REPLAY_HEADER, 'true');
        return { id: claim.id };
      }
      const id = claim.id;
      return withTx(app.db, opCtx(req), 'branch_holiday.create', async (tx) => {
        await tx.insert(branchHoliday).values({ id, branchId: req.params.branchId, ...range });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'branch_holiday.create',
          entityType: 'branch_holiday',
          entityId: id,
          after: range,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  /** How many sales a range priced. The one count both refusals below rest on. */
  const salesPricedBy = async (holidayId: string): Promise<number> => {
    const [priced] = await app.db
      .select({ sales: count() })
      .from(sale)
      .where(eq(sale.holidayId, holidayId));
    return priced?.sales ?? 0;
  };

  /** Both refusals in the same words, differing only in what is being refused. */
  const holidayHasSales = (
    h: { name: string; startsOn: string; endsOn: string },
    sales: number,
    because: string,
  ) =>
    errors.conflict(
      'HOLIDAY_HAS_SALES',
      `"${h.name}" set the prices on ${sales} sale${sales === 1 ? '' : 's'} that have already ` +
        `been taken, so ${because}`,
      { saleCount: sales, startsOn: h.startsOn, endsOn: h.endsOn },
    );

  /**
   * SCRUM-258 — removing a holiday range once the day has been traded.
   *
   * `pos.sale.holiday_id` is ON DELETE RESTRICT, deliberately: a sale records
   * the range that put it on weekend prices, and a receipt has to go on saying
   * so years later even if next year's calendar is different. Deleting the row
   * out from under it was refused by Postgres as a raw 23503, which reached
   * the admin panel as an unexplained 500.
   *
   * SO THE REFUSAL IS MADE HERE, IN WORDS, AND ONLY WHEN IT IS EARNED: a range
   * nothing was sold under is removed as before, and one that priced real
   * sales is refused with the count. The alternative — archiving instead —
   * would have to be understood by every reader of this table before it
   * meant anything: the branch's own list, the pricing-mode indicator, the
   * public booking quote and the catalogue bundle a box runs offline all read
   * the ranges without a withdrawal filter, so an "archived" holiday would go
   * on setting weekend prices at the counter while the manager believed it was
   * gone. That is a wider change than this defect, and it is a backlog item
   * rather than something to slip in behind a delete button.
   */
  app.delete(
    '/branches/:branchId/holidays/:id',
    { config: { permission: 'catalog:holiday:manage', target: { branchId: 'params.branchId' } }, schema: { description: 'Remove a holiday range; refused once sales were priced by it', params: BranchParams.extend({ id: z.string().uuid() }), response: { 200: z.object({ ok: z.literal(true) }) } } },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const [before] = await app.db
        .select()
        .from(branchHoliday)
        .where(and(eq(branchHoliday.id, req.params.id), eq(branchHoliday.branchId, req.params.branchId)))
        .limit(1);
      if (!before) throw errors.notFound('Holiday not found');
      const sales = await salesPricedBy(req.params.id);
      if (sales > 0) {
        throw holidayHasSales(
          before,
          sales,
          'it cannot be removed — those receipts have to keep saying which holiday priced them.',
        );
      }
      return withTx(app.db, opCtx(req), 'branch_holiday.delete', async (tx) => {
        await tx.delete(branchHoliday).where(eq(branchHoliday.id, req.params.id));
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'branch_holiday.delete',
          entityType: 'branch_holiday',
          entityId: req.params.id,
          before,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  /**
   * SCRUM-309 — correcting a holiday's NAME after the park has traded on it.
   *
   * Found on staging: the refusal above is right, and it was the only answer a
   * manager who had mistyped a holiday's name could get, because the panel's
   * edit was a delete followed by a create. One ticket sold under the range and
   * the typo was permanent — on the calendar, on the pricing-mode chip and in
   * every later conversation about that week.
   *
   * The name and the dates are not the same kind of fact, which is why one of
   * them can be corrected here and the other cannot:
   *
   *   - the NAME is COPIED onto the sale. `pos.sale.holiday_name` is written
   *     when the basket is priced, so a receipt goes on saying the words that
   *     were true that day whatever the calendar is called afterwards. Renaming
   *     the range rewrites nothing that has been printed;
   *   - the DATES are what the sale's own weekend pricing rests on. Moving them
   *     out from under a sale would leave it pointing at a range that does not
   *     cover its trading day — a receipt charged weekend prices for a holiday
   *     that, on the evidence, was not on.
   *
   * So the dates may move only while nothing has been priced by the range,
   * refused with the same count and in the same words as the removal.
   */
  app.patch(
    '/branches/:branchId/holidays/:id',
    {
      config: { permission: 'catalog:holiday:manage', target: { branchId: 'params.branchId' } },
      schema: {
        description:
          'Correct a holiday range: the name always, its dates only while no sale was priced by it',
        params: BranchParams.extend({ id: z.string().uuid() }),
        body: z
          .object({
            name: z.string().min(1).optional(),
            startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          })
          .refine((b) => b.name !== undefined || b.startsOn !== undefined || b.endsOn !== undefined, {
            message: 'give a name, a start date or an end date to change',
          }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const [before] = await app.db
        .select()
        .from(branchHoliday)
        .where(and(eq(branchHoliday.id, req.params.id), eq(branchHoliday.branchId, req.params.branchId)))
        .limit(1);
      if (!before) throw errors.notFound('Holiday not found');

      // Either end may be sent on its own, so the range is judged as it would
      // stand after the change, not as the body happens to describe it.
      const startsOn = req.body.startsOn ?? before.startsOn;
      const endsOn = req.body.endsOn ?? before.endsOn;
      if (startsOn > endsOn) throw errors.badRequest('startsOn must be <= endsOn');
      if (startsOn !== before.startsOn || endsOn !== before.endsOn) {
        const sales = await salesPricedBy(req.params.id);
        if (sales > 0) {
          throw holidayHasSales(
            before,
            sales,
            'its dates cannot be moved — those receipts have to keep saying which days it ' +
              'priced. Its name can still be corrected.',
          );
        }
      }

      return withTx(app.db, opCtx(req), 'branch_holiday.update', async (tx) => {
        const [after] = await tx
          .update(branchHoliday)
          .set({ name: req.body.name ?? before.name, startsOn, endsOn })
          .where(eq(branchHoliday.id, req.params.id))
          .returning();
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'branch_holiday.update',
          entityType: 'branch_holiday',
          entityId: req.params.id,
          before,
          after,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  /**
   * The pricing resolver (SCRUM-36): branch + date → applicable rate mode,
   * holiday ranges treated as weekend (prototype pricingMode.ts, tz-aware).
   * Drives the POS header's "Weekday pricing" indicator.
   *
   * The default date is the branch's TRADING day (SCRUM-308): a sale is
   * priced on `business_day_start` through `resolvePricingScope`, and this
   * reads the same helper and the same holiday filter (a withdrawn range
   * prices nothing), so the chip and the basket cannot drift apart. Since
   * SCRUM-1010 the day starts at midnight, so the trading day is the park's
   * calendar day and the chip turns at 00:00.
   */
  app.get(
    '/branches/:branchId/pricing-mode',
    {
      config: { permission: 'catalog:package:read', target: { branchId: 'params.branchId' } },
      schema: {
        description:
          'Rate mode for a date (default: the branch trading day — business_day_start in the branch timezone — which is the day a sale rung now would be priced on)',
        params: BranchParams,
        querystring: z.object({ date: z.string().optional() }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const br = await loadBranch(app, req.params.branchId, auth.operatorId);
      const date =
        req.query.date ??
        businessDate(new Date(), br.timezone, parseDayStart(br.businessDayStart));
      if (!isIsoDate(date)) throw errors.badRequest('date must be yyyy-mm-dd');
      const holidays = await app.db
        .select()
        .from(branchHoliday)
        .where(and(eq(branchHoliday.branchId, req.params.branchId), isNull(branchHoliday.archivedAt)));
      const result = getRateModeForDate(
        date,
        holidays.map((h) => ({ name: h.name, startsOn: h.startsOn, endsOn: h.endsOn })),
      );
      return { date, ...result };
    },
  );

  // --- SCRUM-37: tax config + overrides + resolver -------------------------
  app.get(
    '/branches/:branchId/tax-config',
    { config: { permission: 'catalog:tax:read', target: { branchId: 'params.branchId' } }, schema: { description: 'Branch tax configuration', params: BranchParams, response: { 200: TaxConfigResponseSchema } } },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const [row] = await app.db
        .select()
        .from(branchTaxConfig)
        .where(eq(branchTaxConfig.branchId, req.params.branchId))
        .limit(1);
      return { config: (row?.config as TaxConfigShape | undefined) ?? null };
    },
  );

  app.put(
    '/branches/:branchId/tax-config',
    { config: { permission: 'catalog:tax:manage', target: { branchId: 'params.branchId' } }, schema: { description: 'Replace the branch tax configuration', params: BranchParams, body: TaxConfigSchema, response: { 200: CatalogueOkResponseSchema } } },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const [existing] = await app.db
        .select()
        .from(branchTaxConfig)
        .where(eq(branchTaxConfig.branchId, req.params.branchId))
        .limit(1);
      return withTx(app.db, opCtx(req), 'branch_tax_config.update', async (tx) => {
        // An upsert rather than the read above deciding: PUT is idempotent by
        // definition, and two managers saving a branch's tax rules at once
        // should both succeed with the later one winning — not one of them
        // getting a unique violation off the branch_tax_config_unique index.
        await tx
          .insert(branchTaxConfig)
          .values({ id: existing?.id ?? newId(), branchId: req.params.branchId, config: req.body })
          .onConflictDoUpdate({
            target: branchTaxConfig.branchId,
            set: { config: req.body },
          });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'branch_tax_config.update',
          entityType: 'branch_tax_config',
          entityId: req.params.branchId,
          before: existing?.config ?? null,
          after: req.body,
          requestId: req.id,
        });
        return { ok: true as const };
      });
    },
  );

  app.get(
    '/branches/:branchId/tax-overrides',
    { config: { permission: 'catalog:tax:read', target: { branchId: 'params.branchId' } }, schema: { description: 'Category/product tax overrides', params: BranchParams } },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const rows = await app.db.select().from(taxOverride).where(eq(taxOverride.branchId, req.params.branchId));
      return { overrides: rows };
    },
  );

  app.post(
    '/branches/:branchId/tax-overrides',
    {
      config: { permission: 'catalog:tax:manage', target: { branchId: 'params.branchId' } },
      preValidation: async (req) => {
        // Malformed requests keep the native validation response, before any UUID lookup.
        const params = BranchParams.safeParse(req.params);
        if (!params.success || !TaxOverrideBodySchema.safeParse(req.body).success) return;
        // Recheck current authority before the global idempotency hook can replay an answer.
        await req.requirePermission('catalog:tax:manage', { branchId: params.data.branchId });
      },
      schema: {
        description:
          'Add a tax override (category- or product-scoped). An optional body id names it ' +
          '(SCRUM-270): the same id again answers with that override under x-oto-replay; an id ' +
          'naming another record is refused 409 ID_IN_USE.',
        params: BranchParams,
        body: TaxOverrideBodySchema,
        response: { 200: z.object({ id: z.string().uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      const { id: sentId, ...override } = req.body;
      const claim = await claimClientId(
        sentId,
        async (id) =>
          (await app.db.select().from(taxOverride).where(eq(taxOverride.id, id)).limit(1))[0],
        (row) => row.branchId === req.params.branchId,
      );
      if (claim.replay) {
        reply.header(REPLAY_HEADER, 'true');
        return { id: claim.id };
      }
      const id = claim.id;
      return withTx(app.db, opCtx(req), 'tax_override.create', async (tx) => {
        if (req.body.categoryId) {
          const [category] = await tx.select({ id: productCategory.id }).from(productCategory)
            .where(and(eq(productCategory.id, req.body.categoryId), eq(productCategory.operatorId, auth.operatorId)))
            .limit(1);
          if (!category) throw errors.notFound('Category not found');
        }
        if (req.body.productId) {
          const [item] = await tx.select({ id: product.id }).from(product)
            .where(and(eq(product.id, req.body.productId), eq(product.operatorId, auth.operatorId),
              or(eq(product.branchId, req.params.branchId), isNull(product.branchId))))
            .limit(1);
          if (!item) throw errors.notFound('Product not found');
        }
        await tx.insert(taxOverride).values({
          id,
          branchId: req.params.branchId,
          categoryId: req.body.categoryId ?? null,
          productId: req.body.productId ?? null,
          vatRateBp: req.body.vatRateBp ?? null,
          serviceChargeBp: req.body.serviceChargeBp ?? null,
        });
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.branchId,
          action: 'tax_override.create',
          entityType: 'tax_override',
          entityId: id,
          after: override,
          requestId: req.id,
        });
        return { id };
      });
    },
  );

  /** The tax resolver (SCRUM-37): branch default → category override → product override. */
  app.get(
    '/branches/:branchId/tax-resolve',
    {
      config: { permission: 'catalog:tax:read', target: { branchId: 'params.branchId' } },
      schema: {
        description: 'Effective VAT + service charge for a taxable area / category / product',
        params: BranchParams,
        querystring: z.object({
          taxableCategory: z.string().default('tickets'),
          categoryId: z.string().uuid().optional(),
          productId: z.string().uuid().optional(),
        }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await loadBranch(app, req.params.branchId, auth.operatorId);
      return resolveTax(app.db, {
        branchId: req.params.branchId,
        taxableCategory: req.query.taxableCategory,
        categoryId: req.query.categoryId,
        productId: req.query.productId,
      });
    },
  );

  // Product categories/products read (targets for overrides).
  app.get('/product-categories', { config: { permission: 'catalog:tax:read' }, schema: { description: 'Product categories' } }, async (req) => {
    const auth = req.requireAuth();
    const cats = await app.db
      .select()
      .from(productCategory)
      .where(and(eq(productCategory.operatorId, auth.operatorId), isNull(productCategory.archivedAt)));
    const prods = await app.db
      .select()
      .from(product)
      .where(and(eq(product.operatorId, auth.operatorId), isNull(product.archivedAt)));
    return {
      categories: cats.map((c) => ({
        id: c.id,
        name: c.name,
        /** What the row itself says — null on a sub-category that inherits. */
        taxableCategory: c.taxableCategory,
        /**
         * What it actually resolves to, so the override picker shows a
         * sub-category's inherited area instead of a blank. Same walk as the
         * menu read and the sale ledger (`services/menu.ts`), not a third copy.
         */
        effectiveTaxableCategory: categoryTaxCategory(c, cats) ?? null,
      })),
      products: prods.map((p) => ({ id: p.id, name: p.name, categoryId: p.categoryId })),
    };
  });
}
