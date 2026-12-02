// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO's real side-sheet editor
// and its "Other timed steps" control under jsdom with React and react-query as
// the app builds them.
//
// SCRUM-1092 — today's editor stops making duplicate timeline rows (the stopgap
// before the Programme list of the BEO redesign replaces this control):
//
//   1. Enter on a new step stores it once and shows it once: the row just
//      saved leaves the screen's own list even though the same key press adds
//      the next empty row, so no unsaved copy of it is left beside the stored
//      row (beo-timeline-editor.tsx, the add and the save of a new row);
//   2. a change to that step afterwards changes the stored row: one row, no
//      second POST;
//   3. the blur that can follow Enter as the box closes stores nothing more;
//   4. SCRUM-1099 (BEO redesign story G, D22): Load into Editor posts no typed
//      step at all any more, and writes nothing itself: the read's own
//      moments, put in their place on the server (`placed`), wait for the
//      form's Save, which writes them through the programme's one Save as
//      activities with ids minted on the device, words only on a moment that
//      has none;
//   5. Load into Editor a second time with the same answer, then Save, sends
//      nothing the plan holds;
//   6. a double press on Load into Editor, then Save, stores each new activity once.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-timeline-stopgap-ui.check.ts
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

// The two components, compiled as Vite builds them, with the react-query and auth they run on.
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
      export { BeoTimelineEditor } from './client/src/components/beo/beo-timeline-editor';
      export { BeoEventEditor } from './client/src/components/beo/beo-event-editor';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-timeline-stopgap-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-timeline-stopgap-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0].text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoTimelineEditor, BeoEventEditor } = compiled.exports;

// ─── The server, as the editor sees it: the stored rows of each party ────────

type Row = { id: string; eventId: string; label: string; offsetFromStartMinutes: number; assignedToType: string; isSystemGenerated: boolean; sortOrder: number; isCompleted: boolean };
type Asked = { method: string; path: string; body: Record<string, unknown> };
const asked: Asked[] = [];
const rows = new Map<string, Row[]>();
let made = 0;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const E_ENTER = "11111111-1111-4111-8111-000000001092";
const E_BLUR = "22222222-2222-4222-8222-000000001092";
const E_LOAD = "33333333-3333-4333-8333-000000001092";
const PARK = "44444444-4444-4444-8444-000000001092";
const row = (eventId: string, label: string, offsetFromStartMinutes: number, isSystemGenerated = false): Row => ({
  id: `row-${++made}`, eventId, label, offsetFromStartMinutes, assignedToType: "PARTY_HOST", isSystemGenerated, sortOrder: made, isCompleted: false,
});
rows.set(E_ENTER, []);
rows.set(E_BLUR, []);
// The party Load into Editor fills already holds the BEO's own arrival step and one typed step.
rows.set(E_LOAD, [row(E_LOAD, "Guests arrive", 0, true), row(E_LOAD, "ZZ TEST Treasure hunt", 30)]);

const beo = {
  id: E_LOAD, title: "ZZ TEST Mila turns 6", eventDate: "2099-12-05", startTime: "14:00", endTime: "17:00", numChildren: 10, numAdults: 4,
  childName: "", bookingName: "", activities: "", decoration: "", specialRequests: "", locationText: "", kidTurningAge: 6,
  branchId: PARK, eventType: "birthday", inboxConversationId: null,
  kitchenPlan: null, setupPlan: null, barPlan: null, partyDetails: null, partyHost: null, timeline: [], beoTasks: [],
};
/**
 * The free-text fill's answer (a park with no catalogue: the preview of before, then Load into Editor),
 * with its steps put in their place as the server answers them (SCRUM-1099, `placed`).
 */
type Placed = { times: Record<string, string>; shows: unknown[]; activities: Array<{ name: string; time: string }>; stepWords: Array<{ key: string; words: string }> };
let answer: { summary: string; timeline: Array<{ time: string; label: string }>; placed?: Placed } = { summary: "ZZ 1092", timeline: [] };
/** SCRUM-1099: the programme of the party Load into Editor fills, as `GET …/beo/programme` answers it. */
const programme: { version: number; acts: Array<{ id: string; name: string; time: string }>; words: Record<string, string> } = { version: 1, acts: [], words: {} };
const programmeRead = () => ({
  version: `v${programme.version}`,
  partVersions: {},
  programme: {
    rows: [
      { origin: "beo", key: "guests_arrive", keys: ["guests_arrive"], members: [{ key: "guests_arrive", label: "Guests arrive", words: programme.words.guests_arrive ?? null }] },
      ...programme.acts.map((a) => ({ origin: "activity", key: `entertainment::${a.id}`, keys: [`entertainment::${a.id}`], activity: { id: a.id, name: a.name, time: a.time } })),
    ],
    hidden: [],
    untimed: [],
  },
});

