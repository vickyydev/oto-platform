// seed: none — every HTTP reply is local synthetic data (ZZ TEST branches). Not
// a Playwright file: it renders the real Branches page
// (client/src/pages/branches-page.tsx) under jsdom with the app's real query
// client, dialogs and tooltips, once for a manager and once for an
// administrator.
//
// SCRUM-1133 — a manager's Branches page has its check-in tools again, for the
// branches the server lists to them (their assigned branches):
//
//   1. A manager sees each branch's Kiosk URL with its copy button, and the
//      Check-in Tools: the guest check-in QR (its link to copy and its picture
//      to download) and Staff Kiosk Setup (its code, countdown and link).
//   2. A manager is not shown what the server keeps for administrators: Add
//      Branch, a branch's logo, edit and delete, and registering a time clock
//      tablet ("Set up time clock", whose POST /api/kiosk-devices the server
//      refuses a manager). The Created and Actions columns go with them.
//   3. The only requests a manager's page makes are the ones the server lets a
//      manager through to: the branch list, the QR and the kiosk set-up code.
//   4. A manager with no branch, or whose list fails, is told so and offered
//      nothing to add.
//   5. An administrator's page is unchanged: every column and control.
//   6. The page decides by the roles the server's requireAdmin admits: an
//      advisor with the manager role gets the manager's view, an operator
//      administrator the administrator's.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/branches-page-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";

const app = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/branches", pretendToBeVisual: true });
const g = globalThis as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- jsdom's globals are put on Node's by name
const win = dom.window as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- as above
// Toast and query retention timers run normally; disposed at the end.
const testTimers = new Set<ReturnType<typeof setTimeout>>();
const nativeSetTimeout = globalThis.setTimeout;
g.setTimeout = (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
  const timer = nativeSetTimeout(() => { testTimers.delete(timer); callback(...args); }, delay);
  testTimers.add(timer);
  return timer;
};
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history"]) {
  try { g[key] = win[key]; } catch { /* Node exposes a read-only navigator. */ }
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
// The copy buttons write to the clipboard; whichever navigator the page reads gets the same one.
let clipboard: string[] = [];
const clipboardStub = { writeText: async (text: string) => { clipboard.push(text); } };
for (const nav of new Set([win.navigator, g.navigator])) Object.defineProperty(nav, "clipboard", { value: clipboardStub, configurable: true });
// The QR picture's Download is a link click; jsdom has no navigation.
const downloads: string[] = [];
win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { downloads.push(this.download); };
const doc = dom.window.document;

// The real modules, compiled in memory with only Vite's build-time env defined.
const built = buildSync({
  absWorkingDir: app, bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
  tsconfig: app + "tests/tsconfig.jsx.json", define: { "import.meta.env": "{}" }, logLevel: "silent",
  stdin: { resolveDir: app, loader: "tsx", contents: `
    export * as React from 'react'; export { act } from 'react';
    export { createRoot } from 'react-dom/client';
    export { QueryClientProvider } from '@tanstack/react-query';
    export { queryClient } from './client/src/lib/queryClient';
    export { AuthContext } from './client/src/hooks/use-auth';
    export { TooltipProvider } from './client/src/components/ui/tooltip';
    export { default as BranchesPage } from './client/src/pages/branches-page';
  ` },
});
const require = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(app + "tests/branches-page-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- Node's Module internals are untyped
compiled.filename = app + "tests/branches-page-ui.native.cjs";
compiled.paths = require.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, TooltipProvider, BranchesPage } = compiled.exports;

const X = "11111111-1111-4111-8111-111111111111";
const Y = "22222222-2222-4222-8222-222222222222";
/** The fields GET /api/branches answers a manager (routes.ts, the manager's projection). */
const managerBranch = (id: string, name: string) => ({
  id, name, address: `${name} road`, logoUrl: null, calendarColor: null, timezone: "Asia/Bangkok", archived: false, coreBranchId: null,
});
/** An administrator's whole row. */
const adminBranch = (id: string, name: string) => ({
  ...managerBranch(id, name), slug: name.toLowerCase().replace(/\s+/g, "-"), createdAt: "2026-11-01T03:00:00.000Z",
  tenantId: "33333333-3333-4333-8333-333333333333", googleDriveFolder: null,
});

