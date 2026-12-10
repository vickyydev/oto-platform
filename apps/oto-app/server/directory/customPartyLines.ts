import { createHash } from "crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";
import { kitchenLinesOf } from "@shared/kitchenAdults";
import { applyTillKitchenEdit, type BeoSaveWriters } from "../lib/tillKitchenEdit";
import { inTransaction } from "./eventWrites";

/**
 * SCRUM-1200 (Custom Party at the POS; CUSTOM_PARTY_CONTRACT.md D1, 6, 7): a
 * birthday party on the Custom Party package (`pricing_mode = 'custom'`)
 * whose lines are set per party at the till. The party is an ordinary
 * birthday with a package snapshot, so the calendar, the BEO, arrivals, the
 * deposit and the settlement read it as any party; this file only writes and
 * reads where each line is kept (D1.2):
 *
 *   admission  the snapshot's extra child / extra adult prices, the free
 *              adults as `adults_included`, the counts on `core_events`
 *   programmes `beo_entertainment_selections`, one row per line
 *   decoration, reservations, shop, typed lines
 *              `beo_package_snapshot_items` (a free line: included, ฿0)
 *   socks      the snapshot's `socks_included` only
 *   food       the kitchen plan's EXTRA lines, through the till's own
 *              kitchen-plan edit (`applyTillKitchenEdit`)
 *
 * Every line the till built carries its own id (`pos_line_id`); a later
 * change of lines (7.5) touches only rows that carry one. Prices are the
 * platform's: it priced every catalogue line before it called, so the app
 * keeps what it is sent (an agreed price is never re-priced, D1.3).
 *
 * SCRUM-1218 — admission is optional: `kids` and `adults` are both null on a
 * party booked with no admission lines. Its snapshot then carries no ticket,
 * no free adult and ฿0 for an extra child and an extra adult, so entry is
 * charged at nothing when the guests are counted on the day; its counts are
 * the booking's own (as a fixed package's), and a later change of lines that
 * still has no admission leaves them as they are.
 */

export const CUSTOM_PARTY_PRICING_MODE = "custom" as const;
/**
 * ฿2,000,000 a unit and ฿20,000,000 a party: bounds against a typo (D1.3),
 * raised from ฿200,000 and ฿2,000,000 on 10 December 2026; the platform holds
 * the same figures (`@oto/shared` custom-party.ts). The party's bound also
 * keeps every price this file writes inside its 32-bit satang column
 * (at most 2,147,483,647).
 */
export const CUSTOM_PARTY_UNIT_MAX_SATANG = 200_000_000;
export const CUSTOM_PARTY_TOTAL_MAX_SATANG = 2_000_000_000;
export const CUSTOM_PARTY_LINES_ACTIVITY = "beo_custom_party_lines_change" as const;

const PRICE_BASES = ["catalogue", "agreed", "free"] as const;
// SCRUM-1200: a programme's extra children ("<programme>: extra child", ref = the programme's till
// line id) are a priced snapshot item of category "programme"; the platform counts and prices them.
const ITEM_CATEGORIES = ["decoration", "reservation", "shop", "other", "programme"] as const;
const ITEM_SOURCE_KINDS = ["package_line_template", "shop_product", "typed", "programme_extra_child"] as const;

const Unit = z.number().int().min(0).max(CUSTOM_PARTY_UNIT_MAX_SATANG);
const Catalogue = z.number().int().min(0).nullable();
const Basis = z.enum(PRICE_BASES);
const Name = z.string().trim().min(1).max(200);
const Note = z.string().trim().max(500).nullish();
const SetBy = z.string().trim().max(200).nullish();
const Qty = z.number().int().min(0).max(10_000);

