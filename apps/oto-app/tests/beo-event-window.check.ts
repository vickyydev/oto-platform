// seed: none: no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1095 (BEO redesign story C, the frame and C1; BUILD_PLAN.md 4.4, R1, D10, D11, D25):
// the Event window's model (client/src/components/beo/record/windows/eventWindowModel.ts) and the
// device draft's pure rules (client/src/components/beo/record/useWindowDraft.ts):
//
//   1. the draft is seeded from the read (times as HH:MM, the typed room first, the hosts as
//      "employee:<id>", the package's template); nothing changed: no body at all;
//   2. the Save's body holds only the Event part's version and what changed, never a field of
//      another part (no allergies, decoration, notes, deposit, activities); a private event
//      sends no birthday child; the second host is never a role;
//   3. the package at Save: a package chosen sends `package` with the add-on counts by the
//      package's own lines; removed sends `package: null`; copied again sends `reapply`;
//   4. add-ons (D11) by their line on the party, only what changed; the "Other extra" line
//      (D10) with its typed name and price; an add-on's name is never sent from another line;
//   5. Move all (D25): the minutes the start moved and the Food & Drinks and Programme versions;
//      none without Move all or without a start that moved; the end moved with the plan, never
//      past midnight; the refusals in the editor's words before anything is sent;
//   6. the device draft: a person's own changes put on top of the newest read (each field they
//      changed keeps their value, an add-on row merged row by row); a draft is kept per person,
//      party and part, and one older than a week is not offered;
//   7. the record reads the typed room first, as the Staff BEO and the calendar preview do.
//
// Run from apps/oto-app: npx tsx tests/beo-event-window.check.ts
import assert from "node:assert/strict";

const {
  addOnRowsOf,
  eventBodyOf,
  eventDraftOf,
  eventRefusalOf,
  guestsHintOf,
  satangOfBaht,
  shiftedClockOf,
  startMoveOf,
  typedClockOf,
} = await import("../client/src/components/beo/record/windows/eventWindowModel");
const { changedKeysOf, mergeOwnChanges, readStoredDraft, windowDraftKey, WINDOW_DRAFT_MAX_AGE_MS } = await import("../client/src/components/beo/record/useWindowDraft");
const { summaryOf } = await import("../client/src/components/beo/record/recordModel");
const { eventPaneOf } = await import("../client/src/components/beo/record/paneModel");

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const mila = () => ({
  eventType: "birthday",
  eventDate: "2099-12-12",
  startTime: "14:00:00",
  endTime: "17:00",
  childName: "ZZ TEST Mila",
  kidTurningAge: 6,
  numChildren: 12,
  numAdults: 10,
  expectedExtraKids: 2,
  expectedExtraAdults: null,
  socksArrangement: "guests",
  socksNote: null,
  bookingName: "ZZ TEST Family",
  whatsappPhoneRaw: "+66 00 000 0000",
  color: null,
  locationText: "ZZ TEST Party Room 2",
  location: { name: "ZZ TEST Room of the park" },
  partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: "emp-a", backupEmployeeId: null, backupUserId: "user-b" },
  packageSnapshot: {
    templateId: "gold",
    packageName: "ZZ TEST Gold",
    kidsIncluded: 12,
    adultsIncluded: 4,
    items: [
      { id: "item-arch", sourceTemplateLineItemId: "line-arch", label: "ZZ TEST Balloon arch", qty: 1, unitPrice: 50000, billable: true, included: false, sortOrder: 1 },
      { id: "item-typed", sourceTemplateLineItemId: "line-typed", label: "Other extra (type its price)", qty: 0, unitPrice: 0, billable: true, included: false, sortOrder: 2 },
      { id: "item-play", sourceTemplateLineItemId: "line-play", label: "Play", qty: 1, unitPrice: 0, billable: false, included: true, sortOrder: 0 },
    ],
  },
  partVersions: V,
});
const goldLines = [
  { id: "line-play", label: "Play", included: true, sortOrder: 0 },
  { id: "line-arch", label: "ZZ TEST Balloon arch", qtyDefault: 0, defaultUnitPrice: 50000, billableByDefault: true, included: false, sortOrder: 1 },
  { id: "line-typed", label: "Other extra (type its price)", qtyDefault: 0, defaultUnitPrice: 0, billableByDefault: true, included: false, nameTypedPerParty: true, sortOrder: 2 },
];
/** The body of a draft changed by `change`, with the rows as the window computes them. */
const bodyOf = (change: (d: ReturnType<typeof eventDraftOf>) => ReturnType<typeof eventDraftOf>, opts: { lines?: typeof goldLines; read?: ReturnType<typeof mila>; eventType?: string } = {}) => {
  const read = opts.read ?? mila();
  const seed = eventDraftOf(read);
  const draft = change(seed);
  const items = read.packageSnapshot?.items ?? [];
  const rows = addOnRowsOf({ draft, seed, snapshotItems: items, packageLines: opts.lines ?? goldLines });
  const baseRows = addOnRowsOf({ draft: { ...draft, addOns: {} }, seed, snapshotItems: items, packageLines: opts.lines ?? goldLines });
  return eventBodyOf({ draft, seed, versions: V, eventType: opts.eventType ?? read.eventType, rows, baseRows });
};

