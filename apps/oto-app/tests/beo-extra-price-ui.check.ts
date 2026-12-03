// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO editor's real Kitchen
// and Bar Plan under jsdom with React, react-query and Radix as the app builds
// them.
//
// SCRUM-949 — an EXTRA line of the BEO's kitchen and bar plan shows its price
// and staff can enter it (the rule itself: tests/beo-extra-price.check.ts):
//
//   1. every EXTRA line of the kids' menu and the bar plan shows a price box
//      beside its count, in the style of the cake's Price box; a SET line
//      shows none;
//   2. the box shows a price the line holds ("each - 450 total" since
//      SCRUM-991); an empty box on a coded line shows the till's price as
//      what will be charged ("till price 290"); an empty box on a line with
//      no code says "Price unresolved - not charged";
//   3. staff enter, change and clear it; Save sends it as the line's price
//      for each item (cleared: 0, none); the plan's extras total follows;
//   4. a weekend party: the till's weekend price, said so;
//   5. the adults' own list: each line shows its own charge, a dish the kids
//      have too among them (SCRUM-1132: two lists, each charged for its count);
//   6. a till whose menu cannot be read: a coded line's price is said
//      unresolved (SCRUM-991), and no total (never a wrong figure);
//   7. SCRUM-940 point 2: the first line made from "Nothing on the kids' menu
//      yet" is saved as the EXTRA it shows;
//   8. SCRUM-999: a billed EXTRA keeps its billing marks through a reload and
//      a Save, on the kitchen's lists as on the bar's, so a count raised after
//      the party is settled is still a line the additional bill counts;
//   9. SCRUM-998: "Different for adults" switched on and an item added to the
//      adults' list, the item goes with the list the screen shows, and the BEO
//      closed without Save and opened again in the same tab is read afresh;
//  10. SCRUM-1002 ruling 3: a billed and paid line's minus at its paid count,
//      its delete, a lower count typed and the adults' switch off are answered
//      in the rule's words; a raise and an unpaid line still change.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-extra-price-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { approvedBeoBillingSources } from "../shared/beoBillingSource";
import { BEO_PAID_LINE_REFUSAL } from "../shared/beoPaidLines";
import { saleAnswer } from "./fixtures/till-billing";

const APP = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/studio/events", pretendToBeVisual: true });
/* eslint-disable @typescript-eslint/no-explicit-any -- the jsdom globals and the compiled bundle's exports are read untyped */
const g = globalThis as Record<string, any>;
const win = dom.window as unknown as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLFormElement", "HTMLTextAreaElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
  try { g[key] = win[key]; } catch { /* a read-only global */ }
}
for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) g[key] = win[key].bind(dom.window);
g.IS_REACT_ACT_ENVIRONMENT = true;
class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
g.ResizeObserver = win.ResizeObserver = ResizeObserverStub;
class PointerEventStub extends dom.window.MouseEvent {
  pointerId = 1;
  pointerType = "mouse";
  isPrimary = true;
}
g.PointerEvent = win.PointerEvent = PointerEventStub;
Object.assign(dom.window.HTMLElement.prototype, { scrollIntoView() {}, hasPointerCapture() { return false; }, setPointerCapture() {}, releasePointerCapture() {} });
win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
win.confirm = () => true;
g.confirm = win.confirm;
const doc = dom.window.document;

