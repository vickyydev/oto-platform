// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them.
//
// SCRUM-1095 (BEO redesign story C, C4 and More; BUILD_PLAN.md 4.4, R8; DESIGN.md 2.2 "Actions that
// reach another system … work from the saved BEO"; MINIMAL_BRIEF.md 2.7; PART_ROUTES.md 14.4, 16):
//
//   1. Print with nothing unsaved opens the Staff BEO at once; while a window holds changes it asks
//      "Save first?": Cancel prints nothing, "Print the saved version" prints without saving, "Save
//      and print" saves the window's part, then prints;
//   2. the Food & Drinks window's "Send the menu link" (beside the set menu): with nothing unsaved it
//      makes the family's link for the saved set menu when there is none and opens the send window
//      (SCRUM-1116: who receives it and the exact words); only its Send posts it, said in the window;
//      with changes it asks "Save first?": Cancel sends nothing and keeps the typing, "Save and
//      continue" saves and closes the window, then the record's send window asks before it is sent;
//   3. a link for another set menu is never replaced unasked ("Send a new menu link?"); the send
//      window's Cancel posts nothing;
//   4. ⋯ "Reset the family's choices" asks first, then resets through today's route;
//   5. More (a manager, not a phone): Rename, Change park · <park> and Archive… after the prints; Rename
//      saves the party's name through the Event part's route with its version, nothing else;
//   6. Change park lists the parks the person may open (not an archived one) and moves the party with
//      today's write; Archive… asks first, then archives with today's write and closes the record;
//   7. a phone's More stays the Day-of view and the PDF (D3);
//   8. a party with no inbox chat: the menu link says so at once, nothing asked or sent;
//   9. SCRUM-1218: the header's "Who pays for what guests order during the party? …" is a manager's
//      control: it asks with the POS's two answers, Cancel writes nothing, a new answer is saved
//      through the Event part's route with its version and the line follows; a person who does not
//      change BEOs reads it as words; a party with no answer shows no line.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-record-actions-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { quoteAnswer } from "./fixtures/till-billing";