await check("1. the draft is seeded from the read; with nothing changed there is no body", () => {
  const seed = eventDraftOf(mila());
  assert.deepEqual(seed, {
    child: "ZZ TEST Mila", turns: "6", date: "2099-12-12", start: "14:00", end: "17:00", room: "ZZ TEST Party Room 2",
    kids: "12", adults: "10", xKids: "2", xAdults: "", socks: "guests", socksNote: "", booking: "ZZ TEST Family", phone: "+66 00 000 0000",
    colour: "", host: "employee:emp-a", host2: "user:user-b", supportingHosts: {}, pkg: "gold", reapply: false, addOns: {}, moveAll: false,
  });
  assert.equal(bodyOf((d) => d), null);
  // A role as the party host.
  assert.equal(eventDraftOf({ ...mila(), partyHost: { assignmentMode: "ROLE", assignedRoleId: "role-1" } }).host, "role:role-1");
});

await check("2. the body holds only the Event part's version and what changed, never another part's field", () => {
  const body = bodyOf((d) => ({ ...d, kids: "14", booking: " ZZ TEST Family Two ", room: "", phone: "", host: "employee:emp-b", host2: "role:r", socks: "other", socksNote: "Family pays at the end", xAdults: "3" }))!;
  assert.deepEqual(body, {
    version: V.event,
    event: { locationText: null, numChildren: 14, expectedExtraAdults: 3, socksArrangement: "other", socksNote: "Family pays at the end", bookingName: "ZZ TEST Family Two", whatsappPhoneRaw: null },
    partyHost: { type: "employee", id: "emp-b" },
    secondHost: null,
  });
  const words = JSON.stringify(body);
  for (const other of ["allerg", "decoration", "specialRequests", "requests", "internalStaffNotes", "finalMessage", "prepayment", "deposit", "activities", "kitchen", "slips"]) {
    assert.equal(words.includes(other), false, other);
  }
  // A private event has no birthday child to send; a studio event its calendar colour.
  assert.deepEqual(bodyOf((d) => ({ ...d, child: "ZZ", colour: "#6366f1" }), { eventType: "private_event" }), null);
  assert.deepEqual(bodyOf((d) => ({ ...d, colour: "#6366f1" }), { eventType: "studio_event" }), { version: V.event, event: { color: "#6366f1" } });
  // Socks off "Other" clears the note the party held.
  const held = { ...mila(), socksArrangement: "other", socksNote: "ZZ note" };
  assert.deepEqual(bodyOf((d) => ({ ...d, socks: "guests" }), { read: held }), { version: V.event, event: { socksArrangement: "guests", socksNote: null } });
});

