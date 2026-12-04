// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders Studio > Events, New Event, the BEO record and the
// new party's steps under jsdom with React, react-query and Radix as the app builds them.
//
// SCRUM-1101 (BEO redesign story I, I1 to I3; BUILD_PLAN.md 4.7, R2, D37; boards/B-NewParty):
//
//   1. the switch off: New Event is exactly as before (no start box, 10 children and 5 adults,
//      the start 14:00), Create opens nothing new;
//   2. the switch on: New Event asks the start time with no preset and no preset guests; Create with
//      no start is refused in the server's words and sends nothing; Create opens the new party's
//      steps (no Print), Event first, the Event window's own fields drawn as the step;
//   3. each step saves only its part: Next with nothing typed sends nothing; the allergy typed in
//      Food & Drinks' first part sends { version, allergies } and nothing else, to the part's route;
//      Food & Drinks shows one of its five parts per step;
//   4. leaving and coming back: the steps passed on this device, else the parts the server says were
//      saved, decide the step a person comes back to;
//   5. Review shows what each step holds, the record's own parts, each with a Change link that goes
//      to its step and comes "Back to Review";
//   6. Finish stamps the steps done (one POST) and the record opens in their place;
//   7. an older party, a party finished before and a person who does not change BEOs open the
//      record, never the steps;
//   8. a party booked from the inbox (fill=inbox): today's AI Fill review runs over the steps first;
//      when it closes, the steps open on Event with the values it stored;
//   9. to 11., the review of the lane: leaving a step through the stepper saves what it holds first,
//      as Next does (a refusal stays on the step); a reload comes back at the step whose typing this
//      device kept, which offers it back; New Event with no park chosen asks the start and has no
//      preset guests where a park opens the record.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-steps-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { buildBeoProgramme } from "../shared/beoProgramme";
import { PARTY_NEEDS_START_TIME } from "../shared/eventStartTime";
import { partyDayOf } from "../client/src/components/beo/record/recordModel";
import { noQuoteAnswer } from "./fixtures/till-billing";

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
win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
win.confirm = () => true;
g.confirm = win.confirm;
win.open = () => null;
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
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-steps-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-steps-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BranchProvider, TooltipProvider, Toaster, StudioEventsPage } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000001101";
const OFF_PARK = "66666666-6666-4666-8666-000000001101";
const OLDER = "22222222-2222-4222-8222-000000001101";
const BOOKED = "55555555-5555-4555-8555-000000001101";
const MANAGER = { id: "44444444-4444-4444-8444-000000001101", email: "zz-test-1101@example.com", fullName: "ZZ TEST One One Zero One", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK, OFF_PARK], mustChangePassword: false, phoneVerified: true };
const STAFF = { ...MANAGER, id: "44444444-4444-4444-8444-000000001102", role: "staff", fullName: "ZZ TEST staff" };
let USER: typeof MANAGER = MANAGER;
let made = 0;
const NEW_ID = (n: number) => `11111111-1111-4111-8111-${String(1101000000 + n).padStart(12, "0")}`;
type Party = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the fixture as the server answers it
const parties = new Map<string, Party>();
/** The parts a Save stored, per party (the server's activity records, PART_ROUTES.md 9). */
const saved = new Map<string, Set<string>>();
let version = 0;
const v = (part: string) => `${part[0]}${String(++version).padStart(63, "0")}`;
const eventOf = (p: Party) => ({
  id: p.id, tenantId: "t", branchId: p.branchId, eventType: p.eventType, title: p.title, eventDate: p.eventDate, startTime: p.startTime, endTime: p.endTime,
  childName: p.childName, bookingName: p.bookingName, numChildren: p.numChildren, numAdults: p.numAdults, status: "upcoming", isArchived: false,
  createdAt: p.createdAt, updatedAt: p.updatedAt, inboxConversationId: p.inboxConversationId ?? null,
});
function newParty(id: string, over: Party = {}): Party {
  const p: Party = {
    id, branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
    kidTurningAge: 6, numChildren: 12, numAdults: null, bookingName: null, locationId: null, locationText: null, location: null, allergiesNotes: null, specialRequests: null,
    inboxConversationId: null, beoStepsDoneAt: null, createdAt: "2099-12-02T08:40:00.000Z", updatedAt: "2099-12-02T08:40:00.000Z",
    partyHost: null, kitchenPlan: null, barPlan: null, setupPlan: null, packageSnapshot: null, partyDetails: null, billing: null,
    partVersions: { event: v("event"), food: v("food"), notes: v("notes"), programme: v("programme") },
    ...over,
  };
  parties.set(id, p);
  saved.set(id, new Set());
  return p;
}
const beoOf = (p: Party) => ({
  ...p, branch: { name: p.branchId === PARK ? "ZZ TEST park" : "ZZ TEST other park", timezone: "Asia/Bangkok" },
  timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], oneDeposit: { amountThb: 0, date: null },
  allergy: beoAllergyOf({ allergiesNotes: p.allergiesNotes, specialRequests: p.specialRequests }),
});
const programmeOf = (p: Party) => ({
  version: p.partVersions.programme,
  partVersions: p.partVersions,
  programme: buildBeoProgramme({ startTime: p.startTime, endTime: p.endTime, suppressedSources: [], setupPlan: p.setupPlan, kitchenPlan: p.kitchenPlan, barPlan: p.barPlan, activities: [], rows: [], billedShows: [] }),
});
let recordParks: string[] = [PARK];
type Asked = { method: string; path: string; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any -- what was sent
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const partSaved = (p: Party, part: string) => {
  p.partVersions = { ...p.partVersions, [part]: v(part) };
  p.updatedAt = new Date().toISOString();
  saved.get(p.id)!.add(part);
  return { part, version: p.partVersions[part], partVersions: p.partVersions, changed: ["x"], additionalBilling: null, paidLinesKept: [] };
};
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path, body });
  if (path === "/api/user") return json(USER);
  if (path === "/api/branches") return json([{ id: PARK, name: "ZZ TEST park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }, { id: OFF_PARK, name: "ZZ TEST other park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }]);
  if (path === "/api/beo/record-view") return json({ parks: recordParks });
  if (path === "/api/admin/events" && method === "POST") {
    const id = NEW_ID(++made);
    // No park named: the server makes it at the person's first park (POST /api/admin/events).
    const p = newParty(id, { ...body, branchId: body.branchId ?? PARK, title: body.title || "ZZ TEST new party", eventType: body.eventType ?? "birthday", childName: body.childName || null });
    return json(eventOf(p), 201);
  }
  if (path === "/api/admin/events") return json([...parties.values()].map(eventOf));
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  if (path === "/api/beo/party-hosts") return json({ source: "employee", items: [{ id: "e-1", fullName: "ZZ TEST Host A", nickname: "ZZ Host A" }] });
  if (path === "/api/beo/till-menu") return json({ parks: [{ parkId: PARK, parkName: "ZZ TEST park", status: "ok", message: null, items: [], readAt: "2099-12-01T08:00:00.000Z" }] });
  const one = /^\/api\/admin\/events\/([^/]+)$/.exec(path);
  if (one) return parties.has(one[1]!) ? json(eventOf(parties.get(one[1]!)!)) : json({ message: "Event not found" }, 404);
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const p = parties.get(beo[1]!);
    if (!p) return json({ error: "Event not found" }, 404);
    const rest = beo[2] ?? "";
    if (rest === "" && method === "GET") return json(beoOf(p));
    if (rest === "/steps" && method === "GET") return json({ open: p.beoStepsDoneAt === null, beoStepsDoneAt: p.beoStepsDoneAt, saved: ["event", "food", "programme", "notes"].filter((x) => saved.get(p.id)!.has(x)) });
    if (rest === "/steps/finish" && method === "POST") {
      const first = p.beoStepsDoneAt === null;
      if (first) p.beoStepsDoneAt = new Date().toISOString();
      return json({ finished: first, beoStepsDoneAt: p.beoStepsDoneAt, partVersions: p.partVersions, adultsModeStored: null });
    }
    if (rest === "/parts/food" && method === "PUT") {
      if (typeof body.allergies === "string" || body.allergies === null) p.allergiesNotes = body.allergies;
      return json({ ...partSaved(p, "food"), allergiesNotes: p.allergiesNotes, allergy: beoAllergyOf({ allergiesNotes: p.allergiesNotes }) });
    }
    if (rest === "/parts/event" && method === "PUT") {
      Object.assign(p, body.event ?? {});
      return json({ ...partSaved(p, "event"), event: body.event });
    }
    if (rest === "/parts/notes" && method === "PUT") {
      if ("requests" in body) p.specialRequests = body.requests;
      return json({ ...partSaved(p, "notes"), requests: p.specialRequests });
    }
    if (rest === "/programme" && method === "GET") return json(programmeOf(p));
    if (rest === "/programme" && method === "PUT") return json({ ...partSaved(p, "programme"), programme: programmeOf(p).programme });
    if (rest === "/till-billing") return json({ status: "ok", billing: noQuoteAnswer(p.id), readAt: new Date().toISOString() });
    if (rest === "/deposit-request") return json({ status: "ok", readAt: "2099-12-01T08:42:00.000Z", answer: { eventId: p.id, hasConversation: false, current: null, history: [] } });
    if (rest === "/timeline/built") return json({ steps: [], untimed: [] });
    if (rest === "/billing" || rest === "/party-host") return json(null);
    if (rest === "/ai-fill/inbox") return json({ error: "ZZ TEST: AI Fill is not run in this check" }, 503);
    return json([]);
  }
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string, within: ParentNode = doc) => within.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const waitFor = async (what: string, find: () => boolean, rounds = 200) => {
  for (let i = 0; i < rounds; i++) {
    if (find()) return;
    await settle(1);
  }
  assert.fail(`not seen: ${what}`);
};
const textOf = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const setValue = async (el: HTMLElement, value: string) => {
  await act(async () => {
    const proto = el instanceof dom.window.HTMLTextAreaElement ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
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
  await settle(4);
};
const steps = () => byTestId("beo-steps");
const stepNow = () => steps()?.getAttribute("data-step") ?? null;
const atStep = (step: string) => waitFor(`the step ${step}`, () => stepNow() === step && !!byTestId("beo-steps-next") && !(byTestId("beo-steps-next") as HTMLButtonElement).disabled);
const writes = () => asked.filter((a) => a.method !== "GET");
const addressNow = () => `${dom.window.location.pathname}${dom.window.location.search}`;
const fillOpen = () => !!byTestId("textarea-ai-fill-beo");
const Passthrough = ({ children }: { children: unknown }) => React.createElement("div", null, children);

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
async function mount(address: string, parks: string[], opts: { user?: typeof MANAGER; keepDevice?: boolean; activePark?: string } = {}) {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  recordParks = parks;
  USER = opts.user ?? MANAGER;
  asked.length = 0;
  queryClient.clear();
  if (!opts.keepDevice) dom.window.localStorage.clear();
  // The park chosen in the app's park picker (the Events page's and New Event's park).
  dom.window.localStorage.setItem("oto_active_branch_id", opts.activePark ?? PARK);
  dom.window.history.replaceState(null, "", address);
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
  await act(async () => {
    root!.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth },
          React.createElement(BranchProvider, null,
            React.createElement(TooltipProvider, null,
              React.createElement(StudioEventsPage, { Layout: Passthrough }),
              React.createElement(Toaster))))),
    );
  });
  await waitFor("the Events page", () => !!byTestId("button-create-event"));
}
/** New Event → Birthday: the Create Event dialog. */
async function openNewEvent() {
  await press("button-create-event");
  await waitFor("the type selector", () => !!byTestId("button-create-birthday"));
  await press("button-create-birthday");
  await waitFor("the New Event dialog", () => !!byTestId("button-submit-event"));
}

