// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them, with the window's width given to
// matchMedia as a browser answers it.
//
// SCRUM-1094 (BEO redesign story B, B6 and B7; BUILD_PLAN.md 4.4 "On a phone", 4.8, 4.9;
// boards/C-Overview, C-Tablet, C-TabletUpright, C-Phone): the record at each width, and the
// same parts read-only on the Party Details page.
//
//   1. a phone (390) has its own overview: the party's name, line 2 without the kind of
//      party, four key facts two a row (no Allergy cell), the allergy as a line with its way
//      in, the phone rule in one sentence, the parts as a list with their markers; More holds
//      the Day-of view and the PDF only (never the older form: D3);
//   2. a phone's part pages: Event, the menus, the programme and money say they are changed on
//      a tablet or computer; the allergy, the kitchen notes and the notes carry their way in
//      (edit(part): today's editor in story B); the typed deposit is not offered; the payment
//      link stays; ‹ goes back to the overview; staff see no way in at all;
//   3. an upright tablet (820): each key fact on two short lines, the parts a strip with each
//      marker right after its label, the kitchen notes first, the programme's Note column;
//   4. a landscape tablet (1180): the key facts as wide, the kitchen notes first, the Note
//      column; wide (1440): the kitchen notes after the kids' menu, the programme as before;
//   5. the read-only Party Details (B7): Event, Food & Drinks with the allergy line, the
//      Programme with the outside company's mark, Notes and Money, with no Edit, no money
//      action and no family link, for a manager as for staff; a party that cannot be read says so.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-record-layouts-ui.check.ts
import assert from "node:assert/strict";
import { Module, createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { buildBeoProgramme } from "../shared/beoProgramme";
import { quoteAnswer } from "./fixtures/till-billing";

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
const compiled = new Module(APP + "tests/beo-record-layouts-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-record-layouts-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, BeoRecordReadOnly } = compiled.exports;

// ─── The invented party, as the server answers it ───────────────────────────

const PARK = "33333333-3333-4333-8333-000000001094";
const MILA = "11111111-1111-4111-8111-000000001094";
const MANAGER = { id: "44444444-4444-4444-8444-000000001094", email: "zz-test-1094@example.com", fullName: "ZZ TEST Manager", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const STAFF = { ...MANAGER, id: "55555555-5555-4555-8555-000000001094", fullName: "ZZ TEST Floor", role: "employee" };
const ALLERGY = "One child is allergic to peanuts.";
const ACTS = [
  { id: "act-magic", customName: "Magician", startTime: "15:00", notes: "", outsideCompany: true, people: [] },
  { id: "act-bubble", customName: "ZZ TEST Bubble Show", startTime: "15:45", notes: "", outsideCompany: false, people: [] },
];
const PARTY = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", status: "confirmed", createdAt: "2026-11-22T03:00:00.000Z", updatedAt: "2026-12-01T08:42:00.000Z",
  branch: { name: "OTO Central Floresta", timezone: "Asia/Bangkok" }, timeline: [], lineItems: [], beoTasks: [],
  partVersions: { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) },
  title: "ZZ TEST Mila turns 6", eventDate: "2026-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila", kidTurningAge: 6, numChildren: 12, numAdults: 10,
  bookingName: "ZZ TEST Family", locationId: "loc-a", location: { name: "Party Room A" }, inboxConversationId: "conv-1", beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
  specialRequests: "The family asks for a photo with the magician.",
  partyHost: { assignedEmployeeId: "emp-a", assignedEmployeeName: "ZZ TEST Host A" },
  kitchenPlan: {
    foodRequired: true, kitchenNotes: "Cut the grapes in half.", setMenuEnabled: false, cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles", cakeQuantity: 1,
    menus: {
      adultsMode: "own", adultsDiffer: true, kidsFoodTime: "14:45", adultsFoodTime: "15:30",
      kids: [{ id: "k1", itemName: "Margherita", quantity: 2, source: "set_menu" }],
      adults: [{ id: "a1", itemName: "Pad Thai", quantity: 4, source: "extra", price: 180 }],
    },
  },
  barPlan: { serviceTime: "14:30", items: [{ id: "d1", itemName: "Lemonade", quantity: 6, source: "set_menu" }] },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", simplifiedTasks: [] } },
  packageSnapshot: { packageName: "ZZ TEST Gold Birthday", kidsIncluded: 12, adultsIncluded: 4, items: [] },
  entertainmentSelections: [{ id: "sel-1", name: "ZZ TEST Bubble Show", price: 150_000, billable: true }],
  oneDeposit: { amountThb: 3000, date: "2026-11-23" },
  allergy: beoAllergyOf({ allergiesNotes: ALLERGY }),
};
const READ_AT = new Date().toISOString();
const READ_CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(READ_AT));
const paidRequest = {
  id: "req-1", eventId: MILA, conversationId: "conv-1", amountSatang: 300_000, currency: "THB", state: "paid", paymentLink: null, linkExpiresAt: null, invoiceNo: "ZZ1094",
  requestedAt: "2026-11-22T05:00:00.000Z", remindedAt: null, handedOverAt: null, paidAt: "2026-11-23T05:00:00.000Z", closedAt: null, closeReason: null,
  depositBeforeSatang: 0, depositAfterSatang: 300_000, writeBack: { editId: "e1", syncState: "synced", syncError: null },
};