export const customPartyBuildSchema = z
  .object({
    guestRate: z.string().trim().min(1).max(40),
    rateMode: z.enum(["weekday", "weekend"]),
    // SCRUM-1218: null (both) on a party with no admission lines.
    kids: z
      .object({
        lineId: z.string().uuid(),
        ticketPackageId: z.string().uuid(),
        name: Name,
        quantity: z.number().int().min(1).max(10_000),
        unitSatang: Unit,
        priceBasis: Basis,
        catalogueUnitSatang: Catalogue,
        priceSetByName: SetBy,
      })
      .strict()
      .nullable(),
    adults: z
      .object({
        lineId: z.string().uuid(),
        name: Name,
        quantity: Qty,
        unitSatang: Unit,
        priceBasis: Basis,
        catalogueUnitSatang: Catalogue,
        freePerKid: z.number().int().min(0).max(100),
        included: z.number().int().min(0).max(10_000),
        priceSetByName: SetBy,
      })
      .strict()
      .nullable(),
    socksFree: z.number().int().min(0).max(10_000).default(0),
    items: z
      .array(
        z
          .object({
            lineId: z.string().uuid(),
            category: z.enum(ITEM_CATEGORIES),
            sourceKind: z.enum(ITEM_SOURCE_KINDS),
            sourceRef: z.string().trim().min(1).max(200).nullable(),
            label: Name,
            quantity: Qty,
            unitSatang: Unit,
            priceBasis: Basis,
            catalogueUnitSatang: Catalogue,
            note: Note,
            priceSetByName: SetBy,
          })
          .strict(),
      )
      .max(200)
      .default([]),
    programmes: z
      .array(
        z
          .object({
            lineId: z.string().uuid(),
            templateId: z.string().uuid().nullable(),
            name: Name,
            unitSatang: Unit,
            priceBasis: Basis,
            catalogueUnitSatang: Catalogue,
            note: Note,
            priceSetByName: SetBy,
          })
          .strict(),
      )
      .max(100)
      .default([]),
    food: z
      .array(
        z
          .object({
            lineId: z.string().uuid(),
            list: z.enum(["food", "bar"]),
            name: Name,
            productCode: z.string().trim().min(1).max(64).nullable(),
            quantity: z.number().int().min(1).max(999_999),
            unitSatang: z.number().int().min(0).max(10_000_000),
            note: Note,
          })
          .strict(),
      )
      .max(200)
      .default([]),
  })
  .strict();

export type CustomPartyBuild = z.infer<typeof customPartyBuildSchema>;
export type CustomPartyBuildInput = z.input<typeof customPartyBuildSchema>;

/** A change of lines (7.5) is the whole build but its food, which changes through the kitchen plan. */
export const customPartyChangeBodySchema = z
  .object({
    changeId: z.string().uuid(),
    custom: customPartyBuildSchema.extend({ food: z.array(z.unknown()).max(0).optional() }),
    by: z.object({ name: z.string().trim().min(1).max(200) }).strict(),
  })
  .strict();
export type CustomPartyChangeBody = z.infer<typeof customPartyChangeBodySchema>;

export type Outcome<T> =
  | { ok: true; status: 200 | 201; body: T }
  | { ok: false; status: 400 | 404 | 409 | 422; error: string; message: string; details?: unknown };

const refuse = (status: 400 | 404 | 409 | 422, error: string, message: string, details?: unknown) =>
  ({ ok: false as const, status, error, message, ...(details === undefined ? {} : { details }) });

/** A refusal found after a write began: thrown so the transaction rolls back, answered by the caller. */
export class CustomPartyRefusal extends Error {
  constructor(readonly outcome: ReturnType<typeof refuse>) {
    super(outcome.message);
  }
}

const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
};

/** The build's fingerprint: the same booking id with another build is refused. */
export const customBuildHash = (build: unknown): string => createHash("sha256").update(stable(build)).digest("hex");

/** The lines' total in satang, admission at its paid adults (D3.3), food at its entered prices. */
export function customBuildTotalSatang(build: CustomPartyBuild): number {
  const paidAdults = build.adults ? Math.max(0, build.adults.quantity - Math.min(build.adults.included, build.adults.quantity)) : 0;
  return (
    (build.kids ? build.kids.quantity * build.kids.unitSatang : 0) +
    (build.adults ? paidAdults * build.adults.unitSatang : 0) +
    build.items.reduce((sum, i) => sum + i.quantity * i.unitSatang, 0) +
    build.programmes.reduce((sum, p) => sum + p.unitSatang, 0) +
    build.food.reduce((sum, f) => sum + f.quantity * f.unitSatang, 0)
  );
}

/**
 * The checks that need no database (D1.3, D3.5): every line id once, a free
 * line at ฿0, the bounds. Null when the build is sound.
 */