// The editor, compiled as Vite builds it, with the react-query and auth it runs on.
const built = buildSync({
  absWorkingDir: APP,
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false,
  tsconfig: APP + "tests/tsconfig.jsx.json",
  define: { "import.meta.env": "{}", "import.meta.env.DEV": "false", "import.meta.env.MODE": '"test"' },
  logLevel: "silent",
  stdin: {
    resolveDir: APP,
    loader: "tsx",
    contents: `
      export * as React from 'react';
      export { act } from 'react';
      export { createRoot } from 'react-dom/client';
      export { QueryClientProvider } from '@tanstack/react-query';
      export { queryClient } from './client/src/lib/queryClient';
      export { AuthContext } from './client/src/hooks/use-auth';
      export { Toaster } from './client/src/components/ui/toaster';
      export { toast } from './client/src/hooks/use-toast';
      export { BeoEventEditor } from './client/src/components/beo/beo-event-editor';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-extra-price-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-extra-price-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0].text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, Toaster, toast, BeoEventEditor } = compiled.exports;

// ─── The server, as the screen sees it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-333333333949";
const item = (code: string, name: string, category: string, station: "kitchen" | "bar", priceSatang: number, priceWeekendSatang = priceSatang) => ({
  code, name, category, parentCategory: station === "kitchen" ? "Food" : "Drinks", station, priceSatang, priceWeekendSatang, beoOnly: false,
});
const TILL = [
  item("CF-24", "Margherita", "Pizza", "kitchen", 29_000, 31_000),
  item("CF-12", "French fries", "Sides", "kitchen", 12_000),
  item("CF-66-1", "Kids juice Apple", "Juice", "bar", 9_050),
];
type Reading = { parks: Array<Record<string, unknown>> };
let tillAnswer: (parkId: string | null) => Reading = (parkId) => ({
  parks: [{ parkId: parkId ?? PARK, parkName: "ZZ TEST Floresta", status: "ok", message: null, items: TILL, readAt: "2026-11-12T07:00:00.000Z" }],
});

type Line = { id: string; itemName: string; quantity: number; notes: string; included: boolean; price: number; source?: string; groupId?: string; productCode?: string; chargeApproved?: boolean; billingSync?: string };
const line = (id: string, itemName: string, over: Partial<Line> = {}): Line => ({ id, itemName, quantity: 1, notes: "", included: false, price: 0, ...over });
type Held = { date: string; kids: Line[]; adults?: Line[]; adultsDiffer?: boolean; bar: Line[] };

type Asked = { method: string; path: string; body: Record<string, unknown> };
const asked: Asked[] = [];
/** SCRUM-1002: what the till says it billed and was paid for, line by line, per party; none: the till not read. */
const TILL_LINES = new Map<string, Array<{ lineId: string; billedQuantity: number; paidQuantity: number }>>();
/** What the BEO's Save answers. */
let putAnswer: (eventId: string) => Record<string, unknown> = () => ({ ok: true });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const BEOS = new Map<string, Held>();
const beoOf = (eventId: string) => {
  const held = BEOS.get(eventId)!;
  return {
    id: eventId, title: "ZZ TEST BEO 949", eventDate: held.date, startTime: "13:00", endTime: "16:00", numChildren: 10, numAdults: 4,
    childName: "Mali", bookingName: "Nok", branchId: PARK, locationText: "Party room 1",
    kitchenPlan: {
      foodRequired: true, cakeMode: "NONE", setMenuEnabled: false, setMenuTemplateId: null,
      menus: { kids: held.kids, adults: held.adults ?? [], ...(held.adultsDiffer !== undefined ? { adultsDiffer: held.adultsDiffer } : {}), kidsFoodTime: "14:00", adultsFoodTime: "" },
      serviceSchedule: [],
    },
    setupPlan: null, barPlan: { serviceTime: "14:00", items: held.bar }, partyDetails: null, partyHost: null, timeline: [], beoTasks: [],
  };
};
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screen asks only its own server");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  asked.push({ method, path: url.pathname, body });
  if (url.pathname === "/api/beo/till-menu" && method === "GET") return json(tillAnswer(url.searchParams.get("parkId")));
  const beo = /^\/api\/events\/([^/]+)\/beo$/.exec(url.pathname);
  if (beo && method === "GET") return json(beoOf(beo[1]!));
  if (beo && method === "PUT") return json(putAnswer(beo[1]!));
  const till = /^\/api\/events\/([^/]+)\/beo\/till-billing$/.exec(url.pathname);
  if (till) {
    const beoLines = TILL_LINES.get(till[1]!);
    return json(beoLines ? { status: "ok", billing: { ...saleAnswer(till[1]!), beoLines }, readAt: "2026-12-02T07:00:00.000Z" } : { status: "not_reachable", message: "The till did not answer." });
  }
  // SCRUM-998: a new item, written as the route writes it (tests/party-menu-item.check.ts pins the route).
  const made = /^\/api\/events\/([^/]+)\/beo\/party-menu-items$/.exec(url.pathname);
  if (made && method === "POST") {
    const held = BEOS.get(made[1]!)!;
    const added: Line = { id: `party_${body.actionId}`, itemName: String(body.name), quantity: 1, notes: "", included: body.free === true, price: body.free ? 0 : Number(body.price), productCode: "PARTY-ZZ998A", chargeApproved: true, billingSync: "plan_only" };
    if (body.menu === "adults") {
      const base = held.adultsDiffer !== true && Array.isArray(body.adultsShown) ? (body.adultsShown as Line[]) : (held.adults ?? []);
      held.adults = [...base, added];
      held.adultsDiffer = true;
    } else if (body.menu === "kids") held.kids = [...held.kids, added];
    else held.bar = [...held.bar, added];
    return json({ line: added, additionalBilling: { status: "plan_only", message: "" }, productId: "99999999-9999-4999-8999-999999999998", productCode: added.productCode, replayed: false });
  }
  if (url.pathname === "/api/beo/party-hosts") return json({ source: "employee", items: [] });
  if (url.pathname === "/api/user") return json(USER);
  if (/\/beo\/billing$/.test(url.pathname)) return json(null);
  if (/^\/api\/beo\/set-menu-selections\/[^/]+$/.test(url.pathname)) return json({ error: "Not found" }, 404);
  return json([]);
};
const USER = { id: "44444444-4444-4444-8444-444444444949", role: "manager", fullName: "ZZ TEST manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [] };
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 6) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const required = (id: string) => { const el = byTestId(id); assert.ok(el, `the screen shows ${id}`); return el; };
/** The screen does not show `id` (a node is never handed to `assert`: see tests/till-menu-ui.check.ts). */
const absent = (id: string, why = "not on the screen") => assert.ok(byTestId(id) === null, `${why}: ${id} is on the screen`);
const click = async (id: string) => { await act(async () => { required(id).click(); }); await settle(); };
/** SCRUM-1029: Food & Drinks lines opened (the menus were tabs; each line opens its part under it and stays open). */
const openLines = async (...lines: string[]) => {
  for (const line of lines) if (byTestId(`food-line-${line}`)?.getAttribute("data-state") === "closed") await click(`button-food-line-${line}`);
};
const setValue = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle();
};
const typeInto = async (id: string, value: string) => {
  // EditableText: a click opens the input under the same test id; a blur commits it.
  await click(id);
  const input = required(id) as HTMLInputElement;
  assert.equal(input.tagName, "INPUT", `${id} opens for typing`);
  await setValue(input, value);
  await act(async () => { input.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true })); });
  await settle();
};
const text = (id: string) => required(id).textContent?.trim() ?? "";

const host = doc.createElement("div");
doc.body.appendChild(host);
const root = createRoot(host);
let mounted = "";
const openBeo = async (eventId: string) => {
  mounted = eventId;
  // The words of the BEO before are taken down: each check reads its own.
  await act(async () => { toast({ title: "ZZ TEST" }).dismiss(); });
  await act(async () => {
    root.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth },
          React.createElement(React.Fragment, null,
            React.createElement(BeoEventEditor, { key: eventId, eventId, onClose: () => undefined }),
            React.createElement(Toaster)))),
    );
  });
  await settle(10);
  assert.ok(byTestId("accordion-food-drinks"), `the BEO ${eventId} is open`);
  // SCRUM-1029: the kitchen and the bar are parts of Food & Drinks.
  await click("accordion-food-drinks");
  await openLines("setup", "kids", "bar");
};
const saved = async () => {
  const before = asked.length;
  await click("button-save-beo");
  const put = asked.slice(before).find((a) => a.method === "PUT" && a.path === `/api/events/${mounted}/beo`);
  assert.ok(put, "Save sent the BEO");
  return put.body as { kitchenPlan: { menus: { kids: Line[]; adults: Line[]; adultsDiffer?: boolean } }; barPlan: { items: Line[] } };
};

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
  } catch (err) {
    const words = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error(`  FAIL  ${title}\n${words.slice(0, 4000)}`);
    process.exit(1);
  }
  checks += 1;
  console.log(`  ok  ${title}`);
};

const WEEKDAY = "2026-12-02";
const SATURDAY = "2026-12-05";
const E1 = "11111111-1111-4111-8111-111111111949";
const E2 = "22222222-2222-4222-8222-222222222949";
const E3 = "33333333-3333-4333-8333-333333333949";
BEOS.set(E1, {
  date: WEEKDAY,
  kids: [
    line("k1", "Margherita", { quantity: 2, productCode: "CF-24" }),
    line("k2", "Durian pizza"),
    line("k3", "French fries", { quantity: 3, productCode: "CF-12", price: 150 }),
    line("k4", "Hawaiian", { source: "set_menu", price: 0 }),
  ],
  bar: [line("b1", "Kids juice Apple", { quantity: 10, productCode: "CF-66-1" }), line("b2", "Juice jug", { source: "set_menu" })],
});

await check("every EXTRA line shows a price box beside its count; a SET line shows none", async () => {
  await openBeo(E1);
  for (const id of ["kids-0", "kids-1", "kids-2", "bar-0"]) assert.ok(byTestId(`input-menu-price-${id}`), `a price box on ${id}`);
  absent("input-menu-price-kids-3", "a SET line has no price box");
  absent("input-menu-price-bar-1", "a SET drink has no price box");
  // In the cake box's style: a click-to-edit number, "Price ฿" while empty.
  assert.equal(text("input-menu-price-kids-0"), "Price ฿");
  assert.equal(text("input-menu-price-kids-2"), "150");
  // SCRUM-1029 (look, staging at 768 to 1440): "Price ฿" kept on one line in a box of one width, the
  // till's words in a column of one width, and on a dish the two in one slot, so the dish names of a
  // list start in one column whatever the till says of each price.
  for (const id of ["kids-0", "kids-1", "kids-2", "bar-0"]) {
    const box = byTestId(`input-menu-price-${id}`)!.className;
    assert.ok(box.includes("w-[4.5rem]") && box.includes("whitespace-nowrap"), `the price box on ${id} reads "Price ฿" on one line`);
    assert.ok(byTestId(`text-menu-price-hint-${id}`)!.className.includes("w-[6.5rem]"), `the till's words on ${id} in their column`);
  }
  for (const id of ["kids-0", "kids-1", "kids-2"]) {
    const slot = byTestId(`menu-price-slot-${id}`);
    assert.ok(slot, `the price slot on ${id}`);
    assert.ok(slot!.contains(byTestId(`input-menu-price-${id}`)) && slot!.contains(byTestId(`text-menu-price-hint-${id}`)), `the box and its words in the slot on ${id}`);
  }
  absent("menu-price-slot-kids-3", "a SET line has no price slot");
  // SCRUM-1029 (look): in a list that holds EXTRA lines, a SET line keeps an empty gap the slot's width,
  // so its name starts where theirs do; the bar's counts and clocks stand in columns the same way.
  for (const [gap, slot] of [["menu-price-gap-kids-3", "menu-price-slot-kids-0"], ["bar-price-gap-1", "bar-price-slot-0"]]) {
    const empty = byTestId(gap);
    assert.ok(empty && empty.childElementCount === 0 && empty.className.includes("w-[11.25rem]"), `an empty gap: ${gap}`);
    assert.ok(byTestId(slot)!.className.includes("min-w-[11.25rem]"), `the slot is as wide: ${slot}`);
  }
  absent("menu-price-gap-kids-0", "an EXTRA line has its slot, no gap");
});