type Asked = { method: string; path: string };
const asked: Asked[] = [];
/** SCRUM-1137: the parks where the POS takes deposits, as `GET /api/beo/pos-deposits` answers them. */
let posParks: string[] = [PARK];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  asked.push({ method, path });
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Confirmed", value: "confirmed" }]);
  if (path === "/api/beo/pos-deposits") return json({ parks: posParks });
  const m = /^\/api\/events\/([^/]+)\/(.*)$/.exec(path);
  if (!m || m[1] !== MILA) return json({ error: "Event not found" }, 404);
  const rest = m[2]!;
  if (rest === "beo" && method === "GET") return json(PARTY);
  if (rest === "beo/till-billing") {
    const quote = quoteAnswer(MILA);
    quote.quote.lines.push({ role: "entertainment", label: "ZZ TEST Bubble Show", quantity: 1, unitSatang: 150_000, totalSatang: 150_000 });
    return json({ status: "ok", billing: quote, readAt: READ_AT });
  }
  if (rest === "beo/deposit-request" && method === "GET") return json({ status: "ok", readAt: READ_AT, answer: { eventId: MILA, hasConversation: true, current: paidRequest, history: [] } });
  if (rest === "beo/entertainment-items") return json(ACTS);
  // SCRUM-1096 (D4): the one list, built by the server's own builder.
  if (rest === "beo/programme" && method === "GET") {
    const programme = buildBeoProgramme({
      startTime: PARTY.startTime, endTime: PARTY.endTime, setupPlan: PARTY.setupPlan as never, kitchenPlan: PARTY.kitchenPlan as never, barPlan: PARTY.barPlan as never,
      activities: ACTS.map((a) => ({ id: a.id, customName: a.customName, startTime: a.startTime, notes: a.notes ?? null, outsideCompany: !!a.outsideCompany, people: [] })), rows: [],
      billedShows: ((PARTY.entertainmentSelections ?? []) as Array<{ id: string; name: string; billable?: boolean }>).map((sel) => ({ id: sel.id, name: sel.name, billable: sel.billable !== false })),
    });
    return json({ version: PARTY.partVersions.programme, partVersions: PARTY.partVersions, programme });
  }
  if (rest === "rsvp-summary") return json({ total: 0, attending: 0, declined: 0, maybe: 0, totalKids: 0, totalAdults: 0 });
  if (rest === "parent-portal-token" || rest === "guest-invite-token") return json({ error: "none" }, 404);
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
const occurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const click = async (el: HTMLElement | null) => {
  assert.ok(el, "the button is there");
  await act(async () => { el.click(); });
  await settle(2);
};
/** Radix's menu opens on a pointer press, as a finger or a mouse presses it. */
const openMore = async () => {
  const trigger = byTestId("beo-record-more");
  assert.ok(trigger, "More is there");
  await act(async () => {
    trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0, ctrlKey: false }));
  });
  await settle(2);
  await waitFor("the More menu", () => !!byTestId("beo-record-more-menu"));
};
/** Whether `first` comes before `second` in the page. */
const before = (first: Element, second: Element) => !!(first.compareDocumentPosition(second) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
async function render(element: unknown, user: typeof MANAGER) {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  doc.body.innerHTML = "";
  asked.length = 0;
  queryClient.clear();
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  const auth = { user, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, element)));
  });
}
async function mount(at: number, user = MANAGER) {
  width = at;
  await render(React.createElement(BeoRecord, { eventId: MILA, onClose: () => {}, setGuard: () => {} }), user);
  await waitFor("the record read", () => !!textOf(byTestId("beo-record-title")));
  await waitFor("the POS read", () => /฿/.test(textOf(byTestId("beo-record-cell-still")) ?? ""));
}
const phonePart = async (part: string) => {
  await click(byTestId(`beo-record-part-${part}`));
  await waitFor(`the phone's ${part} page`, () => byTestId("beo-record-phone-part")?.getAttribute("data-part") === part && !!byTestId(`beo-record-pane-${part}`));
};

