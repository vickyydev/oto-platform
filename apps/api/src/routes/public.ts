import { z } from 'zod';
import { and, asc, eq, isNull } from 'drizzle-orm';
import {
  branch,
  branchHoliday,
  member,
  ticketPackage,
  tier,
} from '@oto/db';
import {
  BOOKING_EVENT_PASSES_MAX,
  BookingEventPassInputSchema,
  BookingEventPassSchema,
  BookingSupervisionInputSchema,
  FAMILY_CONTACT_CHANNELS,
  FAMILY_ONLINE_SAVE_MAX,
  FamilyOnlineChildSchema,
  PublicEventPassesAnswerSchema,
  PublicSupervisionConfigSchema,
  TaxConfigSchema,
  TaxableCategorySchema,
  TicketCreditRuleSchema,
  TicketFreebieSchema,
  TierAdultRuleSchema,
  TierPriceRuleSchema,
  TranslationsSchema,
  WWPriceSchema,
  getRateModeForDate,
  isIsoDate,
  normalizePhone,
} from '@oto/shared';
import type { App } from '../app';
import { errors } from '../lib/errors';
import { ipLimited } from '../plugins/rate-limit';
import { readBookingReturn } from '../services/payments/gateway';
import {
  CHECKOUT_METHODS,
  bookingReturnTarget,
  bookingToday,
  createPublicBooking,
  openBookingCheckout,
  publicBasketInputs,
  publicBookingStatus,
} from '../services/booking-checkout';
import { childFoodMenu } from '../services/child-food-menu';
import { supervisionConfigOf } from '../services/checkin';
import { eventPassesFor } from '../services/events';
import { saveFamilyOnline } from '../services/family-online';
import { startMemberCode, verifyMemberCode } from '../services/member-code';
import { limitPrincipal } from '../services/throttle';
import { opCtx } from '../services/tx';

/**
 * PUBLIC endpoints for the customer self-booking site (/book) — no session.
 * Deliberately minimal surface:
 *   - catalog: active packages (with translations) + tiers + today's rate mode
 *   - parks: the parks a guest can book, by code and name (SCRUM-507)
 *   - member-tier: phone → nickname + tier ONLY (no children / PII — the
 *     prototype's "members are recognised automatically" UX; a phone number
 *     alone never shows saved children)
 *   - saved-children: a member's saved children, ONLY after a six-digit code
 *     sent to that phone is typed back (SCRUM-357, `services/member-code.ts`);
 *     the family's own changes saved to their record, ONLY with the family
 *     pass that check answered (SCRUM-1011, `services/family-online.ts`)
 *   - bookings: creates a PENDING booking + attendees; the TOTAL IS COMPUTED
 *     SERVER-SIDE through the S2-09a engine — the client figure is never
 *     charged (S2-12, `services/booking-checkout.ts`)
 *   - checkout: the booking's one payment, on 2C2P's hosted page (or the
 *     simulator's while no `PGW_*` credentials are set)
 *   - return: where the hosted page sends the browser back. Verified, read as
 *     a display hint, and it WRITES NOTHING — a booking is paid only by the
 *     backend notification plus an inquiry, or by the inquiry poller
 *   - status: what the waiting page polls; the signed QR once paid.
 */
/**
 * ONE PACKAGE, AS THE BOOKING SITE READS IT (SCRUM-252).
 *
 * `packages` was the raw `select()`, so this open URL — addressed by a branch
 * slug anyone can guess — answered with every column of `pos.ticket_package`:
 * `operatorId`, `branchId` and the row's `createdAt`, `updatedAt` and
 * `archivedAt` went to whoever asked.
 *
 * Every field below is one the booking site's own package type declares
 * (`apps/pos/src/api/platform.ts:ApiTicketPackage`); all but `description` and
 * `active` are read by `apps/pos/src/api/mappers.ts:apiPackageToTicketType`
 * when the site hydrates its catalogue, and those two are kept for the reason
 * given at `active` below. `id` is the one internal uuid kept, and it is kept
 * because the site sends it back: `POST /public/bookings` prices each line by
 * `packageId`.
 *
 * The jsonb payloads are spelled out from the same shapes the admin write path
 * validates on the way in (`TicketPackageBodySchema`), so the public contract
 * and the stored shape are one definition rather than two that drift.
 */
const PublicPackageSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  durationLabel: z.string(),
  hours: z.number().int(),
  prices: z.record(z.string(), WWPriceSchema),
  tierPricing: z.record(z.string(), TierPriceRuleSchema).nullable(),
  adultRules: z.record(z.string(), TierAdultRuleSchema).nullable(),
  freebies: z.array(TicketFreebieSchema).nullable(),
  creditRule: TicketCreditRuleSchema.nullable(),
  gateAccess: z.boolean(),
  translations: TranslationsSchema.nullable(),
  /**
   * Always true here — the query filters on it. Kept, as `description` is,
   * because it is part of the package type the booking site declares
   * (`ApiTicketPackage`), and a field that type names but the answer does not
   * carry reads as `undefined` with nothing to warn whoever writes it.
   */
  active: z.boolean(),
});
type PublicPackage = z.infer<typeof PublicPackageSchema>;

/**
 * THE WHOLE ANSWER, AND NOTHING ELSE (SCRUM-252).
 *
 * Declared as the route's response schema rather than written as a `.map()` in
 * the handler, because the serializer parses the answer through it: a column
 * added to `ticket_package` tomorrow is absent from this list and therefore
 * absent from the answer. A projection written by hand does the opposite —
 * `select()` grows, and the hand-written map is the only thing that would have
 * had to notice.
 */
const PublicCatalogSchema = z.object({
  supervision: PublicSupervisionConfigSchema,
  childFood: z.object({
    categories: z.array(z.object({ id: z.string().uuid(), name: z.string(), translations: TranslationsSchema.nullable() })),
    items: z.array(z.object({
      id: z.string().uuid(), name: z.string(), categoryId: z.string().uuid().nullable(),
      priceSatang: z.number().int(), priceWeekendSatang: z.number().int().nullable(),
      translations: TranslationsSchema.nullable(),
    })),
  }),
  branch: z.object({
    code: z.string(),
    name: z.string(),
    timezone: z.string(),
    businessDayStart: z.string(),
  }),
  tiers: z.array(
    z.object({
      /** The tier CODE: what `prices` is keyed by and what a booking sends back. */
      id: z.string(),
      name: z.string(),
      isDefault: z.boolean(),
      requiresVerification: z.boolean(),
    }),
  ),
  packages: z.array(PublicPackageSchema),
  rateMode: z.object({
    date: z.string(),
    mode: z.enum(['weekday', 'weekend']),
    reason: z.string(),
    overrideName: z.string().optional(),
  }),
  holidays: z.array(
    z.object({ name: z.string(), startsOn: z.string(), endsOn: z.string() }),
  ),
  /**
   * S2-12 — the extras on sale online and the tax configuration, so the total
   * the site shows is built from the numbers the booking is priced with
   * (`publicBasketInputs`). Money in satang, as everywhere on the platform.
   */
  addOns: z.array(
    z.object({
      /** What a booking line sends back: a seeded extra's prototype id, or the product's id. */
      id: z.string(),
      name: z.string(),
      priceSatang: z.number().int(),
      priceWeekendSatang: z.number().int().nullable(),
      taxCategory: TaxableCategorySchema.nullable(),
      translations: TranslationsSchema.nullable(),
    }),
  ),
  taxConfig: TaxConfigSchema.nullable(),
});

