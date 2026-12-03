// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them, with the window's width given to
// matchMedia as a browser answers it.
//
// SCRUM-1167 (B1 of the check at Robinson Chalong, 4 December 2026): THE RECORD SHOWS A DEPOSIT THE
// PARTY HOLDS WHEN THE POS GIVES NO QUOTE, at every width, as Robinson Chalong will run it (the
// record on, "The POS takes deposits here" off: a manager types the deposit) and as Central
// Floresta does (both on):
//
//   1. wide (1440): the Deposit fact "฿2,500 paid · 2 Dec · recorded in the BEO" green; Still to
//      pay "No quote from the POS · Why: see Money" grey; the Money part's Deposit row "Paid 2 Dec,
//      recorded in the BEO" with its green figure, Still to pay and the note with the reason whole;
//   2. a landscape tablet (1180) and an upright one (820): the money cells' short lines, never cut
//      ("2 Dec · in the BEO", "No POS quote");
//   3. a phone (390): the overview's Deposit fact on its short line where the park types deposits
//      ("2 Dec · in the BEO", never cut; as wide where the POS takes them), Still to pay short; the
//      Money page's rows;
//   4. the read-only Party Details: the Money rows show the deposit;
//   5. the setting on, a deposit taken at the POS on a party with no quote: shown ("at the POS");
//   6. no deposit and no quote: both facts and both rows as before;
//   7. (fault 3, W1) the Money part's words: where a manager types the deposit "price from the POS"
//      and two short lines, "The price is the POS's quote of the party's package and extras." / "A
//      manager records the deposit in the BEO." ("Price from the POS" on a phone), on the record and
//      the read-only Party Details; where the POS takes deposits exactly today's words, wide and on a
//      phone.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-typed-deposit-ui.check.ts
import assert from "node:assert/strict";
import { Module, createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { noQuoteAnswer } from "./fixtures/till-billing";

const APP = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/studio/events/kanban", pretendToBeVisual: true });
/* eslint-disable @typescript-eslint/no-explicit-any -- the jsdom globals and the compiled bundle's exports are read untyped */
const g = globalThis as Record<string, any>;
const win = dom.window as unknown as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLFormElement", "HTMLTextAreaElement", "HTMLSelectElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "InputEvent", "PopStateEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
  try { g[key] = win[key]; } catch { /* a read-only global */ }
}
for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) g[key] = win[key].bind(dom.window);
g.IS_REACT_ACT_ENVIRONMENT = true;
class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
g.ResizeObserver = win.ResizeObserver = ResizeObserverStub;
class IntersectionObserverStub { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
g.IntersectionObserver = win.IntersectionObserver = IntersectionObserverStub;
class PointerEventStub extends dom.window.MouseEvent {
  pointerId = 1;
  pointerType = "mouse";
  isPrimary = true;
}
g.PointerEvent = win.PointerEvent = PointerEventStub;
Object.assign(dom.window.HTMLElement.prototype, { scrollIntoView() {}, hasPointerCapture() { return false; }, setPointerCapture() {}, releasePointerCapture() {} });

/** The window's width, as matchMedia answers "(max-width: Npx)" for it. */
let width = 1440;
win.matchMedia = (query: string) => {
  const m = /max-width:\s*(\d+)px/.exec(query);
  return { matches: m ? width <= Number(m[1]) : false, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
};
const doc = dom.window.document;

const built = buildSync({
  absWorkingDir: APP,
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false,
  tsconfig: APP + "tests/tsconfig.jsx.json",
  define: { "import.meta.env": '{"DEV":false,"PROD":true,"MODE":"production"}' },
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
      export { BeoRecord } from './client/src/components/beo/record/BeoRecord';
      export { BeoRecordReadOnly } from './client/src/components/beo/record/BeoRecordReadOnly';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-typed-deposit-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-typed-deposit-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, BeoRecordReadOnly } = compiled.exports;

// ─── The invented party: no package, so the POS cannot price it ─────────────

const PARK = "33333333-3333-4333-8333-000000001167";
const PARTY_ID = "11111111-1111-4111-8111-000000001167";
const MANAGER = { id: "44444444-4444-4444-8444-000000001167", email: "zz-test-1167@example.com", fullName: "ZZ TEST Manager", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const REASON = noQuoteAnswer(PARTY_ID).noQuote.message;
const PARTY_BASE = {
  id: PARTY_ID, tenantId: "t", branchId: PARK, eventType: "birthday", status: "upcoming", createdAt: "2026-12-03T03:00:00.000Z", updatedAt: "2026-12-04T08:42:00.000Z",
  branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" }, timeline: [], lineItems: [], beoTasks: [],
  partVersions: { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) },
  title: "ZZ TEST 1167 party", eventDate: "2026-12-23", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila", kidTurningAge: 6, numChildren: 12, numAdults: 10,
  bookingName: "ZZ TEST Family", locationId: "loc-a", location: { name: "Party Room A" }, inboxConversationId: null, beoStepsDoneAt: "2026-12-03T00:00:00.000Z",
  partyHost: { assignedEmployeeId: "emp-a", assignedEmployeeName: "ZZ TEST Host A" },
  kitchenPlan: { foodRequired: true, setMenuEnabled: false, menus: { adultsMode: "own", adultsDiffer: true, kids: [], adults: [] } },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", simplifiedTasks: [] } },
  packageSnapshot: null,
  entertainmentSelections: [],
  allergy: beoAllergyOf({}),
};

/** What the server answers, changed per check. */
const world = {
  oneDeposit: { amountThb: 2500, date: "2026-12-02" } as { amountThb: number; date: string | null } | null,
  posDeposits: [] as { id: string; amountSatang: number; methodCode: string; kind: string; takenAt: string; businessDate: string; writeBack: null }[],
  /** SCRUM-1137: the parks where the POS takes deposits (off at Robinson Chalong). */
  posParks: [] as string[],
};
const reset = () => {
  world.oneDeposit = { amountThb: 2500, date: "2026-12-02" };
  world.posDeposits = [];
  world.posParks = [];
};

type Asked = { method: string; path: string };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  asked.push({ method, path });
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming" }]);
  if (path === "/api/beo/pos-deposits") return json({ parks: world.posParks });
  const m = /^\/api\/events\/([^/]+)\/(.*)$/.exec(path);
  if (!m || m[1] !== PARTY_ID) return json({ error: "Event not found" }, 404);
  const rest = m[2]!;
  if (rest === "beo" && method === "GET") return json({ ...PARTY_BASE, oneDeposit: world.oneDeposit });
  if (rest === "beo/till-billing") return json({ status: "ok", billing: noQuoteAnswer(PARTY_ID), readAt: new Date().toISOString() });
  if (rest === "beo/deposit-request" && method === "GET") {
    return json({ status: "ok", readAt: new Date().toISOString(), answer: { eventId: PARTY_ID, hasConversation: false, current: null, history: [], posDeposits: world.posDeposits } });
  }
  if (rest === "beo/programme" && method === "GET") return json({ version: PARTY_BASE.partVersions.programme, partVersions: PARTY_BASE.partVersions, programme: { rows: [], hidden: [], untimed: [] } });
  if (rest === "rsvp-summary") return json({ total: 0, attending: 0, declined: 0, maybe: 0, totalKids: 0, totalAdults: 0 });
  if (rest === "parent-portal-token" || rest === "guest-invite-token") return json({ error: "none" }, 404);
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const waitFor = async (what: string, find: () => boolean, rounds = 160) => {
  for (let i = 0; i < rounds; i++) {
    if (find()) return;
    await settle(1);
  }
  assert.fail(`not seen: ${what}`);
};
/** An element's words as a person reads them: each piece of text apart, a comma, a full stop or a colon kept on its word. */
const textOf = (el: Element | null): string | null => {
  if (!el) return null;
  const walker = doc.createTreeWalker(el, dom.window.NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue ?? "");
  return parts.map((t) => t.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").replace(/ ([,.:])/g, "$1").trim();
};
const click = async (el: HTMLElement | null) => {
  assert.ok(el, "the button is there");
  await act(async () => { el.click(); });
  await settle(2);
};

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  reset();
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
async function render(element: unknown) {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  doc.body.innerHTML = "";
  asked.length = 0;
  queryClient.clear();
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  const auth = { user: MANAGER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, element)));
  });
}
/** The record at a width, once the POS, its deposit reading and the park's setting have answered. */
async function mount(at: number) {
  width = at;
  await render(React.createElement(BeoRecord, { eventId: PARTY_ID, onClose: () => {}, setGuard: () => {} }));
  await waitFor("the record read", () => !!textOf(byTestId("beo-record-title")));
  await waitFor("the POS read", () => !/Reading the POS/.test(textOf(byTestId("beo-record-cell-still")) ?? "Reading the POS"));
  await waitFor("the deposit read", () => asked.some((a) => a.path.endsWith("/beo/deposit-request")));
  await settle(4);
}
const cellLines = (id: string) => [...byTestId(`beo-record-cell-${id}`)!.querySelectorAll(".br-cell-value, .br-cell-sub")].map((el) => textOf(el));
/** The Money part's quiet words beside its title. */
const moneyAside = () => byTestId("beo-record-pane-money")!.querySelector(".br-part-head .br-mu");
/** Fault 3 (W1): the Money part's words, each state. */
const TYPED_INTRO = "The price is the POS's quote of the party's package and extras. A manager records the deposit in the BEO.";
const POS_INTRO = "The POS holds the bill. These are its figures: nothing here is typed in or added up in the BEO.";
const openMoney = async () => {
  await click(byTestId("beo-record-part-money"));
  await waitFor("the Money part", () => !!byTestId("beo-record-pane-money"));
  // SCRUM-1137: the Money part reads the park's setting itself.
  await waitFor("the park's setting read", () => asked.some((a) => a.path === "/api/beo/pos-deposits"));
  await settle(4);
};