await check("what the till will charge: the till's price for an empty coded box, each for an entered price, not charged with neither; the totals", () => {
  assert.equal(text("text-menu-price-hint-kids-0"), "till price 290");
  // SCRUM-991 (8a09885a2): the hint names an unknown price and says an entered price's line total.
  assert.equal(text("text-menu-price-hint-kids-1"), "Price unresolved - not charged");
  assert.equal(text("text-menu-price-hint-kids-2"), "each - 450 total");
  assert.equal(text("text-menu-price-hint-bar-0"), "till price 90.5");
  // 2 × 290 + 3 × 150; 10 × 90.50.
  assert.equal(text("text-kitchen-extras-total"), "Extras charged at the till: ฿1,030");
  assert.equal(text("text-bar-extras-total"), "Extras charged at the till: ฿905");
});

await check("staff enter, change and clear a price; Save sends it for each item; the totals follow", async () => {
  await typeInto("input-menu-price-kids-0", "300");
  assert.equal(text("text-menu-price-hint-kids-0"), "each - 600 total");
  await typeInto("input-menu-price-kids-2", "");
  assert.equal(text("text-menu-price-hint-kids-2"), "till price 120", "cleared: the till's price again");
  await typeInto("input-menu-price-bar-0", "100");
  assert.equal(text("text-kitchen-extras-total"), "Extras charged at the till: ฿960");
  assert.equal(text("text-bar-extras-total"), "Extras charged at the till: ฿1,000");
  const body = await saved();
  assert.deepEqual(body.kitchenPlan.menus.kids.map((l) => [l.itemName, l.price]), [["Margherita", 300], ["Durian pizza", 0], ["French fries", 0], ["Hawaiian", 0]]);
  assert.deepEqual(body.barPlan.items.map((l) => [l.itemName, l.price]), [["Kids juice Apple", 100], ["Juice jug", 0]]);
});