g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the editor asks only its own server");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  asked.push({ method, path: url.pathname, body });
  const list = /^\/api\/events\/([^/]+)\/beo\/timeline$/.exec(url.pathname);
  if (list && method === "GET") return json(rows.get(list[1]!) ?? []);
  if (list && method === "POST") {
    const stored = { ...row(list[1]!, String(body.label ?? ""), Number(body.offsetFromStartMinutes)), sortOrder: Number(body.sortOrder ?? 0) };
    rows.get(list[1]!)!.push(stored);
    return json(stored, 201);
  }
  const one = /^\/api\/events\/([^/]+)\/beo\/timeline\/([^/]+)$/.exec(url.pathname);
  if (one && method === "PATCH") {
    const stored = rows.get(one[1]!)!.find((r) => r.id === one[2]);
    assert.ok(stored, `PATCH names a stored row: ${one[2]}`);
    Object.assign(stored, body);
    return json(stored);
  }
  if (/\/beo\/timeline\/built$/.test(url.pathname)) return json({ steps: [], untimed: [] });
  if (url.pathname === `/api/events/${E_LOAD}/beo/programme` && method === "GET") return json(programmeRead());
  if (url.pathname === `/api/events/${E_LOAD}/beo/programme` && method === "PUT") {
    assert.equal(body.version, `v${programme.version}`, "the Save names the version it read");
    for (const a of (body.activities ?? []) as Array<{ id: string; name: string; time: string }>) {
      if (!programme.acts.some((held) => held.id === a.id)) programme.acts.push({ id: a.id, name: a.name, time: a.time });
    }
    for (const w of (body.words ?? []) as Array<{ key: string; words: string }>) programme.words[w.key] = w.words;
    programme.version += 1;
    return json({ part: "programme", version: `v${programme.version}`, changed: ["activities"] });
  }
  if (url.pathname === `/api/events/${E_LOAD}/beo` && method === "GET") return json({ ...beo, timeline: rows.get(E_LOAD) });
  if (url.pathname === "/api/ai/parse-beo" && method === "POST") return json(answer);
  if (/\/beo\/till-billing$/.test(url.pathname)) return json({ status: "not_reachable", message: "The till did not answer." });
  if (url.pathname === "/api/user") return json(USER);
  if (/\/beo\/billing$/.test(url.pathname)) return json(null);
  if (/package-snapshot$/.test(url.pathname)) return json(null);
  if (/\/api\/beo\/set-menu-selections\//.test(url.pathname)) return json(null, 404);
  return json([]);
};
const USER = { id: "55555555-5555-4555-8555-000000001092", role: "manager", fullName: "ZZ TEST manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [] };
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 6) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const required = (id: string) => { const el = byTestId(id); assert.ok(el, `the screen shows ${id}`); return el; };
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await settle(); };
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const enter = () => new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
/** The words each row of "Other timed steps" shows, in screen order (an empty new row shows its placeholder). */
const labels = () => [...doc.querySelectorAll('[data-testid^="input-timeline-label-"]')].map((el) => el.textContent?.trim() ?? "");
/** The row of "Other timed steps" showing these words (the last one, if more than one shows them). */
const rowShowing = (words: string) => {
  const all = [...doc.querySelectorAll('[data-testid^="input-timeline-label-"]')].filter((el) => el.textContent?.trim() === words) as HTMLElement[];
  assert.ok(all.length > 0, `a row shows "${words}": ${JSON.stringify(labels())}`);
  return all[all.length - 1]!;
};
/** Opens a row's words for typing (EditableText: a click opens the input under the same test id). */
const openWords = async (el: HTMLElement) => {
  const id = el.getAttribute("data-testid")!;
  await click(el);
  const input = required(id) as HTMLInputElement;
  assert.equal(input.tagName, "INPUT", `${id} opens for typing`);
  return input;
};
const posts = (eventId: string) => asked.filter((a) => a.method === "POST" && a.path === `/api/events/${eventId}/beo/timeline`);
const patches = (eventId: string) => asked.filter((a) => a.method === "PATCH" && a.path.startsWith(`/api/events/${eventId}/beo/timeline/`));