// ─── 1. The switch off: New Event as before ─────────────────────────────────

await check("1. the switch off: New Event exactly as before (no start box, 10 children and 5 adults, the start 14:00), Create opens nothing new", async () => {
  await mount("/studio/events/kanban", []);
  await openNewEvent();
  assert.equal(byTestId("input-new-event-start"), null, "no start box");
  assert.equal((byTestId("input-num-children") as HTMLInputElement).value, "10");
  assert.equal((byTestId("input-num-adults") as HTMLInputElement).value, "5");
  await type("input-event-title", "ZZ TEST off party");
  asked.length = 0;
  await press("button-submit-event");
  await waitFor("the event made", () => asked.some((a) => a.method === "POST" && a.path === "/api/admin/events"));
  const sent = asked.find((a) => a.method === "POST" && a.path === "/api/admin/events")!.body;
  assert.deepEqual([sent.startTime, sent.numChildren, sent.numAdults], ["14:00", 10, 5]);
  await settle(6);
  assert.equal(steps(), null, "no steps");
  assert.equal(byTestId("beo-record"), null, "no record");
  assert.equal(addressNow(), "/studio/events/kanban");
});

// ─── 2. The switch on: the start asked, Create opens Steps ──────────────────

let fresh = "";
await check("2. the switch on: the start asked with no preset and no preset guests; refused in the server's words with none; Create opens the new party's steps on Event, its own window's fields as the step, no Print", async () => {
  await mount("/studio/events/kanban", [PARK]);
  await openNewEvent();
  const start = byTestId("input-new-event-start") as HTMLInputElement;
  assert.ok(start, "the start is asked");
  assert.equal(start.value, "", "no preset start");
  assert.equal((byTestId("input-num-children") as HTMLInputElement).value, "", "no preset 10 children");
  assert.equal((byTestId("input-num-adults") as HTMLInputElement).value, "", "no preset 5 adults");
  await type("input-event-title", "ZZ TEST Mila turns 6");
  await type("input-child-name", "ZZ TEST Mila");
  asked.length = 0;
  await press("button-submit-event");
  assert.equal(textOf(byTestId("text-new-event-start-needed")), PARTY_NEEDS_START_TIME);
  assert.equal(writes().length, 0, "nothing sent without a start");
  await type("input-new-event-start", "15:30");
  assert.equal(byTestId("text-new-event-start-needed"), null);
  await type("input-num-children", "12");
  await press("button-submit-event");
  await waitFor("the event made", () => asked.some((a) => a.method === "POST" && a.path === "/api/admin/events"));
  const sent = asked.find((a) => a.method === "POST" && a.path === "/api/admin/events")!.body;
  assert.deepEqual([sent.startTime, sent.numChildren, sent.numAdults ?? null], ["15:30", 12, null]);
  fresh = NEW_ID(made);
  await waitFor("the steps", () => !!steps());
  await atStep("event");
  assert.equal(addressNow(), `/studio/events/kanban?beo=${fresh}`, "the record's own address");
  assert.equal(byTestId("beo-record-print"), null, "no Print while the party is in its steps");
  assert.equal(textOf(byTestId("beo-steps-kicker")), "Step 1 of 4");
  assert.equal(textOf(byTestId("beo-steps-title")), "Event");
  assert.ok(byTestId("ew-child"), "the Event window's own fields");
  assert.equal((byTestId("ew-child") as HTMLInputElement).value, "ZZ TEST Mila");
  assert.equal(byTestId("beo-window-scrim"), null, "drawn as the step, not over it");
  assert.equal(textOf(byTestId("beo-steps-next")), "Next: Food & Drinks");
  assert.equal(byTestId("beo-steps-back"), null, "nothing before Event");
  assert.equal(textOf(byTestId("beo-steps-progress")), "0 of 4 parts done");
  // New Event's date is today's unless changed; the stepper and the summary read the party as made.
  const item = byTestId("beo-steps-item-event")!;
  assert.deepEqual(
    [textOf(item.querySelector(".br-steps-label")), textOf(byTestId("beo-steps-open-event")), textOf(item.querySelector(".br-steps-line"))],
    ["Event", "3 open", `${partyDayOf(sent.eventDate, false)} · 12 kids + 0 adults`],
  );
  const fact = (id: string) => [".br-steps-fact-label", ".br-steps-fact-value", ".br-steps-fact-sub"].map((sel) => textOf(byTestId(`beo-steps-fact-${id}`)!.querySelector(sel)));
  assert.deepEqual(
    ["when", "guests", "allergy"].map(fact),
    [["When", partyDayOf(sent.eventDate), "15:30 · Room not set"], ["Guests", "12 kids · 0 adults", "No package"], ["Allergy", "Not recorded", "Ask the family"]],
  );
  // The POS's own reason, said here (the steps have no Money part to point to), never ฿0.
  assert.deepEqual(fact("money"), ["Money · from the POS", "No quote from the POS", "This party has no package in the OTO App, so it cannot be settled here"]);
  assert.equal(textOf(byTestId("beo-steps-fact-money-second")!.querySelector(".br-steps-fact-value")), "No quote from the POS");
  // The board's "Deposit: none yet": each money figure says which it is.
  assert.deepEqual([...byTestId("beo-steps-fact-money")!.querySelectorAll(".br-steps-fact-label-in")].map(textOf), ["Deposit", "Still to pay"]);
});

