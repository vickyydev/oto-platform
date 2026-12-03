// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the app's own screens under
// jsdom with React, react-query and Radix as the app builds them.
//
// SCRUM-1137 — "The POS takes deposits here", the screens' half on the Events
// page and in Event Settings (the record's Money part, the older form's Party
// Details and its Billing section are tests/beo-record-panes-ui, deposit-save-ui,
// beo-four-sections-ui and billing-deposit-ui; the doors are
// tests/deposit-save.check.ts and the setting's routes
// tests/beo-pos-deposits-db.check.ts):
//
//   1. ON, a birthday at a park whose POS takes deposits: Edit Event's Payment
//      Details read-only (Total Value, Prepayment Amount, Prepayment Date,
//      Payment Method) with the words, and Update sends none of the four;
//   2. OFF (every park's default): the four typed as before SCRUM-1100 part
//      2, no words, and Update sends all four with the deposit the form was
//      opened with (SCRUM-840);
//   3. while the setting is being read: read-only, no words, nothing typed
//      sent; once it answers off, the fields open;
//   4. a school group where the POS takes deposits keeps its Payment Details
//      typed (it is not a party);
//   5. Event Settings: the card beside "BEO record", its line saying what each
//      state means; an administrator turns a park on and off (one PUT each,
//      { branchId, on }); a manager sees where it is on and cannot change it.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/pos-deposits-switch-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";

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
win.confirm = () => true;
g.confirm = win.confirm;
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
      export { BranchProvider } from './client/src/hooks/use-branch-context';
      export { TooltipProvider } from './client/src/components/ui/tooltip';
      export { Toaster } from './client/src/components/ui/toaster';
      export { default as StudioEventsPage } from './client/src/pages/studio/events';
      export { PosDepositsSettings } from './client/src/components/beo/record/PosDepositsSettings';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/pos-deposits-switch-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/pos-deposits-switch-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BranchProvider, TooltipProvider, Toaster, StudioEventsPage, PosDepositsSettings } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-333333331137";