// ─── 1, 2. A phone ──────────────────────────────────────────────────────────

await check("a phone opens on its own overview: name, line 2 without the kind, four key facts, the allergy as a line, the rule, the parts as a list", async () => {
  await mount(390);
  assert.ok(byTestId("beo-record-phone-home"), "the phone's overview, not the tablet frame narrowed");
  assert.equal(doc.querySelector(".br-header"), null, "no tablet header");
  assert.equal(textOf(byTestId("beo-record-title")), "ZZ TEST Mila turns 6");
  assert.equal(textOf(byTestId("beo-record-when")), "Sat 12 Dec 2026, 14:00–17:00");
  // SCRUM-1116: the status leads as a chip, the words after it with no dot.
  assert.match(textOf(byTestId("beo-record-status"))!, /^Confirmed Booked from the inbox, 22 Nov · Saved /, "the kind of party is left out on a phone");
  const facts = [...byTestId("beo-record-summary")!.querySelectorAll("button")].map((b) => textOf(b));
  assert.deepEqual(facts, [
    "When 14:00–17:00 Sat 12 Dec · Party Room A",
    "Guests 12 kids · 10 adults ZZ TEST Gold Birthday",
    "Deposit ฿3,000 paid 23 Nov · payment link",
    `Still to pay ฿14,025 From the POS at ${READ_CLOCK}`,
  ]);
  // SCRUM-1116: the same tones as the wide record: the facts as tiles, the status a chip.
  assert.deepEqual([...byTestId("beo-record-summary")!.querySelectorAll("button")].map((b) => b.getAttribute("data-tone")), ["neutral", "neutral", "green", "amber"]);
  assert.equal(byTestId("beo-record-state")!.getAttribute("data-tone"), "green");
  assert.equal(byTestId("beo-record-cell-allergy"), null, "no Allergy cell: the allergy is a line on a phone");
  const line = byTestId("beo-record-allergy-line")!;
  assert.equal(line.getAttribute("data-state"), "recorded");
  assert.equal(line.getAttribute("data-tone"), "red");
  assert.match(textOf(line)!, /One child is allergic to peanuts/);
  assert.equal(occurrences(textOf(byTestId("beo-record"))!, ALLERGY), 1, "the allergy once on the overview");
  assert.equal(byTestId("beo-record-allergy-edit")!.getAttribute("aria-label"), "Edit the allergy");
  assert.equal(textOf(byTestId("beo-record-phone-rule")), "On a phone you can change the notes and the allergy. Menus and money are changed on a tablet or computer.");
  const parts = [...byTestId("beo-record-parts")!.querySelectorAll("button")];
  assert.deepEqual(parts.map((b) => b.getAttribute("data-testid")), ["event", "food", "programme", "notes", "money", "family"].map((p) => `beo-record-part-${p}`));
  assert.deepEqual(parts.slice(0, 4).map((b) => b.getAttribute("data-marker")), ["done", "done", "done", "done"]);
  await openMore();
  assert.deepEqual([...byTestId("beo-record-more-menu")!.querySelectorAll("[role=menuitem]")].map((i) => textOf(i)), ["Day-of view", "Download PDF"], "no older form on a phone (D3)");
});

