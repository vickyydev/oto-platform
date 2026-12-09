// seed: its own â€” one park group of ZZ TEST rows, made here. Not a Playwright
// file: it boots the app's real routes, needs a database with the otoapp schema
// migrated, and renders the profile's real Offboard dialog, its Cancel
// offboarding action, the last-day change confirmation and the app's toaster
// under jsdom against them, inside the app's real auth provider.
//
// SCRUM-1091 â€” nothing changes until the offboarding is confirmed. Every write
// the screen sends is logged and the database is read between steps:
//
//   1. The dialog filled in and Enter pressed in Annual Leave (the form's
//      submit): step 2, nothing sent, nothing written. Next: step 3, the
//      summary of what will happen; still nothing sent; the profile active.
//   2. Escape asks "Discard this offboarding?"; Keep editing stays; Discard
//      closes with nothing written.
//   3. Confirm offboarding is disabled until "I have checked these details."
//      is ticked; two presses at once send the same action id, and the
//      server makes one offboarding; the Done screen shows the signing link
//      and the profile reads Leaving.
//   4. Cancel offboarding (started by mistake): its dialog says what goes
//      back; confirmed, the profile is Active again and the toast says so.
//   5. A manager without hr.terminate_employee sees "Termination (needs an
//      admin)", disabled.
//   6. The last-day change asks first; "Keep" sends nothing. For a Left
//      profile moved later it says the login opens again and the status
//      stays as it is.
//   7. The profile page: the general save sends no offboarding field, the
//      last day's save opens the confirmation, the document bin asks, and the
//      Offboarding section carries Cancel offboarding and its Status badge.
//   8. While the confirm is on its way (its answer held back): Escape and the
//      X do nothing (no "Nothing has been saved" prompt), Back is disabled;
//      once it answers, the letter made is the one chosen at the press (a
//      termination letter, or none for "No letter now").
//   9. The Offboarding section's Status reads "Leaving Â· Termination on
//      <day>" while the person works out their notice, "Resigned" once left;
//      an offboarding older than 30 days shows no Cancel offboarding.
//
// Usage, from apps/oto-app, with DATABASE_URL naming a database whose otoapp
// schema the app's migrator has built (CI's OTO App job runs exactly this):
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/offboarding-confirm-ui.check.ts
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire, Module } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import pg from "pg";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("offboarding-confirm-ui.check: DATABASE_URL is not set");
  process.exit(2);
}

// â”€â”€â”€ jsdom, before React loads â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/employees", pretendToBeVisual: true });
/* eslint-disable @typescript-eslint/no-explicit-any -- the jsdom globals and the compiled bundle's exports are read untyped */
const g = globalThis as Record<string, any>;
const win = dom.window as unknown as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLImageElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLOptionElement", "HTMLFormElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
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
const realLog = console.log;
console.log = (...args: unknown[]) => {
  if (!/^\[auth-diag/.test(String(args[0]))) realLog(...args);
};

// â”€â”€â”€ The screens, compiled as Vite would give them their build-time env â”€â”€â”€â”€â”€

const built = buildSync({
  absWorkingDir: APP_DIR,
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false,
  tsconfig: join(APP_DIR, "tests", "tsconfig.jsx.json"),
  define: { "import.meta.env": "{}", "import.meta.url": JSON.stringify("file:///offboarding-confirm-ui.native.cjs") },
  logLevel: "silent",
  stdin: {
    resolveDir: APP_DIR,
    loader: "tsx",
    contents: `
      export * as React from 'react';
      export { act } from 'react';
      export { createRoot } from 'react-dom/client';
      export { QueryClientProvider } from '@tanstack/react-query';
      export { queryClient } from './client/src/lib/queryClient';
      export { AuthProvider } from './client/src/hooks/use-auth';
      export { ThemeProvider } from './client/src/components/theme-provider';
      export { I18nProvider } from './client/src/lib/i18n';
      export { TooltipProvider } from './client/src/components/ui/tooltip';
      export { Toaster } from './client/src/components/ui/toaster';
      export { toast } from './client/src/hooks/use-toast';
      export { OffboardingModal } from './client/src/components/offboarding-modal';
      export { CancelOffboardingAction } from './client/src/components/offboarding-cancel-dialog';
      export { LastWorkingDayChangeDialog } from './client/src/components/offboarding-last-day-dialog';
      export { OffboardingStatusBadge } from './client/src/components/offboarding-status-badge';
    `,
  },
});
const nativeRequire = createRequire(join(APP_DIR, "package.json"));
const compiled = new Module(join(APP_DIR, "tests", "offboarding-confirm-ui.native.cjs")) as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = join(APP_DIR, "tests", "offboarding-confirm-ui.native.cjs");
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0].text, compiled.filename);
const {
  React, act, createRoot, QueryClientProvider, queryClient, AuthProvider, ThemeProvider, I18nProvider, TooltipProvider, Toaster, toast,
  OffboardingModal, CancelOffboardingAction, LastWorkingDayChangeDialog, OffboardingStatusBadge,
} = compiled.exports;