const APP = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/studio/events/kanban", pretendToBeVisual: true });
/* eslint-disable @typescript-eslint/no-explicit-any -- the jsdom globals and the compiled bundle's exports are read untyped */
const g = globalThis as Record<string, any>;
const win = dom.window as unknown as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLFormElement", "HTMLTextAreaElement", "HTMLSelectElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "PopStateEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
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
let phone = false;
win.matchMedia = (query: string) => ({ matches: phone && /max-width/.test(query), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
win.confirm = () => true;
g.confirm = win.confirm;
const opened: string[] = [];
win.open = (url: string) => { opened.push(url); return null; };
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
      export { useBeoRecordRoute } from './client/src/components/beo/record/useRecordRoute';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-record-actions-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-record-actions-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, useBeoRecordRoute } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000004095";
const PARK_TWO = "33333333-3333-4333-8333-000000004096";
const PARK_CLOSED = "33333333-3333-4333-8333-000000004097";
const MILA = "11111111-1111-4111-8111-000000004095";
const SET = "55555555-5555-4555-8555-000000004095";
const OTHER_SET = "55555555-5555-4555-8555-000000004096";
const USER = { id: "44444444-4444-4444-8444-000000004095", email: "zz-test-4095@example.com", fullName: "ZZ TEST Four Zero Nine Five", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK, PARK_TWO], mustChangePassword: false, phoneVerified: true };
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const EVENT = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
  bookingName: "ZZ TEST Family", parentName: null, numChildren: 12, numAdults: 10, programName: "", cakeNotes: "",
  totalValue: null, prepaymentAmount: 0, prepaymentDate: null, prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z",
};
const ITEMS = [{ id: "g-pizza-1", type: "choice_group", label: "Pizza 1", options: ["ZZ TEST Margherita", "ZZ TEST Hawaiian"], allowMultiple: false }];
const margherita = { id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2, productCode: "ZZ-PIZ-1", source: "additional", chargeApproved: true, included: false, price: 220 };
let versions = { ...V };
/** The family's menu link as the server holds it (`GET /api/beo/set-menu-selections/:id`), null when none. */
let selection: { templateId: string; isSubmitted: boolean } | null = null;
/** Whether the party has an inbox chat the assistant can post the link in. */
let hasChat = true;
/** SCRUM-1218: who pays for what guests order, as the party holds it (null: not asked). */
let paidBy: string | null = null;
const beoOf = () => ({
  ...EVENT,
  guestOrdersPaidBy: paidBy,
  kidTurningAge: 6, locationId: null, locationText: "ZZ TEST Party Room 2", location: null, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  inboxConversationId: "zz-chat-1", beoStepsDoneAt: "2099-11-30T00:00:00.000Z", decoration: "",
  partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: "e-1", assignedEmployeeName: "ZZ Host A", updatedAt: "2099-11-30T00:00:00.000Z" },
  kitchenPlan: {
    foodRequired: true, kitchenNotes: "", setMenuEnabled: true, setMenuTemplateId: SET, setMenuTemplate: { id: SET, name: "ZZ TEST Floresta set", items: ITEMS },
    setMenuSelectionStatus: selection ? { isSubmitted: selection.isSubmitted, submittedAt: null } : null,
    menus: { kids: [margherita], adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45" },
  },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "e-1", responsibleType: "employee" } },
  barPlan: null, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], partyDetails: null, packageSnapshot: null,
  partVersions: { ...versions },
  allergy: beoAllergyOf({ allergiesNotes: "" }),
});
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path, body });
  if (path === "/api/user") return json(USER);
  if (path === "/api/beo/record-view") return json({ parks: [PARK] });
  if (path === "/api/admin/events") return json([EVENT]);
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  if (path === "/api/branches") return json([{ id: PARK, name: "ZZ TEST park" }, { id: PARK_TWO, name: "ZZ TEST second park" }, { id: PARK_CLOSED, name: "ZZ TEST closed park", archived: true }]);
  if (path === `/api/admin/events/${MILA}` && method === "PATCH") return json({ ...EVENT, branchId: (body as { branchId: string }).branchId });
  if (path === `/api/admin/events/${MILA}/archive` && method === "POST") return json({ ...EVENT, isArchived: true });
  if (path === "/api/beo/till-menu") return json({ parks: [] });
  if (path === "/api/beo/set-menu-templates") return json([{ id: SET, name: "ZZ TEST Floresta set", isActive: true, items: ITEMS }, { id: OTHER_SET, name: "ZZ TEST other set", isActive: true, items: ITEMS }]);
  if (path === "/api/beo/party-hosts") return json({ source: "employee", items: [{ id: "e-1", fullName: "ZZ TEST Host A", nickname: "ZZ Host A" }] });
  if (path === `/api/beo/set-menu-selections/${MILA}` && method === "GET") return json(selection);
  if (path === "/api/beo/set-menu-selections" && method === "POST") {
    selection = { templateId: (body as { templateId: string }).templateId, isSubmitted: false };
    versions = { ...versions, food: "9".repeat(64) };
    return json({ eventId: MILA, ...selection }, 201);
  }
  if (path === `/api/beo/set-menu-selections/${MILA}/reset` && method === "POST") {
    versions = { ...versions, food: "8".repeat(64) };
    return json({ eventId: MILA, ...selection, isSubmitted: false });
  }
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const rest = beo[2] ?? "";
    if (rest === "") return json(beoOf());
    if (rest === "/parts/food" && method === "PUT") {
      versions = { ...versions, food: "f".repeat(64) };
      return json({ part: "food", version: versions.food, partVersions: versions, changed: ["kitchenPlan"], additionalBilling: { status: "plan_only", message: "x" }, paidLinesKept: [] });
    }
    if (rest === "/parts/event" && method === "PUT") {
      versions = { ...versions, event: "7".repeat(64) };
      const sentPaidBy = (body as { event?: { guestOrdersPaidBy?: string } } | null)?.event?.guestOrdersPaidBy;
      if (sentPaidBy) paidBy = sentPaidBy;
      return json({ part: "event", version: versions.event, partVersions: versions, changed: [sentPaidBy ? "guestOrdersPaidBy" : "title"], additionalBilling: null, paidLinesKept: [] });
    }
    if (rest === "/menu-link" && method === "POST") return json({ posted: true, replayed: false });
    // SCRUM-1116: the send window's preview (who receives it and the exact words), read before any Send.
    if (rest === "/menu-link/preview" && method === "GET") {
      return json({
        action: "menu_link", eventId: beo[1], amountSatang: null, requestId: null, fingerprint: "zz-fp-menu-4095",
        recipient: { conversationId: "zz-chat-1", name: "ZZ TEST Family", channel: "whatsapp", channelName: "WhatsApp", handleEnding: "0001" },
        message: { text: "ZZ TEST: choose the party menu here: http://localhost/menu-select/zz-token", language: "en", templateKey: "party_menu_link", placeholders: [] },
      });
    }
    if (rest === "/till-billing") return json({ status: "ok", billing: quoteAnswer(beo[1]!), readAt: new Date().toISOString() });
    if (rest === "/deposit-request") return json({ status: "ok", readAt: "2099-12-01T08:42:00.000Z", answer: { eventId: beo[1], hasConversation: hasChat, current: null, history: [] } });
    if (rest === "/timeline/built") return json({ steps: [], untimed: [] });
    if (rest === "/billing" || rest === "/party-host") return json(null);
    return json([]);
  }
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string, within: ParentNode = doc) => within.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const waitFor = async (what: string, find: () => boolean, rounds = 160) => {
  for (let i = 0; i < rounds; i++) {
    if (find()) return;
    await settle(1);
  }
  assert.fail(`not seen: ${what}`);
};
const textOf = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
const setValue = async (el: HTMLElement, value: string) => {
  await act(async () => {
    const proto = el instanceof dom.window.HTMLTextAreaElement ? dom.window.HTMLTextAreaElement.prototype : el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle(2);
};
const type = async (id: string, value: string) => {
  const el = byTestId(id);
  assert.ok(el, `no ${id}`);
  await setValue(el!, value);
};
const press = async (id: string) => {
  const el = byTestId(id);
  assert.ok(el, `no ${id}`);
  await act(async () => { el!.click(); });
  await settle(3);
};
const foodWindow = () => byTestId("beo-window-food");
const question = () => byTestId("beo-record-question");
const writes = () => asked.filter((a) => a.method !== "GET").map((a) => `${a.method} ${a.path}`);
const bodyOf = (method: string, path: string) => asked.filter((a) => a.method === method && a.path === path).map((a) => a.body);
const openMore = async () => {
  const trigger = byTestId("beo-record-more")!;
  await act(async () => {
    trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
    trigger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  await waitFor("the More menu", () => !!byTestId("beo-record-more-menu"));
};
const moreItems = () => [...byTestId("beo-record-more-menu")!.querySelectorAll('[role="menuitem"]')].map((el) => textOf(el));

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
let routeNow: { eventId: string | null } = { eventId: null };
const reset = (opts: { phone?: boolean; selection?: typeof selection; chat?: boolean; paidBy?: string | null } = {}) => {
  hasChat = opts.chat ?? true;
  paidBy = opts.paidBy ?? null;
  phone = !!opts.phone;
  versions = { ...V };
  selection = opts.selection === undefined ? null : opts.selection;
  asked.length = 0;
  opened.length = 0;
};
async function unmount() {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null;
}
async function mountRecord() {
  await unmount();
  queryClient.clear();
  dom.window.localStorage.clear();
  dom.window.history.replaceState(null, "", "/studio/events/kanban");
  const Host = () => {
    const route = useBeoRecordRoute();
    routeNow = route;
    const { open } = route;
    React.useEffect(() => { open(MILA); }, [open]);
    return route.eventId ? React.createElement(BeoRecord, { eventId: route.eventId, onClose: route.close, setGuard: route.setGuard }) : null;
  };
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, React.createElement(Host))));
  });
  await waitFor("the record", () => !!textOf(byTestId("beo-record-title")));
}
async function openFoodWindow() {
  await press("beo-record-part-food");
  await press("beo-record-edit-food");
  await waitFor("the Food & Drinks window", () => !!foodWindow());
  await waitFor("the chat's state read", () => asked.some((a) => a.path.endsWith("/deposit-request")));
  await settle(4);
}
/** A change in the Food & Drinks window: the kitchen notes. */
const typeSomething = async () => type("fw-kitchen-notes", "ZZ TEST cut the grapes");