export function customBuildProblem(build: CustomPartyBuild): ReturnType<typeof refuse> | null {
  // SCRUM-1218: the admission pair, or none: never half of it.
  if ((build.kids === null) !== (build.adults === null)) {
    return refuse(422, "custom_line_invalid", "A Custom Party has the kids' ticket and the adults' entry together, or no admission at all.");
  }
  const admission = build.kids && build.adults ? { kids: build.kids, adults: build.adults } : null;
  const ids = [
    ...(admission ? [admission.kids.lineId, admission.adults.lineId] : []),
    ...build.items.map((i) => i.lineId),
    ...build.programmes.map((p) => p.lineId),
    ...build.food.map((f) => f.lineId),
  ].map((id) => id.toLowerCase());
  const twice = ids.find((id, at) => ids.indexOf(id) !== at);
  if (twice) return refuse(422, "custom_line_invalid", `A line is sent twice (${twice}).`, { lineId: twice });
  const free = [
    ...(admission
      ? [
          { lineId: admission.kids.lineId, name: admission.kids.name, basis: admission.kids.priceBasis, unit: admission.kids.unitSatang },
          { lineId: admission.adults.lineId, name: admission.adults.name, basis: admission.adults.priceBasis, unit: admission.adults.unitSatang },
        ]
      : []),
    ...build.items.map((i) => ({ lineId: i.lineId, name: i.label, basis: i.priceBasis, unit: i.unitSatang })),
    ...build.programmes.map((p) => ({ lineId: p.lineId, name: p.name, basis: p.priceBasis, unit: p.unitSatang })),
  ].find((l) => l.basis === "free" && l.unit !== 0);
  if (free) return refuse(422, "custom_line_invalid", `${free.name} is free as agreed, so its price must be 0.`, { lineId: free.lineId });
  const programmeLines = new Set(build.programmes.map((p) => p.lineId.toLowerCase()));
  const strayExtra = build.items.find(
    (i) => (i.sourceKind === "programme_extra_child") !== (i.category === "programme") ||
      (i.sourceKind === "programme_extra_child" && !programmeLines.has((i.sourceRef ?? "").toLowerCase())),
  );
  if (strayExtra) {
    return refuse(422, "custom_line_invalid", `${strayExtra.label} does not belong to a programme on the party.`, { lineId: strayExtra.lineId });
  }
  const typedWithRef = build.items.find((i) => (i.sourceKind === "typed") !== (i.sourceRef === null));
  if (typedWithRef) {
    return refuse(422, "custom_line_invalid", `${typedWithRef.label}: a typed line has no catalogue item, and a catalogue line names one.`, {
      lineId: typedWithRef.lineId,
    });
  }
  if (customBuildTotalSatang(build) > CUSTOM_PARTY_TOTAL_MAX_SATANG) {
    return refuse(422, "custom_line_invalid", "The party's lines come to more than ฿20,000,000. Check the prices.");
  }
  return null;
}

/**
 * The template lines and programmes the build names, read in this park
 * group: a decoration or reservation must be a line of the party's own
 * template, a programme one of the park group's programmes.
 */
async function catalogueOf(
  tx: PoolClient,
  tenantId: string,
  templateId: string,
  build: CustomPartyBuild,
): Promise<
  | { ok: true; templateLines: Set<string>; programmes: Map<string, { name: string; description: string | null; duration_minutes: number | null; updated_at: Date }> }
  | ReturnType<typeof refuse>
> {
  const { rows: lines } = await tx.query<{ id: string }>(
    `select id::text as id from package_line_item_templates where package_template_id = $1`,
    [templateId],
  );
  const templateLines = new Set(lines.map((l) => l.id.toLowerCase()));
  const strange = build.items.find((i) => i.sourceKind === "package_line_template" && !templateLines.has((i.sourceRef ?? "").toLowerCase()));
  if (strange) {
    return refuse(422, "custom_line_invalid", `${strange.label} is not a line of the Custom Party package.`, { lineId: strange.lineId });
  }
  const wanted = build.programmes.map((p) => p.templateId).filter((id): id is string => !!id);
  const { rows: progs } = wanted.length
    ? await tx.query<{ id: string; name: string; description: string | null; duration_minutes: number | null; updated_at: Date }>(
        `select id::text as id, name, description, duration_minutes, updated_at
           from entertainment_package_templates where tenant_id = $1 and id = any($2::uuid[])`,
        [tenantId, wanted],
      )
    : { rows: [] };
  const programmes = new Map(progs.map((p) => [p.id.toLowerCase(), p]));
  const unknown = build.programmes.find((p) => p.templateId && !programmes.has(p.templateId.toLowerCase()));
  if (unknown) {
    return refuse(422, "custom_line_invalid", `${unknown.name} is not one of this park's programmes.`, { lineId: unknown.lineId });
  }
  return { ok: true, templateLines, programmes };
}

/** What `beo_package_snapshots.custom_party` keeps (D1.4); food lines by their till line id. */
function customPartyJsonOf(build: CustomPartyBuild, extra: { foodLineIds: string[]; bookingHash: string }) {
  return {
    guestRate: build.guestRate,
    rateMode: build.rateMode,
    // SCRUM-1218: null on a party with no admission lines.
    kids: build.kids
      ? {
          lineId: build.kids.lineId,
          ticketPackageId: build.kids.ticketPackageId,
          name: build.kids.name,
          unitSatang: build.kids.unitSatang,
          priceBasis: build.kids.priceBasis,
          catalogueUnitSatang: build.kids.catalogueUnitSatang,
          priceSetByName: build.kids.priceSetByName ?? null,
        }
      : null,
    adults: build.adults
      ? {
          lineId: build.adults.lineId,
          name: build.adults.name,
          unitSatang: build.adults.unitSatang,
          priceBasis: build.adults.priceBasis,
          catalogueUnitSatang: build.adults.catalogueUnitSatang,
          freePerKid: build.adults.freePerKid,
          priceSetByName: build.adults.priceSetByName ?? null,
        }
      : null,
    foodLineIds: extra.foodLineIds,
    bookingHash: extra.bookingHash,
  };
}

