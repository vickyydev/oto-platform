// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1034 — the deposit typed by hand in the BEO is a manager's to type or
// change (a deposit taken in cash). "Manager" is the app's own check for it:
// the roles requireManager lets through (server/auth-middleware.ts). Pinned:
//
//   1. the roles that may change it, and the words said to anyone else;
//   2. the Save's rule (depositChangeRefused, server/lib/depositSaveGuard.ts):
//      anyone else's Save that would change the stored deposit, through Party
//      Details or the billing's own deposit columns, is refused; one that
//      leaves it as stored, or says nobody changed it, goes through; a
//      manager's never is;
//   3. the BEO's Save route holds the rule before it writes anything, answers
//      403 in those words, and stays a manager's route.
//
// SCRUM-1100 (story H, H5; BUILD_PLAN.md R4, 2.6, 4.8; D31, D32 A) — the typed
// deposit was kept as ONE action until the POS took a party's deposit. It does
// now, so no door of this app types a party's deposit any more:
//
//   4. a birthday's or a private event's deposit is the POS's: a Save carrying
//      another figure keeps the stored one and says why (`pos`), after the
//      rules of before (nothing carried, a deposit that moved under the form);
//      the stored deposit (a typed one of before among them) is never lowered,
//      cleared or replaced; other events keep the rule of before;
//   5. the Events page's Save of such a party never writes its Total Value or
//      payment method, and says so when it named another value; New Event makes
//      such a party with none of the four money fields;
//   6. every door is closed in the code: the BEO's Save, its Billing section's
//      write and the Events page's Save pass `closed`, the editor and the
//      record type no deposit, the Events page sends none for a party (the
//      screens' halves: deposit-save-ui, billing-deposit-ui, beo-record-panes-ui).
//
// SCRUM-1137 — all of 4 to 6 only where the party's park has "The POS takes
// deposits here" on (shared/beoPosDeposits.ts, `partyMoneyClosed`). Where it is
// off (every park's default) the doors and screens are as before SCRUM-1100
// part 2:
//
//   7. `partyMoneyClosed` is a party AND a park whose POS takes deposits;
//      `eventMoneyKeptOf` and `newEventMoneyOf` drop nothing where it is off;
//   8. every door reads the setting of the party's own park on the server (its
//      new park when the Save moves it); the screens read it for the party's
//      park and type the deposit only where it is off (the DB halves:
//      deposit-save, beo-pos-deposits-db, birthday-packages).
//
// Run from apps/oto-app:
//   npx tsx tests/beo-deposit-manager.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.APP_ENV ??= "dev";

const {
  BEO_DEPOSIT_AT_THE_POS,
  BEO_DEPOSIT_AT_THE_POS_SHORT,
  BEO_DEPOSIT_MANAGERS_ONLY,
  BEO_DEPOSIT_ROLES,
  POS_MONEY_EVENT_TYPES,
  mayChangeBeoDeposit,
  partyMoneyClosed,
  partyMoneyIsThePos,
} = await import("../shared/beoDepositManager");
const { BEO_POS_DEPOSITS_KEY, posDepositsParksOf, posDepositsValueWith, posTakesDepositsIn } = await import("../shared/beoPosDeposits");
const { decideDepositSave, depositChangeRefused } = await import("../server/lib/depositSaveGuard");
const { eventMoneyKeptOf, newEventMoneyOf } = await import("../server/lib/eventMoneyLock");

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

await check("the roles requireManager lets through may change the deposit; nobody else", () => {
  const middleware = readFileSync(new URL("../server/auth-middleware.ts", import.meta.url), "utf8");
  assert.match(middleware, /export function requireManager\([^)]*\) \{\s*return requireRole\("global_admin", "operator_admin", "admin", "manager"\)/);
  assert.deepEqual([...BEO_DEPOSIT_ROLES], ["global_admin", "operator_admin", "admin", "manager"], "the same list");
  for (const role of BEO_DEPOSIT_ROLES) assert.equal(mayChangeBeoDeposit(role), true, role);
  for (const role of ["staff", "advisor", "", null, undefined]) assert.equal(mayChangeBeoDeposit(role), false, String(role));
  assert.equal(BEO_DEPOSIT_MANAGERS_ONLY, "Only a manager can type or change the deposit.");
});