await check("a weekend party: the till's weekend price, said so; each adults' line charged as its own, a dish the kids have too among them", async () => {
  BEOS.set(E2, {
    date: SATURDAY,
    kids: [line("k1", "Margherita", { quantity: 2, productCode: "CF-24" })],
    adults: [line("a1", "Margherita", { quantity: 2, productCode: "CF-24" }), line("a2", "Margherita", { quantity: 3, productCode: "CF-24" })],
    adultsDiffer: true,
    bar: [],
  });
  await openBeo(E2);
  assert.equal(text("text-menu-price-hint-kids-0"), "till price 310 (weekend)");
  await openLines("adults");
  // SCRUM-1132: the adults' Margherita 2 is theirs, charged as the till charges it, never "with the kids' line".
  assert.equal(text("text-menu-price-hint-adults-0"), "till price 310 (weekend)");
  assert.equal(text("text-menu-price-hint-adults-1"), "till price 310 (weekend)");
  // 2 × 310 for the kids, 2 × 310 + 3 × 310 for the adults.
  assert.equal(text("text-kitchen-extras-total"), "Extras charged at the till: ฿2,170");
  absent("text-bar-extras-total", "no EXTRA drink: no bar total");
});

await check("a till whose menu cannot be read: a coded line's price is said unresolved, never a figure, and no total", async () => {
  queryClient.clear();
  tillAnswer = (parkId) => ({ parks: [{ parkId: parkId ?? PARK, parkName: "ZZ TEST Floresta", status: "not_reachable", message: "The till did not answer.", items: [], readAt: null }] });
  BEOS.set(E3, { date: WEEKDAY, kids: [line("k1", "Margherita", { quantity: 2, productCode: "CF-24" }), line("k2", "Durian pizza"), line("k3", "Chips", { price: 80 })], bar: [] });
  await openBeo(E3);
  // SCRUM-991 (8a09885a2): no till price said while the till's menu is not read; the price is
  // named unresolved where the hint once stayed off the screen.
  assert.equal(text("text-menu-price-hint-kids-0"), "Price unresolved", "no till price said while the till's menu is not read");
  assert.equal(text("text-menu-price-hint-kids-1"), "Price unresolved - not charged");
  assert.equal(text("text-menu-price-hint-kids-2"), "each - 80 total");
  absent("text-kitchen-extras-total", "no total rather than a wrong one");
});

