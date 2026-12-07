// seed: its own — one ZZ TEST park group, made here and removed afterwards.
// Not a Playwright file: it mounts the app's AI routes, the BEO's own routes and the programme's
// routes on a bare server (a stub model, a stub inbox) and needs a database whose otoapp schema the
// app's migrator has built. It renders the review's own component, so it runs with
// TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json.
//
// SCRUM-1099 (BEO redesign story G, G3 and G4; BUILD_PLAN 2.5, 2.2, 2.3; D6, D8, D22, D23, D27, D28,
// D29, D30): AI Fill puts times and outside shows in their place, and Approve and create writes
// them there:
//   - the story's own proof: "drinks at 14:30, a magician from an outside company at 15:00, one child
//     allergic to peanuts" gives the bar 14:30, the Magician at 15:00 as an activity marked Outside
//     company (never a show on the POS bill, never Special Requests text), the allergy in the
//     Allergies box, the piñata an activity, and no typed timeline row; approved twice, once;
//   - the review: the kids', adults' and bar time rows always, the outside show kept with "Add as an
//     activity · Outside company" and its note, the activities and the words on a moment, the
//     Allergies box, the adults' menu "Not chosen" unless the chat says it;
//   - a chat time for an activity the BEO holds at another time is offered ("AI suggests 16:00, now
//     15:00") and moves only when ticked; the answer says when it did not;
//   - words go on a moment only where it has none; an activity named like a moment at its minute is
//     that moment's words;
//   - the allergies are added to the box, never replacing it, never in Special Requests;
//   - the adults' mode is stored only as said; not said, a new party's stays "not chosen";
//   - a review opened before this story (typed steps in its body) writes no typed row;
//   - a placed read is written through the programme's one Save (`loadedProgrammeOf`), never as typed
//     rows (SCRUM-1170: the server's free-text read that placed it went with the one read);
//   - Fetch from chat lists the programme's changes to read (D30) and offers the allergies beside the box;
//   - the result's words say what was written and what was not.
//
// Every model answer here is scripted: no model key is used.
//
// Run from apps/oto-app:
//   DATABASE_URL=<migrated scratch> TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-fill-approve-places.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express, { type NextFunction, type Request, type Response } from "express";
import pg from "pg";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { scriptedFillReader } from "./fixtures/ai-fill/scripted";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-fill-approve-places.check: DATABASE_URL is not set");
  process.exit(2);
}
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1099";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
process.env.LOG_LEVEL ??= "error";

const { beoReviewState } = await import("../server/lib/beoReviewState");
const { programmeHeldOf } = await import("../server/lib/beoAiApprove");
const { registerAIRoutes } = await import("../server/ai-routes");
const { registerBeoRoutes } = await import("../server/beo-routes");
const { registerBeoProgrammeRoutes } = await import("../server/beo-programme-routes");
const { loadBeoCatalogue } = await import("../server/lib/beoCatalogueFill");
const { db, pool: appDbPool } = await import("../server/db");
const { initialReviewState, approveBodyOf, undecidedLines, approvalResultWords, APPROVAL_WRITES, NOTHING_HELD } = await import("../client/src/lib/beo-ai-review");
const { fetchCatalogueChangesOf, fetchChangesOf, applyFetchChanges } = await import("../client/src/lib/beo-fetch-from-chat");
const { loadedProgrammeOf, loadedProgrammeWords } = await import("../client/src/lib/beo-load-programme");
const { BeoAiReviewBody } = await import("../client/src/components/beo/beo-ai-review");
const { emptyBeoAiDetails, allergiesMerged } = await import("../shared/beoAiFill");
const { beoAllergyOf } = await import("../shared/beoAllergy");
type InboxRead = Awaited<ReturnType<typeof import("../server/lib/inboxConfirmation").readInboxConfirmation>>;
type AiCompleteOptions = import("../server/lib/anthropic").AiCompleteOptions;
type BeoAiReview = import("../shared/beoAiFill").BeoAiReview;
type BeoAiProposal = import("../shared/beoAiFill").BeoAiProposal;
type BeoAiFrom = import("../shared/beoAiFill").BeoAiFrom;

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stored row is read column by column, as the other checks read it
const q = async <T extends pg.QueryResultRow = Record<string, any>>(text: string, params: unknown[] = []) => (await pool.query<T>(text, params)).rows;
const results: Record<string, boolean> = {};
const failures: Record<string, string> = {};
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results[name] = true;
  } catch (error) {
    results[name] = false;
    failures[name] = error instanceof Error ? `${error.message}\n${error.stack?.split("\n").slice(1, 4).join("\n")}` : String(error);
  }
}
const CHECKS = 15;

const run = randomUUID().slice(0, 8);
const tenant = randomUUID();
const park = randomUUID();
const coreBranch = randomUUID();
const manager = randomUUID();
const bubble = randomUUID();
const KEYS = ["chat", "held", "words", "allergy", "mode", "modeless", "legacy", "show", "ownMode", "note", "whole", "replay", "cake"] as const;
type Key = (typeof KEYS)[number];
const ev = Object.fromEntries(KEYS.map((k) => [k, randomUUID()])) as Record<Key, string>;
const conv = randomUUID();
const BOOKED = "2099-12-12";