const host = doc.createElement("div");
doc.body.appendChild(host);
const root = createRoot(host);
const mount = async (element: unknown) => {
  queryClient.clear();
  await act(async () => {
    root.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth }, element)),
    );
  });
  await settle(12);
};

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── 0.1: the "Add Step" row of today's editor ───────────────────────────────

await check("Enter on a new step stores it once and shows it once, beside the next empty row", async () => {
  await mount(React.createElement(BeoTimelineEditor, { key: E_ENTER, eventId: E_ENTER, startTime: "14:00" }));
  asked.length = 0;
  await click(required("button-add-first-timeline-item"));
  const input = await openWords(required("input-timeline-label-0"));
  await setValue(input, "ZZ TEST Pinata");
  await act(async () => { input.dispatchEvent(enter()); });
  await settle(10);
  assert.equal(posts(E_ENTER).length, 1, "one POST");
  assert.deepEqual(rows.get(E_ENTER)!.map((r) => r.label), ["ZZ TEST Pinata"], "one stored row");
  assert.equal(labels().filter((l) => l === "ZZ TEST Pinata").length, 1, `the step shows once: ${JSON.stringify(labels())}`);
  assert.deepEqual(labels(), ["ZZ TEST Pinata", "What happens at this time..."], "the stored step and the next empty row");
});

await check("a change to that step afterwards changes the stored row: still one row, no second POST", async () => {
  asked.length = 0;
  const input = await openWords(rowShowing("ZZ TEST Pinata"));
  await setValue(input, "ZZ TEST Pinata and games");
  await act(async () => { input.dispatchEvent(enter()); });
  await settle(10);
  assert.equal(posts(E_ENTER).length, 0, "no second row posted");
  const stored = rows.get(E_ENTER)!;
  assert.deepEqual(stored.map((r) => r.label), ["ZZ TEST Pinata and games"], "the one stored row has the new words");
  assert.deepEqual(patches(E_ENTER).map((a) => [a.path, a.body.label]), [[`/api/events/${E_ENTER}/beo/timeline/${stored[0]!.id}`, "ZZ TEST Pinata and games"]]);
  assert.equal(labels().filter((l) => l.startsWith("ZZ TEST Pinata")).length, 1, `one row on screen: ${JSON.stringify(labels())}`);
});

await check("the blur that can follow Enter as the box closes stores nothing more", async () => {
  await mount(React.createElement(BeoTimelineEditor, { key: E_BLUR, eventId: E_BLUR, startTime: "14:00" }));
  asked.length = 0;
  await click(required("button-add-first-timeline-item"));
  const input = await openWords(required("input-timeline-label-0"));
  await setValue(input, "ZZ TEST Bubbles");
  // Enter, and the box's blur in the same moment, before the screen is drawn again.
  await act(async () => {
    input.dispatchEvent(enter());
    input.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true }));
  });
  await settle(10);
  assert.equal(posts(E_BLUR).length, 1, "one POST");
  assert.deepEqual(rows.get(E_BLUR)!.map((r) => r.label), ["ZZ TEST Bubbles"], "one stored row");
  assert.equal(labels().filter((l) => l === "ZZ TEST Bubbles").length, 1, `the step shows once: ${JSON.stringify(labels())}`);
});

// ─── 0.2: Load into Editor ───────────────────────────────────────────────────

const loadIntoEditor = async (message: string, presses = 1) => {
  await click(required("button-ai-fill-beo"));
  await setValue(required("textarea-ai-fill-beo") as HTMLTextAreaElement, message);
  await settle();
  await click(required("button-ai-parse-beo"));
  await settle(8);
  const confirm = required("button-ai-fill-confirm");
  await act(async () => { for (let i = 0; i < presses; i += 1) confirm.click(); });
  await settle(12);
  assert.equal(byTestId("button-ai-fill-confirm"), null, "Load into Editor closed the dialog");
};
const saves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${E_LOAD}/beo/programme`);
const beoSaves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${E_LOAD}/beo`);
/** The side sheet's own Save: the BEO first, then the programme Load into Editor held for it. */
const saveBeo = async () => {
  await click(required("button-save-beo"));
  await settle(12);
};