const OTHER_PARK = "33333333-3333-4333-8333-333333332137";
const EVENT_ID = "11111111-1111-4111-8111-111111111137";
const ADMIN = { id: "44444444-4444-4444-8444-444444441137", email: "zz-test-1137-admin@example.com", fullName: "ZZ TEST Admin", role: "admin", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK, OTHER_PARK], mustChangePassword: false, phoneVerified: true };
const MANAGER = { ...ADMIN, id: "44444444-4444-4444-8444-444444442137", email: "zz-test-1137-manager@example.com", fullName: "ZZ TEST Manager", role: "manager" };
const partyOf = (eventType: string) => ({
  id: EVENT_ID,
  tenantId: "t",
  branchId: PARK,
  eventType,
  title: "ZZ TEST 1137 party",
  eventDate: "2099-12-05",
  startTime: "14:00",
  endTime: "16:30",
  childName: "ZZ TEST Child",
  bookingName: "ZZ TEST family",
  parentName: "ZZ TEST parent",
  whatsappPhoneRaw: "",
  numChildren: 12,
  numAdults: 8,
  programName: "",
  allergiesNotes: "",
  cakeNotes: "",
  specialRequests: "",
  totalValue: 16900,
  prepaymentAmount: 3000,
  prepaymentDate: "2099-11-01",
  prepaymentMethod: "cash",
  status: "upcoming",
  isArchived: false,
  createdAt: "2099-11-01T00:00:00.000Z",
  updatedAt: "2099-11-13T00:16:43.000Z",
});
let event = partyOf("birthday");
let user: typeof ADMIN = MANAGER;
/** The parks where the POS takes deposits; null while the read has not answered. */
let posParks: string[] | null = [PARK];
let answerPosParks: (() => void) | null = null;
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path: url.pathname, body });
  if (url.pathname === "/api/user") return json(user);
  if (url.pathname === "/api/branches") {
    return json([
      { id: PARK, name: "ZZ TEST 1137 park", timezone: "Asia/Bangkok", operatorId: null, isActive: true },
      { id: OTHER_PARK, name: "ZZ TEST 1137 other park", timezone: "Asia/Bangkok", operatorId: null, isActive: true },
    ]);
  }
  if (url.pathname === "/api/beo/pos-deposits" && method === "GET") {
    if (posParks === null) {
      await new Promise<void>((resolve) => { answerPosParks = resolve; });
    }
    return json({ parks: posParks ?? [] });
  }
  if (url.pathname === "/api/beo/pos-deposits" && method === "PUT") {
    const { branchId, on } = body as { branchId: string; on: boolean };
    const now = (posParks ?? []).filter((p) => p !== branchId);
    posParks = on ? [...now, branchId] : now;
    return json({ parks: posParks });
  }
  if (url.pathname === "/api/admin/events" && method === "GET") return json([event]);
  if (url.pathname === `/api/admin/events/${EVENT_ID}` && method === "PATCH") return json({ ...event, ...(body as object) });
  if (url.pathname === "/api/events/activities/recent") {
    return json([{ id: EVENT_ID, title: event.title, eventType: event.eventType, eventDate: event.eventDate, status: "upcoming", branchId: PARK, description: "ZZ TEST 1137 updated", userName: "ZZ TEST", employeeNickname: null, updatedAt: event.updatedAt }]);
  }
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
const textOf = (id: string) => byTestId(id)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const valueOf = (id: string) => (byTestId(id) as HTMLInputElement | null)?.value ?? null;
const Passthrough = ({ children }: { children: unknown }) => React.createElement("div", null, children);
const type = async (id: string, value: string) => {
  const input = byTestId(id) as HTMLInputElement;
  assert.ok(input && input.tagName === "INPUT", `${id} is a box to type in`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle(2);
};

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const host = doc.createElement("div");
doc.body.appendChild(host);
const root = createRoot(host);
const render = async (element: unknown) => {
  queryClient.clear();
  asked.length = 0;
  await act(async () => { root.render(React.createElement("div")); });
  await act(async () => {
    root.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: { user, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} } },
          React.createElement(BranchProvider, null,
            React.createElement(TooltipProvider, null, element, React.createElement(Toaster))))),
    );
  });
};
/** Studio > Events, then Edit Event opened from Recent Updates with the event's own values. */
const openEditEvent = async () => {
  await render(React.createElement(StudioEventsPage, { Layout: Passthrough }));
  await waitFor("the Recent Updates row", () => !!byTestId(`events-activity-${EVENT_ID}`));
  await act(async () => { byTestId(`events-activity-${EVENT_ID}`)!.click(); });
  await waitFor("the Edit Event form", () => !!byTestId("input-event-title") && valueOf("input-event-title") === event.title);
};
const update = async () => {
  asked.length = 0;
  await act(async () => { (byTestId("button-submit-event") as HTMLButtonElement).click(); });
  await settle();
  const patch = asked.find((a) => a.method === "PATCH" && a.path === `/api/admin/events/${EVENT_ID}`);
  assert.ok(patch, "Update sends the event's change");
  return patch.body as Record<string, unknown>;
};
const MONEY = ["totalValue", "prepaymentAmount", "prepaymentDate", "prepaymentMethod"] as const;
const FROM_THE_POS = "A party's price and deposit are the POS's. The deposit is paid by payment link or taken at the POS with “Take a deposit” on the party's page; the POS prices the party from its package.";

await check("ON: a birthday where the POS takes deposits: Payment Details read-only with the words; Update sends none of the four", async () => {
  user = MANAGER;
  event = partyOf("birthday");
  posParks = [PARK];
  await openEditEvent();
  await waitFor("the read-only money", () => !!byTestId("event-money-read-only") && !!byTestId("text-event-money-from-the-pos"));
  assert.equal(byTestId("event-money-typed"), null);
  for (const id of ["input-total-value", "input-prepayment-amount", "input-prepayment-date", "select-payment-method"]) {
    const box = byTestId(id) as HTMLInputElement;
    assert.ok(box.readOnly && box.disabled, `${id} read-only`);
  }
  assert.deepEqual([valueOf("input-total-value"), valueOf("input-prepayment-amount"), valueOf("input-prepayment-date"), valueOf("select-payment-method")], ["16900", "3000", "2099-11-01", "cash"]);
  assert.equal(textOf("text-event-money-from-the-pos"), FROM_THE_POS);
  const sent = await update();
  for (const key of MONEY) assert.equal(key in sent, false, `${key} not sent`);
  assert.equal("expectedPrepayment" in sent, false);
  assert.equal(sent.branchId, PARK);
});

await check("OFF: a birthday where the POS takes no deposits: the four typed as before, no words; Update sends them with the deposit the form was opened with", async () => {
  posParks = [];
  await openEditEvent();
  await waitFor("the typed money", () => !!byTestId("event-money-typed"));
  assert.equal(byTestId("event-money-read-only"), null);
  assert.equal(byTestId("text-event-money-from-the-pos"), null);
  const total = byTestId("input-total-value") as HTMLInputElement;
  assert.equal(total.readOnly || total.disabled, false, "Total Value is typed");
  assert.equal(byTestId("select-payment-method")?.tagName, "BUTTON", "the payment method is chosen from the list");
  await type("input-total-value", "18000");
  await type("input-prepayment-amount", "4500");
  const sent = await update();
  assert.deepEqual([sent.totalValue, sent.prepaymentAmount, sent.prepaymentDate, sent.prepaymentMethod], [18000, 4500, "2099-11-01", "cash"]);
  assert.deepEqual(sent.expectedPrepayment, { amountThb: 3000, date: "2099-11-01" }, "SCRUM-840: the deposit the form was opened with");
});