const STORED = { amountThb: 3000, date: "2099-05-01" };
const STORED_BILLING = { depositPaid: true, depositPaidAmount: 3000, depositPaidAt: "2099-05-01" };
const refused = (o: Partial<Parameters<typeof depositChangeRefused>[0]>) =>
  depositChangeRefused({ mayChange: false, depositChanged: true, partyDetails: undefined, billing: {}, stored: STORED, storedBilling: STORED_BILLING, ...o });

await check("anyone else's Save that changes the deposit through Party Details is refused", () => {
  assert.equal(refused({ partyDetails: { prepaymentReceived: 4000, depositDate: "2099-05-01" } }), true, "another amount");
  assert.equal(refused({ partyDetails: { prepaymentReceived: 3000, depositDate: "2099-05-02" } }), true, "another day");
  assert.equal(refused({ partyDetails: { prepaymentReceived: 0 } }), true, "cleared");
  assert.equal(refused({ depositChanged: undefined, partyDetails: { prepaymentReceived: 4000 } }), true, "a form that does not say: it names the deposit");
});

await check("anyone else's Save that leaves the deposit alone goes through", () => {
  assert.equal(refused({ partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 3000, depositDate: "2099-05-01" } }), false, "the stored deposit sent back");
  assert.equal(refused({ partyDetails: { packageName: "ZZ TEST" } }), false, "Party Details naming no deposit");
  assert.equal(refused({ depositChanged: false, partyDetails: { prepaymentReceived: 9000 } }), false, "the form says nobody changed it: the stored one is kept by the Save's own rule");
  assert.equal(refused({ partyDetails: undefined, billing: undefined }), false);
  assert.equal(
    depositChangeRefused({ mayChange: false, depositChanged: true, partyDetails: { prepaymentReceived: 0, depositDate: "" }, billing: {}, stored: { amountThb: 0, date: null }, storedBilling: null }),
    false,
    "no deposit stays no deposit",
  );
});

await check("anyone else's Save that changes the billing's own deposit columns is refused; other billing keys are not the deposit", () => {
  assert.equal(refused({ billing: { depositPaidAmount: 5000 } }), true);
  assert.equal(refused({ billing: { depositPaid: false } }), true, "unpaid");
  assert.equal(refused({ billing: { depositPaidAmount: 3000 } }), false, "the stored figure");
  assert.equal(refused({ billing: { notes: "ZZ TEST" } }), false);
});

await check("a manager's Save is never refused here", () => {
  assert.equal(depositChangeRefused({ mayChange: true, depositChanged: true, partyDetails: { prepaymentReceived: 9000 }, billing: { depositPaidAmount: 9000 }, stored: STORED, storedBilling: STORED_BILLING }), false);
});

await check("the BEO's Save holds the rule before it writes anything, in those words; the route stays a manager's", () => {
  const routes = readFileSync(new URL("../server/beo-routes.ts", import.meta.url), "utf8");
  const start = routes.indexOf('app.put("/api/events/:eventId/beo", requireAuth, requireManager,');
  assert.ok(start > 0, "the Save route is still behind requireManager");
  const handler = routes.slice(start, routes.indexOf("\n  });\n", start));
  const guard = handler.indexOf("if (!mayChangeBeoDeposit(req.userWithAccess?.role)) {");
  assert.ok(guard > 0, "the rule is held in the Save");
  assert.match(handler.slice(guard), /return res\.status\(403\)\.json\(\{ error: BEO_DEPOSIT_MANAGERS_ONLY \}\);/);
  for (const write of ["await db.update(coreEvents)", "await db.update(beoPartyHostAssignments)", "await db.insert(beoSetupPlans)", "writeKitchenPlanRow(", "writeBarPlanRow(", "await tx.update(beoEventBilling)"]) {
    const at = handler.indexOf(write);
    assert.ok(at > guard, `before ${write}`);
  }
});

// ─── SCRUM-1100 (H5): no door of this app types a party's deposit ─────────────

const PAID = { amountThb: 3000, date: "2099-05-01" };
const NONE = { amountThb: 0, date: null };
const POS_WORDS = /^The deposit was not changed \(it stays ฿3,000\): a deposit is paid by payment link or taken at the POS with “Take a deposit”, and this (BEO|page) only shows it\. Your other changes were saved\.$/;

