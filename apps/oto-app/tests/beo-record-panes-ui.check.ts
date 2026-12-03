// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them.
//
// SCRUM-1094 (BEO redesign story B, B4 and B5; BUILD_PLAN.md 4.3, 4.6, 2.6, D31, D33, R4):
// the record's read-only parts on screen, for a FULL party, an EMPTY one and one STORED THE
// OLD WAY:
//
//   1. Event, Food & Drinks, Programme, Notes, Money and Family links each draw their part from
//      the reads; the allergy shows once in full (the line atop Food & Drinks) and once compact
//      (the summary bar's cell), nowhere else, never "all clear";
//   2. the Money rows equal the summary bar's two cells (a quote; a sale with an additional bill
//      open); the POS not answering is said in the rows and the cells alike, never ฿0; the POS's
//      breakdown folds open in place; the Quote PDF before the party is settled;
//   3. the managers' typed deposit (R4) is one action: it refuses to go below what was paid by
//      payment link and sends nothing then; a raise goes through the Billing section's own write
//      with the deposit the record read (SCRUM-840), and the record reads the party again.
//      SCRUM-1137: that is at a park where the POS does not take deposits (OFF, the default);
//      where it does (ON) the Money part says the board's words and types nothing (H5);
//   4. "Ask for another payment by link" (D33): one press, its own id kept for the retry after a
//      lost answer, so the request is never made twice; SCRUM-1116: Continue opens the window
//      that shows who receives it and the words, and only its Send makes the press;
//   5. an empty party: "Not set" with the attention dots, the amber allergy line with its dot,
//      adults' food not chosen; an older party: its older boxes, its invoice rows "not the bill";
//   6. staff who are not managers read the parts with no money actions ("Only a manager can type
//      or change the deposit."), and no "Send the menu link";
//   7. Family links: the menu choices, the RSVP replies, and "Copy the WhatsApp message" making
//      the RSVP link once and logging the message, as today's Parent Experience does; SCRUM-1116:
//      the copy buttons sit under "Copy · nothing is sent", and the message shows in a window
//      before it is copied;
//   8. SCRUM-1127: the Programme's states in their tones on screen (an outside company neutral, a
//      show on the POS bill green, a likely repeat amber, rows the BEO makes untinted, the party's
//      end plain, times and counts in strong ink); Money at 1440, 820 and 390 wide: a link that ran
//      out tells the person to press the record's own button by the name it shows, and a
//      ฿1,250,000 figure is drawn whole in a column that grows with it.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-record-panes-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { buildBeoProgramme } from "../shared/beoProgramme";
import { BEO_RECORD_CSS } from "../client/src/components/beo/record/recordStyles";
import { quoteAnswer, saleAnswer } from "./fixtures/till-billing";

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
win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
const copied: string[] = [];
const clipboard = { writeText: async (words: string) => { copied.push(words); } };
// Node has a navigator of its own (it stays the global one): both are given the clipboard.
for (const nav of [dom.window.navigator, globalThis.navigator]) if (nav) Object.defineProperty(nav, "clipboard", { configurable: true, value: clipboard });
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
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-record-panes-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-record-panes-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord } = compiled.exports;

// ─── The three parties, as the server answers them ──────────────────────────