await check("a phone's part pages: Event and the programme say they are changed on a tablet or computer; ‹ goes back to the overview", async () => {
  await mount(390);
  await phonePart("event");
  assert.equal(textOf(doc.querySelector("#beo-part-title-event")), "Event");
  assert.equal(byTestId("beo-record-edit-event"), null, "no Edit for Event on a phone");
  assert.equal(textOf(byTestId("beo-record-event-on-a-tablet")), "Event is changed on a tablet or computer.");
  assert.equal(doc.querySelector(".br-part-head"), null, "the page's own header, not the part's heading row");
  await click(byTestId("beo-record-phone-back"));
  await waitFor("the overview again", () => !!byTestId("beo-record-phone-home"));
  await phonePart("programme");
  const rows = allByTestId("beo-record-programme-row");
  const magic = rows.find((r) => r.getAttribute("data-key") === "entertainment::act-magic")!;
  assert.equal(magic.querySelector(".br-prog-who"), null, "no Who column on a phone");
  assert.match(textOf(magic)!, /^15:00 Magician Outside company · Not on the POS bill/, "the outside company's mark on the line under the moment");
  assert.equal(textOf(byTestId("beo-record-programme-on-a-tablet")), "The programme is changed on a tablet or computer.");
});

await check("a phone's Food & Drinks: the allergy line and the kitchen notes carry their way in, then 'changed on a tablet or computer'", async () => {
  await mount(390);
  await phonePart("food");
  const pane = byTestId("beo-record-pane-food")!;
  const line = byTestId("beo-record-allergy-line")!;
  const notes = byTestId("beo-record-food-kitchen-notes")!;
  const words = byTestId("beo-record-food-on-a-tablet")!;
  const kids = byTestId("beo-record-food-kids")!;
  assert.ok(before(line, notes) && before(notes, words) && before(words, kids), "allergy, kitchen notes, the phone's words, then the menus (C-Phone)");
  assert.equal(textOf(words), "Menus, the bar, setup and the cake are changed on a tablet or computer.");
  assert.match(textOf(notes)!, /^Kitchen notes Cut the grapes in half\. Printed at the top of the kitchen block$/);
  assert.equal(occurrences(textOf(pane)!, ALLERGY), 1);
  // The way in is the record's one edit(part): since SCRUM-1095 (C2) the kitchen notes' own sheet, never today's editor (D3).
  await click(byTestId("beo-record-kitchen-notes-edit"));
  await waitFor("the kitchen notes' own sheet", () => !!byTestId("beo-window-food"));
  assert.equal(textOf(byTestId("beo-window-food")!.querySelector("h2")), "Edit the kitchen notes");
  assert.equal(byTestId("beo-record-older-form"), null, "never today's editor on a phone");
});

await check("SCRUM-1137, OFF: a phone's Money where the POS takes no deposits: the typed deposit is recorded on a tablet or computer (D3); no button, no POS words", async () => {
  posParks = [];
  try {
    await mount(390);
    await phonePart("money");
    await waitFor("the typed deposit's words", () => !!byTestId("beo-record-money-on-a-tablet"));
    assert.equal(textOf(byTestId("beo-record-money-typed-deposit")), "Deposit in cash or by bank transfer A deposit paid in cash or by bank transfer is recorded on a tablet or computer.");
    assert.equal(byTestId("beo-record-money-typed-open"), null, "no typed deposit on a phone (D3)");
    assert.equal(byTestId("beo-record-money-at-the-pos"), null);
    assert.ok(byTestId("beo-record-money-ask"), "Ask for another payment by link stays on a phone (C-Phone)");
  } finally {
    posParks = [PARK];
  }
});