await check("H5: a party's deposit is the POS's — raised, lowered, cleared or re-dated from a form, it is kept and said; never lost or zeroed", () => {
  assert.deepEqual([...POS_MONEY_EVENT_TYPES], ["birthday", "private_event"]);
  for (const type of POS_MONEY_EVENT_TYPES) assert.equal(partyMoneyIsThePos(type), true, type);
  for (const type of ["school_group", "camp", "workshop", "studio_event", "", null, undefined]) assert.equal(partyMoneyIsThePos(type), false, String(type));
  for (const said of [{ amountThb: 4000, date: "2099-05-01" }, { amountThb: 1000, date: "2099-05-01" }, NONE, { amountThb: 3000, date: "2099-05-09" }]) {
    for (const expected of [PAID, undefined]) {
      const d = decideDepositSave({ was: PAID, said, expected, closed: true });
      assert.equal(d.write, null, `${JSON.stringify(said)} from a form opened with ${JSON.stringify(expected)}: not written`);
      assert.equal(d.note?.reason, "pos");
      assert.deepEqual([d.note?.amountThb, d.note?.date], [3000, "2099-05-01"], "the stored deposit, as it stays");
      assert.match(d.note!.message, POS_WORDS);
    }
  }
  assert.match(decideDepositSave({ was: PAID, said: NONE, expected: PAID, closed: true, screen: "event" }).note!.message, /this page only shows it/);
  // A first deposit typed on a party with none: not written either.
  assert.equal(decideDepositSave({ was: NONE, said: PAID, expected: NONE, closed: true }).note?.reason, "pos");
  // The rules of before still come first: nothing carried, or the stored deposit sent back, says nothing; a deposit
  // that moved under the form is said as it moved.
  assert.deepEqual(decideDepositSave({ was: PAID, said: PAID, expected: PAID, closed: true }), { write: null, note: null });
  assert.deepEqual(decideDepositSave({ was: PAID, said: null, expected: PAID, closed: true }), { write: null, note: null });
  assert.equal(decideDepositSave({ was: PAID, said: NONE, expected: NONE, closed: true }).note?.reason, "moved");
  // Another event keeps the rule of before: a deliberate raise is written.
  assert.deepEqual(decideDepositSave({ was: PAID, said: { amountThb: 4000, date: "2099-05-01" }, expected: PAID }).write, { amountThb: 4000, date: "2099-05-01" });
  assert.equal(BEO_DEPOSIT_AT_THE_POS, "Take it at the POS with “Take a deposit” on the party's page. It goes into the cash drawer and End of Day, and shows here once it is taken.");
  assert.equal(BEO_DEPOSIT_AT_THE_POS_SHORT, "Cash or bank deposit? Take it at the POS with “Take a deposit”. It shows here after.");
});

await check("SCRUM-1137: closed is a party AND a park whose POS takes deposits; off (the default, no row or an unreadable one) nothing is closed; the setting is read park by park", () => {
  for (const type of POS_MONEY_EVENT_TYPES) {
    assert.equal(partyMoneyClosed(type, true), true, `${type} where the POS takes deposits`);
    assert.equal(partyMoneyClosed(type, false), false, `${type} where it does not`);
  }
  for (const type of ["school_group", "camp", "workshop", "studio_event", "", null, undefined]) {
    for (const on of [true, false]) assert.equal(partyMoneyClosed(type, on), false, `${String(type)}: never closed`);
  }
  assert.equal(BEO_POS_DEPOSITS_KEY, "beo_pos_deposits");
  for (const stored of [null, undefined, "", "not json", "[]", '{"parks":"x"}', '{"parks":[]}']) assert.deepEqual(posDepositsParksOf(stored), [], String(stored));
  const value = posDepositsValueWith(posDepositsValueWith(null, "park-a", true), "park-b", true);
  assert.deepEqual(posDepositsParksOf(value), ["park-a", "park-b"]);
  assert.equal(posTakesDepositsIn(posDepositsParksOf(value), "park-a"), true);
  assert.equal(posTakesDepositsIn(posDepositsParksOf(posDepositsValueWith(value, "park-a", false)), "park-a"), false, "one park turned off");
  assert.equal(posTakesDepositsIn(posDepositsParksOf(value), "park-c"), false);
  assert.equal(posTakesDepositsIn(posDepositsParksOf(value), null), false, "a party with no park: off");
  // Off: a manager's deliberate figure goes through the rules of before (written, the floor for a lowering).
  assert.deepEqual(decideDepositSave({ was: PAID, said: { amountThb: 4000, date: "2099-05-01" }, expected: PAID, closed: partyMoneyClosed("birthday", false) }).write, { amountThb: 4000, date: "2099-05-01" });
  assert.equal(decideDepositSave({ was: PAID, said: NONE, expected: PAID, floor: { known: true, amountThb: 2000 }, closed: partyMoneyClosed("birthday", false) }).note?.reason, "gateway");
});