const PARK = "33333333-3333-4333-8333-000000001094";
const MILA = "11111111-1111-4111-8111-000000001094";
const BARE = "77777777-7777-4777-8777-000000001094";
const OLD = "88888888-8888-4888-8888-000000001094";
const MANAGER = { id: "44444444-4444-4444-8444-000000001094", email: "zz-test-1094@example.com", fullName: "ZZ TEST Manager", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const STAFF = { ...MANAGER, id: "55555555-5555-4555-8555-000000001094", fullName: "ZZ TEST Floor", role: "employee" };

const SET_MENU = {
  id: "set-1",
  name: "ZZ TEST Floresta Set",
  items: [
    { id: "g-pizza-1", type: "choice_group", label: "Pizza 1", options: ["Margherita", "Hawaiian"] },
    { id: "g-pizza-2", type: "choice_group", label: "Pizza 2", options: ["Margherita", "Hawaiian"] },
    { id: "g-sweet", type: "choice_group", label: "Sweets", options: ["Mini Pancakes"] },
    { id: "a-fries", type: "always_included", label: "French Fries", qty: 3 },
  ],
};
const ACTS = [
  { id: "act-magic", customName: "Magician", startTime: "15:00", notes: "", outsideCompany: true, people: [] as string[] },
  { id: "act-bubble", customName: "ZZ TEST Bubble Show", startTime: "15:45", notes: "", outsideCompany: false, people: [] as string[] },
];
const party = (id: string, over: Record<string, unknown>) => ({
  id, tenantId: "t", branchId: PARK, eventType: "birthday", status: "confirmed", createdAt: "2026-11-22T03:00:00.000Z", updatedAt: "2026-12-01T08:42:00.000Z",
  branch: { name: "OTO Central Floresta", timezone: "Asia/Bangkok" }, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [],
  partVersions: { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) }, ...over,
});
const PARTIES: Record<string, Record<string, unknown>> = {
  [MILA]: party(MILA, {
    title: "ZZ TEST Mila turns 6", eventDate: "2026-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila", kidTurningAge: 6, numChildren: 12, numAdults: 10,
    bookingName: "ZZ TEST Family", whatsappPhoneRaw: "+66 00 000 0000", expectedExtraKids: 2, expectedExtraAdults: 3, socksArrangement: "guests",
    locationId: "loc-a", location: { name: "Party Room A" }, inboxConversationId: "conv-1", beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
    specialRequests: "The family asks for a photo with the magician.", decoration: "20 blue and silver balloons",
    partyHost: { assignedEmployeeId: "emp-a", assignedEmployeeName: "ZZ TEST Host A", backupEmployeeName: "ZZ TEST Host B" },
    kitchenPlan: {
      foodRequired: true, kitchenNotes: "Cut the grapes in half.", setMenuEnabled: true, setMenuTemplate: SET_MENU, setMenuSelectionStatus: { isSubmitted: true, submittedAt: "2026-11-23T05:00:00.000Z" },
      cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles", cakeQuantity: 1,
      menus: {
        adultsMode: "own", adultsDiffer: true, kidsFoodTime: "14:45", adultsFoodTime: "15:30",
        kids: [
          { id: "k1", itemName: "Margherita", quantity: 1, notes: "(Pizza 1)", source: "set_menu", groupId: "g-pizza-1" },
          { id: "k2", itemName: "Margherita", quantity: 1, notes: "(Pizza 2)", source: "set_menu", groupId: "g-pizza-2" },
          { id: "k3", itemName: "French Fries", quantity: 3, notes: "", source: "set_menu", groupId: "a-fries" },
        ],
        adults: [{ id: "a1", itemName: "Pad Thai", quantity: 4, source: "extra", price: 180 }],
      },
    },
    barPlan: { serviceTime: "14:30", items: [{ id: "d1", itemName: "Lemonade", quantity: 6, source: "set_menu" }] },
    setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", simplifiedTasks: [{ id: "t1", itemLabel: "Balloon arch" }] } },
    packageSnapshot: { packageName: "ZZ TEST Gold Birthday", kidsIncluded: 12, adultsIncluded: 4, includedSummary: "play, programme, cake", slipsTime: "11:00:00", items: [] },
    partyDetails: { items: [{ id: "r1", description: "Photo frame" }], prepaymentReceived: 3000, depositDate: "2026-11-23" },
    entertainmentSelections: [{ id: "sel-1", name: "ZZ TEST Bubble Show", price: 150_000, billable: true }],
    oneDeposit: { amountThb: 3000, date: "2026-11-23" },
    allergy: beoAllergyOf({ allergiesNotes: "One child is allergic to peanuts." }),
  }),
  [BARE]: party(BARE, {
    title: "ZZ TEST Bare party", eventDate: "2026-12-20", startTime: "10:00", endTime: null, childName: null, kidTurningAge: null, numChildren: null, numAdults: null,
    bookingName: null, inboxConversationId: null, beoStepsDoneAt: null, partyHost: null, kitchenPlan: null, barPlan: null, setupPlan: null, packageSnapshot: null, partyDetails: null,
    oneDeposit: { amountThb: 0, date: null }, allergy: beoAllergyOf({}),
  }),
  [OLD]: party(OLD, {
    title: "ZZ TEST Older party", eventDate: "2026-12-05", startTime: "13:00", endTime: "16:00", childName: "ZZ TEST Noa", kidTurningAge: 5, numChildren: 10, numAdults: 4,
    bookingName: "ZZ TEST Older Family", locationText: "Party Room B", inboxConversationId: "conv-3", beoStepsDoneAt: "2026-12-02T00:00:00.000Z",
    activities: "Magic show 15:00", cakeNotes: "Chocolate", specialRequests: "Allergy: sesame",
    partyHost: { assignedEmployeeId: "emp-c", assignedEmployeeName: "ZZ TEST Host C" },
    kitchenPlan: { foodRequired: true, menus: null, simplifiedMenus: { kids: [{ id: "o1", itemName: "Mini Waffles", quantity: 10, source: "set_menu", groupId: "g-sweet" }], adults: [{ id: "o2", itemName: "Green Curry", quantity: 4, source: "extra" }] }, cakeMode: "INTERNAL", cakeQuantity: 1 },
    setupPlan: { setupRequired: true, setupResponsibleRoleId: "role-floor", setupTasks: [] },
    packageSnapshot: { packageName: "ZZ TEST Weekend Birthday", kidsIncluded: 10, adultsIncluded: 4, items: [] },
    partyDetails: { packageName: "ZZ TEST POS name", notes: "Bring the high chair", items: [] },
    lineItems: [{ id: "li1", name: "Birthday package", qty: 1, unitPriceIncVat: 16900, isIncluded: false }],
    oneDeposit: { amountThb: 3000, date: "2026-11-20" },
    allergy: beoAllergyOf({ dietaryNotes: "No pork", specialRequests: "Allergy: sesame" }),
  }),
};
/** SCRUM-1096 (D4): the one list as `GET …/beo/programme` answers it, built by the server's own builder. */
const programmeOf = (id: string) => {
  const p = PARTIES[id]! as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the fixture as the server spreads it
  const programme = buildBeoProgramme({
    startTime: p.startTime, endTime: p.endTime, suppressedSources: p.suppressedTimelineSources ?? [], setupPlan: p.setupPlan, kitchenPlan: p.kitchenPlan, barPlan: p.barPlan,
    activities: id === MILA ? ACTS.map((a) => ({ id: a.id, customName: a.customName, startTime: a.startTime, notes: a.notes, outsideCompany: a.outsideCompany, people: a.people })) : [],
    rows: id === MILA ? typedRows : [],
    billedShows: ((p.entertainmentSelections ?? []) as Array<{ id: string; name: string; billable?: boolean }>).map((sel) => ({ id: sel.id, name: sel.name, billable: sel.billable !== false })),
  });
  return { version: p.partVersions.programme, partVersions: p.partVersions, programme };
};
/** SCRUM-1127: answers a check sets for the full party (an older typed row; a large figure and a link that ran out). */
let typedRows: Array<{ id: string; label: string; offsetFromStartMinutes: number; isSystemGenerated: boolean; sortOrder: number }> = [];
let moneyOverride: { till: unknown; deposit: unknown } | null = null;
const READ_AT = new Date().toISOString();
const READ_CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(READ_AT));
const tillOf = (id: string) => {
  if (id === MILA && moneyOverride) return moneyOverride.till;
  if (id === MILA) {
    const quote = quoteAnswer(id);
    quote.quote.lines.push({ role: "entertainment", label: "ZZ TEST Bubble Show", quantity: 1, unitSatang: 150_000, totalSatang: 150_000 });
    return { status: "ok", billing: quote, readAt: READ_AT };
  }
  if (id === OLD) {
    const sale = saleAnswer(id) as Record<string, unknown>;
    sale.additionalBills = [{
      id: "ab-1", eventId: id, mainSettlementId: "0197a000-0000-7000-8000-000000000823", state: "open", totalSatang: 42_000, paidSatang: 0, outstandingSatang: 42_000,
      createdAt: "2026-11-18T10:00:00.000Z", paidAt: null, charges: [{ id: "c1", items: [{ name: "ZZ TEST Juice", qty: 2, lineTotalSatang: 42_000 }], totalSatang: 42_000 }], payments: [],
    }];
    return { status: "ok", billing: sale, readAt: READ_AT };
  }
  return { status: "not_reachable", message: "ZZ TEST: the POS did not answer" };
};
const paidRequest = {
  id: "req-1", eventId: MILA, conversationId: "conv-1", amountSatang: 300_000, currency: "THB", state: "paid", paymentLink: null, linkExpiresAt: null, invoiceNo: "ZZ1094",
  requestedAt: "2026-11-22T05:00:00.000Z", remindedAt: null, handedOverAt: null, paidAt: "2026-11-23T05:00:00.000Z", closedAt: null, closeReason: null,
  depositBeforeSatang: 0, depositAfterSatang: 300_000, writeBack: { editId: "e1", syncState: "synced", syncError: null },
};
const depositOf = (id: string) =>
  id === MILA && moneyOverride ? moneyOverride.deposit
  : id === MILA ? { status: "ok", readAt: READ_AT, answer: { eventId: id, hasConversation: true, current: paidRequest, history: [] } }
    : id === BARE ? { status: "ok", readAt: READ_AT, answer: { eventId: id, hasConversation: false, current: null, history: [] } }
      : { status: "not_reachable", message: "ZZ TEST: no answer" };