export async function publicRoutes(app: App): Promise<void> {
  const loadBranchByCode = async (code: string) => {
    const [br] = await app.db
      .select()
      .from(branch)
      .where(and(eq(branch.code, code), isNull(branch.archivedAt)))
      .limit(1);
    if (!br) throw errors.notFound('Branch not found');
    return br;
  };

  /**
   * THE PARKS A GUEST CAN BOOK (SCRUM-507).
   *
   * The booking site always served the first park. This is what its park
   * chooser lists: the parks run by the operator that runs `:code` (the park
   * the site was opened on), so one operator's booking site never offers
   * another operator's park. A park is listed when it is not archived — the
   * rule `loadBranchByCode` applies to every other open route here, so a park
   * listed is a park its catalogue answers for. The code (the slug every other
   * open route is addressed by) and the name, and nothing else: no id, no
   * address, no operator.
   */
  app.get(
    '/public/branches/:code/parks',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          "The parks the booking site offers: the code and name of every open branch run by the operator that runs `code`, oldest first.",
        params: z.object({ code: z.string() }),
        response: {
          200: z.object({ branches: z.array(z.object({ code: z.string(), name: z.string() })) }),
        },
      },
    },
    async (req) => {
      const home = await loadBranchByCode(req.params.code);
      const rows = await app.db
        .select({ code: branch.code, name: branch.name })
        .from(branch)
        .where(and(eq(branch.operatorId, home.operatorId), isNull(branch.archivedAt)))
        .orderBy(asc(branch.createdAt), asc(branch.code));
      return { branches: rows };
    },
  );

  app.get(
    '/public/branches/:code/catalog',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          "Public booking catalog: branch, tiers, active packages, rate mode, the extras on sale online and the tax configuration. `rateMode` is for `date` when one is given (the visit date the booking site's date step chose), otherwise for the branch's trading day (business_day_start in the branch timezone) — the day a booking sent without a visit date is quoted for.",
        params: z.object({ code: z.string() }),
        querystring: z.object({ date: z.string().optional() }),
        response: { 200: PublicCatalogSchema },
      },
    },
    async (req) => {
      const br = await loadBranchByCode(req.params.code);
      /**
       * The TRADING day, not the calendar day (SCRUM-209 fix round 2): the
       * same `bookingToday` the quote falls back to, and the day the till's
       * own pricing-mode route answers for. A sent `date` is honoured, as it
       * is there.
       */
      const date = req.query.date ?? bookingToday(br);
      if (!isIsoDate(date)) throw errors.badRequest('date must be yyyy-mm-dd');
      const [tiers, packages, holidays] = await Promise.all([
        app.db
          .select()
          .from(tier)
          .where(and(eq(tier.operatorId, br.operatorId), isNull(tier.archivedAt)))
          .orderBy(asc(tier.sortOrder)),
        app.db
          .select()
          .from(ticketPackage)
          .where(
            and(
              eq(ticketPackage.branchId, br.id),
              eq(ticketPackage.active, true),
              isNull(ticketPackage.archivedAt),
              // SCRUM-1203 — a campaign ticket is sold at reception only.
              isNull(ticketPackage.campaign),
            ),
          )
          .orderBy(asc(ticketPackage.createdAt)),
        // An archived range no longer prices anything, here or at the till
        // (`resolvePricingScope`) or in the booking quote — one calendar.
        app.db
          .select()
          .from(branchHoliday)
          .where(and(eq(branchHoliday.branchId, br.id), isNull(branchHoliday.archivedAt))),
      ]);
      const [basket, food] = await Promise.all([
        publicBasketInputs(app.db, br), childFoodMenu(app.db, br.operatorId, br.id),
      ]);
      const rate = getRateModeForDate(
        date,
        holidays.map((h) => ({ name: h.name, startsOn: h.startsOn, endsOn: h.endsOn })),
      );
      return {
        branch: {
          code: br.code,
          name: br.name,
          timezone: br.timezone,
          businessDayStart: br.businessDayStart,
        },
        tiers: tiers.map((t) => ({
          id: t.code,
          name: t.name,
          isDefault: t.isDefault,
          requiresVerification: t.requiresVerification,
        })),
        /**
         * The rows as they were read. Drizzle types a `jsonb` column as
         * `unknown`, so they do not satisfy the schema's own input type; the
         * cast asserts nothing about the values, and `PublicCatalogSchema` is
         * what checks them and what strips every column it does not name.
         */
        packages: packages as PublicPackage[],
        rateMode: { date, ...rate },
        holidays: holidays.map((h) => ({ name: h.name, startsOn: h.startsOn, endsOn: h.endsOn })),
        childFood: PublicCatalogSchema.shape.childFood.parse({ categories: food.categories, items: food.products }),
        addOns: basket.addOns,
        taxConfig: basket.taxConfig,
        supervision: await supervisionConfigOf(app.db, br.id),
      };
    },
  );

  /**
   * S2-20 E5 — THE EVENT PASSES THE BOOKING SITE OFFERS (consistency #21):
   * `getActiveEventPasses` for the visit date — a camp running that day and a
   * one-off event that day or later, never a party, and only one with a price
   * — read through the same service the till's pass cards are
   * (`eventPassesFor`). What a stranger may read and no more: the title, the
   * day and times, where, and the flat price; no roster, nobody's name.
   */
  app.get(
    '/public/branches/:code/event-passes',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          "Event passes on sale online for a visit date (the branch's trading day when none is given): camps running that day and one-off events that day or later, at their flat weekday / weekend price. No party, no roster.",
        params: z.object({ code: z.string() }),
        querystring: z.object({ date: z.string().optional() }),
        response: { 200: PublicEventPassesAnswerSchema },
      },
    },
    async (req) => {
      const br = await loadBranchByCode(req.params.code);
      const date = req.query.date ?? bookingToday(br);
      if (!isIsoDate(date)) throw errors.badRequest('date must be yyyy-mm-dd');
      const answer = await eventPassesFor(app.db, {
        operatorId: br.operatorId,
        branchId: br.id,
        date,
        now: new Date(),
      });
      return {
        branchCode: br.code,
        date: answer.date,
        passes: answer.passes.flatMap((p) =>
          p.type !== 'party' && p.entryPrice
            ? [
                {
                  id: p.id,
                  type: p.type,
                  title: p.title,
                  startDate: p.startDate,
                  endDate: p.endDate,
                  startTime: p.startTime,
                  endTime: p.endTime,
                  location: p.location,
                  entryPrice: p.entryPrice,
                },
              ]
            : [],
        ),
      };
    },
  );

  app.get(
    '/public/member-tier',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description: 'Customer self-identification: phone → nickname + verified tier only',
        // `branch` is required (S2-01a): phone is unique PER OPERATOR, so an
        // unscoped lookup on a shared deployment could answer with another
        // tenant's member. The booking site always knows its branch.
        querystring: z.object({ phone: z.string(), branch: z.string() }),
      },
    },
    async (req) => {
      const br = await loadBranchByCode(req.query.branch);
      const phone = normalizePhone(req.query.phone);
      if (!phone) return { found: false as const };
      const [m] = await app.db
        .select({ id: member.id, nickname: member.nickname, tierCode: member.tierCode, preferredChannel: member.preferredChannel })
        .from(member)
        .where(
          and(
            eq(member.operatorId, br.operatorId),
            eq(member.phone, phone),
            isNull(member.archivedAt),
          ),
        )
        .limit(1);
      if (!m) return { found: false as const };
      return {
        found: true as const,
        memberId: m.id,
        nickname: m.nickname,
        tierCode: m.tierCode,
        preferredChannel: m.preferredChannel,
      };
    },
  );

  /**
   * SCRUM-357 — A RETURNING FAMILY'S SAVED CHILDREN, BEHIND A CODE TO THE PHONE.
   *
   * Two steps. `code` sends six digits to the phone if a member holds it, and
   * answers `{ ok: true }` either way; `verify` takes the digits back and, when
   * they are right, spends them and answers the saved children's details — the
   * fields the booking site's review step pre-fills and nothing more (no member
   * id, phone, email, notes, medical notes or photo). A wrong, expired or spent
   * code and a phone with no member are refused in the same words. The phone's
   * code budget is the staff code routes' (`RATE_LIMIT_CODE_*`, per phone, on
   * top of the per-address bucket); wrong guesses `CODE_MAX_ATTEMPTS`.
   */
  const SavedChildrenScope = z.object({ phone: z.string().min(6).max(32), branch: z.string().min(1).max(64) });
  /** A saved child as the booking site's review step reads it — the code check's and the save's answer. */
  const PublicSavedChildrenSchema = z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      dateOfBirth: z.string().nullable(),
      ageYears: z.number().int().nullable(),
      allergies: z.string().nullable(),
      foodRestrictions: z.string().nullable(),
    }),
  );

  app.post(
    '/public/saved-children/code',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          "Send a six-digit code to a member's phone so the booking site can show the family's saved children. Answers the same whether or not the phone is a member's.",
        body: SavedChildrenScope,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const br = await loadBranchByCode(req.body.branch);
      const phone = normalizePhone(req.body.phone);
      if (!phone) throw errors.badRequest('Invalid phone number');
      // Counted for every phone, member or not: an SMS costs money, and a
      // differing answer would say which phones are members'.
      await limitPrincipal(
        app.db,
        `saved-children:${phone}`,
        app.env.RATE_LIMIT_CODE_MAX,
        app.env.RATE_LIMIT_CODE_WINDOW_SECONDS,
      );
      await startMemberCode(app.db, app.sms, opCtx(req), {
        operatorId: br.operatorId,
        branchId: br.id,
        phone,
      });
      return { ok: true as const };
    },
  );

  app.post(
    '/public/saved-children/verify',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          "Check the code sent to a member's phone and, when it is right, spend it and answer the family's saved children: name, date of birth, age, allergies and food restrictions only.",
        body: SavedChildrenScope.extend({ code: z.string().regex(/^\d{6}$/) }),
        response: {
          200: z.object({
            children: PublicSavedChildrenSchema,
            /**
             * SCRUM-1011 — the family pass: what lets the family's own changes
             * reach their record (`POST /public/saved-children/save`, and the
             * saved-child links on `POST /public/bookings`). For this member
             * only, good for sixty minutes; only its sha256 is kept.
             */
            familyPass: z.string(),
            familyPassExpiresAt: z.string(),
          }),
        },
      },
    },
    async (req) => {
      const br = await loadBranchByCode(req.body.branch);
      const phone = normalizePhone(req.body.phone);
      if (!phone) throw errors.badRequest('Invalid phone number');
      return verifyMemberCode(app.db, app.sms, opCtx(req), {
        operatorId: br.operatorId,
        branchId: br.id,
        phone,
        code: req.body.code,
        maxAttempts: app.env.CODE_MAX_ATTEMPTS,
      });
    },
  );

  /**
   * SCRUM-1011 — A RETURNING FAMILY'S CHANGES ARE SAVED TO THEIR RECORD.
   *
   * The booking site sends this when the parent confirms the children's
   * details and goes on to payment (paid or not, the owner's decision 9 B),
   * and when the parent presses "Remove from saved" (decision 10 B). It
   * carries the family pass the code check answered: without a live pass for
   * the member holding this phone, nothing is written. Each child confirmed is
   * saved where it changed, a child added is added, a child removed is
   * archived, and the contact app picked becomes the member's (decision 11 B);
   * each change is audited with before and after, source `booking_site`, no
   * staff actor (`services/family-online.ts`).
   *
   * Open, with the booking route's own per-address cap (it writes rows), and
   * safe to send twice: a child already saved as sent is not touched, a new
   * child is the id the site minted, a removed child is already archived, an
   * unchanged contact app is not written (route-write-conformance's list).
   */
  app.post(
    '/public/saved-children/save',
    {
      config: { public: true, rateLimit: { max: 20, timeWindow: 60_000 } },
      schema: {
        description:
          "Save a returning family's own changes to its record from the booking site: the children confirmed (changed fields of a saved child, or a new child under the id the site minted), the children removed (archived), and the contact app picked. Needs the family pass of a passed code check for this phone; answers the family's saved children after the save.",
        body: SavedChildrenScope.extend({
          pass: z.string().min(16).max(128),
          children: z.array(FamilyOnlineChildSchema).max(FAMILY_ONLINE_SAVE_MAX),
          remove: z.array(z.string().uuid()).max(FAMILY_ONLINE_SAVE_MAX).default([]),
          contactChannel: z.enum(FAMILY_CONTACT_CHANNELS).optional(),
        }),
        response: { 200: z.object({ children: PublicSavedChildrenSchema }) },
      },
    },
    async (req) => {
      const br = await loadBranchByCode(req.body.branch);
      const phone = normalizePhone(req.body.phone);
      if (!phone) throw errors.badRequest('Invalid phone number');
      return saveFamilyOnline(app.db, opCtx(req), {
        operatorId: br.operatorId,
        branchId: br.id,
        phone,
        pass: req.body.pass,
        children: req.body.children,
        remove: req.body.remove,
        ...(req.body.contactChannel ? { contactChannel: req.body.contactChannel } : {}),
      });
    },
  );

  const BookingLine = z.object({
    supervision: BookingSupervisionInputSchema.optional(),
    packageId: z.string().uuid(),
    kids: z.number().int().min(0).max(20),
    adults: z.number().int().min(0).max(20),
    /** The prototype's separate socks count on a line. Priced from the branch catalogue. */
    socks: z.number().int().min(0).max(50).optional(),
    /** Extras on the line, by id — priced from the branch catalogue, never from here. */
    addOns: z
      .array(z.object({ id: z.string().min(1).max(73), quantity: z.number().int().min(1).max(20) }))
      .max(10)
      .optional(),
  });

  const BookingAnswerSchema = z.object({
    id: z.string().uuid(),
    reference: z.string(),
    visitDate: z.string(),
    rateMode: z.enum(['weekday', 'weekend']),
    totalSatang: z.number().int(),
    lines: z.array(z.record(z.string(), z.unknown())),
    /** S2-20 E5 — the event passes, as the platform priced them. */
    eventPasses: z.array(BookingEventPassSchema),
    /** `pending` until the gateway confirms the money. */
    status: z.string(),
    /** The end of the hold for payment. */
    expiresAt: z.string().nullable(),
  });

  app.post(
    '/public/bookings',
    {
      // Tighter than the read endpoints: a booking writes rows and costs the
      // park a held slot, so one address gets far fewer of them.
      config: { public: true, rateLimit: { max: 20, timeWindow: 60_000 } },
      schema: {
        description:
          'Create a customer booking, PENDING until paid; total computed server-side through the pricing engine. `id` is the booking id the SITE mints, and sending it again returns the booking that exists rather than making a second one.',
        body: z.object({
          /**
           * The booking's own id, minted by the site before it submits
           * (SCRUM-298). This route is open and the platform's idempotency
           * store is owned by accounts, so a client-minted id is what makes a
           * double-tap on a mall's wifi one booking: the primary key IS the
           * unique constraint.
           */
          id: z.string().uuid().optional(),
          branchCode: z.string(),
          phone: z.string().optional(),
          parentName: z.string().min(1).max(120),
          tier: z.string(),
          visitDate: z.string().optional(),
          /** Ticket lines; none when the booking is event passes alone (S2-20 E5). */
          lines: z.array(BookingLine).max(10),
          /**
           * S2-20 E5 — event passes (consistency #21), each with the attendee
           * id the site minted when the pass was added: priced here, at the
           * visit date's rate, and registered with the OTO App once paid.
           */
          eventPasses: z.array(BookingEventPassInputSchema).max(BOOKING_EVENT_PASSES_MAX).optional(),
          consentAck: z.boolean().optional(),
          acknowledgedConfirmationIds: z.array(z.string().max(100)).max(100).optional(),
          contactChannel: z.enum(['whatsapp', 'telegram', 'line']).optional(),
          /**
           * SCRUM-1011 — the family pass of a passed code check, which a
           * supervised line's `savedChildId` needs: the booking is then
           * "family checked" and its paid stays link to the saved children.
           */
          familyPass: z.string().min(16).max(128).optional(),
          locale: z.string().max(8).optional(),
          /** Client-side extras snapshot (drop-off, passes) — stored, not priced here. */
          clientSnapshot: z.unknown().optional(),
          /** What the page showed as the total, in satang: compared, never charged. */
          displayedTotalSatang: z.number().int().min(0).optional(),
        }),
        response: { 200: BookingAnswerSchema },
      },
    },
    async (req, reply) => {
      const { answer, replay } = await createPublicBooking(app.db, app.env, opCtx(req), req.body);
      if (replay) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  /**
   * THE BOOKING'S ONE PAYMENT (S2-12).
   *
   * Opens a station-less gateway attempt on the `WEB` invoice segment under
   * the booking's row lock, and answers with the page the guest pays on. A
   * second call — a double-tap, a back button — finds that attempt and answers
   * with the same page: the row lock and the booking's one attempt link are
   * what stand in for the replay store on this open route.
   *
   * `redirectUrl` starting with `/` is the api's own page (the simulator's);
   * the site reaches it through its `/api` prefix.
   */
  app.post(
    '/public/bookings/:id/checkout',
    {
      config: { public: true, rateLimit: { max: 20, timeWindow: 60_000 } },
      schema: {
        description:
          "Open the booking's payment: a Payment Token restricted to the chosen channel, and the hosted page to send the browser to. Pays nothing — a booking is paid only on the gateway's backend notification confirmed by an inquiry.",
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          method: z.enum(CHECKOUT_METHODS),
          locale: z.string().max(8).optional(),
        }),
        response: {
          200: z.object({
            bookingId: z.string().uuid(),
            attemptId: z.string().uuid(),
            redirectUrl: z.string(),
            expiresAt: z.string(),
            provider: z.enum(['2c2p', 'simulator']),
          }),
        },
      },
    },
    async (req) =>
      openBookingCheckout(app.db, app.env, req.log, opCtx(req), {
        bookingId: req.params.id,
        method: req.body.method,
        locale: req.body.locale,
      }),
  );

  /**
   * What the booking site's "checking your payment" page polls.
   *
   * Addressed by the booking's own id — a v7 uuid the family's browser was
   * handed — and it answers with the booking's state only: no name, no phone,
   * no child. The signed QR is in the answer once the gateway has confirmed
   * the money, and not before.
   */
  app.get(
    '/public/bookings/:id/status',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description: "A booking's payment state for the booking site's waiting page, with its signed QR once paid",
        params: z.object({ id: z.string().uuid() }),
        response: {
          200: z.object({
            id: z.string().uuid(),
            reference: z.string(),
            status: z.string(),
            visitDate: z.string(),
            totalSatang: z.number().int(),
            rateMode: z.enum(['weekday', 'weekend']),
            kidsCount: z.number().int(),
            adultsCount: z.number().int(),
            paidAt: z.string().nullable(),
            expiresAt: z.string().nullable(),
            qr: z.string().nullable(),
          }),
        },
      },
    },
    async (req) => publicBookingStatus(app.db, req.params.id),
  );

  /**
   * WHERE THE HOSTED PAGE SENDS THE BROWSER BACK (`PAYMENT_GATEWAY.md` §2.8
   * step 5). 2C2P posts a form with one field, `paymentResponse`.
   *
   * THIS ROUTE CHANGES NOTHING, and that is the invariant of the round: the
   * `paymentResponse` is verified and read as a hint for the page's wording,
   * the booking it names is looked up, and the browser is redirected to the
   * booking site's waiting page — which polls the status route until the
   * gateway's own notification (or the poller's inquiry) has made the booking
   * paid. A forged return is answered exactly like an honest "unknown".
   *
   * It is the one open write the Origin check lets through from another site
   * (`crossSiteReturn`): the POST comes from 2C2P's page by design, and a
   * route that writes nothing has nothing to protect from it.
   */
  const returnHandler = async (
    paymentResponse: string | undefined,
    reply: { redirect: (url: string, code?: number) => unknown },
  ) => {
    const target = await bookingReturnTarget(app.db, app.env, paymentResponse);
    const query = new URLSearchParams({ payment: target.display });
    if (target.bookingId) query.set('booking', target.bookingId);
    return reply.redirect(`/book?${query.toString()}`, 303);
  };

  // The hosted page's return is a form POST: read it as one, in this plugin only.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: 16_384 },
    (_req, body, done) => {
      try {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  app.post(
    '/public/bookings/return',
    {
      config: { public: true, crossSiteReturn: true, ...ipLimited },
      schema: {
        description:
          "The hosted payment page's browser return. Verifies the `paymentResponse` and redirects to the booking site's waiting page with a DISPLAY HINT. Changes nothing: a booking is paid only by the gateway's backend notification confirmed by an inquiry.",
        body: z.object({ paymentResponse: z.string().max(8192).optional() }).passthrough(),
      },
    },
    async (req, reply) => returnHandler(req.body.paymentResponse, reply),
  );

  app.get(
    '/public/bookings/return',
    {
      config: { public: true, ...ipLimited },
      schema: {
        description: 'The same return, reached by a GET. Changes nothing.',
        querystring: z.object({ paymentResponse: z.string().max(8192).optional() }).passthrough(),
      },
    },
    async (req, reply) => returnHandler(req.query.paymentResponse, reply),
  );

  /**
   * SCRUM-825 — WHERE A FAMILY'S BROWSER LANDS after the gateway's page for a
   * party deposit (`services/party-deposit.ts` `PARTY_DEPOSIT_RETURN_PATH`).
   * A plain page in the family's words: the payment is being confirmed and
   * the chat will say so, or it did not go through. READ ONLY, as the
   * booking's return is: the `paymentResponse` is a signed display hint and
   * nothing else — a deposit is paid only by the gateway's backend
   * notification confirmed by an inquiry, and a forged or missing hint is
   * answered like an honest "unknown".
   */
  const depositReturnHandler = (paymentResponse: string | undefined, reply: Parameters<typeof sendHtmlPage>[0]) => {
    const hint = paymentResponse ? readBookingReturn(app.env, paymentResponse) : null;
    const completed = hint?.respCode === '2000' || hint?.respCode === '0000';
    const failed = hint !== null && !completed;
    const title = completed ? 'Thank you' : failed ? 'The payment did not go through' : 'Checking your payment';
    const body = completed
      ? '<p>Thank you — your deposit is being confirmed. You will get a message in the chat as soon as it is in.</p>'
      : failed
        ? '<p>The payment did not go through, and nothing was taken. You can open the link in the chat again, or write to us there.</p>'
        : '<p>We are checking your payment. You will get a message in the chat as soon as it is confirmed.</p>';
    return sendHtmlPage(reply, title, `<h1>${title}</h1>${body}<p class="muted">OTO Play Park</p>`);
  };

  app.post(
    '/public/parties/deposit/return',
    {
      config: { public: true, crossSiteReturn: true, ...ipLimited },
      schema: {
        description:
          "The hosted payment page's browser return for a party deposit (SCRUM-825). Verifies the `paymentResponse` as a DISPLAY HINT and shows a plain page; changes nothing — a deposit is paid only by the gateway's backend notification confirmed by an inquiry.",
        body: z.object({ paymentResponse: z.string().max(8192).optional() }).passthrough(),
      },
    },
    async (req, reply) => depositReturnHandler(req.body.paymentResponse, reply),
  );

  app.get(
    '/public/parties/deposit/return',
    {
      config: { public: true, ...ipLimited },
      schema: {
        description: 'The same party-deposit return, reached by a GET. Changes nothing.',
        querystring: z.object({ paymentResponse: z.string().max(8192).optional() }).passthrough(),
      },
    },
    async (req, reply) => depositReturnHandler(req.query.paymentResponse, reply),
  );
}

/** A plain page for a family's browser, and a policy that lets it load nothing. */
export function sendHtmlPage(
  reply: { header: (k: string, v: string) => unknown; type: (t: string) => unknown; send: (b: string) => unknown },
  title: string,
  body: string,
): unknown {
  reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  reply.header('cache-control', 'no-store');
  reply.type('text/html; charset=utf-8');
  return reply.send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 3rem auto; padding: 0 1rem; color: #0f172a; }
  h1 { font-size: 1.75rem; margin: 0.5rem 0; }
  .muted { color: #64748b; font-size: 0.875rem; }
</style></head><body>${body}</body></html>`);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