await check("a phone's Money: from the POS, the payment link stays, a cash or bank deposit is taken at the POS (H5); Notes: Edit", async () => {
  await mount(390);
  await phonePart("money");
  const pane = byTestId("beo-record-pane-money")!;
  assert.match(textOf(pane)!, /^From the POS, read-only/);
  assert.ok(byTestId("beo-record-money-ask"), "Ask for another payment by link stays on a phone (C-Phone)");
  assert.equal(byTestId("beo-record-money-typed-open"), null, "no typed deposit on a phone (D3)");
  // SCRUM-1100 (H5, boards/C-Phone): the board's short words; nothing typed here.
  await waitFor("the POS's words", () => !!byTestId("beo-record-money-at-the-pos-words"));
  assert.equal(textOf(byTestId("beo-record-money-at-the-pos-words")), "Cash or bank deposit? Take it at the POS with “Take a deposit”. It shows here after.");
  assert.equal(byTestId("beo-record-money-on-a-tablet"), null);
  assert.equal(textOf(byTestId("beo-record-money-still-amount")), "฿14,025", "the same POS figure as the overview's cell");
  await click(byTestId("beo-record-phone-back"));
  await phonePart("notes");
  assert.equal(textOf(byTestId("beo-record-edit-notes")), "Edit");
  assert.equal(textOf(byTestId("beo-record-notes-edit-phone")), "Edit the notes");
});

await check("a phone for staff who are not managers: the same pages with no way in (no pencil, no Edit, no money action)", async () => {
  await mount(390, STAFF);
  assert.equal(byTestId("beo-record-allergy-edit"), null);
  await phonePart("food");
  assert.equal(byTestId("beo-record-allergy-edit"), null);
  assert.equal(byTestId("beo-record-kitchen-notes-edit"), null);
  await click(byTestId("beo-record-phone-back"));
  await phonePart("notes");
  assert.equal(byTestId("beo-record-edit-notes"), null);
  assert.equal(byTestId("beo-record-notes-edit-phone"), null);
  await click(byTestId("beo-record-phone-back"));
  await phonePart("money");
  assert.equal(byTestId("beo-record-money-ask"), null);
});

// ─── 3, 4. Tablets and wide ──────────────────────────────────────────────────

await check("an upright tablet: each key fact on two short lines, the parts a strip, kitchen notes first, the programme's Note column", async () => {
  await mount(820);
  assert.ok(doc.querySelector(".br-header"), "the record's own header (not the phone's)");
  const cell = (id: string) => [...byTestId(`beo-record-cell-${id}`)!.querySelectorAll(".br-cell-value, .br-cell-sub")].map((el) => textOf(el));
  assert.deepEqual(cell("when"), ["Sat 12 Dec", "14:00–17:00 · 3 h"]);
  assert.deepEqual(cell("guests"), ["12 kids", "10 adults"]);
  assert.deepEqual(cell("deposit"), ["฿3,000 paid", "23 Nov · link"]);
  assert.deepEqual(cell("still"), ["฿14,025", `POS at ${READ_CLOCK}`]);
  assert.deepEqual(cell("allergy"), [ALLERGY, "See Food & Drinks"]);
  assert.ok(doc.querySelector(".br-nav .br-nav-gap"), "the gap the strip's style takes out, so each marker sits after its label");
  await click(byTestId("beo-record-part-food"));
  await waitFor("Food & Drinks", () => !!byTestId("beo-record-pane-food"));
  assert.ok(before(byTestId("beo-record-food-kitchen-notes")!, byTestId("beo-record-food-kids")!), "kitchen notes first (C-TabletUpright)");
  assert.equal(byTestId("beo-record-food-on-a-tablet"), null, "nothing about a tablet on a tablet");
  await click(byTestId("beo-record-part-programme"));
  await waitFor("the programme", () => allByTestId("beo-record-programme-row").length > 0);
  assert.deepEqual([...doc.querySelectorAll(".br-prog-head span")].map((s) => textOf(s)), ["Time", "Moment", "Who", "Note"]);
  const magic = allByTestId("beo-record-programme-row").find((r) => r.getAttribute("data-key") === "entertainment::act-magic")!;
  assert.equal(textOf(magic.querySelector(".br-prog-who")), "Outside company");
  assert.equal(textOf(magic.querySelector(".br-prog-note")), "Not on the POS bill");
});