await check("1. Print: at once with nothing unsaved; with a window's changes \"Save first?\": Cancel prints nothing, the saved version prints unsaved, Save and print saves first", async () => {
  reset();
  await mountRecord();
  await press("beo-record-print");
  assert.deepEqual(opened, [`/api/events/${MILA}/beo/pdf`], "nothing unsaved: printed at once, no question");
  assert.equal(question(), null);
  opened.length = 0;
  await openFoodWindow();
  await typeSomething();
  // The record's Print while the window holds the change (the guard every print goes through).
  await press("beo-record-print");
  await waitFor("Save first?", () => !!question());
  assert.equal(textOf(question()!.querySelector("h2")), "Save first?");
  assert.equal(textOf(byTestId("beo-record-question-words")), "The print shows the saved BEO. Your changes to Food & Drinks are not saved yet, so they are not in it.");
  assert.deepEqual([...question()!.querySelectorAll("button")].map((b) => textOf(b)), ["Cancel", "Print the saved version", "Save and print"]);
  await press("beo-record-question-cancel");
  assert.deepEqual(opened, [], "Cancel prints nothing");
  await press("beo-record-print");
  await waitFor("asked again", () => !!question());
  await press("beo-record-question-saved");
  assert.deepEqual(opened, [`/api/events/${MILA}/beo/pdf`], "the saved version");
  assert.deepEqual(writes(), [], "nothing saved for it");
  assert.equal((byTestId("fw-kitchen-notes") as HTMLTextAreaElement).value, "ZZ TEST cut the grapes", "the typing kept");
  opened.length = 0;
  await press("beo-record-print");
  await waitFor("asked a third time", () => !!question());
  await press("beo-record-question-save");
  await waitFor("printed after the Save", () => opened.length === 1);
  assert.deepEqual(bodyOf("PUT", `/api/events/${MILA}/beo/parts/food`), [{ version: V.food, kitchenNotes: "ZZ TEST cut the grapes" }]);
  assert.equal(foodWindow(), null, "the window saved and closed");
  assert.deepEqual(opened, [`/api/events/${MILA}/beo/pdf`]);
});

