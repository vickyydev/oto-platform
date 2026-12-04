// seed: its own — one ZZ TEST park group, made here. Not a Playwright file: it mounts the BEO's
// own routes, its part routes, the AI routes (a stub model), the party menu route and the POS's
// kitchen-plan door on a bare server beside a stand-in platform, and needs a database whose
// otoapp schema the app's migrator has built (app migration 0065 included).
//
// SCRUM-1097 (BEO redesign story E, E1; BUILD_PLAN.md 2.4, 1.2; D6, P11 "the kids' menu must not
// copy into the adults'"): the adults' menu is their own, never a copy of the kids'. (The POS's
// view of the mode and the programme rows, E2, is tests/beo-adults-view.check.ts.)
//
//   1. the family's set-menu answer is the kids' menu: on an Own party the adults' own list and
//      its mode stay as they were (no copy follows the kids' choice); a Same and a not-chosen
//      party get nothing for the adults;
//  1b. so is it on an Own party whose adults' preorder was planned before the family chose (the
//      kids' list still empty, D7): the set menu goes to the kids, never into the adults' list;
//   2. a BEO Save made before the family answered keeps the family's lines for the kids and the
//      adults' list as it was sent, never the kids' lines copied for the adults;
//   3. an AI approval of the kids' set menu leaves the adults' list and mode as they were; the
//      adults' dishes the chat names are their own list, with no copy of the kids' set menu;
//   4. the POS's kitchen edit of a kids' set-menu choice leaves the adults' list and mode as they
//      were (the adults' line does not follow, an open group adds none for them);
//   5. a party made since the release starts "not chosen" and nothing blocks: the Food & Drinks
//      Save, the POS's edit and the Day-of view's write all go through, and it stays "not chosen";
//   6. adding a dish to the adults' list makes their menu Own (the Day-of view, the party menu
//      route, the Food & Drinks window);
//   7. Own to Same as kids or No adults' food with a dish the POS has taken money for keeps the
//      dish and the Own menu, said in today's words, in the window and in the Save's answer;
//  and through every writer above, the switch the POS read until now (`adultsDiffer`) is true
//  exactly when the mode is Own, and the POS's view publishes the mode the BEO reads.
//
// Run from apps/oto-app:
//   DATABASE_URL=<migrated scratch> npx tsx tests/beo-adults-own-menu.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express, { type NextFunction, type Request, type Response } from "express";
import pg from "pg";
import { noQuoteAnswer, saleAnswer } from "./fixtures/till-billing";
import { scriptedFillReader } from "./fixtures/ai-fill/scripted";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-adults-own-menu.check: DATABASE_URL is not set");
  process.exit(2);
}
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1097";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
process.env.LOG_LEVEL ??= "error";

// ─── The stand-in platform: each party's billing read, the party menu's products, the additions ──

type Paid = Array<{ lineId: string; billedQuantity: number; paidQuantity: number }>;
const paidReadings = new Map<string, Paid>();
let madeProducts = 0;
const platform = createHttpServer((req, res) => {
  req.on("data", () => undefined);
  req.on("end", () => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const billing = /^\/otoapp\/parties\/([^/?]+)\/billing(?:\?.*)?$/.exec(req.url ?? "");
    if (req.method === "GET" && billing) {
      const paid = paidReadings.get(billing[1]!);
      return paid ? send(200, { ...saleAnswer(billing[1]!), beoLines: paid }) : send(200, { ...noQuoteAnswer(billing[1]!), beoLines: [] });
    }
    if (req.method === "POST" && /^\/otoapp\/parties\/[^/]+\/beo-additions$/.test(req.url ?? "")) return send(200, { status: "plan_only", added: 0, billIds: [] });
    if (req.method === "POST" && req.url === "/otoapp/party-menu/products") {
      madeProducts += 1;
      return send(200, { productId: randomUUID(), code: `PARTY-ZZ1097${madeProducts}`, categoryId: "33333333-3333-4333-8333-333333333333", replayed: false });
    }
    send(404, { error: { code: "NOT_FOUND", message: "ZZ TEST" } });
  });
});
await new Promise<void>((resolve) => platform.listen(0, "127.0.0.1", resolve));
process.env.PLATFORM_API_URL = `http://127.0.0.1:${(platform.address() as AddressInfo).port}`;
process.env.OTOAPP_PROVISION_KEY = `zz-1097-${randomUUID()}`;