type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
/** SCRUM-1137: the parks where the POS takes deposits, as `GET /api/beo/pos-deposits` answers them. */
let posParks: string[] = [PARK];
let askFailures = 0;
let guestToken: string | null = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path, body });
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Confirmed", value: "confirmed" }]);
  // SCRUM-1137: where the POS takes a party's deposit (on at the party's park unless a check turns it off).
  if (path === "/api/beo/pos-deposits") return json({ parks: posParks });
  const m = /^\/api\/events\/([^/]+)\/(.*)$/.exec(path);
  if (!m || !PARTIES[m[1]!]) return json({ error: "Event not found" }, 404);
  const id = m[1]!;
  const rest = m[2]!;
  if (rest === "beo" && method === "GET") return json(PARTIES[id]);
  if (rest === "beo/till-billing") return json(tillOf(id));
  if (rest === "beo/deposit-request" && method === "GET") return json(depositOf(id));
  if (rest === "beo/deposit-request" && method === "POST") {
    if (askFailures > 0) {
      askFailures -= 1;
      return json({ message: "ZZ TEST: the POS did not answer in time" }, 503);
    }
    return json({ request: { ...paidRequest, id: "req-2", state: "requested", amountSatang: (body?.amount ?? 0) * 100 }, replayed: false });
  }
  if (rest === "beo/entertainment-items") return json(id === MILA ? ACTS : []);
  if (rest === "beo/programme" && method === "GET") return json(programmeOf(id));
  if (rest === "beo/billing" && method === "PUT") {
    const amount = Number(body?.depositPaidAmount) || 0;
    const date = typeof body?.depositPaidAt === "string" ? body.depositPaidAt.slice(0, 10) : null;
    PARTIES[id] = { ...PARTIES[id]!, oneDeposit: { amountThb: amount, date } };
    return json({ eventId: id, depositPaid: amount > 0, depositPaidAmount: amount, oneDeposit: { amountThb: amount, date } });
  }
  if (rest === "guest-invite-token" && method === "GET") return guestToken ? json({ token: guestToken }) : json({ error: "none" }, 404);
  if (rest === "guest-invite-token" && method === "POST") { guestToken = "zz-test-rsvp-token"; return json({ token: guestToken }); }
  if (rest === "parent-portal-token") return json({ error: "none" }, 404);
  if (rest === "rsvp-summary") return json({ total: 0, attending: 0, declined: 0, maybe: 0, totalKids: 0, totalAdults: 0 });
  if (rest === "message-logs") return json({ id: "log-1" }, 201);
  if (rest === "beo/menu-link") return json({ conversationId: "conv-1", messageId: "m1", language: "en", replayed: false });
  // SCRUM-1116: the preview the window reads before a send, as this app's server relays the platform's.
  if (rest === "beo/deposit-request/preview" && method === "GET") {
    return json({
      action: "deposit_request", eventId: id, amountSatang: Number(url.searchParams.get("amount")) * 100, requestId: null, fingerprint: "zz-fp-ask",
      recipient: { conversationId: "conv-1", name: "ZZ TEST Family", channel: "whatsapp", channelName: "WhatsApp", handleEnding: "0000" },
      message: { text: "Please pay the deposit here: {{link}} (valid until {{validUntil}}).", language: "en", templateKey: "party_deposit_request", placeholders: [{ name: "link", words: "Payment link · made when you press Send" }, { name: "validUntil", words: "14 Dec, 10:00" }] },
    });
  }
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const allByTestId = (id: string) => [...doc.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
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
const cellValue = (id: string) => textOf(byTestId(`beo-record-cell-${id}`)!.querySelector(".br-cell-value"));
const record = () => byTestId("beo-record");
const click = async (el: HTMLElement | null) => {
  assert.ok(el, "the button is there");
  await act(async () => { el.click(); });
  await settle(2);
};
const type = async (el: HTMLElement | null, value: string) => {
  assert.ok(el, "the field is there");
  const input = el as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const show = async (part: string) => {
  await click(byTestId(`beo-record-part-${part}`));
  await waitFor(`the ${part} part`, () => !!byTestId(`beo-record-pane-${part}`));
};

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
async function mount(eventId: string, user = MANAGER) {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  asked.length = 0;
  queryClient.clear();
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  const auth = { user, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
  await act(async () => {
    root!.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth },
          // SCRUM-1101: the record itself, the empty party's steps open (a manager would see them).
          React.createElement(BeoRecord, { eventId, onClose: () => {}, setGuard: () => {}, recordOnly: true }))),
    );
  });
  await waitFor("the record read", () => !!textOf(byTestId("beo-record-title")));
  await waitFor("the POS read", () => !/Reading the POS/.test(cellValue("still") ?? "Reading the POS"));
}