/** SCRUM-1116: the record's send window, read and ready (who receives it and the exact words). */
const sendWindowReady = async () => {
  await waitFor("the send window", () => !!byTestId("beo-send-window"));
  await waitFor("its preview", () => !!byTestId("beo-send-window-message"));
  assert.equal(textOf(byTestId("beo-send-window-title")), "Send to the family?");
  assert.equal(textOf(byTestId("beo-send-window-to")), "ZZ TEST Family · WhatsApp · number ending 0001");
};

await check("2. \"Send the menu link\" in the Food & Drinks window: nothing unsaved, the link for the saved set menu is made and the send window opens; only its Send posts it, said in the window; with changes \"Save first?\": Cancel sends nothing, Save and continue saves, then the window asks", async () => {
  reset({ selection: null });
  await mountRecord();
  await openFoodWindow();
  assert.equal(textOf(byTestId("fw-menu-link")), "Send the menu link");
  await press("fw-menu-link");
  await sendWindowReady();
  assert.deepEqual(writes(), ["POST /api/beo/set-menu-selections"], "the link made for the saved set menu; nothing sent before Send");
  assert.deepEqual(bodyOf("POST", "/api/beo/set-menu-selections"), [{ eventId: MILA, templateId: SET }], "for the set menu the BEO has saved");
  await press("beo-send-window-send");
  await waitFor("said", () => !!byTestId("fw-link-said"));
  assert.equal(textOf(byTestId("fw-link-said")), "The menu link is in the family's chat.");
  assert.deepEqual(writes(), ["POST /api/beo/set-menu-selections", `POST /api/events/${MILA}/beo/menu-link`]);
  const sent = bodyOf("POST", `/api/events/${MILA}/beo/menu-link`)[0] as { actionId: string; previewFingerprint: string };
  assert.match(sent.actionId, /^[0-9a-f-]{36}$/, "one press, one id");
  assert.equal(sent.previewFingerprint, "zz-fp-menu-4095", "the press carries what was shown");
  assert.equal(byTestId("beo-send-window"), null, "the send window closed");
  assert.ok(foodWindow(), "the window stays");
  // Making the link moved the Food & Drinks part (an empty link, set-menu dishes cleared): the window took it as it is now.
  await waitFor("the window follows the saved part", () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length >= 2);
  asked.length = 0;
  await typeSomething();
  await press("fw-menu-link");
  await waitFor("Save first?", () => !!question());
  assert.equal(textOf(byTestId("beo-record-question-words")), "The menu link works from the saved BEO, so the family never gets an old plan. Your changes to Food & Drinks are not saved yet.");
  assert.deepEqual([...question()!.querySelectorAll("button")].map((b) => textOf(b)), ["Cancel", "Save and continue"]);
  await press("beo-record-question-cancel");
  assert.deepEqual(writes(), [], "Cancel sends nothing");
  assert.equal((byTestId("fw-kitchen-notes") as HTMLTextAreaElement).value, "ZZ TEST cut the grapes", "the typing kept");
  await press("fw-menu-link");
  await waitFor("asked again", () => !!question());
  await press("beo-record-question-save");
  await waitFor("the window closed", () => !foodWindow());
  // The Food & Drinks window saved and closed; the record's send window asks before anything goes.
  await sendWindowReady();
  assert.deepEqual(writes(), [`PUT /api/events/${MILA}/beo/parts/food`], "saved first; nothing sent before Send");
  await press("beo-send-window-send");
  await waitFor("sent after the Save", () => writes().includes(`POST /api/events/${MILA}/beo/menu-link`));
  assert.deepEqual(writes(), [`PUT /api/events/${MILA}/beo/parts/food`, `POST /api/events/${MILA}/beo/menu-link`], "saved first, then sent; the link already the saved set menu's");
  await waitFor("the record says it", () => textOf(doc.querySelector(".br-toast")) === "The menu link is in the family's chat.");
});