// ─── 3. Each step saves only its part ───────────────────────────────────────

await check("3. each step saves only its part: Next with nothing typed sends nothing; the allergy typed in Food & Drinks' first part sends { version, allergies } to its route; one of its five parts per step", async () => {
  asked.length = 0;
  await press("beo-steps-next");
  await atStep("food.allergy");
  assert.equal(writes().length, 0, "Event: nothing typed, nothing sent");
  assert.equal(textOf(byTestId("beo-steps-kicker")), "Step 2 of 4 · Food & Drinks, part 1 of 5");
  assert.equal(textOf(byTestId("beo-steps-title")), "Allergy and kitchen notes");
  assert.ok(byTestId("fw-allergy"), "the allergy box");
  assert.ok(byTestId("fw-kitchen-notes"), "the kitchen notes");
  assert.equal(byTestId("fw-kids"), null, "the kids' menu is its own part");
  assert.equal(byTestId("fw-bar"), null);
  assert.equal(byTestId("fw-setup"), null);
  assert.ok(byTestId("beo-steps-sub-food.allergy"), "Food & Drinks' five parts in the stepper while it is shown");
  // Back goes back with nothing to save.
  await press("beo-steps-back");
  await atStep("event");
  assert.equal(writes().length, 0);
  await press("beo-steps-next");
  await atStep("food.allergy");
  const opened = (asked.filter((a) => a.method === "GET" && a.path === `/api/events/${fresh}/beo`).length);
  assert.ok(opened > 0, "the party was read again before the step opened");
  const versionBefore = parties.get(fresh)!.partVersions.food;
  await type("fw-allergy", "ZZ TEST one child, peanuts");
  await press("beo-steps-next");
  await atStep("food.kids");
  const sent = writes();
  assert.equal(sent.length, 1, "one Save");
  assert.equal(sent[0]!.method, "PUT");
  assert.equal(sent[0]!.path, `/api/events/${fresh}/beo/parts/food`);
  assert.deepEqual(sent[0]!.body, { version: versionBefore, allergies: "ZZ TEST one child, peanuts" }, "only the part's changed field, with the version it opened on");
  assert.equal(byTestId("fw-allergy"), null);
  assert.ok(byTestId("fw-kids") || byTestId("fw-food-off"), "the kids' set menu part");
  await waitFor("the allergy part done", () => !!byTestId("beo-steps-sub-food.allergy")?.querySelector('[aria-label="Done"]'));
  assert.match(textOf(byTestId("beo-steps-fact-allergy"))!, /ZZ TEST one child, peanuts/);
});