// ─── 1. A full party ────────────────────────────────────────────────────────

await check("a full party, Event: when, where, guests beyond the package, the package and what it includes, hosts, contact, on arrival", async () => {
  await mount(MILA);
  await show("event");
  const pane = byTestId("beo-record-pane-event")!;
  assert.equal(textOf(pane.querySelector("h2")), "Event");
  assert.equal(textOf(byTestId("beo-record-event-facts-child")), "Birthday child ZZ TEST Mila, turns 6");
  assert.equal(textOf(byTestId("beo-record-event-facts-guests")), "Guests 12 kids, 10 adults · 6 adults beyond the package");
  assert.equal(textOf(byTestId("beo-record-event-facts-package")), "Package ZZ TEST Gold Birthday · 12 kids + 4 adults included Included: play, programme, cake");
  assert.equal(textOf(byTestId("beo-record-event-people-contact")), "Family contact ZZ TEST Family · +66 00 000 0000");
  assert.equal(textOf(byTestId("beo-record-event-people-arrival")), "On arrival at the POS +2 children · +3 adults expected · socks: Guests Pay Individually Printed, not sent to the POS");
  assert.equal(pane.querySelectorAll('[aria-label="Needs attention"]').length, 0);
  assert.ok(byTestId("beo-record-edit-event"), "a manager has the part's Edit, where story C mounts its window");
});

await check("a full party, Food & Drinks: the allergy once in full and once in the summary bar, nowhere else; the menus on one screen", async () => {
  await show("food");
  const line = byTestId("beo-record-allergy-line")!;
  assert.equal(line.getAttribute("data-state"), "recorded");
  assert.equal(line.className, "br-allergy");
  assert.equal(textOf(line), "Allergy · One child is allergic to peanuts.");
  assert.equal(cellValue("allergy"), "One child is allergic to peanuts.");
  const everywhere = (record()!.textContent ?? "").split("One child is allergic to peanuts").length - 1;
  assert.equal(everywhere, 2, "the full line and the compact cell, no third mention");
  assert.doesNotMatch(record()!.textContent ?? "", /all clear/i);
  assert.equal(textOf(byTestId("beo-record-food-slips")), "Kitchen slips print at 11:00");
  assert.deepEqual(allByTestId("beo-record-food-kids-dishes-row").map(textOf), ["Margherita × 2"]);
  assert.deepEqual(allByTestId("beo-record-food-open-choice").map(textOf), ["Sweets: not chosen yet"]);
  assert.deepEqual(allByTestId("beo-record-food-included-row").map(textOf), ["French Fries × 3"]);
  assert.equal(textOf(byTestId("beo-record-food-preorder")), "Adults' preorder · 1 dish, 4 portions · priced at the POS");
  assert.equal(textOf(byTestId("beo-record-food-setup-who")), "Who sets up ZZ TEST Host A");
  assert.match(textOf(byTestId("beo-record-food-cake"))!, /^Cake, 16:00 Own cake · Candles$/);
  assert.equal(byTestId("beo-record-part-food")!.getAttribute("aria-label"), "Food & Drinks, 1 open item", "the set menu's choice not made");
});

await check("a full party, Programme and Notes: one list in time order, grey rows with their source, the outside company, the show on the POS bill; the three note boxes", async () => {
  await show("programme");
  await waitFor("the programme read", () => allByTestId("beo-record-programme-row").length > 0);
  const rows = allByTestId("beo-record-programme-row");
  // SCRUM-1096 (D4): the one list, with Party ends from the end time.
  assert.deepEqual(rows.map((r) => r.getAttribute("data-key")), ["setup_ready", "guests_arrive", "bar_service", "kids_food", "entertainment::act-magic", "adults_food", "entertainment::act-bubble", "cake", "party_end"]);
  const bar = rows.find((r) => r.getAttribute("data-key") === "bar_service")!;
  assert.ok(bar.classList.contains("br-made"));
  assert.match(textOf(bar)!, /Bar time, in Food & Drinks/);
  assert.match(textOf(rows.find((r) => r.getAttribute("data-key") === "entertainment::act-magic")!)!, /Magician Not on the POS bill Outside company$/);
  assert.match(textOf(rows.find((r) => r.getAttribute("data-key") === "entertainment::act-bubble")!)!, /On the POS bill ฿1,500/);
  await show("notes");
  assert.equal(textOf(byTestId("beo-record-notes-rows-requests")), "Requests and notes for the team The family asks for a photo with the magician. Printed on the Staff BEO");
  assert.equal(textOf(byTestId("beo-record-notes-rows-reminders")), "Reminders (not billed) Photo frame For the team. Nothing here goes on the POS bill");
  assert.equal(byTestId("beo-record-notes-rows-final")!.getAttribute("data-empty"), "true");
  assert.equal(byTestId("beo-record-notes-older"), null, "no older boxes on a party that has none");
});

