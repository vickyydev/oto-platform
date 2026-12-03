// SCRUM-1136: builds the BEO record for the browser with every answer local and invented (the
// ZZ TEST Mila party), serves it, opens each edit window and a new party's step, opens the time
// picker on a box and takes a picture of it at the given widths, with the boxes measured. Usage:
//   node look.mjs <worktree> <outdir>
/* global process, URL, console, document, innerWidth, innerHeight, getComputedStyle -- a Node script; the page's globals are read inside the page Playwright drives */
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, extname } from "node:path";

const [, , worktree, outDir] = process.argv;
const APP = join(worktree, "apps", "oto-app") + "/";
const req = createRequire(APP + "package.json");
const esbuild = req("esbuild");
const pw = createRequire(join(worktree, "apps", "pos", "package.json"))("@playwright/test");
mkdirSync(outDir, { recursive: true });

const entry = `
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './client/src/lib/queryClient';
import { AuthContext } from './client/src/hooks/use-auth';
import { BeoRecord } from './client/src/components/beo/record/BeoRecord';
import { beoAllergyOf } from './shared/beoAllergy';
import { buildBeoProgramme } from './shared/beoProgramme';

const ID = '11111111-1111-4111-8111-000000001136';
const USER = { id: 'u-1136', email: 'zz@example.com', fullName: 'ZZ TEST manager', role: 'manager', tenantId: 't', isActive: true, hasAllBranchesAccess: true, allowedBranchIds: ['park'] };
const q = new URLSearchParams(location.search);
try { localStorage.clear(); } catch {}
const lines = (list) => list.map(([id, itemName, quantity]) => ({ id, itemName, quantity, source: 'additional', productCode: 'ZZ-' + id, price: 120, chargeApproved: true }));
const party = {
  id: ID, title: 'ZZ TEST Mila turns 6', eventType: 'birthday', status: 'upcoming', branchId: 'park', eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00',
  childName: 'ZZ TEST Mila', kidTurningAge: 6, numChildren: 12, numAdults: 10, bookingName: 'ZZ TEST Family', locationId: null, locationText: 'Party Room A', location: null,
  allergiesNotes: 'One child is allergic to peanuts.', specialRequests: null,
  inboxConversationId: null, beoStepsDoneAt: q.get('steps') ? null : '2026-12-01T00:00:00.000Z', createdAt: '2026-12-02T08:40:00.000Z', updatedAt: '2026-12-02T08:42:00.000Z',
  branch: { name: 'ZZ TEST park', timezone: 'Asia/Bangkok' },
  partyHost: { assignmentMode: 'INDIVIDUAL', assignedEmployeeId: 'e1', assignedEmployeeName: 'ZZ Host A' },
  kitchenPlan: { foodRequired: true, kitchenNotes: 'Cut the grapes in half.', setMenuEnabled: false, menus: { adultsMode: 'own', adultsDiffer: true, kids: lines([['k1', 'Margherita', 2], ['k2', 'Chicken Fried Rice', 3]]), adults: lines([['a1', 'Pad Thai', 4]]), kidsFoodTime: '14:45', adultsFoodTime: '15:30' }, cakeMode: 'EXTERNAL', cakeTime: '16:00', cakeNotes: 'Candles', cakeQuantity: 1 },
  barPlan: { serviceTime: '14:30', items: lines([['b1', 'Lemonade', 6]]) },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: '13:30', responsible: 'ZZ TEST Host A', responsibleId: 'e1', responsibleType: 'employee', simplifiedTasks: [{ id: 't1', itemLabel: 'Balloon arch' }] } },
  packageSnapshot: { templateId: 'p-1', packageName: 'ZZ TEST Gold Birthday', kidsIncluded: 12, adultsIncluded: 4, slipsTime: '11:00', items: [] },
  partyDetails: null, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], oneDeposit: { amountThb: 0, date: null },
  partVersions: { event: 'e'.repeat(64), food: 'f'.repeat(64), notes: 'n'.repeat(64), programme: 'p'.repeat(64) },
};
party.allergy = beoAllergyOf({ allergiesNotes: party.allergiesNotes });
const activities = [
  { id: 'a1a1a1a1-0000-4000-8000-000000001136', customName: 'ZZ TEST Magician', startTime: '15:00', notes: null, outsideCompany: true, people: [], peopleEntries: [] },
  { id: 'b2b2b2b2-0000-4000-8000-000000001136', customName: 'ZZ TEST Treasure hunt', startTime: '16:20', notes: null, outsideCompany: false, people: [], peopleEntries: [] },
];
const programme = () => ({ version: party.partVersions.programme, partVersions: party.partVersions, programme: buildBeoProgramme({ startTime: party.startTime, endTime: party.endTime, suppressedSources: [], setupPlan: party.setupPlan, kitchenPlan: party.kitchenPlan, barPlan: party.barPlan, activities, rows: [], billedShows: [] }) });
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
  const p = url.pathname;
  if (p === '/api/user') return json(USER);
  if (p === '/api/admin/event-statuses') return json([{ id: 's', name: 'Upcoming', value: 'upcoming' }]);
  if (p === '/api/beo/party-hosts') return json({ source: 'employee', items: [{ id: 'e1', fullName: 'ZZ TEST Host A', nickname: 'ZZ Host A' }] });
  if (p === '/api/beo/roles') return json([{ id: 'r1', name: 'ZZ TEST Animator' }]);
  if (p === '/api/beo/till-menu') return json({ parks: [{ parkId: 'park', parkName: 'ZZ TEST park', status: 'ok', message: null, items: [], readAt: new Date().toISOString() }] });
  if (p === '/api/departments') return json([{ id: 'd1', name: 'ZZ TEST Kitchen' }]);
  if (p === '/api/beo/locations') return json([{ id: 'loc-a', name: 'Party Room A' }]);
  if (p === '/api/beo/birthday-packages') return json([{ id: 'p-1', name: 'ZZ TEST Gold Birthday', isActive: true, kidsIncluded: 12, adultsIncluded: 4 }]);
  const b = /^\\/api\\/events\\/[^/]+\\/beo(\\/.*)?$/.exec(p);
  if (b) {
    const rest = b[1] || '';
    if (rest === '') return json(party);
    if (rest === '/steps') return json({ open: true, beoStepsDoneAt: null, saved: [] });
    if (rest === '/programme') return json(programme());
    if (rest === '/till-billing') return json({ status: 'ok', billing: { eventId: ID, state: 'no_quote', settlement: null, quote: null, noQuote: { code: 'PARTY_NO_PACKAGE', message: 'ZZ TEST: no quote' }, additionalBills: [], beoLines: [] }, readAt: new Date().toISOString() });
    if (rest === '/deposit-request') return json({ status: 'ok', readAt: new Date().toISOString(), answer: { eventId: ID, hasConversation: false, current: null, history: [] } });
    return json([]);
  }
  return json([]);
};
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
createRoot(document.getElementById('root')).render(
  React.createElement(QueryClientProvider, { client: queryClient },
    React.createElement(AuthContext.Provider, { value: auth },
      React.createElement(BeoRecord, { eventId: ID, onClose: () => {}, setGuard: () => {} }))));
`;