/** SCRUM-1218 — whether a stored `custom_party` carries the admission pair (a party booked before it was optional always does). */
export function customPartyHasAdmission(customParty: unknown): boolean {
  const kids = (customParty as { kids?: unknown } | null | undefined)?.kids;
  return !!kids && typeof kids === "object";
}

/**
 * The admission onto the snapshot and the counts onto the party (D1.2). SCRUM-1218: with no
 * admission the snapshot carries no free adult and ฿0 for an extra child and an extra adult (entry
 * charged at nothing), and the party's counts are left as they are: the booking's own at create,
 * whatever they were before a change of lines.
 */
async function writeAdmission(
  tx: PoolClient,
  eventId: string,
  build: CustomPartyBuild,
  extra: { foodLineIds: string[]; bookingHash: string },
): Promise<void> {
  const admission = build.kids && build.adults ? { kids: build.kids, adults: build.adults } : null;
  const included = admission ? Math.min(admission.adults.included, admission.adults.quantity) : 0;
  await tx.query(
    `update beo_package_snapshots
        set kids_included = 0, adults_included = $2, socks_included = $3,
            extra_child_weekday = $4, extra_child_weekend = $4,
            extra_adult_weekday = $5, extra_adult_weekend = $5,
            custom_party = $6::jsonb, updated_at = now()
      where event_id = $1`,
    [
      eventId,
      included,
      build.socksFree,
      admission ? admission.kids.unitSatang : 0,
      admission ? admission.adults.unitSatang : 0,
      JSON.stringify(customPartyJsonOf(build, extra)),
    ],
  );
  if (!admission) return;
  await tx.query(`update core_events set num_children = $2, num_adults = $3, updated_at = now() where id = $1`, [
    eventId,
    admission.kids.quantity,
    admission.adults.quantity,
  ]);
}

const SORT_FROM = 1000;