await check("Load into Editor posts no typed step: the read's own moments go to the programme's one Save", async () => {
  await mount(React.createElement(BeoEventEditor, { key: E_LOAD, eventId: E_LOAD, onClose: () => undefined }));
  answer = {
    summary: "ZZ 1092",
    timeline: [
      { time: "14:00", label: "Guests arrive, photos at the photo zone" },
      { time: "15:00", label: "ZZ TEST Games" },
      { time: "16:00", label: "ZZ TEST Cake" },
    ],
    // As the server places them (`placedFromFill`): the start's words on Guests arrive, the rest activities.
    placed: {
      times: {},
      shows: [],
      activities: [{ name: "ZZ TEST Games", time: "15:00" }, { name: "ZZ TEST Cake", time: "16:00" }],
      stepWords: [{ key: "guests_arrive", words: "photos at the photo zone" }],
    },
  };
  asked.length = 0;
  await loadIntoEditor("ZZ TEST Mila turns 6: games at 15:00, cake at 16:00. NO-CATALOGUE");
  assert.deepEqual(posts(E_LOAD), [], "no typed step posted");
  // SCRUM-1099 review: nothing is written before the person saves (the plan retires Load into Editor's
  // direct posting); the read's programme waits for the form's Save, as every other field does.
  assert.equal(saves().length, 0, "nothing written by Load into Editor itself");
  assert.equal(programme.acts.length, 0, "the programme as it was until Save");
  await saveBeo();
  assert.equal(beoSaves().length, 1, "the form's Save");
  assert.equal(saves().length, 1, "one Save of the Programme, with the form's");
  const sent = saves()[0]!.body as { activities: Array<{ id: string; name: string; time: string; keepAsActivity: boolean }>; words: unknown };
  assert.deepEqual(sent.activities.map((a) => [a.time, a.name, a.keepAsActivity]), [["15:00", "ZZ TEST Games", true], ["16:00", "ZZ TEST Cake", true]]);
  assert.ok(sent.activities.every((a) => typeof a.id === "string" && a.id.length > 8), "each with an id minted on the device");
  assert.deepEqual(sent.words, [{ key: "guests_arrive", words: "photos at the photo zone" }], "words on a moment with none");
  assert.deepEqual(rows.get(E_LOAD)!.map((r) => r.label), ["Guests arrive", "ZZ TEST Treasure hunt"], "the stored rows as they were");
});

await check("Load into Editor a second time with the same answer sends nothing the plan holds", async () => {
  asked.length = 0;
  await loadIntoEditor("ZZ TEST Mila turns 6: games at 15:00, cake at 16:00. NO-CATALOGUE");
  await saveBeo();
  assert.equal(saves().length, 0, "nothing new: no Save");
  assert.deepEqual(posts(E_LOAD), []);
  assert.equal(programme.acts.length, 2, "the activities as they were");
});

await check("a double press on Load into Editor stores each new activity once", async () => {
  answer = {
    ...answer,
    timeline: [...answer.timeline, { time: "17:00", label: "ZZ TEST Goodbye song" }],
    placed: { ...answer.placed!, activities: [...answer.placed!.activities, { name: "ZZ TEST Goodbye song", time: "17:00" }] },
  };
  asked.length = 0;
  await loadIntoEditor("ZZ TEST Mila turns 6: and a goodbye song at 17:00. NO-CATALOGUE", 2);
  assert.equal(saves().length, 0, "nothing before Save");
  await saveBeo();
  assert.equal(saves().length, 1, "one Save");
  assert.deepEqual(programme.acts.map((a) => a.name), ["ZZ TEST Games", "ZZ TEST Cake", "ZZ TEST Goodbye song"], "the one new activity, once");
  assert.deepEqual(posts(E_LOAD), []);
});

await act(async () => { root.unmount(); });
console.log(`beo-timeline-stopgap-ui.check: ${checks} checks passed`);
process.exit(checks === 6 ? 0 : 1);
