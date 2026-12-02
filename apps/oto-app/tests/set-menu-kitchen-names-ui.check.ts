// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders Settings > Set menu templates
// under jsdom with React and react-query as the app builds them.
//
// SCRUM-1098 (BEO redesign story F, F4; BUILD_PLAN.md 4.8, M6, R6; D14 C):
// the kitchen's own name and portions beside each set-menu choice.
//
//   1. the list says "Kitchen names missing" on a set menu not every choice of
//      which has a kitchen name, and nothing on one that has them all; opened,
//      it says how many are missing and what the print does meanwhile, and
//      each item's kitchen names with their portions;
//   2. the form: a kitchen name and portions under each item always included
//      and under each option of a choice group; the warning follows what is
//      typed and goes once every choice has a name;
//   3. Save sends them, blank ones left out, an option's retyped words keeping
//      its name and portions, a removed option's dropped; an item's own words,
//      options and codes as they were;
//   4. the server's check of the items takes them and refuses a kitchen name
//      too long or portions that are no whole number from 1 to 1000.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/set-menu-kitchen-names-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";

const APP = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/studio/event-settings", pretendToBeVisual: true });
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
const doc = dom.window.document;

// The settings card, compiled as Vite builds it, with the react-query and auth it runs on.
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
      export { SetMenuTemplatesSettings } from './client/src/components/beo/set-menu-templates-settings';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/set-menu-kitchen-names-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/set-menu-kitchen-names-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0].text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, SetMenuTemplatesSettings } = compiled.exports;

// ─── The server, as the screen sees it ───────────────────────────────────────

type Template = { id: string; name: string; isActive: boolean; items: Array<Record<string, unknown>>; createdAt: string; updatedAt: string };
const named: Template = {
  id: "tplNamed", name: "ZZ TEST named set", isActive: true, createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z",
  items: [
    { id: "n1", type: "always_included", label: "French fries x3", kitchenName: "French Fries", portions: 3 },
    { id: "n2", type: "choice_group", label: "Fried Rice", options: ["Chicken", "Pork"], allowMultiple: false, optionKitchenNames: { Chicken: "Chicken Fried Rice", Pork: "Pork Fried Rice" }, optionPortions: { Chicken: 3 } },
  ],
};
const unnamed: Template = {
  id: "tplOpen", name: "ZZ TEST set to name", isActive: true, createdAt: "2026-12-02T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z",
  items: [
    { id: "u1", type: "always_included", label: "Vegetable sticks x2", productCode: "CF-70" },
    { id: "u2", type: "choice_group", label: "Pizza 1", options: ["Margherita", "Hawaiian", "Pepperoni"], allowMultiple: false, optionProductCodes: { Margherita: "CF-24" }, optionKitchenNames: { Margherita: "Margherita" } },
  ],
};
let templates: Template[] = [named, unnamed];
type Asked = { method: string; path: string; body: Record<string, unknown> };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screen asks only its own server");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  asked.push({ method, path: url.pathname, body });
  if (url.pathname === "/api/beo/set-menu-templates" && method === "GET") return json(templates);
  if (/^\/api\/beo\/set-menu-templates\/[^/]+$/.test(url.pathname) && method === "PUT") return json({ ok: true });
  if (url.pathname === "/api/beo/till-menu") return json({ parks: [] });
  if (url.pathname === "/api/user") return json(USER);
  return json([]);
};
const USER = { id: "44444444-4444-4444-8444-444444441098", role: "manager", fullName: "ZZ TEST manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [] };
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };

// ─── Rendering ───────────────────────────────────────────────────────────────

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};
const settle = async (rounds = 6) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const required = (id: string) => { const el = byTestId(id); assert.ok(el, `the screen shows ${id}`); return el; };
/** Never hands a node to `assert` (tests/till-menu-ui.check.ts: a failed assertion reads it deep). */
const absent = (id: string, why = "not on the screen") => assert.ok(byTestId(id) === null, `${why}: ${id} is on the screen`);
const click = async (id: string) => { await act(async () => { required(id).click(); }); await settle(); };
const text = (id: string) => required(id).textContent?.replace(/\s+/g, " ").trim() ?? "";
const setValue = async (id: string, value: string) => {
  const input = required(id) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle();
};