await check("H5: where the POS takes deposits the Events page never writes a party's Total Value or payment method, and says so in words; New Event makes a party without them. SCRUM-1137: where it does not, nothing is dropped", () => {
  const stored = { totalValue: 16900, prepaymentMethod: "cash" };
  const on = { posTakesDeposits: true };
  const changed = eventMoneyKeptOf({ eventType: "birthday", fields: { title: "x", totalValue: 9000, prepaymentMethod: "bank_transfer" }, stored, ...on });
  assert.deepEqual(changed.drop, ["totalValue", "prepaymentMethod"]);
  assert.deepEqual(changed.kept?.fields, ["totalValue", "prepaymentMethod"]);
  assert.equal(
    changed.kept?.message,
    "The Total Value and the payment method were not changed: a party's price and deposit are the POS's (a deposit is paid by payment link or taken at the POS with “Take a deposit”). Your other changes were saved.",
  );
  // The stored values sent back (or blank as 0): dropped, nothing said.
  assert.deepEqual(eventMoneyKeptOf({ eventType: "private_event", fields: { totalValue: "16900", prepaymentMethod: "cash" }, stored, ...on }), { drop: ["totalValue", "prepaymentMethod"], kept: null });
  assert.deepEqual(eventMoneyKeptOf({ eventType: "birthday", fields: { totalValue: null }, stored: { totalValue: 0 }, ...on }), { drop: ["totalValue"], kept: null });
  assert.equal(eventMoneyKeptOf({ eventType: "birthday", fields: { totalValue: null }, stored, ...on }).kept?.message.startsWith("The Total Value was not changed"), true);
  // Changed into a party in the same Save: the POS's too.
  assert.deepEqual(eventMoneyKeptOf({ eventType: "camp", savedType: "birthday", fields: { totalValue: 1 }, stored, ...on }).drop, ["totalValue"]);
  // Another event: nothing dropped, as before.
  assert.deepEqual(eventMoneyKeptOf({ eventType: "school_group", fields: { totalValue: 9000 }, stored, ...on }), { drop: [], kept: null });
  const made = newEventMoneyOf({ eventType: "birthday", fields: { title: "x", totalValue: 16900, prepaymentAmount: 3000, prepaymentDate: "2099-05-01", prepaymentMethod: null }, ...on });
  assert.deepEqual(made.drop, ["totalValue", "prepaymentAmount", "prepaymentDate", "prepaymentMethod"]);
  assert.equal(made.kept?.message, "The Total Value, the prepayment and the prepayment's day were not saved: a party's price and deposit are the POS's (a deposit is paid by payment link or taken at the POS with “Take a deposit”). The party was made.");
  assert.deepEqual(newEventMoneyOf({ eventType: "birthday", fields: { totalValue: null, prepaymentAmount: null }, ...on }), { drop: ["totalValue", "prepaymentAmount"], kept: null });
  assert.deepEqual(newEventMoneyOf({ eventType: "workshop", fields: { totalValue: 500 }, ...on }), { drop: [], kept: null });
  // SCRUM-1137, off: a party's four are written as before, nothing said.
  const off = { posTakesDeposits: false };
  assert.deepEqual(eventMoneyKeptOf({ eventType: "birthday", fields: { totalValue: 9000, prepaymentMethod: "bank_transfer" }, stored, ...off }), { drop: [], kept: null });
  assert.deepEqual(eventMoneyKeptOf({ eventType: "camp", savedType: "private_event", fields: { totalValue: 1 }, stored, ...off }), { drop: [], kept: null });
  assert.deepEqual(newEventMoneyOf({ eventType: "birthday", fields: { totalValue: 16900, prepaymentAmount: 3000, prepaymentDate: "2099-05-01", prepaymentMethod: "cash" }, ...off }), { drop: [], kept: null });
});