// ─── 1. Wide ─────────────────────────────────────────────────────────────────

await check("wide (1440), the setting off: the Deposit fact shows the typed deposit, green; Still to pay 'No quote from the POS'; the Money rows the same, the reason whole in the note", async () => {
  await mount(1440);
  assert.equal(textOf(byTestId("beo-record-cell-deposit")), "Deposit ฿2,500 paid 2 Dec · recorded in the BEO");
  assert.equal(byTestId("beo-record-cell-deposit")!.getAttribute("data-tone"), "green");
  assert.equal(byTestId("beo-record-cell-deposit")!.getAttribute("aria-label"), "Deposit: ฿2,500 paid, 2 Dec · recorded in the BEO. Open Money");
  assert.equal(textOf(byTestId("beo-record-cell-still")), "Still to pay No quote from the POS Why: see Money");
  assert.equal(byTestId("beo-record-cell-still")!.getAttribute("data-tone"), "grey");
  await openMoney();
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 2 Dec, recorded in the BEO ฿2,500");
  assert.equal(byTestId("beo-record-money-deposit")!.getAttribute("data-tone"), "green");
  assert.ok(byTestId("beo-record-money-deposit-amount")!.querySelector(".br-tone-green"), "the figure a green chip, as with a quote");
  assert.equal(textOf(byTestId("beo-record-money-still")), "Still to pay No quote from the POS");
  assert.equal(byTestId("beo-record-money-still")!.getAttribute("data-tone"), "grey");
  assert.equal(textOf(byTestId("beo-record-money-problem")), REASON);
  assert.equal(textOf(byTestId("beo-record-money-typed-open")), "Change the deposit paid");
  assert.equal(byTestId("beo-record-money-breakdown-toggle"), null, "no POS breakdown without a quote");
  // Fault 3 (W1): above "Change the deposit paid", words that are true where a manager types the deposit.
  assert.equal(textOf(moneyAside()), "price from the POS");
  assert.equal(textOf(byTestId("beo-record-money-intro")), TYPED_INTRO);
  assert.equal(byTestId("beo-record-money-intro")!.querySelectorAll("br").length, 1, "two short lines, each its own");
  assert.doesNotMatch(textOf(byTestId("beo-record-pane-money"))!, /read-only|The POS holds the bill|nothing here is typed in/);
  assert.equal(asked.filter((a) => a.method !== "GET").length, 0, "nothing is written");
});