const host = doc.createElement("div");
doc.body.appendChild(host);
const root = createRoot(host);
const open = async () => {
  queryClient.clear();
  await act(async () => {
    root.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth }, React.createElement(SetMenuTemplatesSettings))),
    );
  });
  await settle(10);
};

const MISSING_WORDS = (n: number, total: number) =>
  `Kitchen names missing: ${n} of ${total} ${total === 1 ? "choice" : "choices"} ${n === 1 ? "has" : "have"} no kitchen name yet. Until each has one, the kitchen print shows this set menu as before, with its slot labels.`;

await check("the list: 'Kitchen names missing' on a set menu not every choice of which has one; opened, how many and what the print does", async () => {
  await open();
  assert.equal(text("badge-kitchen-names-missing-tplOpen"), "Kitchen names missing");
  absent("badge-kitchen-names-missing-tplNamed", "a set menu with every kitchen name says nothing");
  await click("toggle-template-tplOpen");
  assert.equal(text("text-kitchen-names-missing-tplOpen"), MISSING_WORDS(3, 4));
  assert.equal(text("text-set-menu-view-kitchen-u2"), "Kitchen print: Margherita");
  absent("text-set-menu-view-kitchen-u1", "an item with no kitchen name shows no line");
  await click("toggle-template-tplNamed");
  absent("text-kitchen-names-missing-tplNamed");
  assert.equal(text("text-set-menu-view-kitchen-n1"), "Kitchen print: French Fries × 3");
  assert.equal(text("text-set-menu-view-kitchen-n2"), "Kitchen print: Chicken Fried Rice × 3 · Pork Fried Rice");
});

await check("the form: a kitchen name and portions under each item and each option; the warning follows what is typed", async () => {
  await click("edit-template-tplOpen");
  assert.ok(text("text-set-menu-kitchen-hint").startsWith("Kitchen print: the kitchen's name and portions for each choice."));
  assert.equal(text("text-kitchen-names-missing-form"), MISSING_WORDS(3, 4));
  for (const id of ["u1", "u2-0", "u2-1", "u2-2"]) {
    required(`input-set-menu-kitchen-name-${id}`);
    required(`input-set-menu-kitchen-portions-${id}`);
  }
  assert.equal((required("input-set-menu-kitchen-name-u2-0") as HTMLInputElement).value, "Margherita", "the stored name is shown");
  assert.equal((required("input-set-menu-kitchen-name-u2-0") as HTMLInputElement).maxLength, 120);
  await setValue("input-set-menu-kitchen-name-u1", "  Vegetable   Sticks ");
  await setValue("input-set-menu-kitchen-portions-u1", "2");
  await setValue("input-set-menu-kitchen-name-u2-1", "Hawaiian");
  assert.equal(text("text-kitchen-names-missing-form"), MISSING_WORDS(1, 4));
  await setValue("input-set-menu-kitchen-name-u2-2", "Pepperoni");
  await setValue("input-set-menu-kitchen-portions-u2-2", "1");
  absent("text-kitchen-names-missing-form", "every choice named: no warning");
  // A blank name is none again: the warning comes back.
  await setValue("input-set-menu-kitchen-name-u2-2", "   ");
  assert.equal(text("text-kitchen-names-missing-form"), MISSING_WORDS(1, 4));
  await setValue("input-set-menu-kitchen-name-u2-2", "Pepperoni");
});