// ─── 4. Leaving and coming back ─────────────────────────────────────────────

await check("4. leaving half way and coming back: this device's steps first; another device comes back at the first part the server has no Save of", async () => {
  await press("beo-record-close");
  await waitFor("closed", () => !byTestId("beo-record"));
  assert.equal(addressNow(), "/studio/events/kanban");
  await mount(`/studio/events/kanban?beo=${fresh}`, [PARK], { keepDevice: true });
  await waitFor("the steps again", () => !!steps());
  await atStep("food.kids");
  // Another device: nothing kept here; the server has the Food & Drinks Save, not Event's (nothing was typed there).
  await mount(`/studio/events/kanban?beo=${fresh}`, [PARK]);
  await waitFor("the steps on another device", () => !!steps());
  await atStep("event");
  saved.get(fresh)!.add("event");
  await mount(`/studio/events/kanban?beo=${fresh}`, [PARK]);
  await waitFor("the steps, Event saved elsewhere", () => !!steps());
  await atStep("programme");
  assert.ok(byTestId("pw-rows") || byTestId("beo-window-programme-reading"), "the Programme window's own list as the step");
});

// ─── 5. Review ──────────────────────────────────────────────────────────────

await check("5. Review shows what each step holds (the record's own parts) with a Change link each; Change goes to the step and comes \"Back to Review\"", async () => {
  await waitFor("the programme list", () => !!byTestId("pw-rows"));
  asked.length = 0;
  await press("beo-steps-next");
  await atStep("notes");
  assert.equal(writes().length, 0, "the Programme: nothing changed, nothing sent");
  assert.equal(textOf(byTestId("beo-steps-kicker")), "Step 4 of 4");
  await type("nw-requests", "ZZ TEST photo with the magician");
  await press("beo-steps-next");
  await atStep("review");
  const notesSave = writes();
  assert.deepEqual(notesSave.map((a) => [a.method, a.path, Object.keys(a.body).sort()]), [["PUT", `/api/events/${fresh}/beo/parts/notes`, ["requests", "version"]]]);
  assert.equal(textOf(byTestId("beo-steps-title")), "Review");
  for (const part of ["event", "food", "programme", "notes"]) {
    assert.ok(byTestId(`beo-steps-review-${part}`), `Review shows ${part}`);
    assert.equal(textOf(byTestId(`beo-steps-change-${part}`)), "Change");
    assert.equal(byTestId(`beo-record-edit-${part}`), null, "no Edit on Review");
  }
  assert.match(textOf(byTestId("beo-steps-review-food"))!, /ZZ TEST one child, peanuts/, "the allergy the Food & Drinks step saved");
  assert.match(textOf(byTestId("beo-steps-review-notes"))!, /ZZ TEST photo with the magician/, "the request the Notes step saved");
  assert.equal(textOf(byTestId("beo-steps-next")), "Finish");
  await press("beo-steps-change-food");
  await atStep("food.allergy");
  assert.equal(textOf(byTestId("beo-steps-next")), "Back to Review");
  asked.length = 0;
  await press("beo-steps-next");
  await atStep("review");
  assert.equal(writes().length, 0, "nothing changed, nothing sent");
});