// ─── 2. Tablets ──────────────────────────────────────────────────────────────

await check("a landscape tablet (1180) and an upright one (820): the money cells' short lines, the deposit shown, nothing cut", async () => {
  for (const at of [1180, 820]) {
    await mount(at);
    assert.deepEqual(cellLines("deposit"), ["฿2,500 paid", "2 Dec · in the BEO"], `${at}`);
    assert.deepEqual(cellLines("still"), ["No POS quote", "Why: see Money"], `${at}`);
    assert.deepEqual([byTestId("beo-record-cell-deposit")!.getAttribute("data-tone"), byTestId("beo-record-cell-still")!.getAttribute("data-tone")], ["green", "grey"], `${at}`);
    await openMoney();
    assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 2 Dec, recorded in the BEO ฿2,500", `${at}`);
  }
});

// ─── 3. A phone ──────────────────────────────────────────────────────────────

await check("a phone (390): the overview's Deposit fact shows the deposit on its short line where the park types deposits (never cut), Still to pay short; the Money page's rows the same", async () => {
  await mount(390);
  await waitFor("the park's setting read", () => asked.some((a) => a.path === "/api/beo/pos-deposits"));
  await settle(4);
  const facts = [...byTestId("beo-record-summary")!.querySelectorAll("button")];
  assert.deepEqual(facts.map((b) => textOf(b)).slice(2), ["Deposit ฿2,500 paid 2 Dec · in the BEO", "Still to pay No POS quote Why: see Money"]);
  assert.equal(facts[2]!.getAttribute("aria-label"), "Deposit: ฿2,500 paid, 2 Dec · recorded in the BEO. Open Money", "the whole words to a screen reader");
  assert.deepEqual(facts.map((b) => b.getAttribute("data-tone")).slice(2), ["green", "grey"]);
  await click(byTestId("beo-record-part-money"));
  await waitFor("the phone's Money page", () => !!byTestId("beo-record-pane-money"));
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 2 Dec, recorded in the BEO ฿2,500");
  assert.equal(textOf(byTestId("beo-record-money-still")), "Still to pay No quote from the POS");
  await waitFor("the park's setting read", () => !!byTestId("beo-record-money-on-a-tablet"));
  assert.equal(textOf(byTestId("beo-record-money-on-a-tablet")), "A deposit paid in cash or by bank transfer is recorded on a tablet or computer.");
  // Fault 3 (W1): the phone's line under the title.
  assert.equal(textOf(byTestId("beo-record-money-intro")), "Price from the POS");
});