await check("a landscape tablet keeps the wide key facts with kitchen notes first; wide keeps them after the kids' menu", async () => {
  await mount(1180);
  assert.equal(textOf(byTestId("beo-record-cell-when")!.querySelector(".br-cell-value")), "Sat 12 Dec, 14:00–17:00");
  // SCRUM-1116: the two money cells are the narrow columns here: their short lines, never cut.
  assert.equal(textOf(byTestId("beo-record-cell-still")!.querySelector(".br-cell-sub")), `POS at ${READ_CLOCK}`);
  await click(byTestId("beo-record-part-food"));
  await waitFor("Food & Drinks", () => !!byTestId("beo-record-pane-food"));
  assert.ok(before(byTestId("beo-record-food-kitchen-notes")!, byTestId("beo-record-food-kids")!), "kitchen notes first (C-Tablet)");
  await mount(1440);
  await click(byTestId("beo-record-part-food"));
  await waitFor("Food & Drinks", () => !!byTestId("beo-record-pane-food"));
  assert.ok(before(byTestId("beo-record-food-kids")!, byTestId("beo-record-food-kitchen-notes")!), "the kids' menu, then kitchen notes (C-Overview)");
  await click(byTestId("beo-record-part-programme"));
  await waitFor("the programme", () => allByTestId("beo-record-programme-row").length > 0);
  assert.deepEqual([...doc.querySelectorAll(".br-prog-head span")].map((s) => textOf(s)), ["Time", "Moment", "Who runs it"]);
  await openMore();
  assert.ok(byTestId("beo-record-more-older-form"), "the older form stays reachable from More on a computer (R9)");
});

// ─── 5. The read-only Party Details ─────────────────────────────────────────

for (const [who, user] of [["a manager", MANAGER], ["staff", STAFF]] as const) {
  await check(`the read-only Party Details for ${who}: the record's parts, the allergy line, the outside company's mark, no Edit, no money action`, async () => {
    width = 1440;
    await render(React.createElement(BeoRecordReadOnly, { eventId: MILA }), user);
    await waitFor("the parts", () => !!byTestId("beo-record-pane-money") && allByTestId("beo-record-programme-row").length > 0 && /฿14,025/.test(textOf(byTestId("beo-record-money-rows")) ?? ""));
    const details = byTestId("beo-record-details")!;
    assert.ok(details.classList.contains("br-compact"), "drawn narrow at any width");
    assert.deepEqual([...details.querySelectorAll("h2")].map((h) => textOf(h)), ["Event", "Food & Drinks", "Programme", "Notes", "Money"]);
    assert.equal(byTestId("beo-record-pane-family"), null, "Family links stays the record's: it makes links");
    assert.equal(details.querySelectorAll("[data-testid^='beo-record-edit-']").length, 0, "no Edit");
    assert.equal(byTestId("beo-record-allergy-line")!.getAttribute("data-state"), "recorded");
    assert.equal(byTestId("beo-record-allergy-edit"), null);
    assert.equal(occurrences(textOf(details)!, ALLERGY), 1, "the allergy line, once");
    const magic = allByTestId("beo-record-programme-row").find((r) => r.getAttribute("data-key") === "entertainment::act-magic")!;
    assert.match(textOf(magic)!, /Outside company/);
    for (const id of ["beo-record-money-ask", "beo-record-money-typed-open", "beo-record-money-typed-deposit", "beo-record-money-at-the-pos", "beo-record-money-link-resend", "beo-record-food-on-a-tablet", "beo-record-event-on-a-tablet"]) {
      assert.equal(byTestId(id), null, id);
    }
    assert.equal(asked.filter((a) => a.method !== "GET").length, 0, "nothing is written");
  });
}

await check("the read-only Party Details of a party that cannot be read says so", async () => {
  await render(React.createElement(BeoRecordReadOnly, { eventId: "99999999-9999-4999-8999-000000001094" }), MANAGER);
  await waitFor("the words", () => !!byTestId("beo-record-details-not-yours"));
  assert.equal(textOf(byTestId("beo-record-details-not-yours")), "This party is not available to you");
});

if (root) await act(async () => { root!.unmount(); });
const EXPECTED = 11;
assert.equal(checks, EXPECTED, `${EXPECTED} checks were to run`);
console.log(`beo-record-layouts-ui.check: ${checks} checks passed`);
process.exit(0);
