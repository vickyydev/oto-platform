// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them, and presses its buttons.
//
// SCRUM-1116 — NOTHING REACHES A FAMILY ON ONE CLICK, on the record:
//
//   1. "Send the menu link" opens the window: who receives it (name · channel · the end of the
//      number) and the exact words, read from the preview; nothing is posted until Send; Cancel
//      and Escape post nothing and give the focus back to the button; Send posts ONCE, even on a
//      double click, with the preview's fingerprint;
//   2. a press the server refuses because what it would send changed: the window shows the new
//      preview with "This changed since you looked. Look again.", and Send posts the new
//      fingerprint;
//   3. a preview refused (no chat): its words in the window, and no Send;
//   4. Money: Resend shows the words as they go again; "Cancel the request" asks "Cancel the
//      request for ฿3,000?" with what the family is told; Keep it posts nothing;
//   5. on a phone the same window, from the same buttons.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-send-window-ui.check.ts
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
/** The width the record reads: "wide" by default, a phone when asked. */
let phoneWidth = false;
win.matchMedia = (query: string) => ({ matches: phoneWidth && /max-width/.test(query), media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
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
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-send-window-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-send-window-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord } = compiled.exports;

// ─── The party and the server, as the record sees them ──────────────────────

const PARK = "33333333-3333-4333-8333-000000001116";
const EVENT = "11111111-1111-4111-8111-000000001116";
const REQUEST = "22222222-2222-4222-8222-000000001116";
const MANAGER = { id: "44444444-4444-4444-8444-000000001116", email: "zz-test-1116@example.com", fullName: "ZZ TEST Manager", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const PARTY = {
  id: EVENT, tenantId: "t", branchId: PARK, eventType: "birthday", status: "confirmed", createdAt: "2026-11-22T03:00:00.000Z", updatedAt: "2026-12-01T08:42:00.000Z",
  branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" }, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [],
  partVersions: { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) },
  title: "ZZ TEST send window party", eventDate: "2026-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Child", kidTurningAge: 6, numChildren: 12, numAdults: 10,
  bookingName: "ZZ TEST Family", inboxConversationId: "conv-1116", beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
  partyHost: { assignedEmployeeId: "emp-a", assignedEmployeeName: "ZZ TEST Host A" }, location: { name: "Party Room A" }, locationId: "loc-a",
  kitchenPlan: null, barPlan: null, setupPlan: null, packageSnapshot: null, partyDetails: null,
  oneDeposit: { amountThb: 0, date: null }, allergy: beoAllergyOf({}),
};
const READ_AT = new Date().toISOString();
const openRequest = {
  id: REQUEST, eventId: EVENT, conversationId: "conv-1116", amountSatang: 300_000, currency: "THB", state: "requested", paymentLink: "https://pay.zz-test.example/hosted/abc",
  linkExpiresAt: "2026-12-05T08:02:00.000Z", invoiceNo: "ZZ1116", requestedAt: "2026-12-02T08:02:00.000Z", remindedAt: null, handedOverAt: null, paidAt: null, closedAt: null,
  closeReason: null, depositBeforeSatang: null, depositAfterSatang: null, writeBack: null, requestLineStatus: "sent",
};
let current: Record<string, unknown> | null = openRequest;

const recipient = (name: string, ending: string) => ({ conversationId: "conv-1116", name, channel: "whatsapp", channelName: "WhatsApp", handleEnding: ending });
const MENU_WORDS = "Here is the link to choose the menu for your party on Saturday 12 December 2026: https://app.zz-test.example/menu-select/zz-token — pick what the children will enjoy\nand we will take care of the rest";
let menuPreview: Record<string, unknown> = {
  action: "menu_link", eventId: EVENT, amountSatang: null, requestId: null, fingerprint: "zz-fp-menu-1",
  recipient: recipient("ZZ TEST Family", "0001"),
  message: { text: MENU_WORDS, language: "en", templateKey: "party_menu_link", placeholders: [] },
};
let menuPreviewRefusal: { status: number; message: string } | null = null;
/** The Cancel request preview's refusal words, when it is refused. */
let cancelPreviewRefusal: string | null = null;
const RESEND_WORDS = "To confirm your party we kindly ask for a deposit of ฿3,000. You can pay it securely here: https://pay.zz-test.example/hosted/abc (valid until 5 Dec, 15:02).";
/** What the next press of the menu link answers, and a wait before it answers. */
let menuPress: () => Response = () => json({ conversationId: "conv-1116", messageId: "m1", language: "en", replayed: false });
let menuHold: Promise<void> | null = null;

type Asked = { method: string; path: string; body: Record<string, unknown> | null };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  asked.push({ method, path, body });
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Confirmed", value: "confirmed" }]);
  // The family's menu link as it stands (SCRUM-1095's familyLinks reads it before the window opens): the party has one.
  if (path === `/api/beo/set-menu-selections/${EVENT}` && method === "GET") return json({ eventId: EVENT, templateId: null, isSubmitted: false });
  const m = /^\/api\/events\/([^/]+)\/(.*)$/.exec(path);
  if (!m || m[1] !== EVENT) return json({ message: "Event not found" }, 404);
  const rest = m[2]!;
  if (rest === "beo" && method === "GET") return json(PARTY);
  if (rest === "beo/till-billing") return json({ status: "ok", billing: quoteAnswer(EVENT), readAt: READ_AT });
  if (rest === "beo/deposit-request" && method === "GET") return json({ status: "ok", readAt: READ_AT, answer: { eventId: EVENT, hasConversation: true, current, history: current ? [current] : [] } });
  if (rest === "beo/menu-link/preview") return menuPreviewRefusal ? json({ code: "PARTY_NO_CONVERSATION", message: menuPreviewRefusal.message }, menuPreviewRefusal.status) : json(menuPreview);
  if (rest === "beo/menu-link" && method === "POST") {
    if (menuHold) await menuHold;
    return menuPress();
  }
  if (rest === `beo/deposit-request/${REQUEST}/resend/preview`) {
    return json({ action: "deposit_resend", eventId: EVENT, amountSatang: 300_000, requestId: REQUEST, fingerprint: "zz-fp-resend", recipient: recipient("ZZ TEST Family", "0001"), message: { text: RESEND_WORDS, language: "en", templateKey: "party_deposit_request", placeholders: [] } });
  }
  if (rest === `beo/deposit-request/${REQUEST}/cancel/preview`) {
    if (cancelPreviewRefusal) return json({ code: "DEPOSIT_REQUEST_NOT_OPEN", message: cancelPreviewRefusal }, 409);
    return json({ action: "deposit_cancel", eventId: EVENT, amountSatang: 300_000, requestId: REQUEST, fingerprint: "zz-fp-cancel", recipient: recipient("ZZ TEST Family", "0001"), message: null });
  }
  if (rest === `beo/deposit-request/${REQUEST}/resend` && method === "POST") return json({ request: openRequest, replayed: false });
  if (rest === `beo/deposit-request/${REQUEST}/cancel` && method === "POST") {
    current = { ...openRequest, state: "cancelled", closeReason: "staff", closedAt: READ_AT, paymentLink: null };
    return json({ request: current, replayed: false });
  }
  if (rest === "beo/entertainment-items") return json([]);
  if (rest === "beo/timeline/built") return json({ rows: [], hidden: 0 });
  if (rest === "parent-portal-token" || rest === "guest-invite-token") return json({ error: "none" }, 404);
  if (rest === "rsvp-summary") return json({ total: 0, attending: 0, declined: 0, maybe: 0, totalKids: 0, totalAdults: 0 });
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 6) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const waitFor = async (what: string, find: () => boolean, rounds = 160) => {
  for (let i = 0; i < rounds; i++) {
    if (find()) return;
    await settle(1);
  }
  assert.fail(`not seen: ${what}`);
};
const textOf = (el: Element | null): string | null => (el ? (el.textContent ?? "").replace(/\s+/g, " ").trim() : null);
const press = async (id: string) => {
  const el = byTestId(id);
  assert.ok(el, `${id} is there`);
  await act(async () => { el.focus(); el.click(); });
  await settle(2);
};
const show = async (part: string) => {
  await press(`beo-record-part-${part}`);
  await waitFor(`the ${part} part`, () => !!byTestId(`beo-record-pane-${part}`));
};
const posts = (tail: string) => asked.filter((a) => a.method === "POST" && a.path === `/api/events/${EVENT}/${tail}`);
const windowRead = () => waitFor("the window's preview", () => !!byTestId("beo-send-window-message") || !!byTestId("beo-send-window-cancel-words") || !!byTestId("beo-send-window-unread"));

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
async function mount() {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  asked.length = 0;
  queryClient.clear();
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  const auth = { user: MANAGER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
  await act(async () => {
    root!.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth },
          React.createElement(BeoRecord, { eventId: EVENT, onClose: () => {}, setGuard: () => {} }))),
    );
  });
  await waitFor("the record read", () => !!textOf(byTestId("beo-record-title")));
}

