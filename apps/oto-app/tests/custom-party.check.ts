// seed: its own — two ZZ TEST park groups, made here and removed afterwards.
// Not a Playwright file: it mounts the directory routes and the BEO's package
// routes on a bare server and needs a database whose otoapp schema the app's
// migrator has built.
//
// SCRUM-1200 — the Custom Party booked at a till (CUSTOM_PARTY_CONTRACT.md;
// migration 0076):
//   - create with lines of every category: admission on the snapshot (the
//     free adults as adults_included, never more than the adults booked),
//     decoration / reservation / shop / typed lines as snapshot items (a free
//     one included at ฿0), programmes as entertainment selections, food and
//     drinks as kitchen-plan EXTRA lines with their prices, the counts on the
//     party, its title, `custom_party`, all in one transaction;
//   - refusals write nothing: a build with a fixed package, a Custom Party
//     with no build, a line sent twice, a "free" line with a price, a line of
//     another package, a programme of another park group;
//   - a replay is one party; the same id with another build is id_in_use;
//   - agreed prices are kept when the catalogue changes;
//   - the packages list names the Custom Party and its add-ons;
//   - Change lines upserts and removes only the POS's own rows, once per
//     change id, with a BEO activity row; read-back of the lines;
//   - the BEO: a price changed there becomes an agreed price by its user;
//     applying or removing the package is refused on a Custom Party only;
//   - the programmes a till offers; every new route needs an events:write key;
//   - the set-up script: created once, a second run changes nothing, a park
//     group with another per-party package is refused;
//   - SCRUM-1218, admission optional: a party with no admission lines keeps
//     the booking's counts, its snapshot carries no free adult and ฿0 for an
//     extra child and an extra adult, it reads back with no admission and
//     shows cleanly in the BEO's package total; Change lines adds the pair
//     and takes it off again (the counts stay); half a pair is refused; AI
//     Fill writes such a party's counts.
//
// Run from apps/oto-app: DATABASE_URL=<migrated scratch> npx tsx tests/custom-party.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import pg from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("custom-party.check: DATABASE_URL is not set");
  process.exit(2);
}
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1200-custom";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
process.env.LOG_LEVEL ??= "warn";

const beoRoutes = await import("../server/beo-routes");
const { registerBirthdayPackageRoutes } = await import("../server/birthday-package-routes");
const { directoryPartyBookingRouter } = await import("../server/directory/partyBookingRoutes");
const { directoryCustomPartyRouter } = await import("../server/directory/customPartyRoutes");
const { generateDirectoryKey, hashDirectoryKey } = await import("../server/directory/clientAuth");
const { bookingTitleOf } = await import("../server/directory/partyBookings");
const { customBuildProblem, customBuildTotalSatang, customPartyBuildSchema, customPartyHasAdmission } = await import("../server/directory/customPartyLines");
const { partyPackageTotal, partyPackageTotalLines } = await import("../shared/partyPackageTotal");
const { customLineBasisWords } = await import("../shared/customPartyLine");
const { pool: appDbPool, db: appDb } = await import("../server/db");
const { approveBeoAiFill } = await import("../server/lib/beoAiApprove");
const { beoReviewState } = await import("../server/lib/beoReviewState");
const { BeoAiApproveBodySchema } = await import("../shared/beoAiFill");
const { approvalResultWords } = await import("../client/src/lib/beo-ai-review");
// @ts-expect-error -- plain JavaScript set-up script, no declarations
const setup = (await import("../../../tools/data/custom-party-setup.mjs")) as {
  setUpCustomParty: (client: pg.PoolClient, input: { tenantId: string }) => Promise<{ refused: string | null; plan: string[]; templateId?: string }>;
  CUSTOM_PARTY_ADD_ONS: readonly { label: string; default_unit_price: number }[];
};

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 6 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are read field by field below
const q = async <T extends pg.QueryResultRow = Record<string, any>>(text: string, params: unknown[] = []) => (await pool.query<T>(text, params)).rows;
const results: Record<string, boolean> = {};
const failures: Record<string, string> = {};
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results[name] = true;
  } catch (error) {
    results[name] = false;
    failures[name] = error instanceof Error ? `${error.message}\n${error.stack ?? ""}`.slice(0, 2000) : String(error);
  }
}

const run = randomUUID().slice(0, 8);
const tenants = { park: randomUUID(), other: randomUUID(), setup: randomUUID(), clash: randomUUID() };
const appBranch = randomUUID();
const otherBranch = randomUUID();
const coreBranch = randomUUID();
const otherCoreBranch = randomUUID();
const manager = randomUUID();
const keys = { park: generateDirectoryKey(), other: generateDirectoryKey(), noScope: generateDirectoryKey() };
const tpl = { custom: randomUUID(), fixed: randomUUID(), otherCustom: randomUUID() };
const line = { classic: randomUUID(), pro: randomUUID(), table: randomUUID(), adultTable: randomUUID(), fixedAddOn: randomUUID() };
const prog = { magic: randomUUID(), slime: randomUUID(), inactive: randomUUID(), foreign: randomUUID() };
const DAY = "2099-07-18";

function fakeAuth(req: Request, _res: Response, next: NextFunction) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the routes read the session's user off the request
  const r = req as any;
  r.isAuthenticated = () => true;
  r.user = { id: manager, tenantId: tenants.park, role: "manager" };
  r.userWithAccess = {
    id: manager, tenantId: tenants.park, isActive: true, role: "manager", fullName: "ZZ TEST Manager", preferredName: null,
    hasAllBranchesAccess: false, allowedBranchIds: [appBranch],
  };
  next();
}

let server: Server | undefined;
let base = "";
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = { authorization: `Bearer ${keys.park}` }) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}
const beo = (method: string, path: string, body?: unknown) => call(method, path, body, { "x-test-as": "manager" });

const ids = () => ({
  kids: randomUUID(), adults: randomUUID(), classic: randomUUID(), adultTable: randomUUID(), balloons: randomUUID(), freeSocksBag: randomUUID(),
  typed: randomUUID(), magic: randomUUID(), upgrade: randomUUID(), pizza: randomUUID(), juice: randomUUID(),
});