await check("a full party, Money: the rows are the summary bar's cells; the POS's breakdown in place; the Quote PDF", async () => {
  await click(byTestId("beo-record-cell-still"));
  await waitFor("the Money part", () => !!byTestId("beo-record-pane-money"));
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 23 Nov by payment link in the chat ฿3,000");
  assert.equal(cellValue("deposit"), `${textOf(byTestId("beo-record-money-deposit-amount"))} paid`);
  assert.equal(textOf(byTestId("beo-record-money-still-amount")), "฿14,025");
  assert.equal(cellValue("still"), "฿14,025");
  assert.equal(textOf(byTestId("beo-record-money-still")), `Still to pay POS figure at ${READ_CLOCK} ฿14,025`);
  assert.equal(byTestId("beo-record-money-breakdown"), null, "folded until asked");
  await click(byTestId("beo-record-money-breakdown-toggle"));
  const lines = allByTestId("beo-record-money-breakdown-row").map(textOf);
  assert.deepEqual(lines.slice(-3), ["On the POS bill ฿17,025", "Deposit, paid 23 Nov −฿3,000", `Still to pay · POS figure at ${READ_CLOCK} ฿14,025`]);
  assert.equal(textOf(byTestId("beo-record-money-breakdown-toggle")), "Hide the POS breakdown");
  assert.equal(byTestId("beo-record-money-quote-pdf")!.getAttribute("href"), `/api/events/${MILA}/beo/quote.pdf`);
  assert.match(textOf(byTestId("beo-record-money-link-state"))!, /^Deposit paid · ฿3,000/);
  // SCRUM-1116: the figures as chips in their tones: paid green, still owed amber; the link's state green.
  const chipTone = (testId: string) => byTestId(testId)!.querySelector(".br-chip")?.getAttribute("data-tone");
  assert.deepEqual(
    ["beo-record-money-deposit-amount", "beo-record-money-still-amount", "beo-record-money-link-state"].map(chipTone),
    ["green", "amber", "green"],
  );
});

await check("ON, H5: no deposit is typed in the record where the POS takes deposits: the Money part says the board's words where the typed deposit was, with no field, no window and no write", async () => {
  const atThePos = byTestId("beo-record-money-at-the-pos");
  assert.ok(atThePos, "the board's block");
  assert.equal(
    textOf(atThePos),
    "Deposit in cash or by bank transfer Take it at the POS with “Take a deposit” on the party's page. It goes into the cash drawer and End of Day, and shows here once it is taken.",
  );
  for (const gone of ["beo-record-money-typed-deposit", "beo-record-money-typed-open", "beo-record-money-typed-dialog", "beo-record-money-typed-managers-only"]) {
    assert.equal(byTestId(gone), null, gone);
  }
  assert.equal(atThePos!.querySelector("input, button"), null, "nothing to type or press there");
  // The deposit reads as before, and the POS still counts it (a typed one of before: beo-record-panes.check.ts).
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit Paid 23 Nov by payment link in the chat ฿3,000");
  assert.equal(textOf(byTestId("beo-record-money-still-amount")), "฿14,025");
  assert.equal(asked.some((a) => a.method === "PUT" && a.path.endsWith("/beo/billing")), false, "nothing written to the Billing section");
});

// SCRUM-1137: OFF, a park where the POS does not take deposits yet (every park's default): the typed deposit as it was
// before SCRUM-1100 part 2.
const showMoney = async () => {
  await click(byTestId("beo-record-cell-still"));
  await waitFor("the Money part", () => !!byTestId("beo-record-pane-money"));
};