// ─── 6. Finish ──────────────────────────────────────────────────────────────

await check("6. Finish stamps the steps done (one POST) and the record opens in their place; the device forgets the steps", async () => {
  asked.length = 0;
  await press("beo-steps-next");
  await waitFor("the record", () => !!byTestId("beo-record-summary"));
  assert.equal(steps(), null, "the steps are gone");
  assert.deepEqual(writes().map((a) => [a.method, a.path, a.body]), [["POST", `/api/events/${fresh}/beo/steps/finish`, {}]]);
  assert.ok(byTestId("beo-record-print"), "the record's Print");
  assert.match(textOf(doc.querySelector(".br-toast"))!, /Finished\. The party's record is open\./);
  assert.equal(dom.window.localStorage.getItem(`beo-steps:v1:${MANAGER.id}:${fresh}`), null);
  // Opened again: the record, never the steps.
  await mount(`/studio/events/kanban?beo=${fresh}`, [PARK], { keepDevice: true });
  await waitFor("the record again", () => !!byTestId("beo-record-summary"));
  assert.equal(steps(), null);
});

// ─── 7. Who never sees the steps ────────────────────────────────────────────

await check("7. an older party and a person who does not change BEOs open the record, never the steps", async () => {
  newParty(OLDER, { title: "ZZ TEST Older party", beoStepsDoneAt: "2099-11-30T00:00:00.000Z" });
  await mount(`/studio/events/kanban?beo=${OLDER}`, [PARK]);
  await waitFor("the older party's record", () => !!byTestId("beo-record-summary"));
  assert.equal(steps(), null);
  const open = NEW_ID(90);
  newParty(open, { title: "ZZ TEST open steps" });
  await mount(`/studio/events/kanban?beo=${open}`, [PARK], { user: STAFF });
  await waitFor("the record for staff", () => !!byTestId("beo-record-summary"));
  assert.equal(steps(), null, "staff read the record");
  assert.equal(asked.some((a) => a.path === `/api/events/${open}/beo/steps`), false, "nothing of the steps asked");
});

// ─── 8. From the inbox ──────────────────────────────────────────────────────

await check("8. booked from the inbox (fill=inbox): AI Fill opens above the steps; on return, Event shows the saved values", async () => {
  newParty(BOOKED, { title: "ZZ TEST booked", childName: null, inboxConversationId: "conv-1101" });
  // This device had passed Event and Food & Drinks' first part before: the inbox still starts on Event.
  dom.window.localStorage.setItem(`beo-steps:v1:${MANAGER.id}:${BOOKED}`, JSON.stringify({ v: 1, passed: ["event", "food.allergy"], at: new Date().toISOString() }));
  await mount(`/studio/events/kanban?beo=${BOOKED}&fill=inbox`, [PARK], { keepDevice: true });
  await waitFor("AI Fill input over the steps", fillOpen);
  await waitFor("the steps waiting", () => !!byTestId("beo-steps-paused"));
  assert.equal(addressNow(), `/studio/events/kanban?beo=${BOOKED}`, "fill taken off at once");
  assert.equal(byTestId("ew-child"), null, "no step is drawn under the review");
  // The review's approval stores the chat's values (as POST …/ai-fill/approve does).
  const p = parties.get(BOOKED)!;
  p.childName = "ZZ TEST Lina";
  p.kidTurningAge = 7;
  p.allergiesNotes = "ZZ TEST sesame";
  p.partVersions = { ...p.partVersions, event: v("event"), food: v("food") };
  const approvedEvent = p.partVersions.event;
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await waitFor("the editor closed", () => !fillOpen());
  await atStep("event");
  assert.equal((byTestId("ew-child") as HTMLInputElement).value, "ZZ TEST Lina", "the step holds the chat's values");
  assert.match(textOf(byTestId("beo-steps-fact-allergy"))!, /ZZ TEST sesame/);
  // The step's Save opens on the newest version, so nothing the review stored is written over.
  asked.length = 0;
  await type("ew-booking", "ZZ TEST Family");
  await press("beo-steps-next");
  await atStep("food.allergy");
  assert.deepEqual(writes().map((a) => [a.path, a.body]), [[`/api/events/${BOOKED}/beo/parts/event`, { version: approvedEvent, event: { bookingName: "ZZ TEST Family" } }]]);
});

// ─── 9 to 11. The review of the lane (one pass) ─────────────────────────────

await check("AI Fill keeps dirty step edits until the manager chooses to save them", async () => {
  const id = NEW_ID(94);
  newParty(id, { title: "ZZ TEST pending edit" });
  await mount(`/studio/events/kanban?beo=${id}`, [PARK]);
  await atStep("event");
  await type("ew-booking", "ZZ TEST unsaved");
  const openFill = async () => {
    const trigger = byTestId("beo-record-more")!;
    await act(async () => {
      trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
      trigger.click();
    });
    await waitFor("AI Fill on More", () => !!byTestId("beo-record-more-ai-fill"));
    await press("beo-record-more-ai-fill");
  };
  asked.length = 0;
  await openFill();
  await press("beo-record-question-cancel");
  assert.equal(fillOpen(), false);
  assert.equal((byTestId("ew-booking") as HTMLInputElement).value, "ZZ TEST unsaved");
  assert.deepEqual(writes(), []);
  await openFill();
  await press("beo-record-question-save");
  await waitFor("the blank AI Fill panel", fillOpen);
  assert.deepEqual(writes().map(w => w.path), [`/api/events/${id}/beo/parts/event`]);
  assert.equal(parties.get(id)?.bookingName, "ZZ TEST unsaved");
});

await check("9. review: leaving a step through the stepper saves what it holds first, as Next does; a refusal keeps the typing and the step", async () => {
  const id = NEW_ID(91);
  newParty(id, { title: "ZZ TEST stepper" });
  await mount(`/studio/events/kanban?beo=${id}`, [PARK]);
  await waitFor("the steps", () => !!steps());
  await atStep("event");
  await press("beo-steps-next");
  await atStep("food.allergy");
  const versionBefore = parties.get(id)!.partVersions.food;
  await type("fw-allergy", "ZZ TEST sesame, from the stepper");
  asked.length = 0;
  await press("beo-steps-item-programme");
  await atStep("programme");
  assert.deepEqual(writes().map((a) => [a.method, a.path, a.body]), [["PUT", `/api/events/${id}/beo/parts/food`, { version: versionBefore, allergies: "ZZ TEST sesame, from the stepper" }]], "the step's own Save, before the step changed");
  assert.equal(parties.get(id)!.allergiesNotes, "ZZ TEST sesame, from the stepper");
  // Refused (another person changed the part meanwhile): the step and its typing stay, in the server's words.
  await waitFor("the programme list", () => !!byTestId("pw-rows"));
  await press("beo-steps-next");
  await atStep("notes");
  await type("nw-requests", "ZZ TEST refused request");
  const realFetch = g.fetch;
  g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
    if (url.pathname === `/api/events/${id}/beo/parts/notes`) {
      asked.push({ method: init?.method ?? "GET", path: url.pathname, body: JSON.parse(String(init?.body)) });
      return json({ error: "Changed by ZZ TEST Host A at 15:40", code: "BEO_PART_CHANGED", part: "notes" }, 409);
    }
    return realFetch(input, init);
  };
  try {
    asked.length = 0;
    await press("beo-steps-item-event");
    await waitFor("the refusal", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "refused");
    assert.equal(stepNow(), "notes", "the step stays");
    assert.equal((byTestId("nw-requests") as HTMLTextAreaElement).value, "ZZ TEST refused request", "the typing stays");
    assert.deepEqual(writes().map((a) => a.path), [`/api/events/${id}/beo/parts/notes`]);
  } finally {
    g.fetch = realFetch;
  }
});