await check("Save sends the kitchen's names and portions, blanks left out; a retyped option keeps its name, a removed one's goes", async () => {
  // Retype "Hawaiian" as "Hawaii": its kitchen name goes with it.
  const option = doc.querySelectorAll('[data-testid="row-set-menu-kitchen-u2-1"]')[0]!.previousElementSibling!.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(option, "Hawaii");
    option.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle();
  assert.equal((required("input-set-menu-kitchen-name-u2-1") as HTMLInputElement).value, "Hawaiian", "the name stays with the retyped option");
  const before = asked.length;
  await click("button-save-set-menu-template");
  const put = asked.slice(before).find((a) => a.method === "PUT" && a.path === "/api/beo/set-menu-templates/tplOpen");
  assert.ok(put, "Save sent the template");
  assert.deepEqual(put.body, {
    name: "ZZ TEST set to name",
    items: [
      { id: "u1", type: "always_included", label: "Vegetable sticks x2", productCode: "CF-70", kitchenName: "Vegetable Sticks", portions: 2 },
      {
        id: "u2", type: "choice_group", label: "Pizza 1", options: ["Margherita", "Hawaii", "Pepperoni"], allowMultiple: false,
        optionProductCodes: { Margherita: "CF-24" },
        optionKitchenNames: { Margherita: "Margherita", Hawaii: "Hawaiian", Pepperoni: "Pepperoni" },
        optionPortions: { Pepperoni: 1 },
      },
    ],
  }, "the item's own words, options and codes as they were; the kitchen's beside them");
});

await check("a removed option takes its kitchen name and portions with it; a set menu named in full saves as it was", async () => {
  templates = [named, unnamed];
  await open();
  await click("edit-template-tplNamed");
  absent("text-kitchen-names-missing-form");
  // Remove "Pork" (the option's own remove button, the last button of its row).
  const porkRow = doc.querySelectorAll('[data-testid="row-set-menu-kitchen-n2-1"]')[0]!.previousElementSibling!;
  const remove = [...porkRow.querySelectorAll("button")].at(-1)!;
  await act(async () => { remove.click(); });
  await settle();
  const before = asked.length;
  await click("button-save-set-menu-template");
  const put = asked.slice(before).find((a) => a.method === "PUT" && a.path === "/api/beo/set-menu-templates/tplNamed");
  assert.ok(put);
  assert.deepEqual((put.body.items as Array<Record<string, unknown>>)[1], {
    id: "n2", type: "choice_group", label: "Fried Rice", options: ["Chicken"], allowMultiple: false,
    optionKitchenNames: { Chicken: "Chicken Fried Rice" }, optionPortions: { Chicken: 3 },
  });
  assert.deepEqual((put.body.items as Array<Record<string, unknown>>)[0], named.items[0], "an item named in full, saved as it was");
});

await check("the server's check of the items takes the kitchen's names and portions, and refuses what it cannot hold", async () => {
  process.env.APP_ENV ??= "dev";
  const { setMenuTemplateItemsSchema } = await import("../server/db/coreSchema");
  const ok = (items: unknown) => setMenuTemplateItemsSchema.safeParse(items).success;
  assert.equal(ok(named.items), true);
  assert.equal(ok(unnamed.items), true, "an item with none of them, as before");
  assert.equal(ok([{ id: "x", type: "always_included", label: "Fries", kitchenName: "F".repeat(121) }]), false, "a kitchen name too long");
  assert.equal(ok([{ id: "x", type: "always_included", label: "Fries", kitchenName: "  " }]), false, "a blank kitchen name is sent as none, never blank");
  for (const portions of [0, 1001, 2.5, "2"]) assert.equal(ok([{ id: "x", type: "always_included", label: "Fries", portions }]), false, String(portions));
  assert.equal(ok([{ id: "x", type: "choice_group", label: "Pizza", options: ["A"], allowMultiple: false, optionPortions: { A: 0 } }]), false);
  assert.equal(ok([{ id: "x", type: "choice_group", label: "Pizza", options: ["A"], allowMultiple: false, optionKitchenNames: { A: null }, optionPortions: { A: null } }]), true, "a cleared one is null");
});

await act(async () => { root.unmount(); });
console.log(`\n${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);