await check("3. a link for another set menu is never replaced unasked: \"Send a new menu link?\" Cancel sends nothing; yes makes the new link, and the send window's Cancel posts nothing; its Send sends it once", async () => {
  reset({ selection: { templateId: OTHER_SET, isSubmitted: true } });
  await mountRecord();
  await openFoodWindow();
  await press("fw-menu-link");
  await waitFor("asked", () => !!question());
  assert.equal(textOf(question()!.querySelector("h2")), "Send a new menu link?");
  assert.equal(textOf(byTestId("beo-record-question-words")), "The family's menu link is for another set menu. A new link replaces it: the choices they sent and the set-menu dishes on this BEO are cleared.");
  await press("beo-record-question-cancel");
  assert.deepEqual(writes(), [], "nothing replaced, nothing sent");
  assert.equal(byTestId("fw-link-said"), null);
  await press("fw-menu-link");
  await waitFor("asked again", () => !!question());
  assert.deepEqual([...question()!.querySelectorAll("button")].map((b) => textOf(b)), ["Cancel", "Make a new link"]);
  await press("beo-record-question-new");
  await sendWindowReady();
  await press("beo-send-window-cancel");
  assert.equal(byTestId("beo-send-window"), null, "Cancel closes the send window");
  assert.deepEqual(writes(), ["POST /api/beo/set-menu-selections"], "the new link made; nothing sent");
  assert.equal(byTestId("fw-link-said"), null);
  // The link is the saved set menu's now: pressed again, the window opens at once, and Send sends it once.
  await press("fw-menu-link");
  assert.equal(question(), null, "nothing to replace now");
  await sendWindowReady();
  await press("beo-send-window-send");
  await waitFor("sent", () => !!byTestId("fw-link-said"));
  assert.deepEqual(writes(), ["POST /api/beo/set-menu-selections", `POST /api/events/${MILA}/beo/menu-link`]);
});