await check("10. review: a reload comes back at the step whose typing this device kept (it offers it back), never past it to Review", async () => {
  const id = NEW_ID(92);
  newParty(id, { title: "ZZ TEST kept typing" });
  await mount(`/studio/events/kanban?beo=${id}`, [PARK]);
  const passed = ["event", "food.allergy", "food.kids", "food.adults", "food.barcake", "food.setup", "programme", "notes"];
  dom.window.localStorage.setItem(`beo-steps:v1:${MANAGER.id}:${id}`, JSON.stringify({ v: 1, passed, at: new Date().toISOString() }));
  await mount(`/studio/events/kanban?beo=${id}`, [PARK], { keepDevice: true });
  await waitFor("the steps", () => !!steps());
  await atStep("review");
  await press("beo-steps-change-notes");
  await atStep("notes");
  await type("nw-requests", "ZZ TEST typed, then the page reloaded");
  asked.length = 0;
  // The page reloads before Back to Review: nothing was saved, the device kept the typing.
  await mount(`/studio/events/kanban?beo=${id}`, [PARK], { keepDevice: true });
  await waitFor("the steps", () => !!steps());
  await atStep("notes");
  await waitFor("the offer", () => !!byTestId("beo-window-restore"));
  await press("beo-window-restore-yes");
  assert.equal((byTestId("nw-requests") as HTMLTextAreaElement).value, "ZZ TEST typed, then the page reloaded");
  await press("beo-steps-next");
  await atStep("review");
  assert.deepEqual(writes().map((a) => [a.path, a.body.requests]), [[`/api/events/${id}/beo/parts/notes`, "ZZ TEST typed, then the page reloaded"]]);
});