await check("3. the package at Save: chosen with its add-ons by the package's lines, removed, copied again", () => {
  const silverLines = [{ id: "line-bubble", label: "ZZ TEST Bubble machine", qtyDefault: 0, defaultUnitPrice: 30000, billableByDefault: true, included: false, sortOrder: 1 }];
  const chosen = bodyOf((d) => ({ ...d, pkg: "silver", addOns: { "t:line-bubble": { qty: "2", price: "300", billable: true, label: "ZZ TEST Bubble machine" } } }), { lines: silverLines });
  assert.deepEqual(chosen, { version: V.event, package: { templateId: "silver" }, addOns: [{ templateLineId: "line-bubble", qty: 2 }] });
  assert.deepEqual(bodyOf((d) => ({ ...d, pkg: "", addOns: {} })), { version: V.event, package: null });
  assert.deepEqual(bodyOf((d) => ({ ...d, reapply: true })), { version: V.event, package: { templateId: "gold", reapply: true } });
  // A package chosen and left at its defaults sends no add-on.
  assert.deepEqual(bodyOf((d) => ({ ...d, pkg: "silver" }), { lines: silverLines }), { version: V.event, package: { templateId: "silver" } });
  // The rows a chosen package starts with are its own lines, the included ones left out.
  const seed = eventDraftOf(mila());
  assert.deepEqual(addOnRowsOf({ draft: { ...seed, pkg: "gold", reapply: true }, seed, snapshotItems: mila().packageSnapshot.items, packageLines: goldLines }).map((r) => [r.key, r.qty, r.price, r.typed, r.unused]), [
    ["t:line-arch", "0", "500", false, true],
    ["t:line-typed", "0", "0", true, true],
  ]);
});

await check("4. add-ons by their line on the party, only what changed (D11); the Other extra's typed name and price (D10)", () => {
  const body = bodyOf((d) => ({
    ...d,
    addOns: {
      "item-arch": { qty: "2", price: "450", billable: false, label: "ZZ TEST Balloon arch" },
      "item-typed": { qty: "1", price: "1,500", billable: true, label: "ZZ TEST Photographer" },
    },
  }));
  assert.deepEqual(body, { version: V.event, addOns: [{ id: "item-arch", qty: 2, unitPrice: 45000, billable: false }, { id: "item-typed", qty: 1, unitPrice: 150000, label: "ZZ TEST Photographer" }] });
  // A name typed on a line that takes its name from the package is never sent.
  assert.deepEqual(bodyOf((d) => ({ ...d, addOns: { "item-arch": { qty: "1", price: "500", billable: true, label: "ZZ renamed" } } })), null);
  assert.deepEqual([satangOfBaht("1,500"), satangOfBaht("฿ 99.50"), satangOfBaht("1.234"), satangOfBaht("-5"), satangOfBaht("")], [150000, 9950, null, null, null]);
  // The rows as stored: the included line left out, the typed line known by the package's own line.
  const seed = eventDraftOf(mila());
  assert.deepEqual(addOnRowsOf({ draft: seed, seed, snapshotItems: mila().packageSnapshot.items, packageLines: goldLines }).map((r) => [r.key, r.label, r.qty, r.typed, r.unused]), [
    ["item-arch", "ZZ TEST Balloon arch", "1", false, false],
    ["item-typed", "Other extra (type its price)", "0", true, true],
  ]);
  // No package, no rows.
  assert.deepEqual(addOnRowsOf({ draft: { ...seed, pkg: "" }, seed, snapshotItems: mila().packageSnapshot.items, packageLines: goldLines }), []);
  // A price or count that is no amount is refused in words before sending.
  const rows = addOnRowsOf({ draft: { ...seed, addOns: { "item-arch": { qty: "2", price: "abc", billable: true, label: "ZZ TEST Balloon arch" } } }, seed, snapshotItems: mila().packageSnapshot.items, packageLines: goldLines });
  assert.equal(eventRefusalOf(seed, "birthday", rows), "The price of \"ZZ TEST Balloon arch\" is an amount in baht, such as 500.");
});