await check("OFF: the managers' typed deposit is one action: below what was paid by link it is refused and nothing is sent; a raise goes through the Billing section's write with the deposit read; the POS's words are not there", async () => {
  posParks = [];
  await mount(MILA);
  await showMoney();
  await waitFor("the typed deposit", () => !!byTestId("beo-record-money-typed-open"));
  assert.equal(byTestId("beo-record-money-at-the-pos"), null, "no words to take it at the POS where the POS takes none");
  assert.match(textOf(byTestId("beo-record-money-typed-deposit"))!, /^Deposit in cash or by bank transfer Until the POS takes a party's deposit, a manager records a deposit paid in cash or by bank transfer here\./);
  assert.equal(textOf(byTestId("beo-record-money-typed-open")), "Change the deposit paid");
  await click(byTestId("beo-record-money-typed-open"));
  await waitFor("the deposit window", () => !!byTestId("beo-record-money-typed-dialog"));
  assert.equal((byTestId("beo-record-money-typed-amount") as HTMLInputElement).value, "3000");
  assert.equal((byTestId("beo-record-money-typed-day") as HTMLInputElement).value, "2026-11-23");
  await type(byTestId("beo-record-money-typed-amount"), "2000");
  await click(byTestId("beo-record-money-typed-save"));
  assert.equal(textOf(byTestId("beo-record-money-typed-refused")), "฿3,000 was paid by payment link, so the deposit cannot be lower than that.");
  assert.equal(asked.some((a) => a.method === "PUT"), false, "nothing sent");
  await type(byTestId("beo-record-money-typed-amount"), "5000");
  await click(byTestId("beo-record-money-typed-save"));
  await waitFor("the window closed", () => !byTestId("beo-record-money-typed-dialog"));
  const put = asked.filter((a) => a.method === "PUT");
  assert.deepEqual(put.map((a) => [a.path, a.body]), [[
    `/api/events/${MILA}/beo/billing`,
    { depositPaid: true, depositPaidAmount: 5000, depositPaidAt: "2026-11-23T00:00:00.000Z", expectedDeposit: { amountThb: 3000, date: "2026-11-23" } },
  ]]);
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved. The POS reads this deposit as paid in advance.");
  assert.ok(asked.some((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`), "the record read the party again");
  PARTIES[MILA] = { ...PARTIES[MILA]!, oneDeposit: { amountThb: 3000, date: "2026-11-23" } };
});

await check("OFF: staff read the deposit with the reason and no button; ON again: the POS's words and no typed deposit", async () => {
  await mount(MILA, STAFF);
  await showMoney();
  await waitFor("the typed deposit", () => !!byTestId("beo-record-money-typed-deposit"));
  assert.equal(textOf(byTestId("beo-record-money-typed-managers-only")), "Only a manager can type or change the deposit.");
  assert.equal(byTestId("beo-record-money-typed-open"), null);
  assert.equal(byTestId("beo-record-money-at-the-pos"), null);
  posParks = [PARK];
  // Back where the POS takes deposits for the checks that follow, the Money part open.
  await mount(MILA);
  await showMoney();
  await waitFor("the POS's words", () => !!byTestId("beo-record-money-at-the-pos"));
  assert.equal(byTestId("beo-record-money-typed-deposit"), null);
});

await check("'Ask for another payment by link' (D33): Continue opens the window, nothing is sent before its Send; a lost answer keeps its id, so the retry is the same request", async () => {
  await click(byTestId("beo-record-money-ask"));
  assert.equal(textOf(byTestId("beo-record-money-ask")), null);
  await type(byTestId("beo-record-money-ask-amount"), "1500");
  assert.equal(textOf(byTestId("beo-record-money-ask-send")), "Continue");
  askFailures = 1;
  await click(byTestId("beo-record-money-ask-send"));
  await waitFor("the window's preview", () => !!byTestId("beo-send-window-message"));
  assert.equal(textOf(byTestId("beo-send-window-amount")), "฿1,500");
  assert.equal(textOf(byTestId("beo-send-window-to")), "ZZ TEST Family · WhatsApp · number ending 0000");
  const posted = () => asked.filter((a) => a.method === "POST" && a.path === `/api/events/${MILA}/beo/deposit-request`);
  assert.equal(posted().length, 0, "nothing is sent before the window's Send");
  await click(byTestId("beo-send-window-send"));
  await waitFor("the answer that never came, in the window", () => !!byTestId("beo-send-window-failed"));
  assert.equal(textOf(byTestId("beo-send-window-failed")), "ZZ TEST: the POS did not answer in time");
  await click(byTestId("beo-send-window-send"));
  await waitFor("the request made", () => !!byTestId("beo-record-money-link-said"));
  assert.equal(byTestId("beo-send-window"), null, "the window closed on the answer");
  const posts = posted();
  assert.equal(posts.length, 2);
  const ids = posts.map((p) => (p.body as { actionId: string }).actionId);
  assert.equal(ids[0], ids[1], "the retry carries the same press id");
  assert.deepEqual(posts.map((p) => (p.body as { amount: number }).amount), [1500, 1500]);
  assert.deepEqual(posts.map((p) => (p.body as { previewFingerprint: string }).previewFingerprint), ["zz-fp-ask", "zz-fp-ask"]);
});

await check("Family links: the menu choices, the RSVP replies; Copy the WhatsApp message makes the RSVP link once and logs the message", async () => {
  await show("family");
  assert.equal(textOf(byTestId("beo-record-family-menu")), "In, 23 Nov");
  assert.equal(textOf(byTestId("beo-record-family-rsvp")), "No replies yet");
  assert.equal(textOf(byTestId("beo-record-family-copy-group")), "Copy · nothing is sent");
  assert.equal(textOf(byTestId("beo-record-family-send-group")), "Send to the family's chat");
  assert.equal(textOf(byTestId("beo-record-family-portal")), "Copy the parent portal link");
  assert.equal(textOf(byTestId("beo-record-family-rsvp-link")), "Copy the RSVP link");
  copied.length = 0;
  await click(byTestId("beo-record-family-whatsapp"));
  await waitFor("the message in its window", () => !!byTestId("beo-copy-window-message"));
  assert.match(textOf(byTestId("beo-copy-window-message"))!, /\/rsvp\/zz-test-rsvp-token/);
  assert.equal(textOf(byTestId("beo-copy-window-nothing-sent")), "Nothing is sent. Copy it and paste it in the family's chat.");
  assert.equal(copied.length, 0, "nothing is copied before Copy");
  assert.equal(asked.filter((a) => a.method === "POST" && a.path === `/api/events/${MILA}/message-logs`).length, 0, "nor logged");
  await click(byTestId("beo-copy-window-copy"));
  await waitFor("copied", () => copied.length === 1);
  await waitFor("the window closed", () => !byTestId("beo-copy-window"));
  assert.match(copied[0]!, /\/rsvp\/zz-test-rsvp-token/);
  assert.equal(asked.filter((a) => a.method === "POST" && a.path === `/api/events/${MILA}/guest-invite-token`).length, 1);
  assert.equal(asked.filter((a) => a.method === "POST" && a.path === `/api/events/${MILA}/message-logs`).length, 1);
  await click(byTestId("beo-record-family-whatsapp"));
  await waitFor("the message in its window again", () => !!byTestId("beo-copy-window-message"));
  await click(byTestId("beo-copy-window-copy"));
  await waitFor("copied again", () => copied.length === 2);
  assert.equal(asked.filter((a) => a.method === "POST" && a.path === `/api/events/${MILA}/guest-invite-token`).length, 1, "the link is made once");
  assert.ok(byTestId("beo-record-family-menu-link"), "a manager may send the menu link");
});

// ─── 2. An empty party ──────────────────────────────────────────────────────

await check("an empty party: 'Not set' with the dots; the amber allergy line with its dot (SCRUM-1116), never green; adults' food not chosen; the POS not reachable in rows and cells, never ฿0", async () => {
  await mount(BARE);
  await show("event");
  assert.equal(textOf(byTestId("beo-record-event-facts-child")), "Birthday child Not set");
  assert.ok(byTestId("beo-record-event-facts-child")!.querySelector('[aria-label="Needs attention"]'));
  assert.ok(byTestId("beo-record-event-people-host")!.querySelector('[aria-label="Needs attention"]'));
  // SCRUM-1116: a required value not set is an amber "Not set", its words kept.
  assert.equal(byTestId("beo-record-event-facts-child")!.querySelector(".br-chip")?.getAttribute("data-tone"), "amber");
  await show("food");
  const line = byTestId("beo-record-allergy-line")!;
  assert.deepEqual([line.getAttribute("data-state"), line.className, textOf(line)], ["none_recorded", "br-allergy-none", "No allergy recorded. Ask the family."]);
  assert.equal(line.getAttribute("data-tone"), "amber");
  assert.ok(line.querySelector('[aria-label="Needs attention"]'));
  assert.doesNotMatch(line.getAttribute("style") ?? "", /green/i);
  assert.equal(byTestId("beo-record-food-adults")!.getAttribute("data-mode"), "unset");
  assert.match(textOf(byTestId("beo-record-food-adults"))!, /Adults' food not chosen yet/);
  assert.equal(byTestId("beo-record-food-adults")!.querySelector(".br-note")?.getAttribute("data-tone"), "amber");
  await show("money");
  assert.equal(textOf(byTestId("beo-record-money-deposit")), "Deposit POS not reachable");
  assert.equal(textOf(byTestId("beo-record-money-still")), "Still to pay POS not reachable");
  assert.equal(cellValue("still"), "POS not reachable");
  assert.doesNotMatch(textOf(byTestId("beo-record-pane-money"))!, /฿0/);
  assert.equal(textOf(byTestId("beo-record-money-problem")), "ZZ TEST: the POS did not answer");
  // SCRUM-1116: no figure is grey; the reason is a note box with its icon.
  assert.equal(byTestId("beo-record-money-deposit")!.getAttribute("data-tone"), "grey");
  assert.deepEqual([byTestId("beo-record-money-problem")!.className, !!byTestId("beo-record-money-problem")!.querySelector("svg.br-note-icon")], ["br-note br-tone-grey", true]);
  assert.ok(byTestId("beo-record-money-no-chat"));
  assert.equal((byTestId("beo-record-money-ask") as HTMLButtonElement).disabled, true, "no chat to post a link in");
  await show("programme");
  await waitFor("the programme read", () => allByTestId("beo-record-programme-row").length > 0);
  assert.equal(textOf(byTestId("beo-record-programme-summary")), "1 moment, at 10:00 · in time order. Grey rows come from the BEO's own times.");
  await show("family");
  assert.equal(textOf(byTestId("beo-record-family-menu")), "No set menu");
  assert.equal((byTestId("beo-record-family-menu-link") as HTMLButtonElement).disabled, true);
});

// ─── 3. A party stored the old way ──────────────────────────────────────────

await check("an older party: its older boxes where they belong; several allergy sources named; its own invoice rows 'not the bill'; a sale with a bill open equals the cell", async () => {
  await mount(OLD);
  await show("event");
  assert.equal(textOf(byTestId("beo-record-event-older-rows-pos-name")), "POS name ZZ TEST POS name Still printed");
  await show("food");
  assert.equal(textOf(byTestId("beo-record-allergy-line")), "Allergy · No pork sesame Also read from the Day-of view's Dietary Notes and Requests and notes for the team");
  assert.deepEqual(allByTestId("beo-record-food-kids-dishes-row").map(textOf), ["Adult Waffles × 10"]);
  assert.equal(byTestId("beo-record-food-adults")!.getAttribute("data-mode"), "own", "an older party's own list: never 'not chosen'");
  // The adults' own menu marks no dish "extra" (the boards draw it so); an unpriced one still says so.
  assert.equal(textOf(byTestId("beo-record-food-adults-dishes")), "Green Curry No price yet · not charged × 4");
  await show("notes");
  assert.equal(textOf(byTestId("beo-record-notes-older-rows-pos-notes")), "POS notes Bring the high chair Still printed");
  await show("programme");
  await waitFor("the programme read", () => !!byTestId("beo-record-programme-older"));
  assert.match(textOf(byTestId("beo-record-programme-older"))!, /From older boxes Activities Magic show 15:00 Still printed/);
  await show("money");
  assert.equal(textOf(byTestId("beo-record-money-still-amount")), "฿420");
  assert.equal(cellValue("still"), "฿420");
  assert.equal(textOf(byTestId("beo-record-money-additional-bill")), "Additional bill 1 Open · ฿420 left to pay ZZ TEST Juice × 2 ฿420");
  assert.match(textOf(byTestId("beo-record-money-older-rows"))!, /^Older invoice rows · not the bill/);
  assert.deepEqual(allByTestId("beo-record-money-older-row").map(textOf), ["Birthday package × 1 · ฿16,900 each"]);
  assert.doesNotMatch(textOf(byTestId("beo-record-money-older-rows"))!, /Total|Outstanding/i, "no total of the app's own");
  assert.match(textOf(byTestId("beo-record-money-link"))!, /POS not reachable: ZZ TEST: no answer/);
});

// ─── 4. Staff who are not managers ──────────────────────────────────────────

await check("staff who are not managers read every part, with no money actions and no menu link; no Edit", async () => {
  await mount(MILA, STAFF);
  await show("money");
  // SCRUM-1100 (H5): the same words for everyone; nobody types a deposit here.
  assert.match(textOf(byTestId("beo-record-money-at-the-pos"))!, /Take it at the POS with “Take a deposit” on the party's page\./);
  assert.equal(byTestId("beo-record-money-typed-open"), null);
  assert.equal(byTestId("beo-record-money-ask"), null);
  assert.equal(byTestId("beo-record-money-link-resend"), null);
  await show("family");
  assert.equal(byTestId("beo-record-family-menu-link"), null);
  assert.ok(byTestId("beo-record-family-whatsapp"), "copying the message is for everyone, as today");
  await show("event");
  assert.equal(byTestId("beo-record-edit-event"), null);
});

// ─── 5. SCRUM-1127 ──────────────────────────────────────────────────────────

/** The record's width as the layout reads it (useRecordLayout.ts): 1440 wide, 820 an upright tablet, 390 a phone. */
const atWidth = (width: number) => {
  win.matchMedia = (query: string) => {
    const max = Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0);
    return { matches: width <= max, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} };
  };
};

await check("SCRUM-1127: the Programme's states in their tones: an outside company's mark neutral, a show on the POS bill green, a likely repeat amber, rows the BEO makes untinted, the party's end plain; times and counts in strong ink", async () => {
  typedRows = [{ id: "typed-1", label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }];
  try {
    await mount(MILA);
    await show("programme");
    await waitFor("the programme read", () => allByTestId("beo-record-programme-row").length > 0);
    const row = (key: string) => doc.querySelector(`[data-testid="beo-record-programme-row"][data-key="${key}"]`) as HTMLElement;
    const chips = (key: string) => [...row(key).querySelectorAll(".br-chip")].map((c) => [textOf(c), c.getAttribute("data-tone"), c.classList.contains("br-chip-line")]);
    assert.deepEqual(chips("entertainment::act-magic"), [["Not on the POS bill", "neutral", true]], "a plain fact, never amber or red");
    assert.deepEqual(chips("entertainment::act-bubble"), [["On the POS bill ฿1,500", "green", true]], "settled with the POS");
    assert.deepEqual(chips("row:typed-1"), [['Looks like a repeat of "Cake moment"', "amber", true]], "needs a person");
    for (const made of allByTestId("beo-record-programme-row").filter((r) => r.classList.contains("br-made"))) {
      assert.equal(made.querySelector(".br-chip"), null, `${made.getAttribute("data-key")}: quiet, no tint`);
    }
    assert.ok(row("party_end").classList.contains("br-prog-end"), "the party's end plain");
    assert.deepEqual(allByTestId("beo-record-programme-row").filter((r) => r.classList.contains("br-prog-end")).length, 1);
    assert.deepEqual([...byTestId("beo-record-programme-summary")!.querySelectorAll(".br-strong")].map((s) => s.textContent), ["10 moments", "13:30", "17:00"]);
    // The same tones at 820 and 390 wide (a tablet's note column, a phone's line under the moment).
    for (const width of [820, 390]) {
      atWidth(width);
      await mount(MILA);
      if (width === 390) await click(byTestId("beo-record-part-programme"));
      else await show("programme");
      await waitFor(`the programme at ${width}`, () => allByTestId("beo-record-programme-row").length > 0);
      assert.deepEqual(chips("entertainment::act-magic").map(([, tone]) => tone), ["neutral"], `${width}`);
      assert.deepEqual(chips("entertainment::act-bubble").map(([, tone]) => tone), ["green"], `${width}`);
      assert.deepEqual(chips("row:typed-1").map(([, tone]) => tone), ["amber"], `${width}`);
    }
    // A role's count in strong ink on a phone too, in the line under the moment ("2 × ZZ TEST Host").
    ACTS[1]!.people = ["2 × ZZ TEST Host"];
    await mount(MILA);
    await click(byTestId("beo-record-part-programme"));
    await waitFor("the programme at 390 with a count", () => allByTestId("beo-record-programme-row").length > 0);
    const sub = row("entertainment::act-bubble").querySelector(".br-prog-sub");
    assert.match(textOf(sub)!, /^2 × ZZ TEST Host · On the POS bill/);
    assert.deepEqual([...sub!.querySelectorAll(".br-strong")].map((s) => s.textContent), ["2 ×"], "the count in strong ink");
  } finally {
    typedRows = [];
    ACTS[1]!.people = [];
    atWidth(1440);
  }
});

await check("SCRUM-1127: Money at 1440, 820 and 390 wide: a link that ran out says to press the record's own button by the name it shows; ฿1,250,000 is drawn whole in a figure column that grows with it", async () => {
  const quote = quoteAnswer(MILA);
  quote.quote.lines = [{ role: "package", label: "ZZ TEST Gold Birthday", quantity: 1, unitSatang: 125_000_000, totalSatang: 125_000_000 }];
  quote.quote.totalSatang = 125_000_000;
  quote.quote.depositSatang = 0;
  quote.quote.balanceSatang = 125_000_000;
  const expired = { ...paidRequest, id: "req-9", state: "expired", paidAt: null, depositAfterSatang: null, writeBack: null, amountSatang: 500_000 };
  moneyOverride = { till: { status: "ok", billing: quote, readAt: READ_AT }, deposit: { status: "ok", readAt: READ_AT, answer: { eventId: MILA, hasConversation: true, current: expired, history: [expired] } } };
  const before = PARTIES[MILA]!;
  PARTIES[MILA] = { ...before, oneDeposit: { amountThb: 0, date: null } };
  try {
    for (const width of [1440, 820, 390]) {
      atWidth(width);
      await mount(MILA);
      if (width === 390) await click(byTestId("beo-record-part-money"));
      else await show("money");
      await waitFor(`Money at ${width}`, () => !!byTestId("beo-record-money-link-state"));
      const button = textOf(byTestId("beo-record-money-ask"));
      assert.equal(button, "Ask for the deposit by link", `${width}: the button`);
      assert.match(textOf(byTestId("beo-record-money-link-state"))!, new RegExp(`Press “${button}” to send a fresh one\\.`), `${width}: the hint names the button the part shows`);
      assert.doesNotMatch(textOf(byTestId("beo-record-money-link-state"))!, /Request deposit/, `${width}: never the older editor's button`);
      assert.equal(textOf(byTestId("beo-record-money-still-amount")), "฿1,250,000", `${width}: the figure whole`);
    }
  } finally {
    moneyOverride = null;
    PARTIES[MILA] = before;
    atWidth(1440);
  }
  // The figure column at every width: never a fixed 120 (or 96) that cuts a large figure; the words keep theirs.
  const rule = (css: string, selector: string) => [...css.matchAll(new RegExp(`\\${selector}\\{[^}]*?grid-template-columns:([^;}]+)`, "g"))].map((m) => m[1]);
  assert.deepEqual(rule(BEO_RECORD_CSS, ".br-rr3"), ["208px minmax(0,1fr) minmax(120px,max-content)", "160px minmax(0,1fr) minmax(120px,max-content)", "minmax(0,1fr) auto", "minmax(0,1fr) auto"], "wide, an upright tablet, a phone, Party Details");
  assert.deepEqual(rule(BEO_RECORD_CSS, ".br-bd-row"), ["minmax(0,1fr) minmax(120px,max-content)", "minmax(0,1fr) minmax(96px,max-content)", "minmax(0,1fr) minmax(96px,max-content)"]);
});

if (root) await act(async () => { root!.unmount(); });
console.log(`beo-record-panes-ui.check: ${checks} checks passed`);
process.exit(checks === 14 ? 0 : 1);