// SCRUM-958 (SCRUM-940 point 2): the first line made from "Nothing on the kids' menu yet" showed the EXTRA
// badge but was saved as included; it is saved as the EXTRA it shows, its price box beside it.
await check("the first line made from Nothing on the kids' menu yet is the EXTRA it shows, and is saved as one", async () => {
  const E4 = "44444444-4444-4444-8444-444444444949";
  BEOS.set(E4, { date: WEEKDAY, kids: [], bar: [] });
  await openBeo(E4);
  await click("button-add-first-menu-kids");
  assert.equal(text("badge-menu-incl-kids-0"), "EXTRA");
  assert.ok(byTestId("input-menu-price-kids-0"), "an EXTRA: its price box");
  await typeInto("input-menu-name-kids-0", "Durian pizza");
  await typeInto("input-menu-price-kids-0", "250");
  const body = await saved();
  assert.deepEqual(body.kitchenPlan.menus.kids.map((l) => [l.itemName, l.included, l.source ?? null, l.price]), [["Durian pizza", false, "additional", 250]]);
});

// SCRUM-999: a kitchen EXTRA billed after the party was settled lost its billing marks when the BEO
// was opened again (the bar's kept theirs), so the next Save stored it unmarked and a count raised
// then was billed for nothing. Each list now opens its lines with their marks, as the bar always did.
await check("a billed EXTRA keeps its billing marks through a reload and a Save, kitchen and bar alike; raised, it is still billed", async () => {
  const E5 = "55555555-5555-4555-8555-555555555949";
  const billed = { chargeApproved: true, billingSync: "synced" };
  BEOS.set(E5, {
    date: WEEKDAY,
    kids: [
      line("k1", "ZZ TEST dish A", { price: 25.03, source: "additional", productCode: "PARTY-ZZ999A", ...billed }),
      // A line saved before its mark existed, or saved without it: opened and saved as it is, never marked.
      line("k2", "ZZ TEST dish B", { price: 10, source: "additional" }),
    ],
    adults: [line("a1", "ZZ TEST adults' own dish", { price: 40, source: "additional", ...billed })],
    adultsDiffer: true,
    bar: [line("b1", "ZZ TEST drink B", { price: 30, productCode: "PARTY-ZZ999B", ...billed })],
  });
  await openBeo(E5);
  await click("button-qty-plus-kids-0");
  await typeInto("bar-item-qty-0", "2");
  const body = await saved();
  const marks = (l: Line) => [l.id, l.quantity, l.chargeApproved ?? null, l.billingSync ?? null];
  assert.deepEqual(body.kitchenPlan.menus.kids.map(marks), [["k1", 2, true, "synced"], ["k2", 1, null, null]], "the kids' list keeps its marks");
  assert.deepEqual(body.kitchenPlan.menus.adults.map(marks), [["a1", 1, true, "synced"]], "the adults' own list keeps its marks");
  assert.deepEqual(body.barPlan.items.map(marks), [["b1", 2, true, "synced"]], "the bar keeps its marks, as it always did");
  // What the additional bill counts once this Save is stored (shared/beoBillingSource.ts): the raised
  // kitchen line and the raised drink, each at its new count, and the adults' own line.
  const counted = approvedBeoBillingSources(body.kitchenPlan.menus, body.barPlan.items).map((l) => [l.id, l.quantity, l.billingArea]);
  assert.deepEqual(counted, [["k1", 2, "food"], ["a1", 1, "food"], ["b1", 2, "bar"]]);
});