const result = await esbuild.build({
  absWorkingDir: APP,
  bundle: true,
  platform: "browser",
  format: "esm",
  write: false,
  tsconfig: APP + "tests/tsconfig.jsx.json",
  define: { "import.meta.env": '{"DEV":false,"PROD":true,"MODE":"production"}', "process.env.NODE_ENV": '"production"' },
  logLevel: "error",
  stdin: { resolveDir: APP, loader: "tsx", contents: entry },
});
const bundle = result.outputFiles[0].text;
const html = `<!doctype html><html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;background:#F4F5F7;font-family:system-ui}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0}</style></head><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>`;
const PUBLIC = join(APP, "client", "public");
const server = createServer((r, s) => {
  const u = new URL(r.url, "http://x");
  if (u.pathname === "/bundle.js") { s.writeHead(200, { "content-type": "text/javascript" }); s.end(bundle); return; }
  const file = join(PUBLIC, u.pathname);
  if (u.pathname.startsWith("/beo-record/") && existsSync(file)) { s.writeHead(200, { "content-type": extname(file) === ".woff2" ? "font/woff2" : "application/octet-stream" }); s.end(readFileSync(file)); return; }
  s.writeHead(200, { "content-type": "text/html" }); s.end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await pw.chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });

const tid = (id) => `[data-testid="${id}"]`;
/** Opens a part's window from the record. */
const openWindow = async (page, part) => {
  await page.click(tid(`beo-record-part-${part}`));
  await page.click(tid(`beo-record-edit-${part}`));
  await page.waitForSelector(tid(`beo-window-${part}`));
  if (part === "programme") await page.waitForSelector(tid("pw-rows"));
  await page.waitForTimeout(400);
};
/** Brings a box to the foot of its scrolling body (where the panel must flip above it). */
const toFoot = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  const body = el.closest(".br-win-body, .br-step-scroll");
  const b = body.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  body.scrollTop += r.bottom - (b.bottom - 8);
}, selector);
const shots = [
  // [name, width, height, query, open(page) -> the box's selector]
  ["1440-food-served", 1440, 900, "", async (page) => { await openWindow(page, "food"); return '[data-testid="fw-kids-time"]'; }],
  ["1440-food-cake-at-foot", 1440, 900, "", async (page) => { await openWindow(page, "food"); await toFoot(page, tid("fw-cake-time")); return tid("fw-cake-time"); }],
  ["1440-event-start", 1440, 900, "", async (page) => { await openWindow(page, "event"); return tid("ew-start"); }],
  ["1440-programme-row", 1440, 900, "", async (page) => { await openWindow(page, "programme"); return `${tid("pw-row")}[data-key="cake"] ${tid("pw-row-time")}`; }],
  ["1440-programme-add", 1440, 900, "", async (page) => { await openWindow(page, "programme"); return tid("pw-add-time"); }],
  ["1440-step-event-end", 1440, 1000, "steps=1", async (page) => { await page.waitForSelector(tid("ew-end")); return tid("ew-end"); }],
  ["1024-food-setup", 1024, 768, "", async (page) => { await openWindow(page, "food"); await toFoot(page, tid("fw-ready-by")); return tid("fw-ready-by"); }],
  ["1024-step-event-start", 1024, 768, "steps=1", async (page) => { await page.waitForSelector(tid("ew-start")); return tid("ew-start"); }],
  ["820-food-served", 820, 1180, "", async (page) => { await openWindow(page, "food"); return tid("fw-adults-time"); }],
  ["820-event-end", 820, 1180, "", async (page) => { await openWindow(page, "event"); return tid("ew-end"); }],
  ["820-programme-row", 820, 1180, "", async (page) => { await openWindow(page, "programme"); return `${tid("pw-row")}[data-key="entertainment::b2b2b2b2-0000-4000-8000-000000001136"] ${tid("pw-row-time")}`; }],
  ["820-step-event-start", 820, 1180, "steps=1", async (page) => { await page.waitForSelector(tid("ew-start")); return tid("ew-start"); }],
  // The keyboard: Tab to the clock button, Enter, then ArrowDown twice (the focus ring on the hour moved to).
  ["1440-event-start-keyboard", 1440, 900, "keyboard", async (page) => { await openWindow(page, "event"); return tid("ew-start"); }],
  // A wrong time typed: the window's mark with the button inside the box (no picker opened).
  ["1440-food-wrong-typed", 1440, 900, "", async (page) => {
    await openWindow(page, "food");
    await page.fill(tid("fw-bar-time"), "25:00");
    await page.click(tid("fw-kitchen-notes"));
    return null;
  }],
  // A phone opens only the allergy and the kitchen notes (D3): no time box to pick.
  ["390-phone-food-sheet", 390, 844, "", async (page) => {
    await page.waitForSelector(tid("beo-record"));
    return null;
  }],
];
const report = [];
for (const [name, width, height, query, open] of shots) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${origin}/?${query === "keyboard" ? "" : query}`);
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.fonts.ready);
  const box = await open(page);
  let measured = { boxes: await page.evaluate(() => document.querySelectorAll(".br-tf").length) };
  if (box) {
    const before = await page.evaluate((sel) => { const r = document.querySelector(sel).parentElement.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }, box);
    if (query === "keyboard") {
      // From the box, Tab reaches its clock button; Enter opens; the arrows move.
      await page.focus(box);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".br-tp");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
    } else {
      // The clock button inside the box (a mouse press: the panel takes the focus on its marked hour).
      await page.click(`${box} ~ button`);
      await page.waitForSelector(".br-tp");
    }
    await page.waitForTimeout(500);
    measured = await page.evaluate(([sel, before]) => {
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom), right: Math.round(b.right) }; };
      const input = document.querySelector(sel);
      const field = input.parentElement;
      const panel = document.querySelector(".br-tp");
      // The window (or, in a step, the record) the panel is drawn in: the dialog holding the panel's wrapper.
      // (The panel itself is a dialog too, so it is looked for from the wrapper's parent.)
      const layer = panel.closest("[data-radix-popper-content-wrapper]").parentElement.closest('[role="dialog"]');
      const marked = panel.querySelector('[data-testid="tp-hour"][aria-selected="true"]');
      const hours = panel.querySelector('[data-testid="tp-hours"]');
      const f = r(field), p = r(panel), l = r(layer), m = r(marked), h = r(hours);
      const rows = [...document.querySelectorAll(".br-pw-row")].map((x) => Math.round(x.getBoundingClientRect().height));
      // Drawn on top: the point near each of the panel's corners shows the panel, not the body, footer or scrim.
      const onTop = [[p.x + 6, p.y + 6], [p.right - 6, p.y + 6], [p.x + 6, p.bottom - 6], [p.right - 6, p.bottom - 6]].every(([x, y]) => panel.contains(document.elementFromPoint(x, y)));
      return {
        fieldBefore: before, field: f, panel: p, layer: l,
        layerIs: layer.getAttribute("data-testid"),
        flipped: p.bottom <= f.y,
        insideLayer: p.x >= l.x && p.right <= l.right && p.y >= l.y && p.bottom <= l.bottom,
        onTop,
        insideScreen: p.x >= 0 && p.right <= innerWidth && p.y >= 0 && p.bottom <= innerHeight,
        markedHour: marked?.getAttribute("data-value") ?? null,
        markedShown: !!m && m.y >= h.y && m.bottom <= h.bottom,
        focused: document.activeElement?.getAttribute("data-value") ?? document.activeElement?.getAttribute("data-testid") ?? null,
        programmeRows: rows.length ? [...new Set(rows)] : null,
        inputPadding: getComputedStyle(input).padding,
        scrollW: document.documentElement.scrollWidth,
      };
    }, [box, before]);
  }
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  report.push({ shot: name, errors, ...measured });
  await page.close();
}

// The earlier proofs' window steps, as they type into these boxes on staging (fill, blur, Tab), run here on
// this build: the box answers as it did, and no picker opens.
const replays = [];
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${origin}/`);
  await page.waitForTimeout(1200);
  const panelOpen = () => page.evaluate(() => !!document.querySelector(".br-tp"));
  const attrs = (id) => page.evaluate((sel) => { const el = document.querySelector(sel); return el && { tag: el.tagName, id: el.id || null, aria: el.getAttribute("aria-label"), placeholder: el.getAttribute("placeholder"), inputmode: el.getAttribute("inputmode"), cls: el.className }; }, tid(id));
  // SCRUM-1095 (06-d-move-all): the start filled and left asks D25's question.
  await openWindow(page, "event");
  const startAttrs = await attrs("ew-start");
  await page.getByTestId("ew-start").fill("15:00");
  await page.getByTestId("ew-start").blur();
  await page.getByTestId("ew-move-question").waitFor({ timeout: 10000 });
  replays.push({ from: "SCRUM-1095 06-d-move-all", box: "ew-start", attrs: startAttrs, question: (await page.getByTestId("ew-move-question").innerText()).replace(/\s+/g, " ").trim(), questions: await page.getByTestId("ew-move-question").count(), panelOpen: await panelOpen() });
  // SCRUM-1101 (03-event-and-allergy): the end filled.
  await page.getByTestId("ew-end").fill("17:30");
  replays.push({ from: "SCRUM-1101 03-event-and-allergy", box: "ew-end", attrs: await attrs("ew-end"), value: await page.getByTestId("ew-end").inputValue(), panelOpen: await panelOpen() });
  // Typed as a person types (1445, then Tab): written as 14:45 on leaving.
  await page.getByTestId("ew-end").fill("");
  await page.getByTestId("ew-end").pressSequentially("1745");
  await page.keyboard.press("Tab");
  replays.push({ from: "typed 1745 then Tab", box: "ew-end", value: await page.getByTestId("ew-end").inputValue(), focusAfterTab: await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), panelOpen: await panelOpen() });
  await page.getByTestId("beo-window-cancel").click();
  await page.waitForTimeout(400);
  if (await page.getByTestId("beo-record-leave-discard").count()) await page.getByTestId("beo-record-leave-discard").click();
  await page.waitForTimeout(400);
  // SCRUM-1101 (05c-change-setup) and SCRUM-1132 (04-food-window): Ready by filled then Tab; the adults' time filled and left.
  await openWindow(page, "food");
  const readyAttrs = await attrs("fw-ready-by");
  await page.getByTestId("fw-ready-by").fill("14:30");
  await page.getByTestId("fw-ready-by").press("Tab");
  replays.push({ from: "SCRUM-1101 05c-change-setup", box: "fw-ready-by", attrs: readyAttrs, value: await page.getByTestId("fw-ready-by").inputValue(), focusAfterTab: await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), panelOpen: await panelOpen() });
  const adultsAttrs = await attrs("fw-adults-time");
  await page.getByTestId("fw-adults-time").fill("15:45");
  await page.getByTestId("fw-adults-time").blur();
  replays.push({ from: "SCRUM-1132 04-food-window", box: "fw-adults-time", attrs: adultsAttrs, value: await page.getByTestId("fw-adults-time").inputValue(), changed: await page.getByTestId("beo-record-part-food").innerText(), panelOpen: await panelOpen() });
  // The panel open, then the window's body scrolled until the box has left its view: it closes with no change.
  await page.click(`${tid("fw-kids-time")} ~ button`);
  await page.waitForSelector(".br-tp");
  const panelY = () => page.evaluate(() => { const p = document.querySelector(".br-tp"); return p ? Math.round(p.getBoundingClientRect().y) : null; });
  const scrollBody = (to) => page.evaluate((at) => { const body = document.querySelector('[data-testid="beo-window-food"] .br-win-body'); body.scrollTop = at === "end" ? body.scrollHeight : body.scrollTop + at; }, to);
  const y0 = await panelY();
  await scrollBody(40);
  await page.waitForTimeout(300);
  const followed = { scrolledBy: 40, y0, y1: await panelY(), open: await panelOpen() };
  await scrollBody("end");
  await page.waitForTimeout(300);
  replays.push({ from: "the body scrolled with the panel open", box: "fw-kids-time", followedWhileShown: followed, openAfterBoxLeft: await panelOpen(), value: await page.getByTestId("fw-kids-time").inputValue() });
  await page.screenshot({ path: join(outDir, "1440-food-scrolled-away.png") });
  await page.getByTestId("beo-window-cancel").click();
  await page.waitForTimeout(400);
  if (await page.getByTestId("beo-record-leave-discard").count()) await page.getByTestId("beo-record-leave-discard").click();
  await page.waitForTimeout(400);
  // SCRUM-1096 (03-window): the new moment's time filled, a name, Add.
  await openWindow(page, "programme");
  const addAttrs = await attrs("pw-add-time");
  await page.getByTestId("pw-add-time").fill("16:00");
  await page.getByTestId("pw-add-name").fill("Birthday cake");
  await page.getByTestId("pw-add").click();
  await page.getByTestId("pw-add-same").waitFor({ timeout: 10000 });
  replays.push({ from: "SCRUM-1096 03-window", box: "pw-add-time", attrs: addAttrs, offer: (await page.getByTestId("pw-add-same").innerText()).replace(/\s+/g, " ").trim(), panelOpen: await panelOpen() });
  replays.push({ errors });
  await page.close();
}
// An upright tablet with a touch screen (820 × 1180, touch): a tap on the box opens the picker and the box
// takes no focus (so no keypad); a choice by touch leaves the focus on the clock button; a tap while it is open types.
{
  const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${origin}/`);
  await page.waitForTimeout(1200);
  await openWindow(page, "food");
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.getAttribute("data-value") ?? document.activeElement?.tagName);
  await page.getByTestId("fw-adults-time").tap();
  await page.waitForTimeout(300);
  const opened = { open: await page.evaluate(() => !!document.querySelector(".br-tp")), focus: await focused() };
  await page.locator('.br-tp [data-testid="tp-hour"][data-value="16"]').tap();
  await page.locator('.br-tp [data-testid="tp-minute"][data-value="10"]').tap();
  await page.waitForTimeout(300);
  const chosen = { value: await page.getByTestId("fw-adults-time").inputValue(), open: await page.evaluate(() => !!document.querySelector(".br-tp")), focus: await focused() };
  await page.getByTestId("fw-adults-time").tap();
  await page.waitForTimeout(300);
  await page.getByTestId("fw-adults-time").tap();
  await page.waitForTimeout(300);
  const typing = { open: await page.evaluate(() => !!document.querySelector(".br-tp")), focus: await focused() };
  replays.push({ from: "touch at 820", box: "fw-adults-time", opened, chosen, typing, errors });
  await context.close();
}
report.push({ replays });
await browser.close();
server.close();
writeFileSync(join(outDir, "boxes.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