/** A Custom Party with a line of every category, as the platform sends it priced (7.2). */
function customBuild(l: ReturnType<typeof ids>, over: Record<string, unknown> = {}) {
  return {
    guestRate: "thai",
    rateMode: "weekend",
    kids: { lineId: l.kids, ticketPackageId: randomUUIDFixed, name: "Full Day Pass", quantity: 10, unitSatang: 72000, priceBasis: "catalogue", catalogueUnitSatang: 72000, priceSetByName: null },
    adults: { lineId: l.adults, name: "Adult entry", quantity: 15, unitSatang: 50000, priceBasis: "catalogue", catalogueUnitSatang: 50000, freePerKid: 1, included: 10, priceSetByName: null },
    socksFree: 10,
    items: [
      { lineId: l.classic, category: "decoration", sourceKind: "package_line_template", sourceRef: line.classic, label: "Decoration Classic", quantity: 1, unitSatang: 400000, priceBasis: "catalogue", catalogueUnitSatang: 400000, note: null, priceSetByName: null },
      { lineId: l.adultTable, category: "reservation", sourceKind: "package_line_template", sourceRef: line.adultTable, label: "Adult Table", quantity: 1, unitSatang: 450000, priceBasis: "agreed", catalogueUnitSatang: 500000, note: "up to 10 adults", priceSetByName: "ZZ TEST Reception" },
      { lineId: l.balloons, category: "shop", sourceKind: "shop_product", sourceRef: "zz-shop-balloon", label: "ZZ TEST Balloon", quantity: 5, unitSatang: 5000, priceBasis: "catalogue", catalogueUnitSatang: 5000, note: null, priceSetByName: null },
      { lineId: l.freeSocksBag, category: "shop", sourceKind: "shop_product", sourceRef: "zz-shop-bag", label: "ZZ TEST Party bag", quantity: 10, unitSatang: 0, priceBasis: "free", catalogueUnitSatang: 9000, note: null, priceSetByName: "ZZ TEST Reception" },
      { lineId: l.typed, category: "other", sourceKind: "typed", sourceRef: null, label: "ZZ TEST Photo corner", quantity: 1, unitSatang: 100000, priceBasis: "agreed", catalogueUnitSatang: null, note: "as agreed", priceSetByName: "ZZ TEST Reception" },
    ],
    programmes: [
      { lineId: l.magic, templateId: prog.magic, name: "ZZ TEST Magic show", unitSatang: 300000, priceBasis: "catalogue", catalogueUnitSatang: 300000, note: null, priceSetByName: null },
      { lineId: l.upgrade, templateId: prog.slime, name: "ZZ TEST Slime workshop", unitSatang: 250000, priceBasis: "agreed", catalogueUnitSatang: 200000, note: "12 kids", priceSetByName: "ZZ TEST Reception" },
    ],
    food: [
      { lineId: l.pizza, list: "food", name: "ZZ TEST Margherita", productCode: "CF-24", quantity: 3, unitSatang: 25000, note: null },
      { lineId: l.juice, list: "bar", name: "ZZ TEST Orange juice", productCode: "BR-01", quantity: 10, unitSatang: 6000, note: "no ice" },
    ],
    ...over,
  };
}
const randomUUIDFixed = randomUUID();

const booking = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  coreBranchId: coreBranch,
  eventDate: DAY,
  startTime: "11:00",
  packageTemplateId: tpl.custom,
  contactPhone: "+66800000002",
  hostName: "ZZ TEST Host",
  childName: "ZZ TEST Nok",
  kids: 1,
  adults: 1,
  note: null,
  guestOrdersPaidBy: "host_pays",
  createdByName: "ZZ TEST Reception",
  ...over,
});

const eventCount = async (tenantId = tenants.park) => Number((await q(`select count(*)::int as n from core_events where tenant_id = $1`, [tenantId]))[0]!.n);