// ─── 4. The read-only Party Details ──────────────────────────────────────────

await check("the read-only Party Details: the Money rows show the deposit and Still to pay's words; no money action", async () => {
  width = 1440;
  await render(React.createElement(BeoRecordReadOnly, { eventId: PARTY_ID }));
  await waitFor("the Money rows", () => /Paid 2 Dec/.test(textOf(byTestId("beo-record-money-rows")) ?? ""));
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 2 Dec, recorded in the BEO ฿2,500");
  assert.equal(textOf(byTestId("beo-record-money-still")), "Still to pay No quote from the POS");
  for (const id of ["beo-record-money-ask", "beo-record-money-typed-open", "beo-record-money-typed-deposit", "beo-record-money-at-the-pos"]) assert.equal(byTestId(id), null, id);
  // Fault 3 (W1): the part's words are the park's, on the read-only page too.
  await waitFor("the park's setting read", () => textOf(byTestId("beo-record-money-intro")) === TYPED_INTRO);
  assert.equal(textOf(moneyAside()), "price from the POS");
});

// ─── 5. The setting on ───────────────────────────────────────────────────────

await check("the setting on: a deposit taken at the POS on a party with no quote is shown ('at the POS'), the board's words below; nothing typed", async () => {
  world.posParks = [PARK];
  world.oneDeposit = { amountThb: 1000, date: "2026-12-02" };
  world.posDeposits = [{ id: "pos-1", amountSatang: 100_000, methodCode: "cash", kind: "deposit", takenAt: "2026-12-02T05:00:00.000Z", businessDate: "2026-12-02", writeBack: null }];
  await mount(1440);
  assert.equal(textOf(byTestId("beo-record-cell-deposit")), "Deposit ฿1,000 paid 2 Dec · at the POS");
  assert.equal(byTestId("beo-record-cell-deposit")!.getAttribute("data-tone"), "green");
  assert.equal(textOf(byTestId("beo-record-cell-still")), "Still to pay No quote from the POS Why: see Money");
  await openMoney();
  await waitFor("the board's words", () => !!byTestId("beo-record-money-at-the-pos"));
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 2 Dec at the POS ฿1,000");
  assert.equal(byTestId("beo-record-money-typed-deposit"), null, "nothing typed where the POS takes deposits");
  // Fault 3: where the POS takes deposits the part's words are exactly today's, wide and on a phone.
  assert.equal(textOf(moneyAside()), "from the POS · read-only");
  assert.equal(textOf(byTestId("beo-record-money-intro")), POS_INTRO);
  assert.equal(byTestId("beo-record-money-intro")!.querySelector("br"), null, "one line, as before");
  await mount(390);
  await waitFor("the park's setting read", () => asked.some((a) => a.path === "/api/beo/pos-deposits"));
  await settle(4);
  // The phone's overview as before where the POS takes deposits: the wide words.
  assert.equal(textOf(byTestId("beo-record-cell-deposit")), "Deposit ฿1,000 paid 2 Dec · at the POS");
  await click(byTestId("beo-record-part-money"));
  await waitFor("the phone's Money page", () => !!byTestId("beo-record-pane-money"));
  await waitFor("the board's short words", () => !!byTestId("beo-record-money-at-the-pos-words"));
  assert.equal(textOf(byTestId("beo-record-money-intro")), "From the POS, read-only");
});