const TEXTS = [
  "ZZ TEST Mila turns 6, Saturday 12 December from 14:00 to 17:00. PLACES-1099",
  "Drinks at 14:30 please, and a magician from an outside company at 15:00, we book him ourselves. PLACES-1099",
  "One child is allergic to peanuts. A piñata at 16:30. PLACES-1099",
];
// The conversation's read as the model was seen to give it (the ten check chats, C01 and C04):
// the drinks as a timed step, the show beside its own step, the piñata a step of its own.
const ANSWER = {
  catalogue: {
    event: { startTime: { value: "14:00", line: 1 }, endTime: { value: "17:00", line: 1 } },
    entertainment: [{ templateId: null, said: "Magician", outsideCompany: true, time: "15:00", note: "we book him ourselves", quantity: 1, line: 2, source: "family" }],
    requests: [{ kind: "allergy", text: "One child is allergic to peanuts", line: 3, source: "family" }],
    timeline: [
      { time: "14:30", label: "Drinks", line: 2, source: "family" },
      { time: "15:00", label: "Magician show", line: 2, source: "family" },
      { time: "16:30", label: "Piñata", line: 3, source: "family" },
    ],
  },
};

const ai = {
  configured: () => true,
  complete: async (call: AiCompleteOptions) => {
    if (call.user.includes("PLACES-1099") && call.system.includes("THE CONVERSATION")) return JSON.stringify(ANSWER);
    return JSON.stringify({ summary: "ZZ plain" });
  },
};
const at = (i: number) => new Date(Date.UTC(2026, 11, 2, 7, i * 5)).toISOString();
const inbox: InboxRead = {
  ok: true,
  confirmation: {
    conversationId: conv, eventId: ev.chat, message: null, scanned: TEXTS.length,
    transcript: TEXTS.map((text, i) => ({ id: `${conv}-${i}`, author: "customer" as const, at: at(i), text })), transcriptCut: false,
  },
};

function fakeAuth(req: Request, res: Response, next: NextFunction) {
  if (req.get("x-test-as") !== "manager") return res.status(401).json({ message: "Not signed in" });
  const signed = req as unknown as Record<string, unknown>;
  signed.isAuthenticated = () => true;
  signed.user = { id: manager, tenantId: tenant, role: "manager" };
  signed.userWithAccess = { id: manager, tenantId: tenant, isActive: true, role: "manager", hasAllBranchesAccess: false, allowedBranchIds: [park] };
  next();
}

const servers: Server[] = [];
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => (req.get("x-test-as") ? fakeAuth(req, res, next) : next()));
registerAIRoutes(app, fakeAuth, {
  ai,
  fill: scriptedFillReader(ai.complete),
  inboxConfirmation: async (_req, conversationId) => (conversationId === conv ? inbox : { ok: false, reason: "inbox_unreachable" }),
  catalogue: async (event) => loadBeoCatalogue(db, { tenantId: event.tenantId, branchId: event.branchId }),
  tillMenu: async () => ({ status: "not_linked", message: null, items: [] }),
  paidLines: async () => new Map(),
});
registerBeoRoutes(app);
registerBeoProgrammeRoutes(app);
const server = createHttpServer(app);
servers.push(server);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", "x-test-as": "manager" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- an HTTP answer read key by key, as the other checks read it
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}
const fill = (eventId: string) => call("POST", `/api/events/${eventId}/beo/ai-fill/inbox`, { existingData: { event: { title: "ZZ TEST" } } });
const bare = { conversationId: null, messageId: null, package: null, setMenu: null, menuLines: [], entertainment: [], otherLines: [], event: {}, cake: null, deposit: null, sources: [] };
const approve = async (eventId: string, body: Record<string, unknown>) =>
  call("POST", `/api/events/${eventId}/beo/ai-fill/approve`, { ...bare, expectedState: (await beoReviewState(db, eventId)).version, ...body });
const acts = (eventId: string) =>
  q<{ custom_name: string; start_time: string | null; outside_company: boolean; notes: string | null }>(
    "select custom_name, start_time, outside_company, notes from beo_entertainment_items where event_id = $1 order by sort_order", [eventId],
  );
const typedRows = (eventId: string) => q("select label from beo_timeline_items where event_id = $1 and is_system_generated = false", [eventId]);
const wordsOf = async (eventId: string) =>
  Object.fromEntries((await q<{ source_key: string; words: string }>("select source_key, words from beo_timeline_step_words where event_id = $1", [eventId])).map((r) => [r.source_key, r.words]));
const eventRow = async (eventId: string) => (await q("select special_requests, allergies_notes from core_events where id = $1", [eventId]))[0]!;
const render = (review: BeoAiReview, state: ReturnType<typeof initialReviewState>) =>
  renderToStaticMarkup(React.createElement(BeoAiReviewBody, { review, state, onChange: () => undefined }));

const family = (line: number, quote?: string): BeoAiFrom => ({ source: "family", at: at(line), line, ...(quote ? { quote } : {}) });
/** A review of a proposal, made here (the pure checks): no catalogue, nothing held but what is given. */
function reviewOf(p: Partial<BeoAiProposal>, held?: BeoAiReview["held"]): BeoAiReview {
  const proposal: BeoAiProposal = {
    package: null, addOns: [], setMenu: null, menuLines: [], entertainment: [], otherLines: [], event: {}, cake: null, deposit: null,
    details: emptyBeoAiDetails(), ...p,
  };
  return {
    origin: "pasted", proposal, catalogue: { packages: [], setMenus: [], entertainment: [], food: [] }, finalMessage: null, ruling: null,
    transcript: { lines: 1, cut: false }, replaces: [], parentSelection: null, ...(held ? { held } : {}),
  };
}