await check("5. Move all: the start's minutes and both versions; none without Move all; the end never past midnight; refusals in the editor's words", () => {
  assert.deepEqual(bodyOf((d) => ({ ...d, start: "15:00", end: "18:00", moveAll: true })), {
    version: V.event,
    event: { startTime: "15:00", endTime: "18:00" },
    movePlan: { minutes: 60, foodVersion: V.food, programmeVersion: V.programme },
  });
  assert.deepEqual(bodyOf((d) => ({ ...d, start: "1330", moveAll: true })), { version: V.event, event: { startTime: "13:30" }, movePlan: { minutes: -30, foodVersion: V.food, programmeVersion: V.programme } });
  assert.deepEqual(bodyOf((d) => ({ ...d, start: "15:00" })), { version: V.event, event: { startTime: "15:00" } }, "Only the start");
  assert.deepEqual(bodyOf((d) => ({ ...d, moveAll: true, kids: "13" })), { version: V.event, event: { numChildren: 13 } }, "no move without a start that moved");
  assert.equal(bodyOf((d) => ({ ...d, start: "14.00" })), null, "the same time typed another way changes nothing");
  assert.deepEqual([typedClockOf("1500"), typedClockOf("9:30"), typedClockOf("9.30"), typedClockOf("24:00"), typedClockOf("soon")], ["15:00", "09:30", "09:30", null, null]);
  assert.deepEqual([startMoveOf("14:00", "15:00"), startMoveOf("14:00", "13:15"), startMoveOf("14:00", "14:00"), startMoveOf("14:00", "")], [60, -45, null, null]);
  assert.deepEqual([shiftedClockOf("17:00", 60), shiftedClockOf("23:30", 60), shiftedClockOf("00:30", -60)], ["18:00", null, null]);
  const seed = eventDraftOf(mila());
  assert.equal(eventRefusalOf({ ...seed, start: "" }, "birthday", []), "A party needs a start time");
  assert.equal(eventRefusalOf({ ...seed, start: "later" }, "birthday", []), "The start time must be a time as HH:MM on the 24-hour clock");
  assert.equal(eventRefusalOf({ ...seed, end: "13:00" }, "birthday", []), "End time must be after start time");
  assert.equal(eventRefusalOf({ ...seed, kids: "twelve" }, "birthday", []), "The number of kids is a whole number from 0 to 9,999, or empty.");
  assert.equal(eventRefusalOf(seed, "birthday", []), null);
  assert.equal(guestsHintOf({ ...seed, kids: "14", adults: "5" }, { kidsIncluded: 12, adultsIncluded: 4 }), "The package includes 12 kids + 4 adults. 2 kids and 1 adult beyond the package, priced at the POS.");
  assert.equal(guestsHintOf(seed, null), null);
});

await check("6. the device draft: own changes on top of the newest, row by row; kept per person, party and part; older than a week not offered", () => {
  const seed = { kids: "12", end: "17:00", child: "ZZ TEST Mila", addOns: { a: { qty: "1" }, b: { qty: "0" } } };
  const draft = { kids: "15", end: "17:00", child: "ZZ TEST Mila Rose", addOns: { a: { qty: "2" }, b: { qty: "0" } } };
  const newest = { kids: "12", end: "17:30", child: "ZZ TEST Mila", addOns: { a: { qty: "1" }, b: { qty: "3" } } };
  assert.deepEqual(mergeOwnChanges(seed, draft, newest), { kids: "15", end: "17:30", child: "ZZ TEST Mila Rose", addOns: { a: { qty: "2" }, b: { qty: "3" } } });
  assert.deepEqual(changedKeysOf(seed, draft), ["kids", "child", "addOns"]);
  assert.equal(windowDraftKey("user-1", "party-1", "event"), "beo-window-draft:v1:user-1:party-1:event");
  assert.notEqual(windowDraftKey("user-1", "party-1", "event"), windowDraftKey("user-2", "party-1", "event"));
  // With no browser storage (here) nothing is read and nothing fails.
  assert.equal(readStoredDraft("beo-window-draft:v1:x:y:event"), null);
  assert.equal(WINDOW_DRAFT_MAX_AGE_MS, 7 * 24 * 60 * 60 * 1000);
});