// â”€â”€â”€ Rows â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await pool.query<T>(text, params)).rows;
const hash = (password: string) => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(password, salt, 64).toString("hex")}.${salt}`;
};
const PASSWORD = "zz-test-password";
const run = randomBytes(3).toString("hex");
const DAY_MS = 86_400_000;
/** Bangkok's calendar day, as the routes compare days. */
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const ddmmyyyy = (day: string) => `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;

const TENANT = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [TENANT, `ZZ TEST s1091ui ${run}`, `zz-s1091ui-${run}`]);
const BRANCH = randomUUID();
const BRANCH_NAME = `ZZ TEST s1091ui ${run}`;
await q("insert into branches (id, tenant_id, name, address, timezone) values ($1, $2, $3, 'ZZ TEST', 'Asia/Bangkok')", [BRANCH, TENANT, BRANCH_NAME]);

async function login(role: string, label: string): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `zz-s1091ui-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password)
     values ($1, $2, $3, $4, $5, true, false)`,
    [id, email, hash(PASSWORD), `ZZ TEST s1091ui ${label} ${run}`, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, $3, $4)", [
    TENANT, id, role === "staff" ? BRANCH : null, role === "staff" ? "selected_branches" : "all_branches",
  ]);
  return { id, email };
}
const NAME = `ZZ TEST s1091ui leaver ${run}`;
async function person(label: string): Promise<{ id: string; userId: string; asset: string }> {
  const user = await login("staff", label);
  const id = randomUUID();
  await q(
    `insert into employees (id, tenant_id, branch_id, user_id, full_name, nickname, email, status, employment_state, default_merge_data)
     values ($1, $2, $3, $4, $5, $6, $7, 'active', 'ACTIVE', $8)`,
    [id, TENANT, BRANCH, user.id, label === "leaver" ? NAME : `ZZ TEST s1091ui ${label} ${run}`, label,
      `zz-s1091ui-emp-${label}-${run}@example.com`, JSON.stringify({ positionTitle: "ZZ Receptionist" })],
  );
  const asset = randomUUID();
  await q(
    `insert into employee_assets (id, employee_id, branch_id, asset_name_snapshot, quantity, assigned_by, return_required, expected_return_by)
     values ($1, $2, $3, 'ZZ TEST keys', 1, $4, true, $5)`,
    [asset, id, BRANCH, user.id, plus(60)],
  );
  return { id, userId: user.id, asset };
}
const admin = await login("admin", "admin");
const manager = await login("manager", "manager");
const leaver = await person("leaver");
const other = await person("other");

const state = async (employeeId: string) => ({
  employee: (await q("select status, employment_state, last_working_day from employees where id = $1", [employeeId]))[0],
  offboardings: Number((await q<{ n: string }>("select count(*) as n from employee_offboarding where employee_id = $1", [employeeId]))[0]!.n),
  checklist: Number((await q<{ n: string }>("select count(*) as n from offboarding_checklist where employee_id = $1", [employeeId]))[0]!.n),
  activity: Number((await q<{ n: string }>("select count(*) as n from activity_log where employee_id = $1", [employeeId]))[0]!.n),
});