/** The build's own snapshot items and programmes, upserted by their line ids; rows of lines no longer sent are removed. */
async function writeLines(
  tx: PoolClient,
  input: { eventId: string; snapshotId: string; build: CustomPartyBuild; programmes: Map<string, { name: string; description: string | null; duration_minutes: number | null; updated_at: Date }> },
): Promise<void> {
  const { eventId, snapshotId, build } = input;
  const itemIds = build.items.map((i) => i.lineId.toLowerCase());
  await tx.query(
    `delete from beo_package_snapshot_items
      where snapshot_id = $1 and pos_line_id is not null and not (pos_line_id = any($2::uuid[]))`,
    [snapshotId, itemIds],
  );
  for (const [at, item] of build.items.entries()) {
    const free = item.priceBasis === "free";
    const values = [
      snapshotId,
      item.sourceKind === "package_line_template" ? item.sourceRef : null,
      item.category,
      item.label,
      item.quantity,
      free,
      free ? 0 : item.unitSatang,
      item.note?.trim() || null,
      SORT_FROM + at,
      item.lineId,
      item.category,
      item.sourceKind,
      item.sourceRef,
      item.priceBasis,
      item.catalogueUnitSatang,
      item.priceSetByName?.trim() || null,
    ];
    const updated = await tx.query(
      `update beo_package_snapshot_items
          set source_template_line_item_id = $2, category = $3, label = $4, qty = $5, included = $6,
              unit_price = $7, billable = true, notes = $8, sort_order = $9, line_category = $11,
              source_kind = $12, source_ref = $13, price_basis = $14, catalogue_unit_price = $15, price_set_by_name = $16
        where snapshot_id = $1 and pos_line_id = $10`,
      values,
    );
    if (updated.rowCount) continue;
    await tx.query(
      `insert into beo_package_snapshot_items
         (snapshot_id, source_template_line_item_id, category, label, qty, included, unit_price, billable, notes,
          sort_order, pos_line_id, line_category, source_kind, source_ref, price_basis, catalogue_unit_price, price_set_by_name)
       values ($1, $2, $3, $4, $5, $6, $7, true, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      values,
    );
  }

  const programmeIds = build.programmes.map((p) => p.lineId.toLowerCase());
  await tx.query(
    `delete from beo_entertainment_selections
      where event_id = $1 and pos_line_id is not null and not (pos_line_id = any($2::uuid[]))`,
    [eventId, programmeIds],
  );
  for (const [at, programme] of build.programmes.entries()) {
    const template = programme.templateId ? input.programmes.get(programme.templateId.toLowerCase()) : undefined;
    const values = [
      eventId,
      programme.templateId,
      template?.name ?? null,
      template?.updated_at ?? null,
      programme.name,
      template?.description ?? null,
      template?.duration_minutes ?? null,
      programme.priceBasis === "free" ? 0 : programme.unitSatang,
      programme.note?.trim() || null,
      SORT_FROM + at,
      programme.lineId,
      programme.priceBasis,
      programme.catalogueUnitSatang,
      programme.priceSetByName?.trim() || null,
    ];
    const updated = await tx.query(
      `update beo_entertainment_selections
          set template_id = $2, template_name_at_apply = $3, template_updated_at_at_apply = $4, name = $5,
              description = $6, duration_minutes = $7, price = $8, billable = true, notes = $9, sort_order = $10,
              price_basis = $12, catalogue_unit_price = $13, price_set_by_name = $14, updated_at = now()
        where event_id = $1 and pos_line_id = $11`,
      values,
    );
    if (updated.rowCount) continue;
    await tx.query(
      `insert into beo_entertainment_selections
         (event_id, template_id, template_name_at_apply, template_updated_at_at_apply, name, description, duration_minutes,
          price, billable, notes, sort_order, pos_line_id, price_basis, catalogue_unit_price, price_set_by_name)
       values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10, $11, $12, $13, $14)`,
      values,
    );
  }
}

/** The pg transaction as the drizzle database `applyTillKitchenEdit` opens its own transaction on (here: the same one). */
function kitchenDbOn(tx: PoolClient) {
  const dz = drizzle(tx, { schema });
  return { transaction: <T>(work: (inner: typeof dz) => Promise<T>) => work(dz) };
}

/**
 * The Custom Party's own rows, inside the booking's create transaction, after
 * its package was applied (7.2). The template's add-on lines the package
 * copied stay as on any party (quantity 0); a decoration or reservation the
 * till chose is its own line. Throws `CustomPartyRefusal` to roll the booking
 * back when the kitchen plan refuses a food line.
 */
export async function writeCustomPartyBuild(
  tx: PoolClient,
  input: {
    tenantId: string;
    eventId: string;
    build: CustomPartyBuild;
    programmes: Map<string, { name: string; description: string | null; duration_minutes: number | null; updated_at: Date }>;
    createdByName: string;
    writers?: BeoSaveWriters;
  },
): Promise<void> {
  const { tenantId, eventId, build } = input;
  const { rows } = await tx.query<{ id: string }>(`select id::text as id from beo_package_snapshots where event_id = $1`, [eventId]);
  const snapshotId = rows[0]?.id;
  if (!snapshotId) throw new Error("custom party: the package snapshot is missing after it was applied");
  await writeAdmission(tx, eventId, build, {
    foodLineIds: build.food.map((f) => f.lineId.toLowerCase()),
    bookingHash: customBuildHash(build),
  });
  await writeLines(tx, { eventId, snapshotId, build, programmes: input.programmes });

  if (build.food.length > 0) {
    if (!input.writers) throw new Error("custom party: the kitchen plan's writers were not handed to the party booking");
    const outcome = await applyTillKitchenEdit(
      kitchenDbOn(tx),
      input.writers,
      { id: eventId, tenantId },
      {
        id: eventId,
        editedAt: new Date().toISOString(),
        by: { name: input.createdByName.trim().slice(0, 200), role: "Booking at the POS" },
        changes: build.food.map((f) => ({
          op: "add" as const,
          id: f.lineId.toLowerCase(),
          list: f.list,
          name: f.name,
          productCode: f.productCode,
          unitPriceSatang: f.unitSatang,
          qty: f.quantity,
          note: f.note ?? null,
        })),
      },
    );
    if (!outcome.ok) throw new CustomPartyRefusal(refuse(outcome.status === 404 ? 404 : 409, outcome.error, outcome.message));
  }
}

/** Checks a build against the party's template before anything is written. */
export async function checkCustomPartyBuild(
  tx: PoolClient,
  tenantId: string,
  templateId: string,
  build: CustomPartyBuild,
): Promise<{ ok: true; programmes: Map<string, { name: string; description: string | null; duration_minutes: number | null; updated_at: Date }> } | ReturnType<typeof refuse>> {
  const problem = customBuildProblem(build);
  if (problem) return problem;
  const catalogue = await catalogueOf(tx, tenantId, templateId, build);
  if (!catalogue.ok) return catalogue;
  return { ok: true, programmes: catalogue.programmes };
}

// --- Reading the lines back (7.3) -------------------------------------------

export interface CustomPartyRead {
  custom: {
    guestRate: string;
    rateMode: "weekday" | "weekend";
    /** SCRUM-1218: both null on a party with no admission lines. */
    kids: { lineId: string; ticketPackageId: string; name: string; quantity: number; unitSatang: number; priceBasis: string; catalogueUnitSatang: number | null; priceSetByName: string | null } | null;
    adults: {
      lineId: string;
      name: string;
      quantity: number;
      unitSatang: number;
      priceBasis: string;
      catalogueUnitSatang: number | null;
      freePerKid: number;
      included: number;
      priceSetByName: string | null;
    } | null;
    socksFree: number;
    items: {
      lineId: string;
      category: string;
      sourceKind: string;
      sourceRef: string | null;
      label: string;
      quantity: number;
      unitSatang: number;
      priceBasis: string;
      catalogueUnitSatang: number | null;
      note: string | null;
      priceSetByName: string | null;
    }[];
    programmes: { lineId: string; templateId: string | null; name: string; unitSatang: number; priceBasis: string; catalogueUnitSatang: number | null; note: string | null; priceSetByName: string | null }[];
    food: { lineId: string; list: "food" | "bar"; name: string; productCode: string | null; quantity: number; unitSatang: number; note: string | null }[];
  };
}

type Held = Record<string, any>;
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** A food line of the kitchen plan, by its till line id; its price is kept in baht there. */
function foodLineOf(kitchen: { menus: unknown } | null, bar: { items: unknown } | null, lineId: string): CustomPartyRead["custom"]["food"][number] | null {
  const want = `till_${lineId.toLowerCase()}`;
  const menus = kitchen?.menus && typeof kitchen.menus === "object" ? (kitchen.menus as Record<string, unknown>) : {};
  const lists: { list: "food" | "bar"; lines: Held[] }[] = [
    { list: "food", lines: kitchenLinesOf(menus.kids) as Held[] },
    { list: "food", lines: kitchenLinesOf(menus.adults) as Held[] },
    { list: "bar", lines: kitchenLinesOf(bar?.items) as Held[] },
  ];
  for (const { list, lines } of lists) {
    const line = lines.find((l) => typeof l.id === "string" && l.id.toLowerCase() === want);
    if (!line) continue;
    return {
      lineId: lineId.toLowerCase(),
      list,
      name: str(line.itemName) ?? "",
      productCode: str(line.productCode),
      quantity: Math.max(1, Math.round(num(line.quantity, 1))),
      unitSatang: typeof line.price === "number" && Number.isFinite(line.price) ? Math.round(line.price * 100) : 0,
      note: str(line.notes),
    };
  }
  return null;
}

/** The party's lines as its rows hold them now; null when it is not a Custom Party. */
export async function readCustomPartyRows(db: Pool | PoolClient, eventId: string): Promise<(CustomPartyRead & { bookingHash: string | null; snapshotId: string }) | null> {
  const { rows } = await db.query<{
    snapshot_id: string;
    custom_party: Held | null;
    adults_included: number | null;
    socks_included: number | null;
    extra_child_weekday: number | null;
    extra_adult_weekday: number | null;
    num_children: number | null;
    num_adults: number | null;
  }>(
    `select s.id::text as snapshot_id, s.custom_party, s.adults_included, s.socks_included,
            s.extra_child_weekday, s.extra_adult_weekday, e.num_children, e.num_adults
       from beo_package_snapshots s
       join core_events e on e.id = s.event_id
      where s.event_id = $1 and s.custom_party is not null`,
    [eventId],
  );
  const row = rows[0];
  if (!row || !row.custom_party) return null;
  const cp = row.custom_party;
  const kids: Held = cp.kids ?? {};
  const adults: Held = cp.adults ?? {};
  const { rows: items } = await db.query<Held>(
    `select pos_line_id::text as line_id, line_category, source_kind, source_ref, label, qty, unit_price,
            price_basis, catalogue_unit_price, notes, price_set_by_name
       from beo_package_snapshot_items
      where snapshot_id = $1 and pos_line_id is not null
      order by sort_order, created_at, id`,
    [row.snapshot_id],
  );
  const { rows: programmes } = await db.query<Held>(
    `select pos_line_id::text as line_id, template_id::text as template_id, name, price, price_basis,
            catalogue_unit_price, notes, price_set_by_name
       from beo_entertainment_selections
      where event_id = $1 and pos_line_id is not null
      order by sort_order, created_at, id`,
    [eventId],
  );
  const foodIds: string[] = Array.isArray(cp.foodLineIds) ? cp.foodLineIds.filter((id: unknown): id is string => typeof id === "string") : [];
  const [{ rows: kitchen }, { rows: bar }] = foodIds.length
    ? await Promise.all([
        db.query<{ menus: unknown }>(`select menus from beo_kitchen_plans where event_id = $1`, [eventId]),
        db.query<{ items: unknown }>(`select items from beo_bar_plans where event_id = $1`, [eventId]),
      ])
    : [{ rows: [] as { menus: unknown }[] }, { rows: [] as { items: unknown }[] }];
  const food = foodIds.map((id) => foodLineOf(kitchen[0] ?? null, bar[0] ?? null, id)).filter((l): l is NonNullable<typeof l> => l !== null);

  const adultsQty = num(row.num_adults);
  // SCRUM-1218: a party booked with no admission lines reads back with none.
  const admitted = customPartyHasAdmission(cp);
  return {
    snapshotId: row.snapshot_id,
    bookingHash: typeof cp.bookingHash === "string" ? cp.bookingHash : null,
    custom: {
      guestRate: String(cp.guestRate ?? ""),
      rateMode: cp.rateMode === "weekend" ? "weekend" : "weekday",
      kids: admitted
        ? {
            lineId: String(kids.lineId ?? ""),
            ticketPackageId: String(kids.ticketPackageId ?? ""),
            name: String(kids.name ?? ""),
            quantity: num(row.num_children),
            unitSatang: num(row.extra_child_weekday, num(kids.unitSatang)),
            priceBasis: String(kids.priceBasis ?? "catalogue"),
            catalogueUnitSatang: typeof kids.catalogueUnitSatang === "number" ? kids.catalogueUnitSatang : null,
            priceSetByName: str(kids.priceSetByName),
          }
        : null,
      adults: admitted
        ? {
            lineId: String(adults.lineId ?? ""),
            name: String(adults.name ?? ""),
            quantity: adultsQty,
            unitSatang: num(row.extra_adult_weekday, num(adults.unitSatang)),
            priceBasis: String(adults.priceBasis ?? "catalogue"),
            catalogueUnitSatang: typeof adults.catalogueUnitSatang === "number" ? adults.catalogueUnitSatang : null,
            freePerKid: num(adults.freePerKid),
            included: Math.min(num(row.adults_included), adultsQty),
            priceSetByName: str(adults.priceSetByName),
          }
        : null,
      socksFree: Math.max(0, num(row.socks_included)),
      items: items.map((i) => ({
        lineId: i.line_id,
        category: String(i.line_category ?? "other"),
        sourceKind: String(i.source_kind ?? "typed"),
        sourceRef: str(i.source_ref),
        label: String(i.label),
        quantity: num(i.qty),
        unitSatang: num(i.unit_price),
        priceBasis: String(i.price_basis ?? "agreed"),
        catalogueUnitSatang: typeof i.catalogue_unit_price === "number" ? i.catalogue_unit_price : null,
        note: str(i.notes),
        priceSetByName: str(i.price_set_by_name),
      })),
      programmes: programmes.map((p) => ({
        lineId: p.line_id,
        templateId: str(p.template_id),
        name: String(p.name),
        unitSatang: num(p.price),
        priceBasis: String(p.price_basis ?? "agreed"),
        catalogueUnitSatang: typeof p.catalogue_unit_price === "number" ? p.catalogue_unit_price : null,
        note: str(p.notes),
        priceSetByName: str(p.price_set_by_name),
      })),
      food,
    },
  };
}

async function tenantEventOf(db: Pool | PoolClient, tenantId: string, eventId: string): Promise<{ id: string; title: string; branch_id: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return null;
  const { rows } = await db.query<{ id: string; title: string; branch_id: string }>(
    `select id::text as id, title, branch_id from core_events where id = $1 and tenant_id = $2 and not is_archived`,
    [eventId, tenantId],
  );
  return rows[0] ?? null;
}

/** `GET /api/directory/party-bookings/:id/custom-lines` (7.3). */
export async function readCustomPartyLines(pool: Pool, tenantId: string, eventId: string): Promise<Outcome<CustomPartyRead>> {
  const event = await tenantEventOf(pool, tenantId, eventId);
  if (!event) return refuse(404, "event_not_found", "Event not found");
  const held = await readCustomPartyRows(pool, event.id);
  if (!held) return refuse(404, "not_custom_party", "This party is not a Custom Party");
  return { ok: true, status: 200, body: { custom: held.custom } };
}

// --- Changing the lines (7.5) -------------------------------------------------

/**
 * `PUT /api/directory/party-bookings/:id/custom-lines`: the party's whole set
 * of lines but its food after a change at the till, in one transaction under
 * the kitchen plan's lock (the lock every BEO writer of the party takes). Only
 * rows that carry a `pos_line_id` are upserted or removed; the BEO's own rows
 * are never touched. The change id is kept on the BEO's activity row that says
 * who changed it: the same id again answers the party as it stands, another
 * change under it is refused `id_in_use`. Whether the bill is already settled
 * is the platform's to know: it refuses before it calls.
 */
export async function changeCustomPartyLines(
  pool: Pool,
  tenantId: string,
  eventId: string,
  body: CustomPartyChangeBody,
): Promise<Outcome<CustomPartyRead>> {
  const { food: _food, ...rest } = body.custom;
  const build: CustomPartyBuild = { ...rest, food: [] };
  const hash = customBuildHash({ custom: build, by: body.by });
  try {
    return await inTransaction(pool, async (tx) => {
      const event = await tenantEventOf(tx, tenantId, eventId);
      if (!event) return refuse(404, "event_not_found", "Event not found");
      await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [event.id]);

      const { rows: seen } = await tx.query<{ metadata_json: string | null }>(
        `select metadata_json from activity_log
          where tenant_id = $1 and activity_type = $2 and metadata_json like $3
          limit 1`,
        [tenantId, CUSTOM_PARTY_LINES_ACTIVITY, `%"changeId":"${body.changeId.toLowerCase()}"%`],
      );
      if (seen[0]) {
        let held: { eventId?: unknown; requestHash?: unknown } = {};
        try {
          held = JSON.parse(seen[0].metadata_json ?? "{}");
        } catch {
          held = {};
        }
        if (held.eventId !== event.id || held.requestHash !== hash) {
          return refuse(409, "id_in_use", "That change id already belongs to another change of a party's lines.");
        }
        const now = await readCustomPartyRows(tx, event.id);
        if (!now) return refuse(404, "not_custom_party", "This party is not a Custom Party");
        return { ok: true, status: 200, body: { custom: now.custom } };
      }

      const before = await readCustomPartyRows(tx, event.id);
      if (!before) return refuse(404, "not_custom_party", "This party is not a Custom Party");
      const { rows: snap } = await tx.query<{ template_id: string | null }>(
        `select template_id::text as template_id from beo_package_snapshots where id = $1`,
        [before.snapshotId],
      );
      const checked = await checkCustomPartyBuild(tx, tenantId, snap[0]?.template_id ?? "00000000-0000-0000-0000-000000000000", build);
      if (!checked.ok) return checked;

      await writeAdmission(tx, event.id, build, {
        foodLineIds: before.custom.food.map((f) => f.lineId),
        bookingHash: before.bookingHash ?? "",
      });
      await writeLines(tx, { eventId: event.id, snapshotId: before.snapshotId, build, programmes: checked.programmes });
      const after = await readCustomPartyRows(tx, event.id);
      await tx.query(
        `insert into activity_log (tenant_id, branch_id, activity_type, summary_text, metadata_json, created_by)
         values ($1, $2, $3, $4, $5, null)`,
        [
          tenantId,
          event.branch_id,
          CUSTOM_PARTY_LINES_ACTIVITY,
          `Lines of the Custom Party "${event.title}" changed at the POS by ${body.by.name}`.slice(0, 2000),
          JSON.stringify({ changeId: body.changeId.toLowerCase(), eventId: event.id, requestHash: hash, by: body.by }),
        ],
      );
      return { ok: true, status: 200, body: { custom: after!.custom } };
    });
  } catch (error) {
    if (error instanceof CustomPartyRefusal) return error.outcome;
    throw error;
  }
}

// --- The programmes a till offers (7.4) --------------------------------------

export interface EntertainmentOption {
  templateId: string;
  name: string;
  category: string | null;
  unitSatang: number;
  unit: string | null;
  priceIsFrom: boolean;
  durationMinutes: number | null;
  maxKids: number | null;
  extraChildSatang: number | null;
}

/** `GET /api/directory/entertainment-options`: the park group's active programmes, in the settings' order. */
export async function listEntertainmentOptions(pool: Pool, tenantId: string): Promise<Outcome<{ options: EntertainmentOption[] }>> {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    category: string | null;
    default_price: number;
    unit: string | null;
    price_is_from: boolean;
    duration_minutes: number | null;
    max_kids: number | null;
    extra_child_price: number | null;
  }>(
    `select id::text as id, name, category, default_price, unit, price_is_from, duration_minutes, max_kids, extra_child_price
       from entertainment_package_templates
      where tenant_id = $1 and is_active
      order by sort_order, name, id`,
    [tenantId],
  );
  return {
    ok: true,
    status: 200,
    body: {
      options: rows.map((r) => ({
        templateId: r.id,
        name: r.name,
        category: r.category,
        unitSatang: r.default_price,
        unit: r.unit,
        priceIsFrom: r.price_is_from,
        durationMinutes: r.duration_minutes,
        maxKids: r.max_kids,
        extraChildSatang: r.extra_child_price,
      })),
    },
  };
}

// --- The BEO's corrections (D6.2, D6.3) ----------------------------------------

/**
 * A BEO change of a Custom Party line's price makes it an agreed price set by
 * the BEO user (D6.3); a line the POS did not build, or a change that leaves
 * the price as it was, keeps its basis.
 */
export function beoPriceBasisChange(
  row: { posLineId: string | null; price: number },
  nextPrice: unknown,
  byName: string,
): { priceBasis: "agreed"; priceSetByName: string } | null {
  if (!row.posLineId) return null;
  if (typeof nextPrice !== "number" || !Number.isFinite(nextPrice) || nextPrice === row.price) return null;
  return { priceBasis: "agreed", priceSetByName: byName.trim().slice(0, 200) || "BEO" };
}

export const CUSTOM_PARTY_BUILT_AT_POS = "This Custom Party was built at the POS. Change its lines there.";