// ─── 6. No deposit, no quote ─────────────────────────────────────────────────

await check("no deposit and no quote: both facts and both rows as before, grey; the typed deposit offers 'Record a deposit paid'", async () => {
  world.oneDeposit = { amountThb: 0, date: null };
  await mount(1440);
  assert.equal(textOf(byTestId("beo-record-cell-deposit")), "Deposit No quote from the POS Why: see Money");
  assert.equal(textOf(byTestId("beo-record-cell-still")), "Still to pay No quote from the POS Why: see Money");
  assert.deepEqual([byTestId("beo-record-cell-deposit")!.getAttribute("data-tone"), byTestId("beo-record-cell-still")!.getAttribute("data-tone")], ["grey", "grey"]);
  await openMoney();
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit No quote from the POS");
  assert.equal(textOf(byTestId("beo-record-money-still")), "Still to pay No quote from the POS");
  assert.equal(textOf(byTestId("beo-record-money-typed-open")), "Record a deposit paid");
  await mount(390);
  const facts = [...byTestId("beo-record-summary")!.querySelectorAll("button")].map((b) => textOf(b)).slice(2);
  assert.deepEqual(facts, ["Deposit No POS quote Why: see Money", "Still to pay No POS quote Why: see Money"]);
});

if (root) await act(async () => { root!.unmount(); });
const EXPECTED = 6;
assert.equal(checks, EXPECTED, `${EXPECTED} checks were to run`);
console.log(`beo-typed-deposit-ui.check: ${checks} checks passed`);
process.exit(0);