// â”€â”€â”€ The server â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const children: ChildProcess[] = [];
async function serve(): Promise<string> {
  const tsx = join(APP_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsx, "tests/harness/serve-routes.ts"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      APP_ENV: "dev",
      STORAGE_ENV_PREFIX: "zz-test",
      OBJECT_STORAGE: "local",
      OTOAPP_LEGACY_LOGIN: "true",
      LOG_LEVEL: "warn",
      TZ: "UTC",
      DEPLOY_ENV: "local",
      OTOAPP_JOBS: "platform",
      USE_AWS_REKOGNITION: "false",
      SESSION_SECRET: `zz-session-${run}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`harness did not start:\n${output}`)), 180_000);
    const read = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      const m = /HARNESS_PORT=(\d+)/.exec(output);
      if (m) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${m[1]}`);
      }
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`harness exited ${code}:\n${output}`));
    });
  });
}

let checks = 0;
const check = async (title: string, fn: () => void | Promise<void>) => {
  await fn();
  checks += 1;
  realLog(`  ok  ${title}`);
};

const realFetch = globalThis.fetch;
const settle = async (ms = 20) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
/** While set, a write whose path matches waits for `until` before it reaches the server (a slow reply). */
let hold: { path: RegExp; until: Promise<void> } | null = null;
/** Every write the screen sends, with its body and the server's answer to it. */
const writes: Array<{ method: string; path: string; body: any; status: number; answer: unknown }> = []; // eslint-disable-line @typescript-eslint/no-explicit-any -- a JSON body read field by field below
const page = () => (doc.body.textContent ?? "").replace(/\s+/g, " ");
const waitFor = async <T,>(what: string, find: () => T | null | undefined | false, timeoutMs = 30_000): Promise<T> => {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > until) {
      throw new Error(`timed out waiting for ${what}; the screen wrote ${JSON.stringify(writes)} and shows: ${page().slice(0, 800)}`);
    }
    await settle(50);
  }
};
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const button = (id: string) => byTestId(id) as HTMLButtonElement | null;
const press = async (el: HTMLElement) => { await act(async () => { el.click(); }); await settle(); };
const key = async (target: EventTarget, name: string) => {
  await act(async () => {
    target.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: name, code: name, bubbles: true, cancelable: true }));
  });
  await settle();
};
/** Types into an input the way React hears it (the prototype's setter, then an input event). */
const type = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = input instanceof dom.window.HTMLTextAreaElement ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle();
};
/** Chooses in a Radix select through its own native select (what a form submit reads). */
const choose = async (optionValue: string) => {
  const select = await waitFor(`the select holding ${optionValue}`, () =>
    [...doc.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === optionValue)) as HTMLSelectElement | undefined);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(select, optionValue);
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  await settle();
};
/** Picks a day in a DatePicker: open it, move to the day's month, press the day. */
const pickDay = async (testId: string, day: string) => {
  await press(await waitFor(testId, () => byTestId(testId)));
  const target = new Date(`${day}T00:00:00Z`);
  const shownMonth = () => {
    const caption = doc.querySelector(".rdp-caption_label, [id^='react-day-picker'][aria-live], .rdp-caption")?.textContent ?? "";
    return caption;
  };
  const monthName = target.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  for (let i = 0; i < 3 && !shownMonth().includes(monthName); i++) {
    const next = doc.querySelector("button[name='next-month'], button[aria-label*='next' i]") as HTMLElement | null;
    assert.ok(next, `the calendar's next-month button; it shows ${shownMonth()}`);
    await press(next);
  }
  const dayButton = await waitFor(`the day ${day}`, () =>
    [...doc.querySelectorAll("button[name='day'], button[role='gridcell']")].find((b) =>
      (b.textContent ?? "").trim() === String(target.getUTCDate()) && !b.className.includes("day-outside")) as HTMLElement | undefined);
  await press(dayButton);
};

/** The toast on show: its title and its words. */
const shown = () => {
  const open = doc.querySelector('li[data-state="open"]');
  if (!open) return null;
  const [title, description] = [...open.querySelectorAll(".grid > div")].map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim());
  return { title: title ?? "", description: description ?? "" };
};

let root: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any -- a React root from the compiled bundle
let host: HTMLElement | null = null;
let cookie = "";