try {
  await q(`insert into tenants (id, name, slug) values ($1, $5, $6), ($2, $7, $8), ($3, $9, $10), ($4, $11, $12)`, [
    tenants.park, tenants.other, tenants.setup, tenants.clash,
    `ZZ TEST 1200c park ${run}`, `zz-1200c-park-${run}`, `ZZ TEST 1200c other ${run}`, `zz-1200c-other-${run}`,
    `ZZ TEST 1200c setup ${run}`, `zz-1200c-setup-${run}`, `ZZ TEST 1200c clash ${run}`, `zz-1200c-clash-${run}`,
  ]);
  await q(
    `insert into branches (id, tenant_id, name, address, core_branch_id)
     values ($1, $2, 'ZZ TEST 1200c park', 'Phuket', $3), ($4, $5, 'ZZ TEST 1200c other', 'Phuket', $6)`,
    [appBranch, tenants.park, coreBranch, otherBranch, tenants.other, otherCoreBranch],
  );
  await q("insert into users (id, email, password, full_name, role, is_active, must_change_password) values ($1, $2, 'x', 'ZZ TEST Manager', 'manager', true, false)", [
    manager, `zz-1200c-${run}@example.com`,
  ]);
  await q(
    `insert into birthday_package_templates
       (id, tenant_id, name, is_active, pricing_mode, base_price, price_weekday, price_weekend, kids_included, adults_included,
        socks_included, hours, sort_order, branch_id)
     values ($1, $4, 'Custom Party', true, 'custom', 0, 0, 0, 0, 0, 0, 3, 5, null),
            ($2, $4, 'ZZ TEST Party 10', true, 'fixed', 1000000, 1200000, 1500000, 10, 10, 10, 2, 1, null),
            ($3, $5, 'ZZ TEST other custom', true, 'custom', 0, 0, 0, 0, 0, 0, 3, 0, null)`,
    [tpl.custom, tpl.fixed, tpl.otherCustom, tenants.park, tenants.other],
  );
  await q(
    `insert into package_line_item_templates
       (id, package_template_id, category, label, description, qty_default, included, default_unit_price, billable_by_default, sort_order)
     values ($1, $6, 'decoration', 'Decoration Classic', null, 0, false, 400000, true, 0),
            ($2, $6, 'decoration', 'Decoration PRO', null, 0, false, 890000, true, 1),
            ($3, $6, 'reservation', 'Table Reservation', null, 0, false, 300000, true, 2),
            ($4, $6, 'reservation', 'Adult Table', 'up to 10 adults', 0, false, 500000, true, 4),
            ($5, $7, 'other', 'ZZ TEST fixed add-on', null, 0, false, 100000, true, 0)`,
    [line.classic, line.pro, line.table, line.adultTable, line.fixedAddOn, tpl.custom, tpl.fixed],
  );
  await q(
    `insert into entertainment_package_templates (id, tenant_id, name, default_price, category, is_active, sort_order, unit, price_is_from, duration_minutes, max_kids, extra_child_price)
     values ($1, $5, 'ZZ TEST Magic show', 300000, 'show', true, 0, 'session', false, 30, 20, 10000),
            ($2, $5, 'ZZ TEST Slime workshop', 200000, 'workshop', true, 1, 'session', true, 45, 12, null),
            ($3, $5, 'ZZ TEST Old show', 100000, 'show', false, 2, null, false, null, null, null),
            ($4, $6, 'ZZ TEST Other group show', 100000, 'show', true, 0, null, false, null, null, null)`,
    [prog.magic, prog.slime, prog.inactive, prog.foreign, tenants.park, tenants.other],
  );
  const client = (key: string, tenant: string, scopes: string[]) =>
    q(`insert into directory_clients (tenant_id, name, key_hash, scopes, is_active) values ($1, $2, $3, $4, true)`, [tenant, `ZZ TEST 1200c ${run}`, hashDirectoryKey(key), scopes]);
  await client(keys.park, tenants.park, ["events:write"]);
  await client(keys.other, tenants.other, ["events:write"]);
  await client(keys.noScope, tenants.park, []);

  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use((req, res, next) => (req.get("x-test-as") ? fakeAuth(req, res, next) : next()));
  registerBirthdayPackageRoutes(app);
  app.use(
    directoryPartyBookingRouter(appDbPool, {
      writers: {
        lockKitchenPlanMutation: beoRoutes.lockKitchenPlanMutation,
        kitchenPlanDbDataOf: beoRoutes.kitchenPlanDbDataOf,
        writeKitchenPlanRow: beoRoutes.writeKitchenPlanRow,
        barPlanDbDataOf: beoRoutes.barPlanDbDataOf,
        writeBarPlanRow: beoRoutes.writeBarPlanRow,
      },
    }),
  );
  app.use(directoryCustomPartyRouter(appDbPool));
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ error: "Internal server error", message: err.message });
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const l = ids();
  const made = booking();
  let fixedPartyId = "";

  await check("routesGuarded", async () => {
    const someId = randomUUID();
    for (const [method, path, body] of [
      ["GET", `/api/directory/party-bookings/${someId}/custom-lines`, undefined],
      ["PUT", `/api/directory/party-bookings/${someId}/custom-lines`, { changeId: randomUUID(), custom: customBuild(ids(), { food: undefined }), by: { name: "ZZ" } }],
      ["GET", "/api/directory/entertainment-options", undefined],
    ] as const) {
      assert.equal((await call(method, path, body, {})).status, 401, `${method} ${path} without a key`);
      assert.equal((await call(method, path, body, { authorization: `Bearer ${keys.noScope}` })).status, 403, `${method} ${path} without events:write`);
    }
  });

  await check("refusalsWriteNothing", async () => {
    const tries: [Record<string, unknown>, number, string][] = [
      [booking({ packageTemplateId: tpl.fixed, custom: customBuild(ids()) }), 422, "custom_not_custom_package"],
      [booking(), 422, "custom_build_required"],
      [booking({ custom: customBuild(l, { items: [customBuild(l).items[0], customBuild(l).items[0]] }) }), 422, "custom_line_invalid"],
      [booking({ custom: customBuild(ids(), { items: [{ ...customBuild(l).items[3], unitSatang: 9000 }] }) }), 422, "custom_line_invalid"],
      [booking({ custom: customBuild(ids(), { items: [{ ...customBuild(l).items[0], lineId: randomUUID(), sourceRef: line.fixedAddOn }] }) }), 422, "custom_line_invalid"],
      [booking({ custom: customBuild(ids(), { programmes: [{ ...customBuild(l).programmes[0], lineId: randomUUID(), templateId: prog.foreign }] }) }), 422, "custom_line_invalid"],
    ];
    for (const [body, status, error] of tries) {
      const res = await call("POST", "/api/directory/party-bookings", body);
      assert.equal(res.status, status, JSON.stringify(res.body));
      assert.equal(res.body.error, error);
    }
    const strangeShape = await call("POST", "/api/directory/party-bookings", booking({ custom: { ...customBuild(ids()), surprise: 1 } }));
    assert.equal(strangeShape.status, 400, "the build is strict");
    assert.equal(await eventCount(), 0, "nothing written by any refusal");
  });

  await check("createEveryCategory", async () => {
    const res = await call("POST", "/api/directory/party-bookings", { ...made, custom: customBuild(l) });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.event.packageName, "Custom Party");
    const [event] = await q(`select title, num_children, num_adults, event_type::text as event_type from core_events where id = $1`, [made.id]);
    assert.deepEqual(event, { title: "ZZ TEST Nok's Custom Party", num_children: 10, num_adults: 15, event_type: "birthday" }, "the counts are the admission quantities");
    const [snap] = await q(`select * from beo_package_snapshots where event_id = $1`, [made.id]);
    assert.equal(snap!.package_name, "Custom Party");
    assert.equal(snap!.base_price, 0, "the package fee is never charged");
    assert.deepEqual(
      [snap!.kids_included, snap!.adults_included, snap!.socks_included, snap!.extra_child_weekday, snap!.extra_child_weekend, snap!.extra_adult_weekday, snap!.extra_adult_weekend],
      [0, 10, 10, 72000, 72000, 50000, 50000],
      "admission on the snapshot: every kid an extra child, the free adults included",
    );
    assert.equal(snap!.custom_party.guestRate, "thai");
    assert.equal(snap!.custom_party.kids.ticketPackageId, randomUUIDFixed);
    assert.deepEqual(snap!.custom_party.foodLineIds, [l.pizza, l.juice]);

    const items = await q(`select * from beo_package_snapshot_items where snapshot_id = $1 order by sort_order`, [snap!.id]);
    const mine = items.filter((i) => i.pos_line_id);
    assert.equal(mine.length, 5, "one item per decoration, reservation, shop and typed line");
    const byLine = new Map(mine.map((i) => [i.pos_line_id, i]));
    assert.equal(byLine.get(l.classic)!.source_template_line_item_id, line.classic, "a template line names its source");
    assert.equal(byLine.get(l.classic)!.included, false);
    assert.equal(byLine.get(l.classic)!.billable, true);
    assert.equal(byLine.get(l.adultTable)!.unit_price, 450000, "the agreed price is kept");
    assert.equal(byLine.get(l.adultTable)!.price_basis, "agreed");
    assert.equal(byLine.get(l.adultTable)!.catalogue_unit_price, 500000);
    assert.equal(byLine.get(l.adultTable)!.price_set_by_name, "ZZ TEST Reception");
    assert.deepEqual([byLine.get(l.freeSocksBag)!.included, byLine.get(l.freeSocksBag)!.unit_price, byLine.get(l.freeSocksBag)!.price_basis], [true, 0, "free"], "free as agreed: included at ฿0");
    assert.deepEqual([byLine.get(l.typed)!.source_kind, byLine.get(l.typed)!.source_ref, byLine.get(l.typed)!.line_category], ["typed", null, "other"]);
    assert.equal(byLine.get(l.balloons)!.qty, 5);
    assert.equal(items.filter((i) => !i.pos_line_id).length, 4, "the package's own add-on lines are copied as on any party, at quantity 0");
    assert.ok(items.filter((i) => !i.pos_line_id).every((i) => i.qty === 0));

    const selections = await q(`select * from beo_entertainment_selections where event_id = $1 order by sort_order`, [made.id]);
    assert.deepEqual(
      selections.map((s) => [s.pos_line_id, s.template_id, s.name, s.price, s.price_basis, s.billable]),
      [
        [l.magic, prog.magic, "ZZ TEST Magic show", 300000, "catalogue", true],
        [l.upgrade, prog.slime, "ZZ TEST Slime workshop", 250000, "agreed", true],
      ],
    );
    assert.equal(selections[0]!.duration_minutes, 30, "the programme's own details are copied");

    const [kitchen] = await q(`select menus from beo_kitchen_plans where event_id = $1`, [made.id]);
    const kids = (kitchen!.menus.kids ?? []) as Record<string, unknown>[];
    const pizza = kids.find((k) => k.id === `till_${l.pizza}`);
    assert.ok(pizza, "the food line is an EXTRA line of the kitchen plan");
    assert.deepEqual([pizza!.itemName, pizza!.quantity, pizza!.price, pizza!.productCode, pizza!.chargeApproved], ["ZZ TEST Margherita", 3, 250, "CF-24", true]);
    const [bar] = await q(`select items from beo_bar_plans where event_id = $1`, [made.id]);
    const juice = (bar!.items as Record<string, unknown>[]).find((k) => k.id === `till_${l.juice}`);
    assert.deepEqual([juice!.itemName, juice!.quantity, juice!.price, juice!.notes], ["ZZ TEST Orange juice", 10, 60, "no ice"]);
    const activity = await q(`select summary_text from activity_log where tenant_id = $1 and activity_type = 'beo_kitchen_plan_till_edit'`, [tenants.park]);
    assert.equal(activity.length, 1);
    assert.match(activity[0]!.summary_text, /ZZ TEST Reception \(Booking at the POS\)/);
  });

  await check("freeAdultsNeverMoreThanBooked", async () => {
    const few = booking({ startTime: "15:00", childName: "ZZ TEST Few" });
    const build = customBuild(ids(), {
      adults: { ...customBuild(l).adults, lineId: randomUUID(), quantity: 3, included: 10 },
      food: [],
    });
    const res = await call("POST", "/api/directory/party-bookings", { ...few, custom: build });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const [snap] = await q(`select adults_included from beo_package_snapshots where event_id = $1`, [few.id]);
    assert.equal(snap!.adults_included, 3, "three adults booked: three free at most");
  });

  await check("replay", async () => {
    const again = await call("POST", "/api/directory/party-bookings", { ...made, custom: customBuild(l) });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.replayed, true);
    assert.equal(Number((await q(`select count(*)::int as n from beo_entertainment_selections where event_id = $1`, [made.id]))[0]!.n), 2, "nothing written twice");
    const other = customBuild(l);
    other.items[1] = { ...other.items[1]!, unitSatang: 400000 };
    const taken = await call("POST", "/api/directory/party-bookings", { ...made, custom: other });
    assert.equal(taken.status, 409, JSON.stringify(taken.body));
    assert.equal(taken.body.error, "id_in_use");
  });

  await check("agreedPricesKeptWhenTheCatalogueChanges", async () => {
    await q(`update package_line_item_templates set default_unit_price = 550000 where id = $1`, [line.classic]);
    await q(`update entertainment_package_templates set default_price = 350000 where id = $1`, [prog.magic]);
    const res = await call("GET", `/api/directory/party-bookings/${made.id}/custom-lines`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const items = new Map((res.body.custom.items as { lineId: string; unitSatang: number }[]).map((i) => [i.lineId, i.unitSatang]));
    assert.equal(items.get(l.classic), 400000, "the booked price, not the catalogue's new one");
    assert.equal(res.body.custom.programmes[0].unitSatang, 300000);
  });

  await check("packagesList", async () => {
    const res = await call("GET", `/api/directory/birthday-packages?coreBranchId=${coreBranch}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const custom = res.body.packages.find((p: { templateId: string }) => p.templateId === tpl.custom);
    const fixed = res.body.packages.find((p: { templateId: string }) => p.templateId === tpl.fixed);
    assert.equal(custom.pricingMode, "custom");
    assert.equal(fixed.pricingMode, "fixed");
    assert.deepEqual(
      custom.addOns.map((a: { label: string; category: string; unitSatang: number }) => [a.label, a.category, a.unitSatang]),
      [["Decoration Classic", "decoration", 550000], ["Decoration PRO", "decoration", 890000], ["Table Reservation", "reservation", 300000], ["Adult Table", "reservation", 500000]],
    );
    assert.deepEqual(fixed.addOns.map((a: { templateLineId: string }) => a.templateLineId), [line.fixedAddOn]);
  });

  await check("readLines", async () => {
    const res = await call("GET", `/api/directory/party-bookings/${made.id}/custom-lines`);
    assert.equal(res.status, 200);
    const c = res.body.custom;
    assert.deepEqual([c.guestRate, c.rateMode, c.socksFree], ["thai", "weekend", 10]);
    assert.deepEqual([c.kids.quantity, c.kids.unitSatang, c.adults.quantity, c.adults.included, c.adults.freePerKid], [10, 72000, 15, 10, 1]);
    assert.equal(c.items.length, 5);
    assert.equal(c.programmes.length, 2);
    assert.deepEqual(
      c.food.map((f: { lineId: string; list: string; quantity: number; unitSatang: number; productCode: string | null }) => [f.lineId, f.list, f.quantity, f.unitSatang, f.productCode]),
      [[l.pizza, "food", 3, 25000, "CF-24"], [l.juice, "bar", 10, 6000, "BR-01"]],
    );
    assert.equal((await call("GET", `/api/directory/party-bookings/${made.id}/custom-lines`, undefined, { authorization: `Bearer ${keys.other}` })).status, 404, "another park group's key finds nothing");
    const fixed = booking({ packageTemplateId: tpl.fixed, startTime: "18:00" });
    const madeFixed = await call("POST", "/api/directory/party-bookings", fixed);
    assert.equal(madeFixed.status, 201, JSON.stringify(madeFixed.body));
    fixedPartyId = fixed.id;
    const [event] = await q(`select title from core_events where id = $1`, [fixed.id]);
    assert.equal(event!.title, "ZZ TEST Nok's birthday", "a fixed package keeps its title");
    const notCustom = await call("GET", `/api/directory/party-bookings/${fixed.id}/custom-lines`);
    assert.equal(notCustom.status, 404);
    assert.equal(notCustom.body.error, "not_custom_party");
  });

  await check("planSaysCustomParty", async () => {
    // SCRUM-1200 (app migration 0077): the platform's plan says which party is a Custom Party built at the POS.
    const rows = await q(`select event_id, package->'custom' as custom from otoapp_v.event_packages where event_id = any($1::varchar[])`, [[made.id, fixedPartyId]]);
    const custom = new Map(rows.map((r) => [r.event_id, r.custom]));
    assert.equal(custom.get(made.id), true, "the Custom Party says so");
    assert.equal(custom.get(fixedPartyId), false, "a fixed package does not");
  });

  await check("changeLines", async () => {
    // A BEO user's own programme on the party, which a change of lines never touches.
    await q(`insert into beo_entertainment_selections (event_id, name, price) values ($1, 'ZZ TEST BEO own', 1000)`, [made.id]);
    const before = customBuild(l, { food: undefined });
    const newTyped = randomUUID();
    const changed = {
      ...before,
      kids: { ...before.kids, quantity: 12 },
      adults: { ...before.adults, quantity: 16, included: 12 },
      items: [
        ...before.items.filter((i) => i.lineId !== l.balloons).map((i) => (i.lineId === l.adultTable ? { ...i, unitSatang: 420000 } : i)),
        { lineId: newTyped, category: "other", sourceKind: "typed", sourceRef: null, label: "ZZ TEST Bubble machine", quantity: 1, unitSatang: 80000, priceBasis: "agreed", catalogueUnitSatang: null, note: null, priceSetByName: "ZZ TEST Reception" },
      ],
      programmes: before.programmes.filter((p) => p.lineId !== l.upgrade),
    };
    delete (changed as Record<string, unknown>).food;
    const body = { changeId: randomUUID(), custom: changed, by: { name: "ZZ TEST Reception" } };
    const res = await call("PUT", `/api/directory/party-bookings/${made.id}/custom-lines`, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [event] = await q(`select num_children, num_adults from core_events where id = $1`, [made.id]);
    assert.deepEqual(event, { num_children: 12, num_adults: 16 });
    const [snap] = await q(`select id, adults_included from beo_package_snapshots where event_id = $1`, [made.id]);
    assert.equal(snap!.adults_included, 12);
    const items = await q(`select pos_line_id, unit_price, qty from beo_package_snapshot_items where snapshot_id = $1`, [snap!.id]);
    assert.equal(items.some((i) => i.pos_line_id === l.balloons), false, "a line left out is removed");
    assert.equal(items.find((i) => i.pos_line_id === l.adultTable)!.unit_price, 420000, "a changed price");
    assert.ok(items.some((i) => i.pos_line_id === newTyped), "a new line");
    assert.equal(items.filter((i) => !i.pos_line_id).length, 4, "the package's own lines untouched");
    const selections = await q(`select pos_line_id, name from beo_entertainment_selections where event_id = $1`, [made.id]);
    assert.deepEqual(selections.map((s) => s.name).sort(), ["ZZ TEST BEO own", "ZZ TEST Magic show"], "the removed programme is gone, the BEO's own stays");
    assert.equal(res.body.custom.food.length, 2, "the food lines stay in the kitchen plan");
    const replay = await call("PUT", `/api/directory/party-bookings/${made.id}/custom-lines`, body);
    assert.equal(replay.status, 200, JSON.stringify(replay.body));
    const rows = await q(`select metadata_json from activity_log where tenant_id = $1 and activity_type = 'beo_custom_party_lines_change'`, [tenants.park]);
    assert.equal(rows.length, 1, "one change, one activity row");
    assert.match(rows[0]!.metadata_json, new RegExp(body.changeId));
    const clash = await call("PUT", `/api/directory/party-bookings/${made.id}/custom-lines`, { ...body, custom: { ...changed, socksFree: 2 } });
    assert.equal(clash.status, 409);
    assert.equal(clash.body.error, "id_in_use");
    const withFood = await call("PUT", `/api/directory/party-bookings/${made.id}/custom-lines`, { ...body, changeId: randomUUID(), custom: customBuild(l) });
    assert.equal(withFood.status, 400, "food changes through the kitchen plan, not here");
    const fixed = await call("PUT", `/api/directory/party-bookings/${fixedPartyId}/custom-lines`, { ...body, changeId: randomUUID() });
    assert.equal(fixed.status, 404);
    assert.equal(fixed.body.error, "not_custom_party");
  });

  await check("beoCorrections", async () => {
    const [snap] = await q(`select id from beo_package_snapshots where event_id = $1`, [made.id]);
    const [mine] = await q(`select id from beo_package_snapshot_items where snapshot_id = $1 and pos_line_id = $2`, [snap!.id, l.classic]);
    const [own] = await q(`select id from beo_package_snapshot_items where snapshot_id = $1 and pos_line_id is null order by sort_order limit 1`, [snap!.id]);
    const patched = await beo("PATCH", `/api/beo/events/${made.id}/package-snapshot/items/${mine!.id}`, { unitPrice: 380000 });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.deepEqual([patched.body.unitPrice, patched.body.priceBasis, patched.body.priceSetByName], [380000, "agreed", "ZZ TEST Manager"]);
    assert.equal(customLineBasisWords(patched.body), "Agreed price, set by ZZ TEST Manager");
    const qtyOnly = await beo("PATCH", `/api/beo/events/${made.id}/package-snapshot/items/${own!.id}`, { qty: 1 });
    assert.equal(qtyOnly.body.priceBasis, null, "a line the POS did not build keeps no basis");
    const [prog1] = await q(`select id from beo_entertainment_selections where event_id = $1 and pos_line_id = $2`, [made.id, l.magic]);
    const progPatched = await beo("PATCH", `/api/beo/events/${made.id}/entertainment-selections/${prog1!.id}`, { price: 320000 });
    assert.deepEqual([progPatched.body.price, progPatched.body.priceBasis, progPatched.body.priceSetByName], [320000, "agreed", "ZZ TEST Manager"]);
    const apply = await beo("POST", `/api/beo/events/${made.id}/package-snapshot`, { templateId: tpl.fixed });
    assert.equal(apply.status, 409, JSON.stringify(apply.body));
    assert.equal(apply.body.error, "This Custom Party was built at the POS. Change its lines there.");
    assert.equal((await beo("DELETE", `/api/beo/events/${made.id}/package-snapshot`)).status, 409);
    assert.equal(Number((await q(`select count(*)::int as n from beo_package_snapshot_items where snapshot_id = $1 and pos_line_id is not null`, [snap!.id]))[0]!.n), 5, "the lines are still there");
    const fixedApply = await beo("POST", `/api/beo/events/${fixedPartyId}/package-snapshot`, { templateId: tpl.fixed });
    assert.equal(fixedApply.status, 201, "a fixed party's package is applied as before");
    assert.equal(customLineBasisWords({ priceBasis: "free" }), "Free as agreed");
    assert.equal(customLineBasisWords({ priceBasis: "catalogue" }), null);
    assert.equal(customLineBasisWords({}), null);
  });

  await check("aiFillApproveLeavesTheTillLines", async () => {
    // SCRUM-1200 (D6.3): AI Fill's approval writes no package over a Custom Party's lines and no
    // programme a till line carries; it says what it left. A fixed party's approval is as before.
    const approve = async (eventId: string, over: Record<string, unknown>) => {
      const body = BeoAiApproveBodySchema.parse({
        expectedState: (await beoReviewState(appDb, eventId)).version,
        conversationId: null, messageId: null, package: null, setMenu: null, menuLines: [], entertainment: [], otherLines: [],
        event: {}, cake: null, deposit: null, sources: [], ...over,
      });
      return approveBeoAiFill(appDb, { event: { id: eventId, tenantId: tenants.park, branchId: appBranch, title: "ZZ TEST 1200c" }, userId: manager, body, now: new Date(), recordActivity: async () => undefined });
    };
    const [snap] = await q(`select id from beo_package_snapshots where event_id = $1`, [made.id]);
    // The package's own copy of Classic back at 0 (the BEO correction above set it to 1).
    await q(`update beo_package_snapshot_items set qty = 0 where snapshot_id = $1 and pos_line_id is null and source_template_line_item_id = $2`, [snap!.id, line.classic]);
    const itemsOf = async () =>
      (await q(`select pos_line_id, source_template_line_item_id, qty, unit_price, price_basis from beo_package_snapshot_items where snapshot_id = $1 and source_template_line_item_id = $2 order by pos_line_id nulls last`, [snap!.id, line.classic]))
        .map((i) => [i.pos_line_id, i.qty, i.unit_price, i.price_basis]);
    const before = await itemsOf();
    assert.deepEqual(before, [[l.classic, 1, 380000, "agreed"], [null, 0, 400000, null]], "the till's Classic and the package's own copy");
    const showsOf = async () =>
      (await q(`select pos_line_id, price, price_basis, billable, notes from beo_entertainment_selections where event_id = $1 and template_id = $2`, [made.id, prog.magic]))
        .map((s) => [s.pos_line_id, s.price, s.price_basis, s.billable, s.notes]);
    const showsBefore = await showsOf();

    const same = await approve(made.id, {
      package: { templateId: tpl.custom, addOns: [{ lineId: line.classic, quantity: 1 }] },
      entertainment: [{ templateId: prog.magic, name: "ZZ TEST Magic show", quantity: 1, notes: "ZZ from the chat", total: 5000 }],
    });
    assert.equal(same.ok, true, JSON.stringify(same));
    assert.deepEqual(await itemsOf(), before, "no second Classic billed beside the till's, none dropped");
    assert.deepEqual(await showsOf(), showsBefore, "the till's programme keeps its price, basis, billing and words");
    if (same.ok) {
      assert.equal(same.written.package, undefined, "the package is not said to be saved");
      assert.equal(same.written.entertainment, 0);
      assert.deepEqual(same.notWritten.customParty, { reason: "custom_party_built_at_pos", message: "This Custom Party was built at the POS. Change its lines there.", parts: ["the package", "ZZ TEST Magic show"] });
      assert.match(approvalResultWords({ written: same.written, notWritten: same.notWritten }), / Not written: the package and ZZ TEST Magic show — This Custom Party was built at the POS\. Change its lines there\.$/);
    }

    const other = await approve(made.id, { package: { templateId: tpl.fixed, addOns: [{ lineId: line.fixedAddOn, quantity: 1 }] } });
    assert.equal(other.ok, true, JSON.stringify(other));
    const [still] = await q(`select template_id, custom_party is not null as custom from beo_package_snapshots where event_id = $1`, [made.id]);
    assert.deepEqual([still!.template_id, still!.custom], [tpl.custom, true], "never replaced by another package");
    assert.equal(Number((await q(`select count(*)::int as n from beo_package_snapshot_items where snapshot_id = $1 and pos_line_id is not null`, [snap!.id]))[0]!.n), 5, "the till's lines are all there");

    // The kids and adults are the Custom Party's admission lines: the review leaves them, and says so.
    const [countsBefore] = await q(`select num_children, num_adults from core_events where id = $1`, [made.id]);
    const counts = await approve(made.id, { event: { numChildren: 99, numAdults: 98, childName: "ZZ TEST Nok" } });
    assert.equal(counts.ok, true, JSON.stringify(counts));
    assert.deepEqual((await q(`select num_children, num_adults from core_events where id = $1`, [made.id]))[0], countsBefore, "the counts stay the lines'");
    if (counts.ok) assert.deepEqual(counts.notWritten.customParty?.parts, ["the counts of kids and adults"]);
    const sameCounts = await approve(made.id, { event: { numChildren: countsBefore!.num_children, numAdults: countsBefore!.num_adults } });
    assert.equal(sameCounts.ok, true, JSON.stringify(sameCounts));
    if (sameCounts.ok) assert.equal(sameCounts.notWritten.customParty, undefined, "the same counts are no change");

    // A fixed party: the add-on's quantity is written, as before.
    const fixedAgain = await approve(fixedPartyId, { package: { templateId: tpl.fixed, addOns: [{ lineId: line.fixedAddOn, quantity: 2 }] } });
    assert.equal(fixedAgain.ok, true, JSON.stringify(fixedAgain));
    if (fixedAgain.ok) assert.equal(fixedAgain.notWritten.customParty, undefined);
    const fixedCounts = await approve(fixedPartyId, { event: { numChildren: 14 } });
    assert.equal(fixedCounts.ok, true, JSON.stringify(fixedCounts));
    assert.equal((await q(`select num_children from core_events where id = $1`, [fixedPartyId]))[0]!.num_children, 14, "a fixed party's counts are written as before");
    const [fixedSnap] = await q(`select id from beo_package_snapshots where event_id = $1`, [fixedPartyId]);
    const [addOn] = await q(`select qty from beo_package_snapshot_items where snapshot_id = $1 and source_template_line_item_id = $2`, [fixedSnap!.id, line.fixedAddOn]);
    assert.equal(addOn!.qty, 2, "a fixed party's add-on is written");
  });

  await check("noAdmission", async () => {
    // SCRUM-1218 — the owner, 10 December 2026: admission tickets are optional on a custom birthday sale.
    const n = ids();
    const quick = booking({ startTime: "07:00", childName: "ZZ TEST Quick", kids: 7, adults: 3 });
    const build = { ...customBuild(n), kids: null, adults: null, food: [] };

    // No database: sound with none, refused with half of the pair; nothing charged for entry.
    const parsed = customPartyBuildSchema.parse(build);
    assert.equal(customBuildProblem(parsed), null, "no admission is a sound build");
    const itemsAndShows = parsed.items.reduce((s, i) => s + i.quantity * i.unitSatang, 0) + parsed.programmes.reduce((s, p) => s + p.unitSatang, 0);
    assert.equal(customBuildTotalSatang(parsed), itemsAndShows, "the total is the other lines'");
    const half = customBuildProblem(customPartyBuildSchema.parse({ ...build, kids: customBuild(n).kids }));
    assert.ok(half && !half.ok && half.status === 422, "half of the pair is refused");
    assert.equal(customPartyHasAdmission({ guestRate: "thai" }), false);
    assert.equal(customPartyHasAdmission({ kids: { lineId: n.kids } }), true);

    const res = await call("POST", "/api/directory/party-bookings", { ...quick, custom: build });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const [event] = await q(`select title, num_children, num_adults from core_events where id = $1`, [quick.id]);
    assert.deepEqual(event, { title: "ZZ TEST Quick's Custom Party", num_children: 7, num_adults: 3 }, "the booking's own counts");
    const snapOf = async () =>
      (await q(
        `select id, kids_included, adults_included, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend,
                custom_party, base_price, price_weekday, price_weekend, hours, socks_included
           from beo_package_snapshots where event_id = $1`,
        [quick.id],
      ))[0]!;
    const snap = await snapOf();
    assert.deepEqual(
      [snap.kids_included, snap.adults_included, snap.extra_child_weekday, snap.extra_child_weekend, snap.extra_adult_weekday, snap.extra_adult_weekend],
      [0, 0, 0, 0, 0, 0],
      "no ticket: no free adult, ฿0 for an extra child and an extra adult",
    );
    assert.deepEqual([snap.custom_party.kids, snap.custom_party.adults, snap.custom_party.guestRate], [null, null, "thai"]);

    // The BEO's package total reads cleanly: no undefined, no null, entry at ฿0.
    const reading = partyPackageTotal(
      {
        basePrice: snap.base_price, priceWeekday: snap.price_weekday, priceWeekend: snap.price_weekend,
        kidsIncluded: snap.kids_included, adultsIncluded: snap.adults_included,
        extraChildWeekday: snap.extra_child_weekday, extraChildWeekend: snap.extra_child_weekend,
        extraAdultWeekday: snap.extra_adult_weekday, extraAdultWeekend: snap.extra_adult_weekend, items: [],
      },
      { eventDate: DAY, numChildren: 7, numAdults: 3 },
    );
    const words = partyPackageTotalLines(reading, (s) => `฿${(s / 100).toFixed(2)}`);
    assert.deepEqual(words.map((w) => [w.label, w.satang]), [
      ["Package price for Saturday (weekend)", 0],
      ["Extra children: 7 children × ฿0.00", 0],
      ["Extra adults: 3 adults × ฿0.00", 0],
    ]);
    assert.ok(words.every((w) => !/undefined|null|NaN/.test(w.label)), JSON.stringify(words));

    // The platform's plan: a Custom Party, entry at ฿0, the booking's counts.
    const [plan] = await q(`select package, counts from otoapp_v.event_packages where event_id = $1`, [quick.id]);
    assert.deepEqual(
      [plan!.package.custom, plan!.package.adults_included, plan!.package.extra_child_weekday_satang, plan!.package.extra_adult_weekday_satang, plan!.counts.kids_expected, plan!.counts.adults_expected],
      [true, 0, 0, 0, 7, 3],
    );

    const read = await call("GET", `/api/directory/party-bookings/${quick.id}/custom-lines`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    assert.deepEqual([read.body.custom.kids, read.body.custom.adults, read.body.custom.items.length, read.body.custom.programmes.length], [null, null, 5, 2]);
    const replay = await call("POST", "/api/directory/party-bookings", { ...quick, custom: build });
    assert.equal(replay.status, 200, JSON.stringify(replay.body));
    assert.equal(replay.body.replayed, true);

    // Change lines: the pair added later; its quantities are the counts, its prices the snapshot's.
    const { food: _food, ...lines } = build;
    void _food;
    const pair = {
      kids: { ...customBuild(n).kids, quantity: 4 },
      adults: { ...customBuild(n).adults, quantity: 2, included: 2 },
    };
    const add = await call("PUT", `/api/directory/party-bookings/${quick.id}/custom-lines`, { changeId: randomUUID(), custom: { ...lines, ...pair }, by: { name: "ZZ TEST Reception" } });
    assert.equal(add.status, 200, JSON.stringify(add.body));
    assert.deepEqual([add.body.custom.kids.quantity, add.body.custom.adults.quantity, add.body.custom.adults.included], [4, 2, 2]);
    assert.deepEqual((await q(`select num_children, num_adults from core_events where id = $1`, [quick.id]))[0], { num_children: 4, num_adults: 2 });
    const withPair = await snapOf();
    assert.deepEqual([withPair.adults_included, withPair.extra_child_weekday, withPair.extra_adult_weekday, withPair.custom_party.kids.lineId], [2, 72000, 50000, n.kids]);

    // Half of the pair is refused, and nothing changes.
    const halfPut = await call("PUT", `/api/directory/party-bookings/${quick.id}/custom-lines`, { changeId: randomUUID(), custom: { ...lines, ...pair, adults: null }, by: { name: "ZZ TEST Reception" } });
    assert.equal(halfPut.status, 422, JSON.stringify(halfPut.body));
    assert.equal(halfPut.body.error, "custom_line_invalid");

    // And taken off again: no admission, entry at ฿0, the counts as they were.
    const off = await call("PUT", `/api/directory/party-bookings/${quick.id}/custom-lines`, { changeId: randomUUID(), custom: { ...lines, kids: null, adults: null }, by: { name: "ZZ TEST Reception" } });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.deepEqual([off.body.custom.kids, off.body.custom.adults], [null, null]);
    assert.deepEqual((await q(`select num_children, num_adults from core_events where id = $1`, [quick.id]))[0], { num_children: 4, num_adults: 2 }, "the counts stay");
    const without = await snapOf();
    assert.deepEqual([without.adults_included, without.extra_child_weekday, without.extra_adult_weekend, without.custom_party.kids], [0, 0, 0, null]);
    assert.equal(Number((await q(`select count(*)::int as n from beo_package_snapshot_items where snapshot_id = $1 and pos_line_id is not null`, [without.id]))[0]!.n), 5, "the other lines untouched");

    // AI Fill writes such a party's counts: they are its own, not admission lines.
    const body = BeoAiApproveBodySchema.parse({
      expectedState: (await beoReviewState(appDb, quick.id)).version,
      conversationId: null, messageId: null, package: null, setMenu: null, menuLines: [], entertainment: [], otherLines: [],
      event: { numChildren: 9, numAdults: 5 }, cake: null, deposit: null, sources: [],
    });
    const approved = await approveBeoAiFill(appDb, { event: { id: quick.id, tenantId: tenants.park, branchId: appBranch, title: "ZZ TEST 1200c" }, userId: manager, body, now: new Date(), recordActivity: async () => undefined });
    assert.equal(approved.ok, true, JSON.stringify(approved));
    if (approved.ok) assert.equal(approved.notWritten.customParty, undefined);
    assert.deepEqual((await q(`select num_children, num_adults from core_events where id = $1`, [quick.id]))[0], { num_children: 9, num_adults: 5 });
  });

  await check("programmes", async () => {
    const res = await call("GET", "/api/directory/entertainment-options");
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.options.map((o: { templateId: string; unitSatang: number; priceIsFrom: boolean; unit: string | null }) => [o.templateId, o.unitSatang, o.priceIsFrom, o.unit]),
      [[prog.magic, 350000, false, "session"], [prog.slime, 200000, true, "session"]],
      "active, this park group's, in order",
    );
  });

  await check("titles", () => {
    assert.equal(bookingTitleOf({ childName: " ZZ Mali ", custom: true }), "ZZ Mali's Custom Party");
    assert.equal(bookingTitleOf({ hostName: "ZZ Host", custom: true }), "Custom Party – ZZ Host");
    assert.equal(bookingTitleOf({ custom: true }), "Custom Party");
    assert.equal(bookingTitleOf({ childName: "ZZ Mali" }), "ZZ Mali's birthday");
    assert.equal(bookingTitleOf({}), "Birthday party");
  });

  await check("setupScript", async () => {
    const tx = await pool.connect();
    try {
      await tx.query("begin");
      const first = await setup.setUpCustomParty(tx, { tenantId: tenants.setup });
      assert.equal(first.refused, null);
      const [made1] = (await tx.query(`select * from birthday_package_templates where tenant_id = $1`, [tenants.setup])).rows;
      assert.deepEqual(
        [made1.name, made1.pricing_mode, made1.base_price, made1.price_weekday, made1.price_weekend, made1.kids_included, made1.adults_included, made1.socks_included, made1.hours, made1.branch_id, made1.set_menu_template_id],
        ["Custom Party", "custom", 0, 0, 0, 0, 0, 0, 3, null, null],
      );
      const lines = (await tx.query(`select label, category, default_unit_price, included, qty_default, fnb_credit, prints_voucher, price_is_from from package_line_item_templates where package_template_id = $1 order by sort_order`, [made1.id])).rows;
      assert.deepEqual(
        lines.map((r) => [r.label, r.category, r.default_unit_price, r.included, r.qty_default, r.fnb_credit, r.prints_voucher, r.price_is_from]),
        [
          ["Decoration Classic", "decoration", 400000, false, 0, null, false, false],
          ["Decoration PRO", "decoration", 890000, false, 0, null, false, false],
          ["Table Reservation", "reservation", 300000, false, 0, null, false, false],
          ["Private Zone", "reservation", 300000, false, 0, null, false, false],
          ["Adult Table", "reservation", 500000, false, 0, null, false, false],
        ],
      );
      // A price the park changed later is theirs: a second run leaves it, and changes nothing else.
      await tx.query(`update package_line_item_templates set default_unit_price = 420000 where package_template_id = $1 and label = 'Decoration Classic'`, [made1.id]);
      const second = await setup.setUpCustomParty(tx, { tenantId: tenants.setup });
      assert.equal(second.refused, null);
      assert.ok(second.plan.every((step) => step.includes("as it should be")), second.plan.join("; "));
      assert.equal((await tx.query(`select count(*)::int as n from birthday_package_templates where tenant_id = $1`, [tenants.setup])).rows[0].n, 1);
      assert.equal((await tx.query(`select count(*)::int as n from package_line_item_templates where package_template_id = $1`, [made1.id])).rows[0].n, 5);
      assert.equal((await tx.query(`select default_unit_price from package_line_item_templates where package_template_id = $1 and label = 'Decoration Classic'`, [made1.id])).rows[0].default_unit_price, 420000);
      await tx.query(`insert into birthday_package_templates (tenant_id, name, pricing_mode, is_active) values ($1, 'ZZ TEST per party', 'custom', true)`, [tenants.clash]);
      const clash = await setup.setUpCustomParty(tx, { tenantId: tenants.clash });
      assert.match(clash.refused ?? "", /another active package priced per party/);
      assert.equal((await setup.setUpCustomParty(tx, { tenantId: randomUUID() })).refused?.startsWith("no park group"), true);
    } finally {
      // The dry run's own way: everything rolled back.
      await tx.query("rollback");
      tx.release();
    }
    assert.equal(Number((await q(`select count(*)::int as n from birthday_package_templates where tenant_id = $1`, [tenants.setup]))[0]!.n), 0, "rolled back, nothing kept");
  });
} finally {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  const all = Object.values(tenants);
  const events = `(select id from core_events where tenant_id = any($1::uuid[]))`;
  const del = (sql: string) => pool.query(sql, [all]).catch((e: Error) => console.error(`cleanup: ${e.message}`));
  await del(`delete from activity_log where tenant_id = any($1::uuid[])`);
  await del(`delete from beo_entertainment_selections where event_id in ${events}`);
  await del(`delete from beo_package_snapshot_items where snapshot_id in (select id from beo_package_snapshots where event_id in ${events})`);
  await del(`delete from beo_package_snapshots where event_id in ${events}`);
  await del(`delete from beo_kitchen_plans where event_id in ${events}`);
  await del(`delete from beo_bar_plans where event_id in ${events}`);
  await del(`delete from beo_event_billing where event_id in ${events}`);
  await del(`delete from core_events where tenant_id = any($1::uuid[])`);
  await del(`delete from package_line_item_templates where package_template_id in (select id from birthday_package_templates where tenant_id = any($1::uuid[]))`);
  await del(`delete from birthday_package_templates where tenant_id = any($1::uuid[])`);
  await del(`delete from entertainment_package_templates where tenant_id = any($1::uuid[])`);
  await del(`delete from event_statuses where tenant_id = any($1::uuid[])`);
  await del(`delete from directory_clients where tenant_id = any($1::uuid[])`);
  await del(`delete from branches where tenant_id = any($1::uuid[])`);
  await pool.query(`delete from users where id = $1`, [manager]).catch(() => undefined);
  await del(`delete from tenants where id = any($1::uuid[])`);
  await pool.end();
  await appDbPool.end().catch(() => undefined);
}

console.log(JSON.stringify({ results, failures }, null, 2));
if (Object.values(results).some((ok) => !ok) || Object.keys(results).length !== 16) process.exit(1);
process.exit(0);
