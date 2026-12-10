// seed: none — every HTTP reply is local synthetic data (ZZ TEST branches). Not
// a Playwright file: it renders the real Branches page
// (client/src/pages/branches-page.tsx) under jsdom with the app's real query
// client, dialogs and tooltips, once for a manager and once for an
// administrator.
//
// SCRUM-1133 — a manager's Branches page is the administrator's page, for the
// branches the server lists to them (their assigned branches):
//
//   1. A manager sees every column and control: Add Branch, each branch's
//      Kiosk URL with its copy button and "Set up time clock", the Check-in
//      Tools (the guest check-in QR and Staff Kiosk Setup), Created, and the
//      logo, edit and delete actions.
//   2. Each control does what it does for an administrator: the kiosk link,
//      the QR (its link to copy and its picture to download), the set-up code
//      (its code, countdown and link), edit, logo upload and removal, Add
//      Branch and registering a time clock tablet, each with the request the
//      server now admits for a manager's assigned branch.
//   3. Delete asks the server, which keeps it for the settings.delete_data
//      right: refused, the branch stays on the page.
//   4. A manager with no branch is offered Add Your First Branch; one whose
//      list fails is told so.
//   5. An administrator's page is unchanged: every column and control.
//   6. An advisor with the manager role and an operator administrator have the
//      whole page too.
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
// "Set up time clock" keeps the tablet's secret in the browser's storage.
g.localStorage = win.localStorage;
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
/** The fields GET /api/branches answers a manager (routes.ts, managerBranch in server/lib/managerHrAccess.ts). */
const managerBranch = (id: string, name: string) => ({
  id, name, address: `${name} road`, logoUrl: null, calendarColor: null, timezone: "Asia/Bangkok", archived: false, coreBranchId: null,
  createdAt: "2026-11-01T03:00:00.000Z", googleDriveFolder: "zz-test-folder", googleDriveFolderName: "ZZ TEST folder",
});
/** An administrator's whole row. */
const adminBranch = (id: string, name: string) => ({
  ...managerBranch(id, name), slug: name.toLowerCase().replace(/\s+/g, "-"),
  tenantId: "33333333-3333-4333-8333-333333333333", googleDriveFolder: null,
});

/** What the server keeps for the settings.delete_data right (requireAction in server/auth-middleware.ts). */
const DELETE_RIGHT = { error: "Insufficient permissions", message: "This needs the settings.delete_data right", required: "settings.delete_data" };

let branchList: { status: number; body: unknown } = { status: 200, body: [] };
let requests: string[] = [];
/** The JSON bodies sent, by "METHOD path"; a logo upload records its file's name. */
let sent: Record<string, unknown> = {};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "LOCAL_HTTP_ONLY");
  const method = init?.method ?? "GET";
  const key = `${method} ${url.pathname}`;
  requests.push(key);
  if (init?.body instanceof FormData) sent[key] = (init.body.get("logo") as File | null)?.name;
  else if (typeof init?.body === "string") sent[key] = JSON.parse(init.body);
  if (method === "GET" && url.pathname === "/api/branches") return json(branchList.body, branchList.status);
  const branch = /^\/api\/branches\/([^/]+)$/.exec(url.pathname);
  if (method === "PATCH" && branch) return json({ ...managerBranch(branch[1]!, "ZZ TEST Park X"), ...(sent[key] as object) });
  if (method === "DELETE" && branch) return json(DELETE_RIGHT, 403);
  if (method === "POST" && url.pathname === "/api/branches") {
    return json({ ...managerBranch("55555555-5555-4555-8555-555555555555", "ZZ TEST new"), ...(sent[key] as object) }, 201);
  }
  const logo = /^\/api\/branches\/([^/]+)\/logo$/.exec(url.pathname);
  if ((method === "POST" || method === "DELETE") && logo) {
    return json({ ...managerBranch(logo[1]!, "ZZ TEST Park X"), logoUrl: method === "POST" ? "/api/files/branch-logos/zz-test.png" : null });
  }
  const clock = /^\/api\/public\/branches\/([^/]+)$/.exec(url.pathname);
  if (method === "GET" && clock) return json({ id: clock[1], name: "ZZ TEST Park X", logoUrl: null, faceClockInEnabled: false, tabletRegistered: false });
  if (method === "POST" && url.pathname === "/api/kiosk-devices") {
    const { branchId, name } = sent[key] as { branchId: string; name: string };
    return json({ id: "66666666-6666-4666-8666-666666666666", branchId, name, isActive: true, deviceSecret: "zz-test-device-secret" }, 201);
  }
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
/** Types into a React-controlled input the way the browser does. */
const typeInto = async (id: string, value: string) => {
  const input = required(id) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new win.Event("input", { bubbles: true }));
  });
  await settle(1);
};

