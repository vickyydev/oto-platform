// seed: none: no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1095 (BEO redesign story C, C3; BUILD_PLAN.md 4.4 "Notes", D5, B27/R-10; PART_ROUTES.md 6):
// the Notes window's model (client/src/components/beo/record/windows/notesWindowModel.ts) and
// Rename's rule (windows/RenameWindow.tsx):
//
//   1. the draft is seeded from the part's own reader (notesPaneOf): the requests, the final
//      message, the reminders one a line ("words · note"), the stored reminders kept to match;
//   2. nothing changed (or only spaces): no body; the Save sends the Notes version and only the
//      boxes that changed, never a field of another part, never a price; an emptied box is null;
//   3. the reminders: a line left as it was keeps its stored reminder (its id, its words, its note),
//      a new or changed line is a new reminder, a removed line is gone; each stored one at most once;
//   4. an amount typed in the notes for the team is said to wait for the owner (the boards' pattern),
//      nothing else is; the route's limits are said before sending;
//   5. Rename refuses an empty name.
//
// Run from apps/oto-app: npx tsx tests/beo-notes-window.check.ts
import assert from "node:assert/strict";

const model = await import("../client/src/components/beo/record/windows/notesWindowModel");
const { notesPaneOf } = await import("../client/src/components/beo/record/paneModel");
const { renameBodyOf, renameRefusalOf } = await import("../client/src/components/beo/record/windows/eventWindowModel");
const { NOTE_AMOUNT_WORDS, noteHoldsAmount, notesBodyOf, notesDraftOf, notesRefusalOf, remindersOf } = model;

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL ${title}\n${error instanceof Error ? error.stack : String(error)}`);
  }
};

const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const frame = { id: "zz-r1", description: "ZZ TEST Photo frame", type: "extra", price: 0, notes: "bring tape" };
const balloons = { id: "zz-r2", description: "ZZ TEST Extra balloons", type: "included", price: 0, notes: "" };
const read = {
  specialRequests: "  The family asks for a photo with the magician.  ",
  internalStaffNotes: "Confirmed: Sat 12 Dec 14:00",
  partyDetails: { packageName: "ZZ TEST Gold", notes: "Older POS words", items: [frame, balloons] },
  cakeNotes: "",
};
let n = 0;
const ids = () => `zz-new-${++n}`;

await check("1. the draft is seeded from the Notes part's own reader: the three boxes, the reminders one a line", () => {
  const draft = notesDraftOf(read);
  assert.deepEqual(draft, {
    requests: "The family asks for a photo with the magician.",
    finalMessage: "Confirmed: Sat 12 Dec 14:00",
    reminders: "ZZ TEST Photo frame · bring tape\nZZ TEST Extra balloons",
    stored: [
      { id: "zz-r1", description: "ZZ TEST Photo frame", notes: "bring tape" },
      { id: "zz-r2", description: "ZZ TEST Extra balloons", notes: "" },
    ],
  });
  // The read pane reads the same boxes (one reader for both): its rows and the window's seed agree.
  const pane = notesPaneOf(read);
  assert.equal(pane.rows.find((r) => r.id === "reminders")?.value, draft.reminders);
  assert.equal(pane.rows.find((r) => r.id === "requests")?.value, "The family asks for a photo with the magician.");
  assert.deepEqual(pane.older.map((r) => r.id), ["pos-notes"], "the older POS notes stay a read-only box");
  // A party with nothing: three empty boxes, no reminder.
  assert.deepEqual(notesDraftOf({}), { requests: "", finalMessage: "", reminders: "", stored: [] });
});

await check("2. nothing changed sends nothing; a change sends the Notes version and only that box; an emptied box is null", () => {
  const seed = notesDraftOf(read);
  assert.equal(notesBodyOf({ draft: seed, seed, versions: V }), null);
  assert.equal(notesBodyOf({ draft: { ...seed, requests: `${seed.requests}   `, reminders: `\n${seed.reminders}\n\n` }, seed, versions: V }), null, "spaces and empty lines change nothing");
  assert.deepEqual(notesBodyOf({ draft: { ...seed, requests: "Balloons in blue, please." }, seed, versions: V }), { version: V.notes, requests: "Balloons in blue, please." });
  assert.deepEqual(notesBodyOf({ draft: { ...seed, finalMessage: "  " }, seed, versions: V }), { version: V.notes, finalMessage: null });
  const body = notesBodyOf({ draft: { ...seed, requests: "x", finalMessage: "y", reminders: "z" }, seed, versions: V }, ids)!;
  assert.deepEqual(Object.keys(body).sort(), ["finalMessage", "reminders", "requests", "version"], "only the Notes part's own fields");
  assert.doesNotMatch(JSON.stringify(body), /price|deposit|prepayment|allerg|kitchen|eventDate|startTime/i);
});

await check("3. the reminders: a line as stored keeps its reminder; a new or changed line is a new one; a removed line goes; each stored one once", () => {
  const seed = notesDraftOf(read);
  n = 0;
  const kept = notesBodyOf({ draft: { ...seed, reminders: "ZZ TEST Extra balloons\nZZ TEST Photo frame · bring tape\nZZ TEST Name cards" }, seed, versions: V }, ids)!;
  assert.deepEqual(kept.reminders, [
    { id: "zz-r2", description: "ZZ TEST Extra balloons", notes: "" },
    { id: "zz-r1", description: "ZZ TEST Photo frame", notes: "bring tape" },
    { id: "zz-new-1", description: "ZZ TEST Name cards", notes: "" },
  ]);
  const changed = notesBodyOf({ draft: { ...seed, reminders: "ZZ TEST Photo frame · bring glue" }, seed, versions: V }, ids)!;
  assert.deepEqual(changed.reminders, [{ id: "zz-new-2", description: "ZZ TEST Photo frame · bring glue", notes: "" }], "a changed line is a new reminder, the old one gone");
  assert.deepEqual(notesBodyOf({ draft: { ...seed, reminders: "" }, seed, versions: V }, ids)!.reminders, [], "every line removed: the list is emptied");
  // The same stored line typed twice: the stored reminder once, then a new one.
  assert.deepEqual(remindersOf("ZZ TEST Extra balloons\nZZ TEST Extra balloons", seed.stored, ids).map((r) => r.id), ["zz-r2", "zz-new-3"]);
  // A stored reminder with no id is never matched (the route keeps reminders by id).
  assert.deepEqual(remindersOf("Old line", [{ id: "", description: "Old line", notes: "" }], ids).map((r) => r.id), ["zz-new-4"]);
});

await check("4. an amount in the notes for the team waits for the owner (B27/R-10); the route's limits are said before sending", () => {
  for (const words of ["Preordered food (฿7,290)", "฿ 500 agreed", "7290 baht for the food", "7,290 THB"]) assert.equal(noteHoldsAmount(words), true, words);
  for (const words of ["Photo with the magician at 15:00", "12 kids, 10 adults", "Table 3"]) assert.equal(noteHoldsAmount(words), false, words);
  assert.match(NOTE_AMOUNT_WORDS, /^This note holds an amount\. Whether an amount in a note prints on the Staff BEO is waiting for the owner's decision/);
  const seed = notesDraftOf(read);
  assert.equal(notesRefusalOf(seed), null);
  assert.equal(notesRefusalOf({ ...seed, reminders: `ok\n${"x".repeat(501)}` }), "Reminder 2 is longer than 500 characters. Put the rest on a line of its own.");
  assert.equal(notesRefusalOf({ ...seed, reminders: Array.from({ length: 101 }, (_, i) => `r${i}`).join("\n") }), "The reminders are at most 100, one a line.");
  assert.equal(notesRefusalOf({ ...seed, requests: "x".repeat(8001) }), "The requests and notes for the team are at most 8,000 characters.");
});

await check("5. Rename refuses an empty name and one too long; a name is sent as the Event part's title", () => {
  assert.equal(renameRefusalOf({ title: "   " }), "A party needs a name.");
  assert.equal(renameRefusalOf({ title: "x".repeat(501) }), "The party's name is at most 500 characters.");
  assert.equal(renameRefusalOf({ title: "ZZ TEST Mila turns 7" }), null);
  const seed = { title: "ZZ TEST Mila turns 6" };
  assert.equal(renameBodyOf({ draft: { title: " ZZ TEST Mila turns 6 " }, seed, versions: V }), null, "the same name sends nothing");
  assert.deepEqual(renameBodyOf({ draft: { title: " ZZ TEST Mila turns 7 " }, seed, versions: V }), { version: V.event, event: { title: "ZZ TEST Mila turns 7" } }, "the Event part's version and its name only");
});

if (failed.length > 0) {
  console.log(`\nbeo-notes-window.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-notes-window.check: ${checks} checks passed`);