await check("while the setting is being read: read-only with no words, and nothing typed is sent; once it answers off the fields open", async () => {
  posParks = null;
  await openEditEvent();
  await waitFor("the read-only money", () => !!byTestId("event-money-read-only"));
  assert.equal(byTestId("text-event-money-from-the-pos"), null, "no words before the setting is known");
  const sent = await update();
  for (const key of MONEY) assert.equal(key in sent, false, `${key} not sent before the setting is known`);
  // The setting answers off; Edit Event opened again on the same page types the four.
  posParks = [];
  await act(async () => { answerPosParks?.(); });
  await settle();
  await act(async () => { byTestId(`events-activity-${EVENT_ID}`)!.click(); });
  await waitFor("the typed money", () => !!byTestId("event-money-typed"));
});

await check("a school group where the POS takes deposits keeps its Payment Details typed: it is not a party", async () => {
  posParks = [PARK];
  event = partyOf("school_group");
  await openEditEvent();
  await waitFor("the typed money", () => !!byTestId("event-money-typed"));
  assert.equal(byTestId("event-money-read-only"), null);
  await type("input-prepayment-amount", "2000");
  const sent = await update();
  assert.equal(sent.prepaymentAmount, 2000);
  assert.deepEqual(sent.expectedPrepayment, { amountThb: 3000, date: "2099-11-01" });
  event = partyOf("birthday");
});

await check("Event Settings: the card beside BEO record says what each state means; an administrator turns a park on and off, one PUT each; a manager sees it and cannot change it", async () => {
  user = ADMIN;
  posParks = [];
  await render(React.createElement(PosDepositsSettings));
  await waitFor("the parks", () => !!byTestId(`switch-pos-deposits-${PARK}`) && !!byTestId(`switch-pos-deposits-${OTHER_PARK}`));
  assert.equal(
    textOf("text-pos-deposits-hint"),
    "Off: a manager types a party's deposit and its date in the BEO, and its total value and payment method on the Events page. On: nobody types them: the deposit is taken at the POS with “Take a deposit” or paid by payment link, and the BEO only shows it. Turn it on when the park's POS takes deposits.",
  );
  assert.equal(byTestId("text-pos-deposits-admins-only"), null);
  const parkSwitch = () => byTestId(`switch-pos-deposits-${PARK}`)!;
  assert.equal(parkSwitch().getAttribute("aria-checked"), "false", "off by default");
  assert.match(textOf(`row-pos-deposits-${PARK}`)!, /The POS takes deposits here/);
  asked.length = 0;
  await act(async () => { parkSwitch().click(); });
  await waitFor("on", () => parkSwitch().getAttribute("aria-checked") === "true");
  await act(async () => { parkSwitch().click(); });
  await waitFor("off again", () => parkSwitch().getAttribute("aria-checked") === "false");
  assert.deepEqual(asked.filter((a) => a.method === "PUT").map((a) => [a.path, a.body]), [
    ["/api/beo/pos-deposits", { branchId: PARK, on: true }],
    ["/api/beo/pos-deposits", { branchId: PARK, on: false }],
  ]);
  assert.equal(byTestId(`switch-pos-deposits-${OTHER_PARK}`)!.getAttribute("aria-checked"), "false", "the other park as it was");
  user = MANAGER;
  posParks = [OTHER_PARK];
  await render(React.createElement(PosDepositsSettings));
  await waitFor("the parks", () => byTestId(`switch-pos-deposits-${OTHER_PARK}`)?.getAttribute("aria-checked") === "true");
  assert.equal(textOf("text-pos-deposits-admins-only"), "Only an administrator can change where the POS takes deposits.");
  assert.equal((parkSwitch() as HTMLButtonElement).disabled, true);
  asked.length = 0;
  await act(async () => { parkSwitch().click(); });
  await settle();
  assert.deepEqual(asked.filter((a) => a.method === "PUT"), [], "nothing sent");
});

await act(async () => { root.unmount(); });
console.log(`pos-deposits-switch-ui.check: ${checks} checks passed`);
process.exit(checks === 5 ? 0 : 1);