try {
  await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1099 ${run}`, `zz-1099-${run}`]);
  await q("insert into branches (id, tenant_id, name, address, timezone, core_branch_id) values ($1, $2, 'ZZ TEST Central Floresta 1099', 'ZZ TEST', 'Asia/Bangkok', $3)", [park, tenant, coreBranch]);
  await q("insert into users (id, email, password, full_name, role, is_active, must_change_password) values ($1, $2, 'x', 'ZZ TEST 1099', 'manager', true, false)", [
    manager, `zz-1099-${manager.slice(0, 8)}@example.com`,
  ]);
  await q(
    `insert into entertainment_package_templates (id, tenant_id, name, category, duration_minutes, default_price, billable_by_default, unit, sort_order)
     values ($1, $2, 'Bubble show', 'Shows', 30, 550000, true, 'session', 1)`,
    [bubble, tenant],
  );
  for (const key of KEYS) {
    await q(
      `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, status, inbox_conversation_id, special_requests, allergies_notes)
       values ($1, $2, $3, 'birthday', $4, $5, $6, $7, 'tentative', $8, $9, $10)`,
      [
        ev[key], tenant, park, `ZZ TEST 1099 ${key}`, BOOKED,
        key === "legacy" ? "" : "14:00", key === "legacy" ? null : "17:00",
        key === "chat" ? conv : null,
        key === "allergy" ? "ZZ typed by staff: a seat for grandma" : null,
        key === "allergy" ? "Sesame" : null,
      ],
    );
  }

  await check("repeat approval keeps the same drink, original row IDs, separate orders and table", async () => {
    const id = ev.replay;
    const bar = (name: string, key?: string) => ({ menu: "bar", audience: "kids", itemName: name, productCode: null, notes: null, quantity: 2, ...(key ? { confirmationLineKey: key } : {}) });
    const readBar = async () => (await q<{ items: Array<{ id: string; itemName: string; confirmationLineKey?: string }> }>(
      "select items from beo_bar_plans where event_id = $1", [id]))[0]!.items;
    const first = "a".repeat(32) + "-1", second = "a".repeat(32) + "-2", third = "a".repeat(32) + "-3";
    assert.equal((await approve(id, { menuLines: [bar("ZZ other"), bar("ZZ juice")] })).status, 200);
    const manual = await readBar();
    assert.equal((await approve(id, { menuLines: [bar("ZZ juice", first)] })).status, 200);
    assert.equal((await approve(id, { menuLines: [bar("ZZ other", first), bar("ZZ soda", second), bar("ZZ soda", third)] })).status, 200);
    const held = await readBar();
    assert.deepEqual(held.map(l => [l.itemName, l.confirmationLineKey]), [["ZZ other", undefined], ["ZZ other", first], ["ZZ soda", second], ["ZZ soda", third]]);
    assert.deepEqual(held.slice(0, 2).map(l => l.id), manual.map(l => l.id));
    assert.equal(new Set(held.map(l => l.id)).size, 4);
    assert.equal((await approve(id, { menuLines: [{ ...bar("ZZ other", first), audience: "adults" }] })).status, 409);
    assert.equal((await approve(id, { menuLines: [{ ...bar("ZZ other", first), menu: "kids" }] })).status, 409);
    assert.deepEqual(await readBar(), held);
    const charge = { name: "ZZ ticket", quantity: 1, unitPrice: 100, total: 100, confirmationLineKey: first };
    assert.equal((await approve(id, { extras: [charge] })).status, 200);
    const opened = (await beoReviewState(db, id)).version;
    await q("update beo_event_billing set add_ons = jsonb_set(add_ons, '{extras,0,total}', '12000') where event_id = $1", [id]);
    assert.equal((await approve(id, { expectedState: opened, extras: [charge] })).status, 409);
    const [billing] = await q<{ total: string }>("select add_ons #>> '{extras,0,total}' as total from beo_event_billing where event_id = $1", [id]);
    assert.equal(billing.total, "12000");
  });

  await check("only an approved paid park cake reaches the POS projection once", async () => {
    const id = ev.cake;
    const lines = async () => {
      const [row] = await q<{ add_ons: Array<{ name: string; qty: number; unit_price_satang: number }> }>(
        "select add_ons from otoapp_v.event_packages where event_id = $1", [id],
      );
      assert.ok(row);
      return row.add_ons;
    };
    await q("insert into beo_kitchen_plans (event_id, cake_mode, menus) values ($1, 'INTERNAL', '{\"cakePrice\":2400,\"cakeIncluded\":false}')", [id]);
    assert.deepEqual(await lines(), [], "an older stored price does not start billing");
    const cake = { mode: "INTERNAL", price: 2500, quantity: 2, included: false, notes: "Honey cake", time: "16:30" };
    for (let pass = 0; pass < 2; pass++) {
      const expectedState = (await beoReviewState(db, id)).version;
      assert.equal((await approve(id, { cake, expectedState })).status, 200);
      assert.deepEqual((await lines()).map((line) => [line.name, line.qty, line.unit_price_satang]), [["Park birthday cake", 2, 250000]]);
    }
    const expectedState = (await beoReviewState(db, id)).version;
    assert.equal((await approve(id, { cake: { ...cake, included: true }, expectedState })).status, 200);
    assert.deepEqual(await lines(), [], "an included cake has no sale line");
  });

  await check("theStorysProofChatPutsEachValueInItsPlace", async () => {
    const res = await fill(ev.chat);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const review: BeoAiReview = res.body.review;
    const p = review.proposal;
    assert.equal(p.event.barServiceTime?.value, "14:30", "the drinks' step times the empty bar field");
    assert.deepEqual(p.entertainment.map((e) => [e.templateId, e.name, e.notInCatalogue, e.outsideCompany, e.time]), [[null, "Magician", true, true, "15:00"]]);
    assert.deepEqual((p.details.activities ?? []).map((a) => [a.time, a.name]), [["16:30", "Piñata"]], "the piñata, an activity proposal");
    assert.deepEqual(p.details.timeline, [], "no typed step");
    assert.deepEqual(review.held, { activities: [], stepWords: {}, allergies: null, adultsMode: "unset" }, "what the BEO holds, read with the review");
    // The review, as it opens.
    const state = initialReviewState(review, { fill: res.body.fill });
    assert.equal(state.barServiceTime?.value, "14:30");
    assert.equal(state.details.allergies?.value, "One child is allergic to peanuts", "the allergy in the Allergies box");
    assert.equal(state.details.specialRequests.value, "", "never Special requests");
    assert.equal(state.adultsMode?.value, null, "the chat does not say: not chosen");
    assert.deepEqual(state.entertainment.map((e) => [e.outsideCompany, e.note, e.decision]), [[true, "we book him ourselves", "keep"]]);
    assert.equal(undecidedLines(state), 0, "the outside show is kept as an activity");
    const html = render(review, state);
    for (const id of ["input-ai-review-kidsFoodTime", "input-ai-review-adultsFoodTime", "input-ai-review-barServiceTime"]) {
      assert.ok(html.includes(`data-testid="${id}"`), `the time row ${id}, always`);
    }
    assert.ok(html.includes("Add as an activity · Outside company") && html.includes('data-testid="input-ai-review-outside-note"'), "the outside show's own keep and note");
    const parkActivity = render(review, { ...state, entertainment: state.entertainment.map(e => ({ ...e, outsideCompany: false })) });
    assert.ok(parkActivity.includes("Park activity") && parkActivity.includes("Add to Programme"), "a park activity names its destination");
    assert.ok(!parkActivity.includes("Add as an activity · Outside company") && !parkActivity.includes("The park does not run it"), "the park activity's action and explanation match what will be saved");
    assert.ok(!html.includes("unresolved"), "no unresolved request any more");
    assert.ok(html.includes('data-testid="ai-review-activity"') && html.includes('value="Piñata"'), "the activity row");
    assert.ok(html.includes('data-testid="input-ai-review-allergies"') && html.includes("Nothing already there is taken away."), "the Allergies row");
    assert.ok(html.includes('data-testid="select-ai-review-adults-mode"') && html.includes("The chat does not say: the BEO keeps its own."), "the adults' menu, not chosen");
    assert.ok(!html.includes('data-testid="ai-review-timeline-step"'), "no typed step row");
    // Kept, approved.
    const kept = { ...state, entertainment: state.entertainment.map((e) => ({ ...e, decision: "keep" as const })) };
    const body = approveBodyOf(review, kept, { conversationId: conv, messageId: null });
    assert.deepEqual(body.entertainment, [{ templateId: null, name: "Magician", quantity: 1, notes: "we book him ourselves", time: "15:00", outsideCompany: true }]);
    assert.deepEqual(body.details?.programmeActivities, [{ name: "Piñata", time: "16:30" }]);
    assert.equal(body.details?.allergies, "One child is allergic to peanuts");
    assert.equal(body.details?.specialRequests, undefined);
    assert.equal(body.details?.timeline, undefined, "no typed steps sent");
    assert.equal(body.service?.barServiceTime, "14:30");
    assert.equal(body.adultsMode, undefined, "not chosen: nothing sent");
    const ok = await approve(ev.chat, body as unknown as Record<string, unknown>);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.written.outsideShows, 1);
    assert.equal(ok.body.written.activities, 1);
    assert.equal(ok.body.written.allergies, true);
    assert.equal(ok.body.written.barServiceTime, true);
    assert.equal(ok.body.written.timelineLines, undefined);
    assert.equal(ok.body.notWritten, undefined);
    assert.deepEqual(await acts(ev.chat), [
      { custom_name: "Magician", start_time: "15:00", outside_company: true, notes: "we book him ourselves" },
      { custom_name: "Piñata", start_time: "16:30", outside_company: false, notes: null },
    ]);
    assert.deepEqual(await q("select id from beo_entertainment_selections where event_id = $1", [ev.chat]), [], "never a show on the POS bill");
    const row = await eventRow(ev.chat);
    assert.equal(row.allergies_notes, "One child is allergic to peanuts");
    assert.ok(!/peanut|unresolved|Magician/i.test(String(row.special_requests ?? "")), `Special Requests holds none of it: ${row.special_requests}`);
    assert.equal((await q("select service_time from beo_bar_plans where event_id = $1", [ev.chat]))[0]?.service_time, "14:30");
    assert.deepEqual(await typedRows(ev.chat), [], "no typed timeline row");
    const built = await call("GET", `/api/events/${ev.chat}/beo/timeline/built`);
    assert.equal(built.status, 200);
    const steps = (built.body.steps as Array<{ time: string; label: string }>).map((s) => `${s.time} ${s.label}`);
    assert.equal(new Set(steps).size, steps.length, `each step once: ${JSON.stringify(steps)}`);
    for (const step of ["14:30 Drinks Service", "15:00 Magician", "16:30 Piñata"]) assert.ok(steps.includes(step), `${step}: ${JSON.stringify(steps)}`);
    const programme = await call("GET", `/api/events/${ev.chat}/beo/programme`);
    assert.equal(programme.status, 200);
    const magician = (programme.body.programme.rows as Array<{ label: string; outsideCompany?: boolean }>).find((r) => r.label === "Magician");
    assert.equal(magician?.outsideCompany, true, "the programme marks it Outside company");
    assert.equal(beoAllergyOf({ allergiesNotes: row.allergies_notes, specialRequests: row.special_requests }).state, "recorded");
    // The same review approved again is refused (the BEO moved since it opened); read afresh and
    // approved again, nothing is added twice.
    assert.equal((await approve(ev.chat, body as unknown as Record<string, unknown>)).status, 409);
    const again = await approve(ev.chat, { ...(body as unknown as Record<string, unknown>), expectedState: (await beoReviewState(db, ev.chat)).version });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal((await acts(ev.chat)).length, 2, "one activity each");
    assert.equal((await eventRow(ev.chat)).allergies_notes, "One child is allergic to peanuts", "the allergy once");
    // The record holds counts, never the chat's words.
    const records = await q<{ metadata_json: string }>("select metadata_json from activity_log where activity_type = 'beo_ai_fill' and metadata_json like $1", [`%${ev.chat}%`]);
    for (const r of records) for (const w of ["peanut", "Magician", "Piñata", "book him"]) assert.ok(!r.metadata_json.includes(w), `no "${w}" in the record`);
  });

  await check("aChatTimeForAnActivityHeldAtAnotherTimeIsOfferedNeverMovedInSilence", async () => {
    await q("insert into beo_entertainment_items (event_id, tenant_id, custom_name, start_time, sort_order) values ($1, $2, 'ZZ TEST Magician', '15:00', 0)", [ev.held, tenant]);
    const show = { templateId: null, name: "ZZ TEST Magician", quantity: 1, notes: null, time: "16:00", outsideCompany: true };
    const offered = await approve(ev.held, { entertainment: [show] });
    assert.equal(offered.status, 200, JSON.stringify(offered.body));
    assert.deepEqual(offered.body.notWritten?.times, [{ name: "ZZ TEST Magician", chat: "16:00", held: "15:00" }]);
    assert.deepEqual(await acts(ev.held), [{ custom_name: "ZZ TEST Magician", start_time: "15:00", outside_company: true, notes: null }], "the time stays; the outside company's mark is added");
    assert.match(approvalResultWords(offered.body), /Not moved: ZZ TEST Magician stays at 15:00 \(the chat says 16:00\)\./);
    const taken = await approve(ev.held, { entertainment: [{ ...show, moveTime: true }] });
    assert.equal(taken.status, 200, JSON.stringify(taken.body));
    assert.equal(taken.body.written.timesMoved, 1);
    assert.equal((await acts(ev.held))[0]?.start_time, "16:00", "ticked: moved");
    // The review offers it beside the held time, and sends the tick only when ticked.
    const review = reviewOf(
      { entertainment: [{ templateId: null, name: "ZZ TEST Magician", said: "a magician", quantity: 1, chatPrice: null, notInCatalogue: true, outsideCompany: true, time: "16:00", from: family(2) }] },
      { activities: [{ name: "ZZ TEST Magician", time: "15:00", outsideCompany: true }], stepWords: {}, allergies: null },
    );
    const state = initialReviewState(review, {});
    assert.equal(state.entertainment[0]?.heldTime, "15:00");
    assert.ok(render(review, state).includes("AI suggests 16:00, now 15:00"), "the offer");
    const keep = { ...state, entertainment: state.entertainment.map((e) => ({ ...e, decision: "keep" as const })) };
    assert.equal(approveBodyOf(review, keep, { conversationId: null, messageId: null }).entertainment[0]?.moveTime, undefined, "unticked: the held time stays");
    const ticked = { ...keep, entertainment: keep.entertainment.map((e) => ({ ...e, moveTime: true })) };
    assert.equal(approveBodyOf(review, ticked, { conversationId: null, messageId: null }).entertainment[0]?.moveTime, true);
  });

  await check("wordsGoOnAMomentOnlyWhereItHasNone", async () => {
    await q("insert into beo_timeline_step_words (event_id, source_key, words) values ($1, 'guests_arrive', 'ZZ team words')", [ev.words]);
    const res = await approve(ev.words, {
      service: { barServiceTime: "15:00" },
      details: {
        stepWords: [{ key: "guests_arrive", words: "photos at the photo zone" }, { key: "bar_service", words: "juice for the kids" }],
        // Named like the drinks at their minute: the drinks' words, never a second row (D3's guard).
        programmeActivities: [{ name: "Drinks for the parents", time: "15:00" }],
      },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await wordsOf(ev.words), { guests_arrive: "ZZ team words", bar_service: "juice for the kids, Drinks for the parents" });
    assert.deepEqual(res.body.notWritten?.stepWords, [{ key: "guests_arrive", reason: "held" }], "the team's words are kept, and said");
    assert.equal(res.body.written.activitiesAsWords, 1);
    assert.deepEqual(await acts(ev.words), [], "no activity for the drinks");
    assert.match(approvalResultWords(res.body), /Kept: the words already on Guests arrive\./);
    // The review keeps them off the moment, and sends the rest.
    const review = reviewOf(
      { details: { ...emptyBeoAiDetails(), stepWords: [{ key: "guests_arrive", time: "14:00", words: "photos at the photo zone", from: family(1) }, { key: "cake", time: "16:00", words: "candles", from: family(2) }] } },
      { activities: [], stepWords: { guests_arrive: "ZZ team words" }, allergies: null },
    );
    const state = initialReviewState(review, {});
    assert.deepEqual(state.details.stepWords?.map((w) => [w.moment, w.held]), [["guests_arrive", "ZZ team words"], ["cake", null]]);
    assert.deepEqual(approveBodyOf(review, state, { conversationId: null, messageId: null }).details?.stepWords, [{ key: "cake", words: "candles" }]);
    assert.ok(render(review, state).includes("Guests arrive already has words of the team&#x27;s"), "said in the review");
  });

  await check("theAllergiesAreAddedToTheBoxNeverReplacedNeverSpecialRequests", async () => {
    const res = await approve(ev.allergy, { details: { allergies: "sesame\nPeanuts" } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    let row = await eventRow(ev.allergy);
    assert.equal(row.allergies_notes, "Sesame\nPeanuts", "added under what it holds, the held line once");
    assert.equal(row.special_requests, "ZZ typed by staff: a seat for grandma", "Special Requests untouched");
    const again = await approve(ev.allergy, { details: { allergies: "Allergy: peanuts" } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.written.allergies, undefined, "nothing new: nothing written");
    row = await eventRow(ev.allergy);
    assert.equal(row.allergies_notes, "Sesame\nPeanuts");
    assert.equal(allergiesMerged("Sesame", "Allergy: SESAME\nshellfish"), "Sesame\nshellfish");
    // SCRUM-946's rule for a line already typed: its lead-in aside, a line the box says is not added twice.
    assert.equal(allergiesMerged("Allergy: she is allergic to peanuts", "Important: she is allergic to peanuts\nlactose\nLactose"), "Allergy: she is allergic to peanuts\nlactose");
    // The review: the box as held, with the chat's lines it lacks under it; nothing sent when it lacks none.
    const review = reviewOf(
      { details: { ...emptyBeoAiDetails(), requests: [{ kind: "allergy", text: "Peanuts", from: family(3) }, { kind: "special_request", text: "a quiet corner", from: family(3) }] } },
      { activities: [], stepWords: {}, allergies: "Sesame" },
    );
    const state = initialReviewState(review, { held: NOTHING_HELD, saved: NOTHING_HELD });
    assert.equal(state.details.allergies?.value, "Sesame\nPeanuts");
    assert.equal(state.details.specialRequests.value, "a quiet corner", "Special requests holds the request alone");
    assert.equal(approveBodyOf(review, state, { conversationId: null, messageId: null }).details?.allergies, "Peanuts", "only the lines the box lacks are sent");
    const said = reviewOf({ details: { ...emptyBeoAiDetails(), requests: [{ kind: "allergy", text: "sesame", from: family(3) }] } }, { activities: [], stepWords: {}, allergies: "Sesame" });
    assert.equal(approveBodyOf(said, initialReviewState(said, {}), { conversationId: null, messageId: null }).details?.allergies, undefined, "the box says it already");
  });

  await check("theAdultsMenuIsStoredOnlyAsTheChatSaysIt", async () => {
    const none = await approve(ev.mode, { adultsMode: "none" });
    assert.equal(none.status, 200, JSON.stringify(none.body));
    let menus = (await q("select menus from beo_kitchen_plans where event_id = $1", [ev.mode]))[0]?.menus;
    assert.deepEqual([menus?.adultsMode, menus?.adultsDiffer], ["none", false]);
    const own = await approve(ev.mode, { adultsMode: "own" });
    assert.equal(own.status, 200, JSON.stringify(own.body));
    menus = (await q("select menus from beo_kitchen_plans where event_id = $1", [ev.mode]))[0]?.menus;
    assert.deepEqual([menus?.adultsMode, menus?.adultsDiffer], ["own", true]);
    // Not said, on a party made after the release: "not chosen" stays, never "Same as kids".
    const modeless = await approve(ev.modeless, { menuLines: [{ menu: "kids", itemName: "ZZ nuggets", quantity: 10, productCode: null, notes: null }] });
    assert.equal(modeless.status, 200, JSON.stringify(modeless.body));
    menus = (await q("select menus from beo_kitchen_plans where event_id = $1", [ev.modeless]))[0]?.menus;
    assert.deepEqual([menus?.adultsMode, menus?.adultsDiffer], ["unset", false]);
    // The review: the chat's word for it, sent; changed by the reviewer, theirs.
    const review = reviewOf({ adultsMode: { value: "same", said: "the adults eat the same", from: family(2) } });
    const state = initialReviewState(review, {});
    assert.equal(state.adultsMode?.value, "same");
    const body = approveBodyOf(review, state, { conversationId: null, messageId: null });
    assert.equal(body.adultsMode, "same");
    assert.ok(body.sources.some((s) => s.field === "adultsMode" && s.source === "family"));
    assert.ok(render(review, state).includes('<option value="same" selected="">Same as kids</option>'));
  });

  await check("aChatsAdultsMenuIsOfferedBesideTheOneTheBeoHoldsNeverAppliedSilently", async () => {
    // The review's finding: the BEO holds the adults' own menu staff typed (Pad Thai × 4); the chat says
    // "the adults eat the same". Approved as it opened, the switch went off and the dish was gone.
    await q("insert into beo_kitchen_plans (event_id, menus) values ($1, $2)", [
      ev.ownMode,
      JSON.stringify({ kids: [{ id: "k1", itemName: "ZZ nuggets", quantity: 10 }], adults: [{ id: "a1", itemName: "ZZ Pad Thai", quantity: 4 }], adultsDiffer: true, adultsMode: "own" }),
    ]);
    const held = await programmeHeldOf(db, ev.ownMode);
    assert.equal(held.adultsMode, "own", "the review is read with the adults' mode the BEO holds");
    assert.equal((await programmeHeldOf(db, ev.chat)).adultsMode, "unset", "a new party's: not chosen");
    const review = reviewOf({ adultsMode: { value: "same", said: "the adults eat the same", from: family(2) } }, held);
    const state = initialReviewState(review, {});
    assert.equal(state.adultsMode?.value, null, "the held mode stays until the person takes the chat's");
    assert.deepEqual(state.adultsModeOffer, { chat: "same", held: "own", from: family(2) });
    const html = render(review, state);
    assert.ok(html.includes("AI suggests Same as kids, now Own menu"), "the offer beside the row");
    assert.ok(!html.includes("The chat does not say"), "the chat does say: it is offered");
    const body = approveBodyOf(review, state, { conversationId: null, messageId: null });
    assert.equal(body.adultsMode, undefined, "unticked: nothing sent");
    const ok = await approve(ev.ownMode, body as unknown as Record<string, unknown>);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const menus = (await q("select menus from beo_kitchen_plans where event_id = $1", [ev.ownMode]))[0]?.menus;
    assert.deepEqual([menus?.adultsMode, menus?.adultsDiffer, (menus?.adults ?? []).map((l: { itemName: string }) => l.itemName)], ["own", true, ["ZZ Pad Thai"]], "the staff's own adults' menu stays");
    // Taken by the person: theirs.
    const taken = { ...state, adultsMode: { value: "same" as const, from: family(2), changed: true } };
    assert.equal(approveBodyOf(review, taken, { conversationId: null, messageId: null }).adultsMode, "same");
    // The BEO holds the same mode the chat says, or none chosen yet: the chat's opens as before.
    assert.equal(initialReviewState(reviewOf({ adultsMode: { value: "own", said: "their own menu", from: family(2) } }, held), {}).adultsMode?.value, "own");
    assert.equal(initialReviewState(reviewOf({ adultsMode: { value: "same", said: "the same", from: family(2) } }, { ...held, adultsMode: "unset" }), {}).adultsMode?.value, "same");
  });

  await check("aReviewOpenedBeforeThisStoryWritesNoTypedRow", async () => {
    const body = { event: { numChildren: 9 }, details: { timeline: [{ time: "16:00", label: "ZZ cake" }, { time: "15:00", label: "ZZ show" }] } };
    const res = await approve(ev.legacy, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.notWritten, undefined, "no start time is no reason to leave a step out any more");
    assert.deepEqual(await typedRows(ev.legacy), [], "no typed row");
    assert.deepEqual((await acts(ev.legacy)).map((a) => [a.custom_name, a.start_time]), [["ZZ cake", "16:00"], ["ZZ show", "15:00"]], "each an activity at its time");
    assert.equal((await approve(ev.legacy, body)).status, 200);
    assert.equal((await acts(ev.legacy)).length, 2, "approved again: nothing added twice");
  });

  await check("aShowOfTheParksListKeepsItsActAndItsLine", async () => {
    const res = await approve(ev.show, { entertainment: [{ templateId: bubble, name: "Bubble show", quantity: 1, notes: null, time: "15:30" }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.written.entertainment, 1);
    assert.equal(res.body.written.entertainmentActs, 1);
    assert.deepEqual((await q("select name from beo_entertainment_selections where event_id = $1", [ev.show])).map((r) => r.name), ["Bubble show"], "the park's show, on the POS bill as before");
    assert.deepEqual(await acts(ev.show), [{ custom_name: "Bubble show", start_time: "15:30", outside_company: false, notes: null }]);
  });

  // SCRUM-1127: the rest of a long name the chat gave ("Goody bags and goodbye for every child at the
  // door") is the activity's note, from the review to the approval and through Load into Editor's Save;
  // named like a moment at its minute, the moment's words keep it with the name.
  await check("anActivitysNoteIsWrittenWithItAndKeptInAMomentsWords", async () => {
    const res = await approve(ev.note, {
      service: { barServiceTime: "15:00" },
      details: {
        programmeActivities: [
          { name: "Goody bags and goodbye", time: "16:45", note: "for every child at the door" },
          { name: "Drinks for the parents", time: "15:00", note: "with a toast" },
        ],
      },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await acts(ev.note), [{ custom_name: "Goody bags and goodbye", start_time: "16:45", outside_company: false, notes: "for every child at the door" }]);
    assert.deepEqual(await wordsOf(ev.note), { bar_service: "Drinks for the parents with a toast" });
    const review = reviewOf({ details: { ...emptyBeoAiDetails(), activities: [{ name: "Goody bags and goodbye", time: "16:45", note: "for every child at the door", from: family(1) }] } });
    const state = initialReviewState(review, {});
    assert.equal(state.details.programmeActivities?.[0]?.note, "for every child at the door");
    assert.ok(render(review, state).includes('data-testid="input-ai-review-activity-note"'), "its Note row in the review");
    assert.deepEqual(approveBodyOf(review, state, { conversationId: null, messageId: null }).details?.programmeActivities, [
      { name: "Goody bags and goodbye", time: "16:45", note: "for every child at the door" },
    ]);
    const loaded = loadedProgrammeOf(
      { version: "v1", programme: { rows: [], hidden: [], untimed: [] } },
      { times: {}, shows: [], activities: [{ name: "Goody bags and goodbye", time: "16:45", note: "for every child at the door" }], stepWords: [] },
      () => "zz-id-1127",
    );
    assert.deepEqual(loaded.body?.activities, [{ id: "zz-id-1127", name: "Goody bags and goodbye", time: "16:45", note: "for every child at the door", keepAsActivity: true }]);
  });

  // SCRUM-1127: a short name's moment is found by the words the chat gave whole (its name and its note),
  // as by the long name before: "Toast" alone names no moment; "Toast for the grown-ups with lemonade at
  // the bar" names the drinks at their minute, and is their words, never an activity beside them.
  await check("anActivityNamedLikeAMomentByItsNoteIsThatMomentsWords", async () => {
    const res = await approve(ev.whole, {
      service: { barServiceTime: "15:00" },
      details: { programmeActivities: [{ name: "Toast", time: "15:00", note: "for the grown-ups with lemonade at the bar" }] },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await acts(ev.whole), [], "no activity beside the drinks");
    assert.deepEqual(await wordsOf(ev.whole), { bar_service: "Toast for the grown-ups with lemonade at the bar" });
  });

  await check("loadIntoEditorPlacesTheReadsStepsAndWritesTheProgrammeOnce", async () => {
    // SCRUM-1170: the server's free-text read that fed Load into Editor (`placedFromFill`) went with
    // the one read: the review is the one way out. What the programme's one Save does with a placed
    // read is the client's own and stays held here, on the read that function gave.
    const placed = {
      times: { barServiceTime: "14:30" },
      shows: [{ name: "Magician", time: "15:00", outsideCompany: true, note: "we book him ourselves" }],
      activities: [{ name: "Piñata", time: "16:30" }],
      stepWords: [{ key: "guests_arrive" as const, words: "photos at the photo zone" }],
    };
    // The programme's one Save: new activities with minted ids, words only on a moment with none.
    let n = 0;
    const mint = () => `zz-id-${++n}`;
    const programme = {
      version: "v1",
      programme: {
        rows: [
          { origin: "beo", members: [{ key: "guests_arrive", words: null }] },
          { origin: "activity", activity: { name: "Piñata" } },
        ],
        hidden: [],
        untimed: [],
      },
    };
    const loaded = loadedProgrammeOf(programme, { ...placed, shows: [...placed.shows, { name: "ZZ face painting", time: null, outsideCompany: true, note: null }] }, mint);
    assert.deepEqual(loaded.body, {
      version: "v1",
      activities: [{ id: "zz-id-1", name: "Magician", time: "15:00", outsideCompany: true, note: "we book him ourselves", keepAsActivity: true }],
      words: [{ key: "guests_arrive", words: "photos at the photo zone" }],
    }, "the piñata the plan holds is not sent again");
    assert.deepEqual(loaded.untimed, ["ZZ face painting"]);
    assert.equal(loadedProgrammeWords(loaded), "Added to the programme: 1 activity and words on 1 moment. No time yet for ZZ face painting: add it in the Programme with its time.");
    // Through the real route: stored once; sent again (a second press, a second Load), nothing more.
    const first = await call("GET", `/api/events/${ev.show}/beo/programme`);
    const body = loadedProgrammeOf(first.body, placed, () => randomUUID()).body!;
    const saved = await call("PUT", `/api/events/${ev.show}/beo/programme`, body);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const second = await call("GET", `/api/events/${ev.show}/beo/programme`);
    const repeat = loadedProgrammeOf(second.body, placed, () => randomUUID());
    assert.equal(repeat.body?.activities, undefined, "the plan holds them: nothing sent again");
    assert.deepEqual((await acts(ev.show)).map((a) => a.custom_name), ["Bubble show", "Magician", "Piñata"]);
    assert.deepEqual(await typedRows(ev.show), []);
  });

  await check("fetchFromChatListsTheProgrammeAndOffersTheAllergiesBesideTheBox", () => {
    const review = reviewOf(
      {
        entertainment: [{ templateId: null, name: "Magician", said: "a magician", quantity: 1, chatPrice: null, notInCatalogue: true, outsideCompany: true, time: "16:00", from: family(2) }],
        details: {
          ...emptyBeoAiDetails(),
          activities: [{ name: "Piñata", time: "16:30", from: family(3) }],
          stepWords: [{ key: "guests_arrive", time: "14:00", words: "photos at the photo zone", from: family(1) }],
          requests: [{ kind: "allergy", text: "Peanuts", from: family(3) }],
        },
      },
      { activities: [{ name: "Magician", time: "15:00", outsideCompany: true }], stepWords: {}, allergies: "Sesame" },
    );
    const listed = fetchCatalogueChangesOf(review, { package: null, packageItems: [], setMenuTemplateId: null, menuLines: [], entertainment: [] }, { specialRequests: "" });
    assert.deepEqual(listed.map((c) => [c.section, c.label, c.was, c.now]), [
      ["programme", "Programme", "Magician at 15:00", "AI suggests 16:00, now 15:00 for Magician"],
      ["programme", "Programme", "—", "16:30 Piñata"],
      ["programme", "Words on Guests arrive", "—", "photos at the photo zone"],
    ], "listed to read, never applied (D30)");
    const form = {
      title: "", childName: "", bookingName: "", numChildren: null, numAdults: null, startTime: "", endTime: "", eventDate: "", locationText: "", specialRequests: "",
      activities: "", decoration: "", setupReadyBy: "", setupResponsible: "", cakeMode: "", cakeNotes: "", cakeTime: "", prepaymentReceived: 0, depositDate: "",
      packageName: "", packageNotes: "", allergiesNotes: "Sesame",
    };
    const changes = fetchChangesOf({ fill: {}, review }, form);
    assert.deepEqual(changes.filter((c) => c.field === "allergiesNotes").map((c) => c.line), ["Peanuts"]);
    assert.equal(changes.filter((c) => c.field === "specialRequests").length, 0, "never in Special requests");
    assert.deepEqual(applyFetchChanges(changes.filter((c) => c.field === "allergiesNotes")), { allergiesNotes: "Sesame\nPeanuts" });
  });

  await check("theResultSaysWhatWasWrittenAndWhatWasNot", () => {
    const words = approvalResultWords({
      written: { allergies: true, outsideShows: 1, activities: 1, stepWords: 1 },
      notWritten: { times: [{ name: "Magician", chat: "16:00", held: "15:00" }], stepWords: [{ key: "guests_arrive", reason: "held" }] },
    });
    assert.equal(words, "Saved: the allergies and the programme. Not moved: Magician stays at 15:00 (the chat says 16:00). Kept: the words already on Guests arrive.");
    assert.ok(!APPROVAL_WRITES.includes("timeline's steps") && APPROVAL_WRITES.includes("the programme's activities and words") && APPROVAL_WRITES.includes("the allergies"));
  });
} finally {
  await Promise.all(servers.map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
  const events = Object.values(ev);
  await q("delete from activity_log where tenant_id = $1", [tenant]).catch(() => undefined);
  await q("delete from beo_timeline_items where event_id = any($1::uuid[])", [events]).catch(() => undefined);
  await q("delete from core_events where tenant_id = $1", [tenant]).catch(() => undefined);
  await q("delete from entertainment_package_templates where tenant_id = $1", [tenant]).catch(() => undefined);
  await q("delete from users where id = $1", [manager]).catch(() => undefined);
  await q("delete from branches where tenant_id = $1", [tenant]).catch(() => undefined);
  await q("delete from tenants where id = $1", [tenant]).catch(() => undefined);
  await pool.end();
  await appDbPool.end().catch(() => undefined);
}

console.log(JSON.stringify({ results, failures }, null, 2));
process.exit(Object.values(results).some((ok) => !ok) || Object.keys(results).length !== CHECKS ? 1 : 0);