const { adultsModeOf, isAdultsMode } = await import("../shared/kitchenAdults");
const { BEO_PAID_LINE_REFUSAL, paidLinesKeptWords } = await import("../shared/beoPaidLines");
const { adultsModeRefusal, foodDraftOf, paidLinesHeldOf } = await import("../client/src/components/beo/record/windows/foodWindowModel");
const { registerAIRoutes } = await import("../server/ai-routes");
const beoRoutes = await import("../server/beo-routes");
const { registerBeoPartRoutes } = await import("../server/beo-part-routes");
const { registerPartyMenuRoutes } = await import("../server/party-menu-routes");
const { directoryKitchenPlanRouter } = await import("../server/directory/kitchenPlanRoutes");
const { generateDirectoryKey, hashDirectoryKey } = await import("../server/directory/clientAuth");
const { beoReviewState } = await import("../server/lib/beoReviewState");
const { db: appDb, pool: appDbPool } = await import("../server/db");
type BeoAiApproveBody = import("../shared/beoAiFill").BeoAiApproveBody;

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a check reads whatever the row holds
const q = async <T extends pg.QueryResultRow = Record<string, any>>(text: string, params: unknown[] = []) => (await pool.query<T>(text, params)).rows;

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

type Line = Record<string, unknown> & { id: string; itemName: string; quantity: number };
const line = (id: string, itemName: string, quantity = 1, over: Record<string, unknown> = {}): Line => ({ id, itemName, quantity, notes: "", included: true, price: 0, ...over });
/** A list as a cook reads it: which dish, how many, from where. */
const dishes = (lines: unknown) => (Array.isArray(lines) ? (lines as Line[]) : []).map((l) => [l.id, l.itemName, l.quantity, l.source ?? null, l.groupId ?? null]);

// ─── Rows ─────────────────────────────────────────────────────────────────────

const run = randomUUID().slice(0, 8);
const tenant = randomUUID();
const park = randomUUID();
const coreBranch = randomUUID();
const manager = randomUUID();
const setMenuId = randomUUID();
const PIZZA = "item_zz1097_pizza";
const RICE = "item_zz1097_rice";
const FRIES = "item_zz1097_fries";
const setMenuItems = [
  { id: PIZZA, type: "choice_group", label: "Pizza", options: ["Margherita", "Hawaiian"], allowMultiple: false, optionProductCodes: { Margherita: "CF-24", Hawaiian: "CF-27" }, qty: 2 },
  { id: RICE, type: "choice_group", label: "Fried rice", options: ["Veggie", "Chicken", "Shrimp"], allowMultiple: false, optionProductCodes: { Chicken: "CF-50" }, qty: 3 },
  { id: FRIES, type: "always_included", label: "French fries", productCode: "CF-11", qty: 2 },
];
const kidsPizza = (option: string) => line(`set_${PIZZA}_${option}`, option, 2, { notes: "(Pizza)", source: "set_menu", groupId: PIZZA });
const kidsRice = (option: string) => line(`set_${RICE}_${option}`, option, 3, { notes: "(Fried rice)", source: "set_menu", groupId: RICE });
const kidsFries = line(`set_${FRIES}`, "French fries", 2, { source: "set_menu", groupId: FRIES });
/** A dish of the adults' own the POS sells, approved and priced. */
const padThai = (quantity = 4) => line("zz-a1", "ZZ TEST Pad Thai", quantity, { included: false, price: 180, productCode: "ZZ-PAD-1", source: "additional", chargeApproved: true });
/** The kids' line copied for the adults before this story (SCRUM-829's switch): theirs now. */
const copyOfBefore = (kidsLine: Line) => ({ ...kidsLine, id: `${kidsLine.id}_adults` });