let root: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- React's root, from the compiled module
let host: HTMLDivElement | null = null;
/** "advisor manager": an advisor whose access policy resolves to the manager role (shared/manager-hr-access.ts). */
type Role = "manager" | "admin" | "operator_admin" | "advisor manager";
async function mount(role: Role, list: { status: number; body: unknown }) {
  branchList = list;
  requests = [];
  sent = {};
  win.localStorage.clear();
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

/** A branch's actions column: logo, edit and delete (a manager's too, SCRUM-1133). */
const actions = (id: string) => [`button-logo-branch-${id}`, `button-edit-branch-${id}`, `button-delete-branch-${id}`];
const EVERY_COLUMN = ["Logo", "Name", "Address", "Kiosk URL", "Check-in Tools", "Created", "Actions"];

const cases: Array<[string, Role, { status: number; body: unknown }, () => Promise<void>]> = [
  ["a manager sees each assigned branch with every column and control, as an administrator does", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      assert.ok(required(`row-branch-${X}`).textContent!.includes("ZZ TEST Park X"));
      assert.ok(required(`row-branch-${X}`).textContent!.includes("ZZ TEST Park X road"));
      assert.ok(required(`row-branch-${X}`).textContent!.includes("01-11-2026"));
      assert.deepEqual(headers(), EVERY_COLUMN);
      for (const id of ["button-add-branch", `button-copy-kiosk-${X}`, `button-qr-${X}`, `button-reception-kiosk-${X}`, ...actions(X)]) required(id);
      button("Set up time clock");
      assert.ok(text().includes("1 branch configured"));
    }],
  ["a manager edits an assigned branch: the form holds its values and saves them, the Drive folder as it was", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      await click(required(`button-edit-branch-${X}`));
      assert.ok(text().includes("Edit Branch"));
      assert.equal((required("input-branch-name") as HTMLInputElement).value, "ZZ TEST Park X");
      await typeInto("input-branch-name", "ZZ TEST Park X renamed");
      await click(button("Update Branch"));
      assert.deepEqual(sent[`PATCH /api/branches/${X}`], {
        name: "ZZ TEST Park X renamed", address: "ZZ TEST Park X road", timezone: "Asia/Bangkok",
        googleDriveFolder: "zz-test-folder", googleDriveFolderName: "ZZ TEST folder",
      });
      assert.equal(text().includes("Edit Branch"), false, "the dialog closes once saved");
    }],
  ["a manager uploads a branch logo", "manager", { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
    await click(required(`button-logo-branch-${X}`));
    assert.ok(text().includes(`Upload or manage the logo for "ZZ TEST Park X"`));
    const input = required("input-logo-file") as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File(["ZZ"], "zz-test-logo.png", { type: "image/png" })], configurable: true });
    await act(async () => { input.dispatchEvent(new win.Event("change", { bubbles: true })); });
    await settle();
    assert.equal(sent[`POST /api/branches/${X}/logo`], "zz-test-logo.png");
    assert.equal(text().includes("Upload or manage the logo"), false, "the dialog closes once uploaded");
  }],
  ["a manager removes a branch logo", "manager",
    { status: 200, body: [{ ...managerBranch(X, "ZZ TEST Park X"), logoUrl: "/api/files/branch-logos/zz-test.png" }] }, async () => {
      await click(required(`button-logo-branch-${X}`));
      await click(required("button-remove-logo"));
      assert.ok(requests.includes(`DELETE /api/branches/${X}/logo`));
      assert.equal(text().includes("Upload or manage the logo"), false, "the dialog closes once removed");
    }],
  ["a manager adds a branch", "manager", { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
    await click(required("button-add-branch"));
    assert.ok(text().includes("Create New Branch"));
    await typeInto("input-branch-name", "ZZ TEST new");
    await typeInto("input-branch-address", "ZZ TEST new road");
    await click(required("button-save-branch"));
    assert.deepEqual(sent["POST /api/branches"], {
      name: "ZZ TEST new", address: "ZZ TEST new road", timezone: "Asia/Bangkok", googleDriveFolder: "", googleDriveFolderName: "",
    });
    assert.equal(text().includes("Create New Branch"), false, "the dialog closes once created");
  }],
  ["a manager registers this browser as the branch's time clock", "manager", { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
    await click(button("Set up time clock"));
    assert.ok(text().includes("Allow this browser to record staff attendance at ZZ TEST Park X?"));
    await click(button("Register this tablet"));
    assert.deepEqual(sent["POST /api/kiosk-devices"], { branchId: X, name: "ZZ TEST Park X time clock" });
    assert.equal(win.localStorage.getItem(`kiosk_device_secret:${X}`), "zz-test-device-secret");
    assert.ok(text().includes("Time clock registered"));
  }],
  ["a manager's delete asks the server, which keeps it for the delete right: the branch stays", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      await click(required(`button-delete-branch-${X}`));
      await click(required("button-confirm-delete-branch"));
      assert.ok(requests.includes(`DELETE /api/branches/${X}`));
      assert.ok(text().includes(`Are you sure you want to delete "ZZ TEST Park X"?`), "the dialog stays open on the refusal");
      required(`row-branch-${X}`);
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
  ["the requests a manager's page makes are the ones the server admits for an assigned branch", "manager",
    { status: 200, body: [managerBranch(X, "ZZ TEST Park X")] }, async () => {
      await click(required(`button-copy-kiosk-${X}`));
      await click(required(`button-qr-${X}`));
      await click(required(`button-reception-kiosk-${X}`));
      assert.deepEqual([...new Set(requests)], ["GET /api/branches", `GET /api/admin/branches/${X}/qr`, `POST /api/branches/${X}/kiosk-code`]);
    }],
  ["a manager with no branch is offered Add Your First Branch", "manager", { status: 200, body: [] }, async () => {
    assert.ok(text().includes("No branches yet"));
    button("Add Your First Branch");
    required("button-add-branch");
  }],
  ["a manager whose list fails is told so", "manager", { status: 500, body: { message: "ZZ TEST down" } }, async () => {
    assert.equal(doc.querySelector('[role="alert"]')?.textContent, "Could not load branches.");
    assert.equal(hasButton("Add Your First Branch"), false);
    required("button-add-branch");
  }],
  ["an administrator's page is unchanged: every column, Add Branch, logo, edit, delete and the time clock", "admin",
    { status: 200, body: [adminBranch(X, "ZZ TEST Park X"), adminBranch(Y, "ZZ TEST Park Y")] }, async () => {
      assert.deepEqual(headers(), EVERY_COLUMN);
      required("button-add-branch");
      for (const id of [X, Y]) {
        for (const testId of [`button-copy-kiosk-${id}`, `button-qr-${id}`, `button-reception-kiosk-${id}`, ...actions(id)]) required(testId);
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
  // An advisor whose access resolves to the manager role opens Branches too
  // (the route admits the manager role) and the branch doors admit the role
  // (requireManager), so the page is the same whole page.
  ["an advisor with the manager role has every column and control", "advisor manager",
    { status: 200, body: [adminBranch(X, "ZZ TEST Park X")] }, async () => {
      assert.deepEqual(headers(), EVERY_COLUMN);
      for (const id of ["button-add-branch", `button-copy-kiosk-${X}`, `button-qr-${X}`, `button-reception-kiosk-${X}`, ...actions(X)]) required(id);
      button("Set up time clock");
    }],
  ["an advisor with the manager role and no branch is offered Add Your First Branch", "advisor manager", { status: 200, body: [] }, async () => {
    button("Add Your First Branch");
    required("button-add-branch");
  }],
  ["an operator administrator keeps every control", "operator_admin",
    { status: 200, body: [adminBranch(X, "ZZ TEST Park X")] }, async () => {
      assert.deepEqual(headers(), EVERY_COLUMN);
      for (const id of ["button-add-branch", `button-copy-kiosk-${X}`, `button-qr-${X}`, `button-reception-kiosk-${X}`, ...actions(X)]) required(id);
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