let branchList: { status: number; body: unknown } = { status: 200, body: [] };
let requests: string[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "LOCAL_HTTP_ONLY");
  const method = init?.method ?? "GET";
  requests.push(`${method} ${url.pathname}`);
  if (method === "GET" && url.pathname === "/api/branches") return json(branchList.body, branchList.status);
  const qr = /^\/api\/admin\/branches\/([^/]+)\/qr$/.exec(url.pathname);
  if (method === "GET" && qr) {
    return json({ qrDataUrl: "data:image/png;base64,WlpURVNU", formUrl: `http://localhost/checkin/${qr[1]}/zz-test-token` });
  }
  const code = /^\/api\/branches\/([^/]+)\/kiosk-code$/.exec(url.pathname);
  if (method === "POST" && code) {
    return json({
      code: "ZZTESTCODE", expiresAt: new Date(Date.now() + 120_000).toISOString(), expirySeconds: 120,
      setupUrl: "http://localhost/kiosk/reception?code=ZZTESTCODE", qrDataUrl: "data:image/png;base64,WlpURVNU",
    });
  }
  throw new Error(`UNKNOWN_LOCAL_HTTP ${method} ${url.pathname}`);
};

const settle = async (rounds = 5) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((yes) => setTimeout(yes, 8)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const required = (id: string) => { const found = byTestId(id); assert.ok(found, `missing ${id}`); return found!; };
const button = (label: string) => {
  const found = [...doc.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
  assert.ok(found, `no button ${label}`);
  return found as HTMLButtonElement;
};
const hasButton = (label: string) => [...doc.querySelectorAll("button")].some((b) => b.textContent?.trim() === label);
const headers = () => [...doc.querySelectorAll("th")].map((th) => th.textContent?.trim());
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await settle(); };
const text = () => doc.body.textContent ?? "";

let root: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- React's root, from the compiled module
let host: HTMLDivElement | null = null;
/** "advisor manager": an advisor whose access policy resolves to the manager role (shared/manager-hr-access.ts). */
type Role = "manager" | "admin" | "operator_admin" | "advisor manager";
async function mount(role: Role, list: { status: number; body: unknown }) {
  branchList = list;
  requests = [];
  clipboard = [];
  downloads.length = 0;
  queryClient.clear();
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  const user = { id: "44444444-4444-4444-8444-444444444444", hasAllBranchesAccess: false, allowedBranchIds: [X], branchAccess: [],
    ...(role === "advisor manager" ? { role: "manager", advisorAccount: true } : { role }) };
  const auth = { user, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
  await act(async () => root.render(
    React.createElement(QueryClientProvider, { client: queryClient },
      React.createElement(AuthContext.Provider, { value: auth },
        React.createElement(TooltipProvider, null, React.createElement(BranchesPage)))),
  ));
  await settle();
}
async function unmount() {
  if (root) await act(async () => root.unmount());
  root = null;
  host?.remove();
  host = null;
  doc.body.innerHTML = "";
  queryClient.clear();
  await settle(1);
}

/** The administrator's controls, none of which a manager may use (requireAdmin on the server). */
const adminOnly = (id: string) => [`button-logo-branch-${id}`, `button-edit-branch-${id}`, `button-delete-branch-${id}`];

const cases: Array<[string, Role, { status: number; body: unknown }, () => Promise<void>]> = [
  ["a manager sees each assigned branch with its Kiosk URL and Check-in Tools, and no administrator's control", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      assert.ok(required(`row-branch-${X}`).textContent!.includes("ZZ TEST Park X"));
      assert.ok(required(`row-branch-${X}`).textContent!.includes("ZZ TEST Park X road"));
      assert.deepEqual(headers(), ["Logo", "Name", "Address", "Kiosk URL", "Check-in Tools"]);
      for (const id of [`button-copy-kiosk-${X}`, `button-qr-${X}`, `button-reception-kiosk-${X}`]) required(id);
      for (const id of ["button-add-branch", ...adminOnly(X)]) assert.equal(byTestId(id), null, id);
      assert.equal(hasButton("Set up time clock"), false);
      assert.equal(hasButton("Add Your First Branch"), false);
    }],
  ["a manager copies the branch's kiosk URL", "manager", { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
    await click(required(`button-copy-kiosk-${X}`));
    assert.deepEqual(clipboard, [`http://localhost/kiosk/${X}`]);
    assert.ok(required(`button-copy-kiosk-${X}`).textContent!.includes("Copied!"));
  }],
  ["a manager opens the guest check-in QR: its picture, Download and the link to copy", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      await click(required(`button-qr-${X}`));
      assert.ok(text().includes("ZZ TEST Park X Check-in QR"));
      assert.equal(required("img-qr-code").getAttribute("src"), "data:image/png;base64,WlpURVNU");
      await click(required("button-copy-checkin-url"));
      assert.deepEqual(clipboard, [`http://localhost/checkin/${X}/zz-test-token`]);
      await click(required("button-download-qr"));
      assert.deepEqual(downloads, [`checkin-qr-${X}.png`]);
    }],
  ["a manager makes a Staff Kiosk Setup code: the code's QR, its countdown and its link to copy", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      await click(required(`button-reception-kiosk-${X}`));
      assert.ok(text().includes("Reception Kiosk Setup"));
      assert.ok(text().includes("ZZ TEST Park X - Set up a new reception device"));
      required("img-kiosk-qr-code");
      assert.match(text(), /Scan this QR code on the reception device within:\s*[12]:\d\d/);
      await click(required("button-copy-kiosk-setup-url"));
      assert.deepEqual(clipboard, ["http://localhost/kiosk/reception?code=ZZTESTCODE"]);
    }],
  ["the only requests a manager's page makes are the branch list, the QR and the set-up code", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      await click(required(`button-copy-kiosk-${X}`));
      await click(required(`button-qr-${X}`));
      await click(required(`button-reception-kiosk-${X}`));
      assert.deepEqual([...new Set(requests)], ["GET /api/branches", `GET /api/admin/branches/${X}/qr`, `POST /api/branches/${X}/kiosk-code`]);
    }],
  ["a manager with no branch is told so and offered nothing to add", "manager", { status: 200, body: [] }, async () => {
    assert.ok(text().includes("No assigned branches."));
    assert.equal(hasButton("Add Your First Branch"), false);
    assert.equal(byTestId("button-add-branch"), null);
  }],
  ["a manager whose list fails is told so, with nothing to add", "manager", { status: 500, body: { message: "ZZ TEST down" } }, async () => {
    assert.equal(doc.querySelector('[role="alert"]')?.textContent, "Could not load branches.");
    assert.equal(hasButton("Add Your First Branch"), false);
    assert.equal(byTestId("button-add-branch"), null);
  }],
  ["an administrator's page is unchanged: every column, Add Branch, logo, edit, delete and the time clock", "admin",
    { status: 200, body: [adminBranch(X, "ZZ TEST Park X"), adminBranch(Y, "ZZ TEST Park Y")] }, async () => {
      assert.deepEqual(headers(), ["Logo", "Name", "Address", "Kiosk URL", "Check-in Tools", "Created", "Actions"]);
      required("button-add-branch");
      for (const id of [X, Y]) {
        for (const testId of [`button-copy-kiosk-${id}`, `button-qr-${id}`, `button-reception-kiosk-${id}`, ...adminOnly(id)]) required(testId);
      }
      assert.equal([...doc.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Set up time clock").length, 2);
      assert.ok(required(`row-branch-${X}`).textContent!.includes("01-11-2026"));
      assert.ok(text().includes("2 branches configured"));
      await click(required(`button-edit-branch-${X}`));
      assert.ok(text().includes("Edit Branch"));
      button("Update Branch");
    }],
  ["an administrator with no branch is offered Add Your First Branch, as before", "admin", { status: 200, body: [] }, async () => {
    button("Add Your First Branch");
    required("button-add-branch");
  }],
  // The server's requireAdmin admits global_admin, operator_admin and admin. An
  // advisor whose access resolves to the manager role opens Branches too (the
  // route admits the manager role) and is outside the manager fence, so the
  // page decides by role: the check-in tools, none of the administrator's controls.
  ["an advisor with the manager role has the check-in tools and none of the administrator's controls", "advisor manager",
    { status: 200, body: [adminBranch(X, "ZZ TEST Park X")] }, async () => {
      assert.deepEqual(headers(), ["Logo", "Name", "Address", "Kiosk URL", "Check-in Tools"]);
      for (const id of [`button-copy-kiosk-${X}`, `button-qr-${X}`, `button-reception-kiosk-${X}`]) required(id);
      for (const id of ["button-add-branch", ...adminOnly(X)]) assert.equal(byTestId(id), null, id);
      assert.equal(hasButton("Set up time clock"), false);
    }],
  ["an advisor with the manager role and no branch is offered nothing to add", "advisor manager", { status: 200, body: [] }, async () => {
    assert.ok(text().includes("No assigned branches."));
    assert.equal(hasButton("Add Your First Branch"), false);
    assert.equal(byTestId("button-add-branch"), null);
  }],
  ["an operator administrator keeps every control (requireAdmin admits the role)", "operator_admin",
    { status: 200, body: [adminBranch(X, "ZZ TEST Park X")] }, async () => {
      assert.deepEqual(headers(), ["Logo", "Name", "Address", "Kiosk URL", "Check-in Tools", "Created", "Actions"]);
      for (const id of ["button-add-branch", `button-copy-kiosk-${X}`, `button-qr-${X}`, `button-reception-kiosk-${X}`, ...adminOnly(X)]) required(id);
      button("Set up time clock");
    }],
];

let passed = 0;
for (const [name, role, list, run] of cases) {
  try {
    await mount(role, list);
    await run();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`  FAILED  ${name}\n`, error);
  } finally {
    await unmount();
  }
}
for (const timer of testTimers) clearTimeout(timer);
console.log(`branches-page-ui.check: ${passed} of ${cases.length} checks passed`);
if (passed !== cases.length) process.exitCode = 1;