const ev = {
  parentOwn: randomUUID(), parentSame: randomUUID(), parentNew: randomUUID(), parentPreorder: randomUUID(),
  staleOwn: randomUUID(), staleOff: randomUUID(),
  aiOwn: randomUUID(), aiSame: randomUUID(), aiNew: randomUUID(), aiAdults: randomUUID(),
  tillOwn: randomUUID(),
  fresh: randomUUID(),
  addDayOf: randomUUID(), addMenu: randomUUID(), addFood: randomUUID(),
  paid: randomUUID(),
};
/** The parties a writer of this check wrote: the switch must agree with the mode on each. */
const written = new Set<string>();

function fakeAuth(req: Request, res: Response, next: NextFunction) {
  if (req.get("x-test-as") !== "manager") return res.status(401).json({ message: "Not signed in" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the routes read the session's user off the request
  const r = req as any;
  r.isAuthenticated = () => true;
  r.user = { id: manager, tenantId: tenant, role: "manager" };
  r.userWithAccess = { id: manager, tenantId: tenant, isActive: true, role: "manager", hasAllBranchesAccess: false, allowedBranchIds: [park] };
  next();
}

/** The stub model: never asked here (every approval below is the review's own body). */
const ai = { configured: () => true, complete: async () => JSON.stringify({ summary: "ZZ 1097" }) };
const tillKey = generateDirectoryKey();

const servers: Server[] = [platform];
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => (req.get("x-test-as") ? fakeAuth(req, res, next) : next()));
registerAIRoutes(app, fakeAuth, { ai, fill: scriptedFillReader(ai.complete), inboxConfirmation: async () => ({ ok: false, reason: "inbox_unreachable" }) });
beoRoutes.registerBeoRoutes(app);
registerBeoPartRoutes(app);
registerPartyMenuRoutes(app);
app.use(
  directoryKitchenPlanRouter(appDbPool, {
    db: appDb,
    writers: {
      lockKitchenPlanMutation: beoRoutes.lockKitchenPlanMutation,
      kitchenPlanDbDataOf: beoRoutes.kitchenPlanDbDataOf,
      writeKitchenPlanRow: beoRoutes.writeKitchenPlanRow,
      barPlanDbDataOf: beoRoutes.barPlanDbDataOf,
      writeBarPlanRow: beoRoutes.writeBarPlanRow,
    },
    afterWrite: async (eventId) => {
      await beoRoutes.generateTimelineFromBeo(eventId);
    },
  }),
);
const server = createHttpServer(app);
servers.push(server);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = { "x-test-as": "manager" }) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- an answer read field by field
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}
const tillEdit = (eventId: string, changes: unknown[]) =>
  send("POST", `/api/directory/events/${eventId}/kitchen-plan`, { id: randomUUID(), editedAt: new Date().toISOString(), by: { name: "ZZ Noi", role: "Manager" }, changes }, { authorization: `Bearer ${tillKey}` });