await check("H5 and SCRUM-1137: every door reads the setting of the party's own park on the server and passes `closed` only where the POS takes deposits", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  // The setting is read on the server from the party's own park group's row and its own park.
  const setting = read("../server/beo-pos-deposits-routes.ts");
  const at = setting.slice(setting.indexOf("export async function posTakesDepositsAt("), setting.indexOf("export function registerBeoPosDepositsRoutes("));
  assert.match(at, /if \(!party\.tenantId \|\| !party\.branchId\) return false;/);
  assert.match(at, /return posTakesDepositsIn\(posDepositsParksOf\(await storedValueOf\(party\.tenantId\)\), party\.branchId\);/);
  assert.match(setting, /const storedValueOf = \(tenantId: string\): Promise<string \| null> => storage\.getOwnSettingValue\(BEO_POS_DEPOSITS_KEY, tenantId\);/);
  const routes = read("../server/beo-routes.ts");
  const save = routes.slice(routes.indexOf('app.put("/api/events/:eventId/beo", requireAuth, requireManager,'));
  assert.match(save, /const closed = partyMoneyClosed\(existingEvent\.eventType, await posTakesDepositsAt\(existingEvent\)\);/);
  assert.match(save, /const floor: GatewayFloor \| undefined = !closed && lowersDeliberately\(/);
  assert.match(save, /decideDepositSave\(\{ was, said: saidOver\(was, existingBilling\), expected, floor, closed \}\)/);
  const billing = routes.slice(routes.indexOf('app.put("/api/events/:eventId/beo/billing"'), routes.indexOf("// BEO TIMELINE ITEMS"));
  assert.match(billing, /const closed = !!party && partyMoneyClosed\(party\.eventType, await posTakesDepositsAt\(party\)\);/);
  // A party where it is off takes the BEO's Save's rule; a school group, a camp or a workshop the rule it always had.
  assert.match(billing, /const typedParty = !closed && !!party && partyMoneyIsThePos\(party\.eventType\);/);
  assert.match(billing, /if \(namesDeposit && typedParty\) \{/);
  assert.match(billing, /if \(lowersDeliberately\(depositRead, saidOver\(depositRead, billingRead\), expected\)\) floor = await gatewayDepositFloor\(party, req\.requestId\);/);
  assert.match(billing, /\? decideDepositSave\(\{ was, said: saidOver\(was, existing\), expected, closed: true \}\)\s*: typedParty\s*\? decideDepositSave\(\{ was, said: saidOver\(was, existing\), expected, floor \}\)\s*: decideDepositSave\(\{ was, said: null, expected \}\);/);
  assert.match(billing, /if \(closed \|\| depositSave\) \{\s*for \(const k of DEPOSIT_KEYS\) delete body\[k\];\s*namesDeposit = false;/);
  // The platform is asked before the event's row is held.
  assert.ok(billing.indexOf("await gatewayDepositFloor(party") < billing.indexOf('.for("update")'));
  const events = read("../server/routes.ts");
  const edit = events.slice(events.indexOf('app.patch("/api/admin/events/:id"'), events.indexOf('app.post("/api/admin/events/:id/archive"'));
  // The party's park after the Save: a party moved to another park follows its new park.
  assert.match(edit, /const branchId = req\.body\.branchId \?\? existingEvent\.branchId;/);
  assert.match(edit, /const posTakesDeposits = await posTakesDepositsAt\(\{ tenantId: existingEvent\.tenantId, branchId \}\);/);
  assert.match(edit, /const closed = partyMoneyClosed\(existingEvent\.eventType, posTakesDeposits\) \|\| partyMoneyClosed\(effectiveEventType, posTakesDeposits\);/);
  assert.match(edit, /eventMoneyKeptOf\(\{ eventType: existingEvent\.eventType, savedType: effectiveEventType, fields, stored: existingEvent as unknown as Record<string, unknown>, posTakesDeposits \}\)/);
  assert.match(edit, /screen: "event", closed \}\);\s*if \(decision\.note \|\| !prepaymentNamed \|\| closed\) return decision\.note;/);
  assert.match(edit, /for \(const field of money\.drop\) delete eventData\[field\];/);
  const create = events.slice(events.indexOf('app.post("/api/admin/events"'), events.indexOf('app.patch("/api/admin/events/:id"'));
  assert.match(create, /const posTakesDeposits = await posTakesDepositsAt\(\{ tenantId: user\.tenantId, branchId \}\);/);
  assert.match(create, /const money = newEventMoneyOf\(\{ eventType: req\.body\.eventType, fields: req\.body \?\? \{\}, posTakesDeposits \}\);/);
});