const adultsNames = () => [...doc.querySelectorAll('[data-testid^="input-menu-name-adults-"]')].map((el) => el.textContent?.trim() ?? "");
const said = (words: string) => doc.body.textContent?.includes(words) ?? false;
const wordsDown = async () => { await act(async () => { toast({ title: "ZZ TEST" }).dismiss(); }); await settle(); };

// SCRUM-998: turning "Different for adults" on copies the kids' dishes on screen only, and the BEO's
// first read was kept for the tab's life, so the BEO closed without Save and opened again showed the
// switch off and no adults' list: a Save there dropped the item. The item now goes with the list the
// screen shows, and the BEO opened again is read afresh.
await check("SCRUM-998: switched on and an item added to the adults' list, closed without Save and opened again in this tab: the switch on and the item (SCRUM-1097: nothing of the kids' copied); the saved list is the screen's", async () => {
  const E6 = "66666666-6666-4666-8666-666666666949";
  BEOS.set(E6, { date: WEEKDAY, kids: [line("k1", "ZZ TEST kids pasta", { quantity: 2, price: 120, source: "additional", chargeApproved: true })], adults: [], adultsDiffer: false, bar: [] });
  await openBeo(E6);
  await openLines("adults");
  assert.equal(required("switch-adults-differ").getAttribute("aria-checked"), "false", "saved off");
  await click("switch-adults-differ");
  // SCRUM-1097 (D6): on starts the adults' own list empty; the kids' pasta is not copied in.
  assert.deepEqual(adultsNames(), [], "nothing of the kids' copied on screen");
  await click("button-add-party-menu-item-adults");
  await setValue(required("input-party-menu-item-name") as HTMLInputElement, "ZZ TEST adults satay");
  await setValue(required("input-party-menu-item-price") as HTMLInputElement, "220");
  const before = asked.length;
  await click("button-party-menu-item-create");
  const post = asked.slice(before).find((a) => a.method === "POST" && a.path === `/api/events/${E6}/beo/party-menu-items`);
  assert.ok(post, "the item was asked for");
  const screen = adultsNames();
  assert.deepEqual(screen, ["ZZ TEST adults satay"]);
  const sent = (post.body.adultsShown ?? []) as Line[];
  assert.deepEqual(sent, [], "the adults' list as the screen showed it (empty) went with the item");
  // Closed without Save, then opened again in the same tab.
  await act(async () => { root.render(React.createElement("div")); });
  await settle();
  const reads = () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${E6}/beo`).length;
  const readsBefore = reads();
  await openBeo(E6);
  assert.equal(reads(), readsBefore + 1, "read afresh, not the copy the editor first opened with");
  await openLines("adults");
  assert.equal(required("switch-adults-differ").getAttribute("aria-checked"), "true", "the switch on");
  assert.deepEqual(adultsNames(), screen, "the item, as the screen showed it");
  // The saved list (written as the route writes it) is the screen's, line for line.
  assert.deepEqual(BEOS.get(E6)!.adults!.map((l) => l.id), [...sent.map((l) => l.id), `party_${post.body.actionId}`]);
});

// SCRUM-1002, ruling 3: a line already billed and paid is neither lowered below its paid count nor
// deleted. The screen answers the press with the rule's words; the Save's server enforces it and
// says which line it kept (tests/beo-paid-lines.check.ts).
await check("SCRUM-1002: a paid line's minus at its paid count, its delete, a lower count typed and the adults' switch off are answered and change nothing; a raise and an unpaid line still change; a kept line is said", async () => {
  const E7 = "77777777-7777-4777-8777-777777777949";
  const billed = { chargeApproved: true, billingSync: "synced" };
  BEOS.set(E7, {
    date: WEEKDAY,
    kids: [line("k1", "ZZ TEST paid pizza", { quantity: 2, price: 100, source: "additional", ...billed }), line("k2", "ZZ TEST open fries", { quantity: 2, price: 50, source: "additional", ...billed })],
    adults: [line("a1", "ZZ TEST paid satay", { price: 220, source: "additional", ...billed })],
    adultsDiffer: true,
    bar: [line("b1", "ZZ TEST paid cola", { quantity: 2, price: 30, ...billed })],
  });
  TILL_LINES.set(E7, [
    { lineId: "k1", billedQuantity: 2, paidQuantity: 2 },
    { lineId: "k2", billedQuantity: 2, paidQuantity: 0 },
    { lineId: "a1", billedQuantity: 1, paidQuantity: 1 },
    { lineId: "b1", billedQuantity: 2, paidQuantity: 2 },
  ]);
  await openBeo(E7);
  await click("button-qty-minus-kids-0");
  assert.equal(text("text-menu-qty-kids-0"), "2", "not below its paid count");
  assert.ok(said(BEO_PAID_LINE_REFUSAL) && said("ZZ TEST paid pizza: 2 billed and paid at the till."), "the press is answered in the rule's words");
  await wordsDown();
  await click("button-remove-menu-item-kids-0");
  assert.equal(text("input-menu-name-kids-0"), "ZZ TEST paid pizza", "not deleted");
  assert.ok(said(BEO_PAID_LINE_REFUSAL));
  await wordsDown();
  await click("button-qty-plus-kids-0");
  assert.equal(text("text-menu-qty-kids-0"), "3", "a raise goes through");
  await click("button-qty-minus-kids-0");
  assert.equal(text("text-menu-qty-kids-0"), "2", "back to its paid count");
  assert.ok(!said(BEO_PAID_LINE_REFUSAL), "nothing refused");
  // The fries are on a bill not yet paid: lowered and removed as before.
  await click("button-qty-minus-kids-1");
  assert.equal(text("text-menu-qty-kids-1"), "1");
  await click("button-remove-menu-item-kids-1");
  absent("menu-item-kids-1", "the unpaid fries removed");
  // The bar: a lower count typed, and the delete.
  await typeInto("bar-item-qty-0", "1");
  assert.equal(text("bar-item-qty-0"), "2", "the paid cola's count stays");
  assert.ok(said("ZZ TEST paid cola: 2 billed and paid at the till."));
  await wordsDown();
  await click("bar-item-delete-0");
  assert.ok(byTestId("bar-item-0"), "the paid cola stays");
  assert.ok(said(BEO_PAID_LINE_REFUSAL));
  await wordsDown();
  // The adults' own list holds a paid line: the switch stays on.
  await openLines("adults");
  await click("switch-adults-differ");
  assert.equal(required("switch-adults-differ").getAttribute("aria-checked"), "true");
  assert.ok(said("ZZ TEST paid satay: 1 billed and paid at the till."));
  await wordsDown();
  // The Save sends the paid lines as they stand; a line the server kept is said.
  putAnswer = (eventId) => (eventId === E7 ? { ok: true, paidLinesKept: [{ id: "k1", itemName: "ZZ TEST paid pizza", list: "kids", paidQuantity: 2 }] } : { ok: true });
  try {
    const body = await saved();
    assert.deepEqual(body.kitchenPlan.menus.kids.map((l) => [l.id, l.quantity]), [["k1", 2]]);
    assert.deepEqual(body.kitchenPlan.menus.adults.map((l) => [l.id, l.quantity]), [["a1", 1]]);
    assert.deepEqual(body.barPlan.items.map((l) => [l.id, l.quantity]), [["b1", 2]]);
    assert.ok(said(BEO_PAID_LINE_REFUSAL) && said("Kept as billed: ZZ TEST paid pizza (2 paid). Everything else was saved."), "the Save's kept line is said");
  } finally {
    putAnswer = () => ({ ok: true });
  }
});

await act(async () => { root.unmount(); });
console.log(`beo-extra-price-ui.check: ${checks} checks passed`);
process.exit(checks === 9 ? 0 : 1);