await check("4. ⋯ \"Reset the family's choices\" asks first; Cancel changes nothing; Reset uses today's route and the window says so", async () => {
  reset({ selection: { templateId: SET, isSubmitted: true } });
  await mountRecord();
  await openFoodWindow();
  await press("fw-options");
  await press("fw-reset-choices");
  await waitFor("asked", () => !!question());
  assert.equal(textOf(question()!.querySelector("h2")), "Reset the family's choices?");
  await press("beo-record-question-cancel");
  assert.deepEqual(writes(), []);
  await press("fw-options");
  await press("fw-reset-choices");
  await waitFor("asked again", () => !!question());
  await press("beo-record-question-reset");
  await waitFor("said", () => !!byTestId("fw-link-said"));
  assert.deepEqual(writes(), [`POST /api/beo/set-menu-selections/${MILA}/reset`]);
  assert.equal(textOf(byTestId("fw-link-said")), "The family's choices are reset. Send the new menu link when the set menu is ready.");
});

await check("5. More (a manager): Rename, Change park · the park and Archive… after the prints; Rename saves only the name through the Event part's route, with its version", async () => {
  reset();
  await mountRecord();
  await openMore();
  assert.deepEqual(moreItems(), ["AI Fill", "Edit in the older BEO form", "Print the kitchen sheet", "Download PDF", "Day-of view", "Rename", "Change park · ZZ TEST park", "Archive…"]);
  await act(async () => { byTestId("beo-record-more-rename")!.click(); });
  await settle();
  await waitFor("Rename", () => !!byTestId("beo-window-rename"));
  assert.equal(textOf(byTestId("beo-window-rename")!.querySelector("h2")), "Rename");
  assert.equal((byTestId("rw-title") as HTMLInputElement).value, "ZZ TEST Mila turns 6");
  await type("rw-title", "  ");
  await press("beo-window-save");
  assert.equal(textOf(byTestId("beo-window-banner")), "A party needs a name.");
  await type("rw-title", "ZZ TEST Mila turns 6 · garden");
  await press("beo-window-save");
  await waitFor("closed", () => !byTestId("beo-window-rename"));
  assert.deepEqual(writes(), [`PUT /api/events/${MILA}/beo/parts/event`]);
  assert.deepEqual(bodyOf("PUT", `/api/events/${MILA}/beo/parts/event`), [{ version: V.event, event: { title: "ZZ TEST Mila turns 6 · garden" } }]);
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved.");
});

await check("6. Change park lists the parks the person may open (no archived one) and moves the party with today's write; Archive… asks first, then archives and closes the record", async () => {
  reset();
  await mountRecord();
  await openMore();
  await act(async () => { byTestId("beo-record-more-change-park")!.click(); });
  await settle();
  await waitFor("the parks", () => !!byTestId("beo-record-change-park-pick"));
  assert.deepEqual([...byTestId("beo-record-change-park-pick")!.querySelectorAll("option")].map((o) => textOf(o)), ["ZZ TEST park (now)", "ZZ TEST second park"]);
  assert.equal((byTestId("beo-record-change-park-move") as HTMLButtonElement).disabled, true, "nothing to move to yet");
  await type("beo-record-change-park-pick", PARK_TWO);
  await press("beo-record-change-park-move");
  await waitFor("moved", () => !byTestId("beo-record-change-park"));
  assert.deepEqual(writes(), [`PATCH /api/admin/events/${MILA}`]);
  assert.deepEqual(bodyOf("PATCH", `/api/admin/events/${MILA}`), [{ branchId: PARK_TWO }], "the park only");
  await waitFor("said", () => textOf(doc.querySelector(".br-toast")) === "The party is at ZZ TEST second park now.");
  asked.length = 0;
  await openMore();
  await act(async () => { byTestId("beo-record-more-archive")!.click(); });
  await settle();
  await waitFor("asked", () => !!question());
  assert.equal(textOf(question()!.querySelector("h2")), "Archive this party?");
  await press("beo-record-question-cancel");
  assert.deepEqual(writes(), [], "Cancel archives nothing");
  assert.ok(byTestId("beo-record"), "the record stays");
  await openMore();
  await act(async () => { byTestId("beo-record-more-archive")!.click(); });
  await settle();
  await waitFor("asked again", () => !!question());
  await press("beo-record-question-archive");
  await waitFor("the record closed", () => !byTestId("beo-record"));
  assert.deepEqual(bodyOf("POST", `/api/admin/events/${MILA}/archive`), [{ archived: true }]);
  assert.equal(routeNow.eventId, null);
});