// ─── 1. The menu link ───────────────────────────────────────────────────────

await check("Send the menu link opens the window: who and the exact words; Cancel and Escape post nothing and give the focus back", async () => {
  await mount();
  await show("family");
  await press("beo-record-family-menu-link");
  await windowRead();
  assert.equal(textOf(byTestId("beo-send-window-title")), "Send to the family?");
  assert.equal(textOf(byTestId("beo-send-window-to")), "ZZ TEST Family · WhatsApp · number ending 0001");
  assert.equal(byTestId("beo-send-window-message")!.textContent, MENU_WORDS, "the exact words, line breaks kept");
  assert.match(textOf(byTestId("beo-send-window"))!, /The assistant posts this in the family's chat\. It shows in the Inbox\./);
  // SCRUM-1116: the window carries the record's tones, so they hold over today's editor too.
  assert.ok([...doc.querySelectorAll("style")].some((s) => (s.textContent ?? "").includes(".beo-send .br-tone-amber{")), "the tones in the window's own style sheet");
  assert.ok(byTestId("beo-send-window-to")!.classList.contains("bsw-to"), "who receives it on the calm tint");
  assert.equal(doc.activeElement, byTestId("beo-send-window-cancel"), "Cancel has the focus, not Send");
  assert.equal(posts("beo/menu-link").length, 0, "nothing is posted until Send");
  await press("beo-send-window-cancel");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  assert.equal(posts("beo/menu-link").length, 0, "Cancel posts nothing");
  assert.equal(doc.activeElement, byTestId("beo-record-family-menu-link"), "the focus is back on the button");
  // Escape closes it too.
  await press("beo-record-family-menu-link");
  await windowRead();
  await act(async () => { doc.activeElement!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await waitFor("the window closed by Escape", () => !byTestId("beo-send-window"));
  assert.equal(posts("beo/menu-link").length, 0, "Escape posts nothing");
});

await check("Send posts ONCE, even on a double click, with the preview's fingerprint; the window closes and says so", async () => {
  let release: () => void = () => {};
  menuHold = new Promise<void>((r) => { release = r; });
  await press("beo-record-family-menu-link");
  await windowRead();
  const send = byTestId("beo-send-window-send") as HTMLButtonElement;
  await act(async () => { send.click(); send.click(); });
  await settle(2);
  assert.equal(send.disabled, true, "Send is off while it sends");
  assert.equal(textOf(send), "Sending…");
  await act(async () => { send.click(); send.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  release();
  menuHold = null;
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  const sent = posts("beo/menu-link");
  assert.equal(sent.length, 1, "one post for every click");
  assert.equal(sent[0]!.body!.previewFingerprint, "zz-fp-menu-1");
  assert.match(String(sent[0]!.body!.actionId), /^[0-9a-f-]{36}$/);
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "The menu link is in the family's chat.");
});

// ─── 2. What it would send changed ──────────────────────────────────────────

await check("a press refused because what it would send changed: the new preview and 'This changed since you looked. Look again.'; Send posts the new fingerprint", async () => {
  asked.length = 0;
  const relinked = { ...menuPreview, fingerprint: "zz-fp-menu-2", recipient: recipient("ZZ TEST Other Family", "0002") };
  let first = true;
  menuPress = () => {
    if (first) {
      first = false;
      return json({ code: "PARTY_SEND_CHANGED", message: "This changed since you looked. Look again.", preview: relinked }, 409);
    }
    return json({ conversationId: "conv-1116", messageId: "m2", language: "en", replayed: false });
  };
  await press("beo-record-family-menu-link");
  await windowRead();
  assert.equal(textOf(byTestId("beo-send-window-to")), "ZZ TEST Family · WhatsApp · number ending 0001");
  await press("beo-send-window-send");
  await waitFor("the new preview", () => textOf(byTestId("beo-send-window-to")) === "ZZ TEST Other Family · WhatsApp · number ending 0002");
  assert.equal(textOf(byTestId("beo-send-window-changed")), "This changed since you looked. Look again.");
  assert.equal(byTestId("beo-send-window-changed")!.getAttribute("data-tone"), "amber", "SCRUM-1116: an amber note");
  assert.ok(byTestId("beo-send-window"), "the window stays open on the new preview");
  await press("beo-send-window-send");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  const sent = posts("beo/menu-link");
  assert.deepEqual(sent.map((p) => p.body!.previewFingerprint), ["zz-fp-menu-1", "zz-fp-menu-2"]);
  assert.notEqual(sent[0]!.body!.actionId, sent[1]!.body!.actionId, "the refused press was over; the second is a new one");
  menuPreview = relinked;
});

await check("a preview refused (no chat): its words in the window, no Send", async () => {
  menuPreviewRefusal = { status: 409, message: "This party is not linked to an inbox chat, so the assistant has nowhere to post. Book the date from the family's chat, or link the chat first." };
  asked.length = 0;
  await press("beo-record-family-menu-link");
  await windowRead();
  assert.match(textOf(byTestId("beo-send-window-unread"))!, /not linked to an inbox chat/);
  assert.equal(byTestId("beo-send-window-unread")!.getAttribute("data-tone"), "red", "SCRUM-1116: a refusal is a red note");
  assert.equal((byTestId("beo-send-window-send") as HTMLButtonElement).disabled, true);
  await press("beo-send-window-send");
  assert.equal(posts("beo/menu-link").length, 0);
  await press("beo-send-window-cancel");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  menuPreviewRefusal = null;
});

// ─── 3. Money: Resend and Cancel the request ────────────────────────────────

await check("Money: Resend shows the words as they go again; 'Cancel the request' asks with what the family is told; Keep it posts nothing", async () => {
  await show("money");
  asked.length = 0;
  await press("beo-record-money-link-resend");
  await windowRead();
  assert.equal(textOf(byTestId("beo-send-window-message")), RESEND_WORDS);
  assert.equal(posts(`beo/deposit-request/${REQUEST}/resend`).length, 0);
  await press("beo-send-window-send");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  assert.equal(posts(`beo/deposit-request/${REQUEST}/resend`).length, 1);
  assert.equal(posts(`beo/deposit-request/${REQUEST}/resend`)[0]!.body!.previewFingerprint, "zz-fp-resend");

  await press("beo-record-money-link-cancel");
  await windowRead();
  assert.equal(textOf(byTestId("beo-send-window-title")), "Cancel the request for ฿3,000?");
  assert.equal(textOf(byTestId("beo-send-window-cancel-words")), "The link stops working. Nothing is said to the family.");
  assert.equal(textOf(byTestId("beo-send-window-cancel")), "Keep it");
  assert.equal(textOf(byTestId("beo-send-window-send")), "Cancel the request");
  await press("beo-send-window-cancel");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  assert.equal(posts(`beo/deposit-request/${REQUEST}/cancel`).length, 0, "Keep it posts nothing");
  // A Cancel request whose preview is refused still reads as a cancel: never "Send to the family?".
  cancelPreviewRefusal = "This deposit request is no longer open.";
  await press("beo-record-money-link-cancel");
  await windowRead();
  assert.equal(textOf(byTestId("beo-send-window-title")), "Cancel the request?");
  assert.equal(textOf(byTestId("beo-send-window-unread")), "This deposit request is no longer open.");
  assert.equal(textOf(byTestId("beo-send-window-cancel")), "Keep it");
  assert.equal((byTestId("beo-send-window-send") as HTMLButtonElement).disabled, true);
  await press("beo-send-window-cancel");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  cancelPreviewRefusal = null;
  await press("beo-record-money-link-cancel");
  await windowRead();
  await press("beo-send-window-send");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  assert.equal(posts(`beo/deposit-request/${REQUEST}/cancel`).length, 1);
  await waitFor("said", () => textOf(byTestId("beo-record-money-link-said")) === "The request was cancelled.");
});

// ─── 4. A phone ─────────────────────────────────────────────────────────────

await check("on a phone the same window, from the same button: nothing posted until Send", async () => {
  phoneWidth = true;
  current = openRequest;
  await mount();
  await waitFor("the phone's overview", () => !!byTestId("beo-record-phone-home"));
  await press("beo-record-part-family");
  await waitFor("Family links on a phone", () => byTestId("beo-record-phone-part")?.getAttribute("data-part") === "family" && !!byTestId("beo-record-family-menu-link"));
  asked.length = 0;
  await press("beo-record-family-menu-link");
  await windowRead();
  assert.equal(posts("beo/menu-link").length, 0);
  await press("beo-send-window-send");
  await waitFor("the window closed", () => !byTestId("beo-send-window"));
  assert.equal(posts("beo/menu-link").length, 1);
  phoneWidth = false;
});

if (root) await act(async () => { root!.unmount(); });
console.log(`beo-send-window-ui.check: ${checks} checks passed`);
process.exit(checks === 6 ? 0 : 1);