await check("H5 and SCRUM-1137: the screens read the setting of the party's park — where the POS takes deposits the editor, the record and the Events page type none; where it does not, a manager types it as before", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  // The one read every screen shares: a park reads typed only once the read answered and the park is not on.
  const hook = read("../client/src/lib/beo-pos-deposits.ts");
  assert.match(hook, /typed: \(branchId\) => ready && !posTakesDepositsIn\(parks, branchId\),/);
  assert.match(hook, /atThePos: \(branchId\) => ready && posTakesDepositsIn\(parks, branchId\),/);
  const editor = read("../client/src/components/beo/beo-event-editor.tsx");
  assert.match(editor, /const depositTyped = posDeposits\.typed\(beoData\?\.branchId\);/);
  assert.match(editor, /const canChangeDeposit = !readOnly && depositTyped && mayChangeBeoDeposit\(user\?\.role\);/);
  assert.match(editor, /canChangeDeposit \? \(/);
  for (const there of ['data-testid="input-prepayment"', 'data-testid="datepicker-deposit-date"', "setPrepaymentReceived(Number(v)", 'data-testid="text-deposit-managers-only">{BEO_DEPOSIT_MANAGERS_ONLY}']) {
    assert.ok(editor.includes(there), `the older BEO form has ${there} where the POS does not take deposits`);
  }
  assert.match(editor, /\{depositAtThePos \? \(\s*<p className="text-xs text-muted-foreground" data-testid="text-deposit-at-the-pos">\{BEO_DEPOSIT_AT_THE_POS_SHORT\}<\/p>/);
  assert.match(editor, /depositMode=\{depositTyped \? "typed" : depositAtThePos \? "pos" : "reading"\}/);
  const module = read("../client/src/components/beo/beo-billing-module.tsx");
  assert.match(module, /\{depositMode === "typed" && isManager \? \(/);
  for (const there of ['data-testid="input-deposit-amount"', 'data-testid="datepicker-deposit-paid-at"', "onBillingChange({ depositPaidAmount"]) {
    assert.ok(module.includes(there), `the Billing section has ${there} where the POS does not take deposits`);
  }
  assert.match(module, /\{depositMode === "pos" \? \(\s*<p className="text-xs text-muted-foreground mt-1" data-testid="text-deposit-at-the-pos">/);
  const pane = read("../client/src/components/beo/record/panes/MoneyPane.tsx");
  assert.match(pane, /const typedHere = mode === "record" && posDeposits\.typed\(park\);/);
  for (const there of ["function TypedDeposit(", "/beo/billing", "typedDepositProblem({", "Record a deposit paid", "Change the deposit paid"]) {
    assert.ok(pane.includes(there), `the record's Money part has ${there} where the POS does not take deposits`);
  }
  assert.ok(read("../client/src/components/beo/record/paneModel.ts").includes("export function typedDepositProblem("));
  const page = read("../client/src/pages/studio/events.tsx");
  assert.match(page, /const posMoneyParty = \(partyMoneyIsThePos\(editingEvent\.eventType\) \|\| partyMoneyIsThePos\(submitData\.eventType\)\)\s*&& !posDeposits\.typed\(selectedBranchId \|\| editingEvent\.branchId\);/);
  assert.match(page, /data: posMoneyParty\s*\? \{ \.\.\.withoutMoney, branchId: selectedBranchId \|\| editingEvent\.branchId \}/);
  assert.match(page, /expectedPrepayment: \{ amountThb: editingEvent\.prepaymentAmount \?\? 0, date: editingEvent\.prepaymentDate \?\? null \},/);
  assert.match(page, /\{partyMoneyIsThePos\(editingEvent\.eventType\) && !posDeposits\.typed\(selectedBranchId \|\| editingEvent\.branchId\) \? \(/);
  // The read-only Payment Details type nothing; the words only where the POS takes deposits.
  const readOnly = page.slice(page.indexOf('data-testid="event-money-read-only"'), page.indexOf('data-testid="text-event-money-from-the-pos"'));
  assert.equal(readOnly.includes("onChange"), false);
  assert.equal((readOnly.match(/readOnly disabled/g) ?? []).length, 4);
  assert.match(readOnly, /\{posDeposits\.atThePos\(selectedBranchId \|\| editingEvent\.branchId\) \? \(\s*<p className="text-xs text-muted-foreground" $/);
});

console.log(`beo-deposit-manager.check: ${checks} checks passed`);
process.exit(checks === 11 ? 0 : 1);