try {
  const ORIGIN = await serve();
  const signIn = async (email: string) => {
    const res = await realFetch(`${ORIGIN}/api/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier: email, password: PASSWORD }),
    });
    assert.equal(res.status, 200, `sign-in: ${res.status} ${await res.text()}`);
    return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  const adminCookie = await signIn(admin.email);
  const managerCookie = await signIn(manager.email);
  cookie = adminCookie;
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await realFetch(`${ORIGIN}${path}`, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), cookie: adminCookie },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    assert.ok(res.ok, `${method} ${path}: ${res.status} ${text}`);
    return JSON.parse(text);
  };

  /** Everything the screen asks, on to the real routes as the signed-in person. */
  g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : String(input);
    const url = new URL(raw, "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    if (hold && method !== "GET" && hold.path.test(url.pathname)) await hold.until;
    const res = await realFetch(`${ORIGIN}${url.pathname}${url.search}`, {
      ...init,
      headers: { ...(init?.headers as Record<string, string> | undefined), cookie },
    });
    if (method !== "GET") {
      writes.push({
        method, path: url.pathname, body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        status: res.status, answer: await res.clone().json().catch(() => null),
      });
    }
    return res;
  };

  /** Mounts one screen inside the app's providers, a fresh query cache and no toast on show. */
  const mount = async (screen: unknown) => {
    if (root) await act(async () => root.unmount());
    host?.remove();
    await act(async () => { queryClient.clear(); });
    await act(async () => { toast({ title: "ZZ TEST" }).dismiss(); });
    writes.length = 0;
    host = doc.createElement("div");
    doc.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        React.createElement(QueryClientProvider, { client: queryClient },
          React.createElement(ThemeProvider, null,
            React.createElement(I18nProvider, null,
              React.createElement(AuthProvider, null,
                React.createElement(TooltipProvider, null,
                  React.createElement(Toaster),
                  screen))))),
      );
    });
    await settle(100);
  };
  /** The Offboard dialog as the profile opens it: open until it closes itself. */
  const closed: string[] = [];
  const offboardDialog = (employee: unknown) => {
    function Host() {
      const [open, setOpen] = React.useState(true);
      return React.createElement(OffboardingModal, {
        open,
        onOpenChange: (next: boolean) => { if (!next) closed.push("closed"); setOpen(next); },
        employee,
      });
    }
    return React.createElement(Host);
  };
  /** Fills step 1: a resignation, a reason, a last day, two days of annual leave. */
  const fillDetails = async (lastDay: string) => {
    await waitFor("the dialog's Next", () => button("button-offboarding-next"));
    await choose("personal_reasons");
    await type(byTestId("input-reason-text") as HTMLTextAreaElement, "ZZ TEST looking at the form");
    await pickDay("input-last-working-day", lastDay);
    await type(byTestId("input-leave-annual") as HTMLInputElement, "2");
  };
  const posts = (suffix: string) => writes.filter((w) => w.method === "POST" && w.path.endsWith(suffix));

  const LAST_DAY = plus(5);
  const before = await state(leaver.id);
  const employee = await api("GET", `/api/employees/${leaver.id}`);

  console.log("1. looking and filling writes nothing:");
  await check("Enter in Annual Leave moves to step 2 and sends nothing; Next shows step 3's summary, still nothing sent", async () => {
    await mount(offboardDialog(employee));
    assert.ok(page().includes("Not started"), page().slice(0, 300));
    assert.ok(page().includes("Nothing changes until you press Confirm offboarding."));
    await fillDetails(LAST_DAY);
    const annual = byTestId("input-leave-annual") as HTMLInputElement;
    await key(annual, "Enter");
    // What a browser's Enter does in a form: submit it through its submit button.
    await act(async () => { annual.form!.requestSubmit(); });
    await waitFor("step 2", () => button("button-offboarding-letter-next"));
    assert.ok(page().includes("Step 2 of 3"), page().slice(0, 300));
    assert.deepEqual(writes, [], "nothing was sent");
    assert.deepEqual(await state(leaver.id), before, "nothing was written");
    await press(button("button-offboarding-letter-next")!);
    await waitFor("step 3", () => byTestId("offboarding-summary"));
    const line = (id: string) => (byTestId(`summary-${id}`)?.textContent ?? "").replace(/\s+/g, " ");
    assert.match(line("employee"), new RegExp(`${NAME} Â· ${BRANCH_NAME}`));
    assert.match(line("type"), /Resignation/);
    assert.match(line("reason"), /Personal reasons\. Details: ZZ TEST looking at the form/);
    assert.match(line("last-working-day"), new RegExp(`${ddmmyyyy(LAST_DAY)} \\(in 5 days\\)`));
    assert.match(line("status"), new RegExp(`Shows as Leaving from now\\. Works as usual until ${ddmmyyyy(LAST_DAY)}\\. From ${ddmmyyyy(plus(6))}: Resigned\\.`));
    assert.match(line("login"), new RegExp(`Kept and working until ${ddmmyyyy(LAST_DAY)}\\. From ${ddmmyyyy(plus(6))}, the login opens My pay only and the face no longer clocks in\\.`));
    assert.match(line("shifts"), /Flagged on Attention now, and removed the night after .* \(single shifts they are invited to stay\)\./);
    assert.match(line("property"), new RegExp(`1 item to return by ${ddmmyyyy(LAST_DAY)}`));
    assert.match(line("leave"), /Public holidays 0 Â· Annual 2 Â· Other 0/);
    assert.match(line("letter"), /A resignation letter with a signing link \(basic letter\)\./);
    assert.deepEqual(writes, [], "nothing was sent");
    assert.deepEqual(await state(leaver.id), before, "the profile is as it was: active");
  });

  console.log("2. closing asks first:");
  await check("Escape asks to discard; Keep editing stays; Discard closes, nothing written", async () => {
    await key(doc, "Escape");
    await waitFor("the discard question", () => page().includes("Discard this offboarding?"));
    assert.ok(page().includes(`Nothing has been saved. ${NAME}'s profile is unchanged.`));
    await press(button("button-keep-editing-offboarding")!);
    await waitFor("step 3 still open", () => !page().includes("Discard this offboarding?") && byTestId("offboarding-summary"));
    assert.deepEqual(closed, []);
    await key(doc, "Escape");
    await press(await waitFor("Discard", () => button("button-discard-offboarding")));
    await waitFor("the dialog closed", () => closed.length === 1 && !byTestId("offboarding-summary"));
    assert.deepEqual(writes, []);
    assert.deepEqual(await state(leaver.id), before);
  });

  console.log("3. Confirm offboarding:");
  await check("disabled until ticked; two presses at once make one offboarding; Done shows the signing link; the profile reads Leaving", async () => {
    await mount(offboardDialog(employee));
    await fillDetails(LAST_DAY);
    await press(button("button-offboarding-next")!);
    await press(await waitFor("step 2", () => button("button-offboarding-letter-next")));
    const confirm = await waitFor("Confirm offboarding", () => button("button-confirm-offboarding"));
    assert.equal(confirm.disabled, true, "disabled before the tick");
    await press(byTestId("checkbox-offboarding-checked")!);
    await waitFor("Confirm enabled", () => !button("button-confirm-offboarding")!.disabled);
    await act(async () => {
      button("button-confirm-offboarding")!.click();
      button("button-confirm-offboarding")!.click();
    });
    await waitFor("the Done screen", () => byTestId("input-signing-link"));
    assert.ok(page().includes("Offboarding confirmed"), page().slice(0, 300));
    assert.ok(page().includes(`${NAME} now shows as Leaving. Last working day: ${ddmmyyyy(LAST_DAY)}.`));
    const sent = posts("/offboarding");
    assert.equal(sent.length, 1, `one confirm sent for two presses: ${JSON.stringify(sent)}`);
    assert.deepEqual([sent[0]!.status, sent[0]!.body.confirmed, typeof sent[0]!.body.actionId], [201, true, "string"]);
    assert.equal("generateLetter" in sent[0]!.body || "templateId" in sent[0]!.body, false, "the letter choice is the dialog's, not the offboarding's");
    assert.equal(posts("/letters").length, 1, "one letter made, after the confirm");
    const after = await state(leaver.id);
    assert.deepEqual([after.offboardings, after.checklist, (after.employee as { employment_state: string }).employment_state], [1, 6, "LEAVING"]);
  });

  console.log("4. Cancel offboarding (started by mistake):");
  await check("its dialog says what goes back; confirmed, the profile is Active again and the toast says so", async () => {
    const leaving = await api("GET", `/api/employees/${leaver.id}`);
    await mount(React.createElement(CancelOffboardingAction, { employee: leaving }));
    await press(await waitFor("Cancel offboarding", () => button("button-cancel-offboarding")));
    const lines = await waitFor("the resignation letter and property in the cancellation summary", () => {
      const list = byTestId("list-cancel-offboarding");
      const summary = list?.textContent ?? "";
      return summary.includes("unsigned resignation letter") && summary.includes("Company property") && list;
    });
    const said = (lines.textContent ?? "").replace(/\s+/g, " ");
    assert.ok(page().includes("Cancel this offboarding?"));
    assert.ok(said.includes("Status back to Active; the last working day, reason and notice date are cleared."), said);
    assert.ok(said.includes("The unsigned resignation letter is withdrawn; its signing link stops working."), said);
    assert.ok(said.includes("Company property return dates are set back."), said);
    assert.ok(said.includes("The activity log keeps a record of the offboarding and of this cancellation."), said);
    assert.equal((byTestId("input-cancel-offboarding-reason") as HTMLInputElement).value, "Started by mistake");
    assert.deepEqual(writes, [], "opening the dialog sends nothing");
    await press(button("button-confirm-cancel-offboarding")!);
    await waitFor("the toast", () => shown()?.title === "Offboarding cancelled");
    assert.equal(shown()!.description, `${NAME} is active again.`);
    const sent = posts("/offboarding/cancel");
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0]!.status, sent[0]!.body.confirmed, sent[0]!.body.reason], [200, true, "Started by mistake"]);
    const after = await state(leaver.id);
    assert.deepEqual([after.offboardings, after.checklist, after.employee], [0, 0, before.employee]);
  });

  console.log("5. a manager without the termination right:");
  await check("the Type list shows Termination (needs an admin), disabled", async () => {
    cookie = managerCookie;
    const seen = await api("GET", `/api/employees/${other.id}`);
    await mount(offboardDialog(seen));
    const option = await waitFor("the termination option", () => doc.querySelector('select option[value="termination"]') as HTMLOptionElement | null);
    await waitFor("the manager's own words", () => (option.textContent ?? "").includes("needs an admin") ? option : null);
    assert.equal(option.textContent, "Termination (needs an admin)");
    assert.equal(option.disabled, true);
    cookie = adminCookie;
  });

  console.log("6. the last-day change asks first:");
  await check("its lines name what the change does; Keep sends nothing", async () => {
    const offboarded = await api("POST", `/api/employees/${other.id}/offboarding`, {
      offboardingType: "resignation", reasonCode: "personal_reasons", lastWorkingDay: plus(10), confirmed: true,
    });
    assert.ok(offboarded.id);
    const leaving = await api("GET", `/api/employees/${other.id}`);
    const confirmed: string[] = [];
    function Host() {
      const [open, setOpen] = React.useState(true);
      return React.createElement(LastWorkingDayChangeDialog, {
        open, onOpenChange: setOpen, employee: leaving, fromDay: plus(10), toDay: plus(-1), pending: false,
        onConfirm: () => confirmed.push("confirmed"),
      });
    }
    await mount(React.createElement(Host));
    await waitFor("the question", () => page().includes("Change the last working day?"));
    const said = (byTestId("list-last-day-change")?.textContent ?? "").replace(/\s+/g, " ");
    assert.ok(page().includes(`From ${ddmmyyyy(plus(10))} to ${ddmmyyyy(plus(-1))}.`), page().slice(0, 300));
    assert.ok(said.includes(`Shifts after ${ddmmyyyy(plus(-1))} are removed (single shifts they are invited to stay).`), said);
    assert.ok(said.includes("The employment ends now: Resigned. From tomorrow the login opens My pay only and the face no longer clocks in."), said);
    await press(button("button-keep-last-working-day")!);
    await waitFor("the question closed", () => !page().includes("Change the last working day?"));
    assert.deepEqual([writes, confirmed], [[], []]);
  });
  await check("a Left profile moved to a later day: the login opens again, the status stays Resigned (no promise of work)", async () => {
    const left = { ...(await api("GET", `/api/employees/${other.id}`)), status: "resigned", employmentState: "LEFT" };
    function Host() {
      const [open, setOpen] = React.useState(true);
      return React.createElement(LastWorkingDayChangeDialog, {
        open, onOpenChange: setOpen, employee: left, fromDay: plus(-2), toDay: plus(3), pending: false, onConfirm: () => undefined,
      });
    }
    await mount(React.createElement(Host));
    const said = (await waitFor("the lines", () => byTestId("list-last-day-change"))).textContent!.replace(/\s+/g, " ");
    assert.ok(said.includes(`The login opens the whole app again until ${ddmmyyyy(plus(3))}; the status stays Resigned.`), said);
    assert.equal(/work again/i.test(said), false, said);
    assert.deepEqual(writes, []);
  });

  console.log("7. the profile page:");
  await check("the general save sends no offboarding field; the last day's save, the document bin and Cancel offboarding are wired", () => {
    const editor = readFileSync(join(APP_DIR, "client", "src", "pages", "employee-editor-page.tsx"), "utf8");
    const at = editor.indexOf("mutationFn: async (data: EmployeeFormData) => {\n      // SCRUM-1091");
    assert.ok(at > 0, "the profile's general save");
    const update = editor.slice(at, editor.indexOf("const updatePersonalMutation", at));
    assert.match(update, /const \{ status: _status, endReason: _endReason, lastWorkingDay: _lastWorkingDay, \.\.\.profile \} = data;/);
    assert.match(update, /\.\.\.profile,/);
    assert.doesNotMatch(update, /\.\.\.data,/);
    assert.match(editor, /onClick=\{\(\) => setLastDayConfirmOpen\(true\)\}\s*data-testid="button-save-last-working-day"/);
    assert.match(editor, /onConfirm=\{\(\) => updateOffboardingMutation\.mutate\(\{ lastWorkingDay: editLastDayValue, confirmed: true \}\)\}/);
    assert.match(editor, /onClick=\{\(\) => setDocumentToDelete\(\{ id: doc\.id, fileName: doc\.fileName \}\)\}/);
    assert.match(editor, /<CancelOffboardingAction employee=\{employee\} \/>/);
    assert.match(editor, /<OffboardingStatusBadge employee=\{employee\} isResigning=\{!!isResigning\} \/>/);
    const modal = readFileSync(join(APP_DIR, "client", "src", "components", "offboarding-modal.tsx"), "utf8");
    assert.equal((modal.match(/apiRequest\("POST", `\/api\/employees\/\$\{employee\.id\}\/offboarding`/g) ?? []).length, 1, "one place starts an offboarding");
    assert.match(modal, /<form onSubmit=\{form\.handleSubmit\(toLetter\)\}/);
  });

  console.log("8. closing while the confirm is on its way:");
  /** Fills a termination up to step 3 and ticks the box; `letter` chooses the letter step's option. */
  const toConfirm = async (seen: unknown, letter: "make" | "none") => {
    await mount(offboardDialog(seen));
    await waitFor("the dialog's Next", () => button("button-offboarding-next"));
    await choose("termination");
    await choose("misconduct");
    await pickDay("input-last-working-day", plus(7));
    await press(button("button-offboarding-next")!);
    await press(await waitFor(`the letter choice ${letter}`, () => byTestId(`radio-letter-${letter}`)));
    await press(button("button-offboarding-letter-next")!);
    await waitFor("step 3", () => byTestId("offboarding-summary"));
    assert.match(byTestId("summary-type")!.textContent ?? "", /Termination/);
    await press(byTestId("checkbox-offboarding-checked")!);
    await waitFor("Confirm enabled", () => !button("button-confirm-offboarding")!.disabled);
  };
  /** Presses Confirm with the server's answer held back, then tries Escape, the X and Back. */
  const confirmThenTryToLeave = async () => {
    let release: () => void = () => undefined;
    hold = { path: /\/offboarding$/, until: new Promise<void>((resolve) => { release = resolve; }) };
    const closedBefore = closed.length;
    await press(button("button-confirm-offboarding")!);
    await waitFor("the confirm on its way", () => button("button-offboarding-review-back")?.disabled);
    await key(doc, "Escape");
    const x = [...doc.querySelectorAll('[role="dialog"] button')].find((b) => (b.textContent ?? "").trim() === "Close") as HTMLElement | undefined;
    assert.ok(x, "the dialog's X");
    await press(x);
    await press(button("button-offboarding-review-back")!);
    await settle(100);
    assert.equal(page().includes("Discard this offboarding?"), false, "no discard prompt while it is on its way");
    assert.equal(page().includes("Nothing has been saved"), false);
    assert.equal(closed.length, closedBefore, "the dialog stayed open");
    assert.ok(byTestId("offboarding-summary"), "still on step 3");
    assert.equal(button("button-offboarding-review-back")!.disabled, true, "Back is held");
    assert.equal(posts("/offboarding").length, 0, "the confirm is still held back");
    hold = null;
    release();
    await waitFor("the Done screen", () => byTestId("badge-offboarding-confirmed"));
  };
  let held: { id: string; userId: string; asset: string } | null = null;
  await check("a termination with No letter now: Escape, the X and Back do nothing until the answer; then confirmed, and no letter made", async () => {
    held = await person("held");
    await toConfirm(await api("GET", `/api/employees/${held.id}`), "none");
    await confirmThenTryToLeave();
    const sent = posts("/offboarding");
    assert.equal(sent.length, 1, JSON.stringify(sent));
    assert.deepEqual([sent[0]!.status, sent[0]!.body.offboardingType, sent[0]!.body.reasonCode], [201, "termination", "misconduct"]);
    assert.equal(posts("/letters").length, 0, "No letter now: no letter");
    assert.equal(byTestId("input-signing-link"), null);
    const [row] = await q<{ offboarding_type: string; employment_state: string }>("select offboarding_type, employment_state from employees where id = $1", [held.id]);
    assert.deepEqual(row, { offboarding_type: "TERMINATION", employment_state: "LEAVING" });
    assert.equal(Number((await q<{ n: string }>("select count(*) as n from employee_letters where employee_id = $1", [held.id]))[0]!.n), 0);
  });
  await check("a termination with a letter: the same hold, then one termination letter, the type chosen at the press", async () => {
    const withLetter = await person("held-letter");
    await toConfirm(await api("GET", `/api/employees/${withLetter.id}`), "make");
    await confirmThenTryToLeave();
    await waitFor("the signing link", () => byTestId("input-signing-link"));
    const letters = posts("/letters");
    assert.equal(letters.length, 1, JSON.stringify(letters));
    assert.deepEqual([letters[0]!.status, letters[0]!.body.letterType], [201, "termination"]);
    const stored = await q<{ letter_type: string }>("select letter_type from employee_letters where employee_id = $1", [withLetter.id]);
    assert.deepEqual(stored, [{ letter_type: "termination" }]);
  });

  console.log("9. the Offboarding section's Status, and an old offboarding:");
  await check("working out the notice: Leaving Â· Termination on the last day; once left: Resigned", async () => {
    const leavingNow = await api("GET", `/api/employees/${held!.id}`);
    await mount(React.createElement(OffboardingStatusBadge, { employee: leavingNow, isResigning: false }));
    assert.equal(byTestId("text-offboarding-status")!.textContent, `Leaving Â· Termination on ${ddmmyyyy(plus(7))}`);
    await mount(React.createElement(OffboardingStatusBadge, {
      employee: { ...leavingNow, status: "resigned", employmentState: "LEFT" }, isResigning: true,
    }));
    assert.equal(byTestId("text-offboarding-status")!.textContent, "Resigned");
  });
  await check("an offboarding recorded more than 30 days ago: no Cancel offboarding, the reason in words", async () => {
    const longAgo = await person("long-ago");
    const offboarded = await api("POST", `/api/employees/${longAgo.id}/offboarding`, {
      offboardingType: "resignation", reasonCode: "personal_reasons", lastWorkingDay: plus(5), confirmed: true,
    });
    await q("update employee_offboarding set created_at = created_at - interval '31 days' where id = $1", [offboarded.id]);
    await mount(React.createElement(CancelOffboardingAction, { employee: await api("GET", `/api/employees/${longAgo.id}`) }));
    const line = await waitFor("the too-old line", () => byTestId("text-cancel-offboarding-too-old"));
    assert.equal(line.textContent, "This offboarding is older than 30 days; use Onboard Again to keep them on.");
    assert.equal(button("button-cancel-offboarding"), null);
    assert.deepEqual(writes, []);
  });

  console.log(`offboarding-confirm-ui.check: ${checks} checks passed`);
} catch (err) {
  console.error("offboarding-confirm-ui.check FAILED:", err);
  process.exitCode = 1;
} finally {
  if (root) {
    try { await act(async () => root.unmount()); } catch { /* the screen is already down */ }
  }
  if (host) host.remove();
  for (const child of children) {
    if (process.platform === "win32" && child.pid) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
  }
  await pool.end();
}
process.exit(process.exitCode ?? 0);