await check("11. review: New Event with no park chosen (all parks) asks the start with no preset guests where a park opens the record; with none, as before", async () => {
  await mount("/studio/events/kanban", [], { activePark: "__ALL_BRANCHES__" });
  await openNewEvent();
  assert.equal(byTestId("input-new-event-start"), null, "no park opens the record: no start box");
  assert.equal((byTestId("input-num-children") as HTMLInputElement).value, "10");
  await mount("/studio/events/kanban", [PARK], { activePark: "__ALL_BRANCHES__" });
  await openNewEvent();
  const start = byTestId("input-new-event-start") as HTMLInputElement;
  assert.ok(start, "the start is asked");
  assert.equal(start.value, "");
  assert.equal((byTestId("input-num-children") as HTMLInputElement).value, "", "no preset 10 children");
  assert.equal((byTestId("input-num-adults") as HTMLInputElement).value, "", "no preset 5 adults");
  await type("input-event-title", "ZZ TEST all parks");
  asked.length = 0;
  await press("button-submit-event");
  assert.equal(textOf(byTestId("text-new-event-start-needed")), PARTY_NEEDS_START_TIME);
  assert.equal(writes().length, 0, "nothing sent without a start");
  await type("input-new-event-start", "16:00");
  await press("button-submit-event");
  await waitFor("the event made", () => asked.some((a) => a.method === "POST" && a.path === "/api/admin/events"));
  const sent = asked.find((a) => a.method === "POST" && a.path === "/api/admin/events")!.body;
  assert.deepEqual([sent.startTime, sent.numChildren ?? null, sent.numAdults ?? null], ["16:00", null, null]);
  await waitFor("the steps", () => !!steps());
  await atStep("event");
});

await act(async () => { root?.unmount(); });
console.log(`beo-steps-ui.check: ${checks} checks passed`);
process.exit(checks === 12 ? 0 : 1);