await check("7. a phone's More stays the Day-of view and the PDF (D3): no Rename, Change park or Archive there", async () => {
  reset({ phone: true });
  await mountRecord();
  await waitFor("the phone's overview", () => !!byTestId("beo-record-phone-home"));
  await openMore();
  assert.deepEqual(moreItems(), ["Day-of view", "Download PDF"]);
  phone = false;
});

await check("8. a party with no inbox chat: \"Send the menu link\" says the assistant has nowhere to post, at once: nothing asked, nothing saved, nothing sent", async () => {
  reset({ chat: false });
  await mountRecord();
  await openFoodWindow();
  await typeSomething();
  await press("fw-menu-link");
  assert.equal(question(), null, "no \"Save first?\" for a link that cannot be sent");
  assert.equal(textOf(byTestId("fw-link-said")), "This party is not linked to an inbox chat, so the assistant has nowhere to post. Book the date from the family's chat, or link the chat first.");
  assert.deepEqual(writes(), []);
  assert.ok(foodWindow(), "the window stays with its typing");
});

await check("9. SCRUM-1218: who pays for guests' orders is a manager's control on the header's line: asked with the POS's two answers, Cancel writes nothing, a new answer saved through the Event part with its version; words for anyone else; no line without an answer", async () => {
  const HOST_LINE = "Who pays for what guests order during the party? The host (on the party bill)";
  const GUESTS_LINE = "Who pays for what guests order during the party? Each guest pays their own order";
  reset({ paidBy: "host_pays" });
  await mountRecord();
  assert.ok(textOf(byTestId("beo-record-status"))!.includes(` · ${HOST_LINE} · `), "the line in its place on the status line");
  assert.equal(textOf(byTestId("beo-record-guest-orders")), HOST_LINE);
  await press("beo-record-guest-orders");
  await waitFor("asked", () => !!question());
  assert.equal(textOf(question()!.querySelector("h2")), "Who pays for what guests order during the party?");
  assert.deepEqual([...question()!.querySelectorAll("button")].map((b) => textOf(b)), ["Cancel", "Each guest pays their own order", "The host (on the party bill)"]);
  await press("beo-record-question-cancel");
  assert.deepEqual(writes(), [], "Cancel writes nothing");
  await press("beo-record-guest-orders");
  await waitFor("asked again", () => !!question());
  await press("beo-record-question-guests_pay");
  await waitFor("the line follows", () => textOf(byTestId("beo-record-guest-orders")) === GUESTS_LINE);
  assert.deepEqual(writes(), [`PUT /api/events/${MILA}/beo/parts/event`]);
  assert.deepEqual(bodyOf("PUT", `/api/events/${MILA}/beo/parts/event`), [{ version: V.event, event: { guestOrdersPaidBy: "guests_pay" } }]);
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved. Each guest pays their own order.");
  // A person who does not change BEOs reads the line as words.
  USER.role = "employee";
  try {
    reset({ paidBy: "host_pays" });
    await mountRecord();
    assert.ok(textOf(byTestId("beo-record-status"))!.includes(HOST_LINE));
    assert.equal(byTestId("beo-record-guest-orders"), null);
  } finally {
    USER.role = "manager";
  }
  // A party with no answer: no line, no control.
  reset();
  await mountRecord();
  assert.ok(!textOf(byTestId("beo-record-status"))!.includes("Who pays"));
  assert.equal(byTestId("beo-record-guest-orders"), null);
});

await unmount();
console.log(`beo-record-actions-ui.check: ${checks} checks passed`);
process.exit(checks === 9 ? 0 : 1);