await check("7. the record reads the typed room first, as the Staff BEO and the calendar preview read it", () => {
  const beo = { id: "p", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", locationText: "ZZ TEST Party Room 2", location: { name: "ZZ TEST Room of the park" }, numChildren: 12, numAdults: 10 };
  const when = summaryOf({ beo, now: new Date("2099-12-01T00:00:00Z") })[0]!;
  assert.equal(when.sub, "ZZ TEST Party Room 2 · 3 h");
  assert.equal(eventPaneOf(beo, []).facts.find((r) => r.id === "where")!.value, "ZZ TEST Party Room 2");
  const parkRoomOnly = { ...beo, locationText: null };
  assert.equal(summaryOf({ beo: parkRoomOnly, now: new Date("2099-12-01T00:00:00Z") })[0]!.sub, "ZZ TEST Room of the park · 3 h");
});

await check("8. an add-on row holds only what the person changed: after \"Load the newest\" its other fields are the newest, so another person's price is never sent back over (the review of the lane)", async () => {
  const { addOnChangeOf } = await import("../client/src/components/beo/record/windows/eventWindowModel");
  const read = mila();
  const seed = eventDraftOf(read);
  const arch = addOnRowsOf({ draft: seed, seed, snapshotItems: read.packageSnapshot.items, packageLines: goldLines })[0]!;
  // The person: two balloon arches. Their Save is refused: another person changed the arch's price to ฿600.
  const draft = addOnChangeOf(seed, arch.key, { qty: "2" });
  assert.deepEqual(draft.addOns, { "item-arch": { qty: "2" } }, "only the count the person changed");
  const newestRead = { ...mila(), packageSnapshot: { ...mila().packageSnapshot, items: mila().packageSnapshot.items.map((i) => (i.id === "item-arch" ? { ...i, unitPrice: 60000 } : i)) }, partVersions: { ...V, event: "f".repeat(64) } };
  const newest = eventDraftOf(newestRead);
  const merged = mergeOwnChanges(seed, draft, newest);
  const items = newestRead.packageSnapshot.items;
  const rows = addOnRowsOf({ draft: merged, seed: newest, snapshotItems: items, packageLines: goldLines });
  const baseRows = addOnRowsOf({ draft: { ...merged, addOns: {} }, seed: newest, snapshotItems: items, packageLines: goldLines });
  assert.equal(rows[0]!.price, "600", "the newest price shown");
  assert.deepEqual(eventBodyOf({ draft: merged, seed: newest, versions: newestRead.partVersions, eventType: "birthday", rows, baseRows }), { version: "f".repeat(64), addOns: [{ id: "item-arch", qty: 2 }] }, "the count alone, never the price of before");
  // The Other extra's typed line: its name, price, count and billing together, as the person typed them.
  const typed = addOnChangeOf(seed, "item-typed", { label: "ZZ TEST Photographer", price: "1,500", qty: "1", billable: true });
  assert.deepEqual(typed.addOns, { "item-typed": { label: "ZZ TEST Photographer", price: "1,500", qty: "1", billable: true } });
});

await check("9. birthday support saves only changed host roles and preserves the lead assignments", () => {
  const program = [{ type: "employee" as const, id: "emp-b" }];
  const seed = { ...eventDraftOf(mila()), supportingHosts: { program } };
  const activity = [{ type: "employee" as const, id: "emp-c" }, { type: "employee" as const, id: "emp-d" }];
  const draft = { ...seed, supportingHosts: { program: [...program], activity } };
  assert.deepEqual(eventBodyOf({ draft, seed, versions: V, eventType: "birthday", rows: [], baseRows: [] }), {
    version: V.event,
    supportingHosts: { activity },
  });
  assert.deepEqual(eventBodyOf({
    draft: { ...draft, supportingHosts: { program: [], activity } }, seed: draft, versions: V, eventType: "birthday", rows: [], baseRows: [],
  }), { version: V.event, supportingHosts: { program: [] } });
});

if (failed.length > 0) {
  console.log(`\nbeo-event-window.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-event-window.check: ${checks} checks passed`);