const approve = async (eventId: string, body: Partial<BeoAiApproveBody>) => {
  const { version } = await beoReviewState(appDb, eventId);
  const full: BeoAiApproveBody = {
    expectedState: version, conversationId: null, messageId: null, package: null, setMenu: null, menuLines: [], entertainment: [], otherLines: [], event: {}, cake: null, deposit: null, sources: [],
    ...body,
  } as BeoAiApproveBody;
  return send("POST", `/api/events/${eventId}/beo/ai-fill/approve`, full);
};
const read = async (eventId: string) => {
  const res = await send("GET", `/api/events/${eventId}/beo`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const kitchenOf = async (eventId: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a plan read field by field
  (await q<{ menus: Record<string, any>; simplified_menus: Record<string, any> | null }>("select menus, simplified_menus from beo_kitchen_plans where event_id = $1", [eventId]))[0] ?? null;
const stepsOf = async (eventId: string) => ({ beoStepsDoneAt: (await q<{ beo_steps_done_at: Date | null }>("select beo_steps_done_at from core_events where id = $1", [eventId]))[0]!.beo_steps_done_at });
/** The party's row of the POS's view. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a view row read field by field
const viewOf = async (eventId: string) => (await q<Record<string, any>>("select * from otoapp_v.event_packages where event_id = $1", [eventId]))[0] ?? null;
/** The adults' mode as the BEO reads it now: the stored plan and the party's steps. */
const modeNow = async (eventId: string) => adultsModeOf((await kitchenOf(eventId))?.menus, await stepsOf(eventId));

/** The switch the POS read until now, and the mode beside it, agree; the view publishes the same mode. */
async function inStep(eventId: string, expected: string) {
  const plan = await kitchenOf(eventId);
  assert.ok(plan, `${eventId}: a plan`);
  assert.ok(isAdultsMode(plan!.menus.adultsMode), `${eventId}: the mode is stored (${JSON.stringify(plan!.menus.adultsMode)})`);
  assert.equal(plan!.menus.adultsMode, expected, "the mode stored");
  assert.equal(typeof plan!.menus.adultsDiffer, "boolean", "the switch stored");
  assert.equal(plan!.menus.adultsDiffer, plan!.menus.adultsMode === "own", "the switch is on exactly when the mode is Own");
  assert.equal(await modeNow(eventId), expected, "the BEO reads it");
  const row = await viewOf(eventId);
  assert.ok(row, `${eventId}: the POS's view has the party`);
  assert.equal(row!.kitchen_plan.adults_mode, expected, "the POS's view publishes it");
  written.add(eventId);
}

try {
  await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1097 ${run}`, `zz-1097-${run}`]);
  await q("insert into branches (id, tenant_id, name, address, timezone, core_branch_id) values ($1, $2, 'ZZ TEST 1097 park', 'ZZ TEST', 'Asia/Bangkok', $3)", [park, tenant, coreBranch]);
  await q("insert into users (id, email, password, full_name, role, is_active, must_change_password) values ($1, $2, 'x', 'ZZ TEST 1097 Host', 'manager', true, false)", [manager, `zz-1097-${run}@example.com`]);
  await q("insert into beo_set_menu_templates (id, tenant_id, name, items) values ($1, $2, 'ZZ TEST 1097 set menu', $3)", [setMenuId, tenant, JSON.stringify(setMenuItems)]);
  await q("insert into directory_clients (tenant_id, name, key_hash, scopes, is_active) values ($1, $2, $3, $4, true)", [tenant, `ZZ TEST 1097 ${run}`, hashDirectoryKey(tillKey), ["events:write"]]);
  /** Parties made since the release (their steps not finished): "not chosen" until someone picks. */
  const fresh = new Set<string>([ev.parentNew, ev.aiNew, ev.fresh, ev.addDayOf, ev.addMenu]);
  for (const [key, id] of Object.entries(ev)) {
    await q(
      `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at)
       values ($1, $2, $3, 'birthday', $4, '2099-03-14', '13:00', '16:00', 10, 4, 'upcoming', $5)`,
      [id, tenant, park, `ZZ TEST 1097 ${key} ${run}`, fresh.has(id) ? null : new Date("2026-12-01T00:00:00Z")],
    );
    await q("insert into beo_package_snapshots (id, event_id, package_name, base_price) values ($1, $2, 'ZZ TEST package', 1690000)", [randomUUID(), id]);
  }
  const plan = (eventId: string, menus: Record<string, unknown>, setMenu = true) =>
    q("insert into beo_kitchen_plans (id, event_id, food_required, set_menu_enabled, set_menu_template_id, menus, simplified_menus) values ($1, $2, true, $3, $4, $5, $5)", [
      randomUUID(), eventId, setMenu, setMenu ? setMenuId : null, JSON.stringify(menus),
    ]);

  await check("1. the family's set-menu answer is the kids' menu: an Own party's adults' list and mode stay as they were; a Same and a not-chosen party get nothing for the adults", async () => {
    const ownAdults = [copyOfBefore(kidsPizza("Margherita")), padThai()];
    await plan(ev.parentOwn, { kids: [kidsPizza("Margherita"), kidsFries], adults: ownAdults, adultsDiffer: true, adultsMode: "own" });
    await plan(ev.parentSame, { kids: [kidsFries], adults: [], adultsDiffer: false, adultsMode: "same" });
    await plan(ev.parentNew, { kids: [], adults: [] });
    const answer = [{ groupId: PIZZA, chosenOptions: ["Hawaiian"] }, { groupId: RICE, chosenOptions: ["Chicken"] }];
    for (const id of [ev.parentOwn, ev.parentSame, ev.parentNew]) {
      const token = `zz-1097-${id}`;
      await q("insert into beo_set_menu_selections (id, event_id, template_id, token, is_submitted, selections) values ($1, $2, $3, $4, false, null)", [randomUUID(), id, setMenuId, token]);
      const res = await send("POST", `/api/beo/set-menu-selections/public/${token}/submit`, { selections: answer }, {});
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const kids = (await kitchenOf(id))!.menus.kids as Line[];
      assert.deepEqual(kids.filter((l) => l.source === "set_menu").map((l) => l.itemName), ["Hawaiian", "Chicken", "French fries"], "the kids' set menu is the family's answer");
    }
    const own = await kitchenOf(ev.parentOwn);
    assert.deepEqual(dishes(own!.menus.adults), dishes(ownAdults), "the adults' own list as it was: no copy of the kids' Hawaiian, no Fried rice for the adults");
    assert.deepEqual(dishes(own!.simplified_menus!.adults), dishes(ownAdults), "and its older copy");
    await inStep(ev.parentOwn, "own");
    assert.deepEqual((await kitchenOf(ev.parentSame))!.menus.adults, [], "Same as kids: no list for the adults");
    await inStep(ev.parentSame, "same");
    assert.deepEqual((await kitchenOf(ev.parentNew))!.menus.adults, []);
    await inStep(ev.parentNew, "unset");
  });

  await check("1b. the adults' preorder planned before the family chose (D7): the family's answer is still the kids' menu, never written into the adults' own list", async () => {
    // Own menu with the adults' dishes typed at booking, the kids' list still empty until the family answers the link.
    await plan(ev.parentPreorder, { kids: [], adults: [padThai()], adultsDiffer: true, adultsMode: "own" });
    const token = `zz-1097-preorder-${ev.parentPreorder}`;
    await q("insert into beo_set_menu_selections (id, event_id, template_id, token, is_submitted, selections) values ($1, $2, $3, $4, false, null)", [randomUUID(), ev.parentPreorder, setMenuId, token]);
    const res = await send("POST", `/api/beo/set-menu-selections/public/${token}/submit`, { selections: [{ groupId: PIZZA, chosenOptions: ["Hawaiian"] }, { groupId: RICE, chosenOptions: ["Chicken"] }] }, {});
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const stored = (await kitchenOf(ev.parentPreorder))!;
    assert.deepEqual((stored.menus.kids as Line[]).filter((l) => l.source === "set_menu").map((l) => l.itemName), ["Hawaiian", "Chicken", "French fries"], "the kids' set menu is the family's answer");
    assert.deepEqual(dishes(stored.menus.adults), dishes([padThai()]), "the adults' own list holds their preorder only");
    assert.deepEqual(dishes(stored.simplified_menus!.adults), dishes([padThai()]), "and its older copy");
    await inStep(ev.parentPreorder, "own");
    // The kitchen slip's lines: the set menu is the kids', only the preorder is the adults'.
    const lines = ((await viewOf(ev.parentPreorder))!.kitchen_plan.lines ?? []) as Array<{ name: string; audience?: string }>;
    assert.deepEqual(lines.filter((l) => l.audience === "adults").map((l) => l.name), ["ZZ TEST Pad Thai"], "only the preorder prints for the adults");
  });

  await check("2. a BEO Save made before the family answered: the family's lines for the kids, the adults' list as sent, never the kids' lines copied for the adults", async () => {
    const family = [kidsPizza("Hawaiian"), kidsRice("Chicken"), kidsFries];
    const skewers = line("zz-k9", "ZZ TEST Fruit skewers", 2, { source: "additional" });
    const ownRice = (option: string) => line(`set_${RICE}_${option}_adults`, option, 3, { notes: "(Fried rice)", source: "set_menu", groupId: RICE });
    await plan(ev.staleOwn, { kids: [...family, skewers], adults: [padThai(), ownRice("Shrimp")], adultsDiffer: true, adultsMode: "own" });
    await plan(ev.staleOff, { kids: [...family, skewers], adults: [], adultsDiffer: false, adultsMode: "same" });
    for (const id of [ev.staleOwn, ev.staleOff]) {
      await q("insert into beo_set_menu_selections (id, event_id, template_id, token, is_submitted, submitted_at, selections) values ($1, $2, $3, $4, true, now(), $5)", [
        randomUUID(), id, setMenuId, `zz-1097-stale-${id}`, JSON.stringify([{ groupId: PIZZA, chosenOptions: ["Hawaiian"] }, { groupId: RICE, chosenOptions: ["Chicken"] }]),
      ]);
    }
    const stale = [kidsPizza("Margherita"), kidsFries, skewers];
    const save = (id: string, adults: Line[], adultsDiffer: boolean) =>
      send("PUT", `/api/events/${id}/beo`, {
        kitchenPlan: {
          foodRequired: true, cakeMode: "NONE", setMenuEnabled: true, setMenuTemplateId: setMenuId, setMenuSelectionSubmittedAt: null,
          menus: { kids: stale, adults, adultsDiffer, kidsFoodTime: "", adultsFoodTime: "" }, serviceSchedule: [],
        },
      });
    // Staff changed the adults' own Fried rice to Veggie in a form opened before the family answered.
    const sentOwn = [padThai(5), ownRice("Veggie")];
    const own = await save(ev.staleOwn, sentOwn, true);
    assert.equal(own.status, 200, JSON.stringify(own.body));
    let stored = await kitchenOf(ev.staleOwn);
    assert.deepEqual((stored!.menus.kids as Line[]).map((l) => l.itemName), ["Hawaiian", "Chicken", "French fries", "ZZ TEST Fruit skewers"], "the family's lines stand for the kids");
    assert.deepEqual(dishes(stored!.menus.adults), dishes(sentOwn), "the adults' list as sent: their Veggie, not the stored Shrimp nor a copy of the kids'");
    await inStep(ev.staleOwn, "own");
    // A form that turned "Different for adults" on with a dish of the adults' own.
    const sentOff = [padThai()];
    const off = await save(ev.staleOff, sentOff, true);
    assert.equal(off.status, 200, JSON.stringify(off.body));
    stored = await kitchenOf(ev.staleOff);
    assert.deepEqual(dishes(stored!.menus.adults), dishes(sentOff), "only the adults' own dish: no copy of the family's set menu");
    await inStep(ev.staleOff, "own");
  });

  await check("3. an AI approval of the kids' set menu leaves the adults' list and mode as they were; the adults' dishes the chat names are their own list, no copy of the kids' set menu", async () => {
    const ownRice = line(`set_${RICE}_Shrimp_adults`, "Shrimp", 3, { notes: "(Fried rice)", source: "set_menu", groupId: RICE });
    const ownAdults = [padThai(), ownRice];
    await plan(ev.aiOwn, { kids: [kidsFries], adults: ownAdults, adultsDiffer: true, adultsMode: "own" });
    await plan(ev.aiSame, { kids: [kidsFries], adults: [], adultsDiffer: false, adultsMode: "same" });
    await plan(ev.aiAdults, { kids: [kidsFries], adults: [], adultsDiffer: false, adultsMode: "same" });
    const setMenu = { templateId: setMenuId, choices: [{ itemId: PIZZA, options: ["Margherita"] }, { itemId: RICE, options: ["Veggie"] }] };
    const kidsLine = { menu: "kids" as const, itemName: "ZZ TEST Fruit skewers", quantity: 2, productCode: null, notes: null };
    for (const id of [ev.aiOwn, ev.aiSame, ev.aiNew]) {
      const res = await approve(id, { setMenu, menuLines: [kidsLine] });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const kids = (await kitchenOf(id))!.menus.kids as Line[];
      assert.deepEqual(kids.map((l) => l.itemName), ["Margherita", "Veggie", "French fries", "ZZ TEST Fruit skewers"], "the kids' set menu and the kids' dish");
    }
    assert.deepEqual(dishes((await kitchenOf(ev.aiOwn))!.menus.adults), dishes(ownAdults), "Own: the adults' list as it was, their Shrimp kept, no copy of the kids'");
    await inStep(ev.aiOwn, "own");
    assert.deepEqual((await kitchenOf(ev.aiSame))!.menus.adults, []);
    await inStep(ev.aiSame, "same");
    assert.deepEqual((await kitchenOf(ev.aiNew))!.menus.adults, []);
    await inStep(ev.aiNew, "unset");
    // The chat gives the adults Pasta and a Fried rice of their own: those, and nothing of the kids'.
    const res = await approve(ev.aiAdults, {
      setMenu,
      menuLines: [
        kidsLine,
        { menu: "adults", itemName: "Chicken", quantity: 4, productCode: null, notes: null, option: "Chicken", setMenuItemId: RICE },
        { menu: "adults", itemName: "ZZ TEST Pasta", quantity: 4, productCode: null, notes: null },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const adults = (await kitchenOf(ev.aiAdults))!.menus.adults as Line[];
    assert.deepEqual(adults.map((l) => [l.itemName, l.source ?? null, l.groupId ?? null]), [["Chicken", "set_menu", RICE], ["ZZ TEST Pasta", "additional", null]], "the adults' own Fried rice and Pasta, no Margherita or fries copied");
    await inStep(ev.aiAdults, "own");
  });

  await check("4. the POS's kitchen edit of a kids' set-menu choice leaves the adults' list and mode as they were", async () => {
    const ownAdults = [copyOfBefore(kidsPizza("Margherita")), padThai()];
    await plan(ev.tillOwn, { kids: [kidsPizza("Margherita"), kidsFries], adults: ownAdults, adultsDiffer: true, adultsMode: "own" });
    const changed = await tillEdit(ev.tillOwn, [{ op: "choose", choiceGroup: "Pizza", lineId: kidsPizza("Margherita").id, option: "Hawaiian" }]);
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    const open = await tillEdit(ev.tillOwn, [{ op: "choose", choiceGroup: "Fried rice", lineId: null, option: "Veggie" }]);
    assert.equal(open.status, 200, JSON.stringify(open.body));
    const stored = await kitchenOf(ev.tillOwn);
    assert.deepEqual((stored!.menus.kids as Line[]).map((l) => l.itemName), ["Veggie", "Hawaiian", "French fries"], "the kids' choices");
    assert.deepEqual(dishes(stored!.menus.adults), dishes(ownAdults), "the adults' list as it was: their Margherita stays, no Fried rice copied");
    await inStep(ev.tillOwn, "own");
  });

  await check("5. a party made since the release starts 'not chosen' and nothing blocks: the Food & Drinks Save, the POS's edit and the Day-of view's write go through", async () => {
    const opened = await read(ev.fresh);
    assert.equal(opened.kitchenPlan ?? null, null, "no kitchen plan yet");
    assert.equal(adultsModeOf(opened.kitchenPlan?.menus, opened), "unset", "the record reads 'not chosen'");
    assert.equal((await viewOf(ev.fresh))!.kitchen_plan.adults_mode, "unset", "the POS's view says so before any plan");
    const food = await send("PUT", `/api/events/${ev.fresh}/beo/parts/food`, { version: opened.partVersions.food, kids: { lines: [line("zz-k1", "ZZ TEST Nuggets", 8)], foodTime: "14:00" } });
    assert.equal(food.status, 200, JSON.stringify(food.body));
    await inStep(ev.fresh, "unset");
    const till = await tillEdit(ev.fresh, [{ op: "add", id: randomUUID(), list: "food", name: "ZZ TEST Juice", productCode: null, qty: 4, unitPriceSatang: 0 }]);
    assert.equal(till.status, 200, JSON.stringify(till.body));
    await inStep(ev.fresh, "unset");
    const stored = await kitchenOf(ev.fresh);
    const dayOf = await send("PUT", `/api/events/${ev.fresh}/beo/kitchen-plan`, { menus: { ...stored!.menus, kidsFoodTime: "14:15" } });
    assert.equal(dayOf.status, 200, JSON.stringify(dayOf.body));
    await inStep(ev.fresh, "unset");
    assert.deepEqual((await kitchenOf(ev.fresh))!.menus.adults, [], "nothing put on the adults' list");
  });

  await check("6. adding a dish to the adults' list makes their menu Own: the Day-of view, the party menu route, the Food & Drinks window", async () => {
    await plan(ev.addDayOf, { kids: [line("zz-k1", "ZZ TEST Nuggets", 8)], adults: [], adultsDiffer: false, adultsMode: "unset" }, false);
    const stored = await kitchenOf(ev.addDayOf);
    const dayOf = await send("PUT", `/api/events/${ev.addDayOf}/beo/kitchen-plan`, { menus: { ...stored!.menus, adults: [padThai()], adultsDiffer: true } });
    assert.equal(dayOf.status, 200, JSON.stringify(dayOf.body));
    assert.deepEqual(dishes((await kitchenOf(ev.addDayOf))!.menus.adults), dishes([padThai()]));
    await inStep(ev.addDayOf, "own");
    const made = await send("POST", `/api/events/${ev.addMenu}/beo/party-menu-items`, { actionId: randomUUID(), menu: "adults", name: "ZZ TEST adults satay", station: "kitchen", price: 220, free: false });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.deepEqual(((await kitchenOf(ev.addMenu))!.menus.adults as Line[]).map((l) => l.itemName), ["ZZ TEST adults satay"]);
    await inStep(ev.addMenu, "own");
    await plan(ev.addFood, { kids: [line("zz-k1", "ZZ TEST Nuggets", 8)], adults: [], adultsDiffer: false, adultsMode: "same" }, false);
    const opened = await read(ev.addFood);
    const food = await send("PUT", `/api/events/${ev.addFood}/beo/parts/food`, { version: opened.partVersions.food, adults: { mode: "own", lines: [padThai()] } });
    assert.equal(food.status, 200, JSON.stringify(food.body));
    await inStep(ev.addFood, "own");
  });

  await check("7. Own to Same as kids or No adults' food with a dish the POS has taken money for: the dish and the Own menu stay, in today's words", async () => {
    await plan(ev.paid, { kids: [line("zz-k1", "ZZ TEST Nuggets", 8)], adults: [padThai()], adultsDiffer: true, adultsMode: "own" }, false);
    paidReadings.set(ev.paid, [{ lineId: "zz-a1", billedQuantity: 4, paidQuantity: 4 }]);
    let opened = await read(ev.paid);
    // The window refuses before anything is sent, in today's words.
    const seed = foodDraftOf(opened);
    const held = paidLinesHeldOf(seed, { status: "ok", billing: { ...saleAnswer(ev.paid), beoLines: [{ lineId: "zz-a1", billedQuantity: 4, paidQuantity: 4 }] } } as never);
    for (const to of ["same", "none"] as const) {
      assert.equal(adultsModeRefusal(seed, to, held), `${BEO_PAID_LINE_REFUSAL} ZZ TEST Pad Thai: 4 billed and paid at the POS.`);
    }
    assert.equal(adultsModeRefusal(seed, "own", held), null);
    // A client that skips the window: the route keeps the dish and the Own menu, and says so.
    for (const to of ["same", "none"] as const) {
      const res = await send("PUT", `/api/events/${ev.paid}/beo/parts/food`, { version: opened.partVersions.food, adults: { mode: to } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.paidLinesKept.map((l: { id: string; list: string; paidQuantity: number }) => [l.id, l.list, l.paidQuantity]), [["zz-a1", "adults", 4]]);
      assert.equal(paidLinesKeptWords(res.body.paidLinesKept), "Kept as billed: ZZ TEST Pad Thai (4 paid). Everything else was saved.");
      assert.deepEqual(dishes((await kitchenOf(ev.paid))!.menus.adults), dishes([padThai()]), "the paid dish stays");
      await inStep(ev.paid, "own");
      opened = await read(ev.paid);
    }
    paidReadings.delete(ev.paid);
  });

  await check("through every writer above, the switch the POS read until now is on exactly when the mode is Own", async () => {
    assert.ok(written.size >= 14, `${written.size} parties written`);
    for (const id of written) {
      const menus = (await kitchenOf(id))!.menus;
      assert.equal(menus.adultsDiffer, menus.adultsMode === "own", id);
    }
  });

  console.log(`beo-adults-own-menu.check: ${checks} checks passed`);
} finally {
  for (const s of servers) s.close();
  await pool.end();
  await appDbPool.end().catch(() => undefined);
}
process.exit(checks === 9 ? 0 : 1);
