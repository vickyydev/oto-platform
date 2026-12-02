// seed: none. Not a Playwright file: pure functions, no database, no server, no browser.
//
// SCRUM-1096 (BEO redesign story D, D4; BUILD_PLAN.md 4.5, 2.2, D22 to D26, D28; PART_ROUTES.md
// 13.3 and 13.6; boards/C-Programme): what the Programme window holds and sends
// (client/src/components/beo/record/windows/programmeWindowModel.ts), on the one list the server
// builds (shared/beoProgramme.ts) for the invented party "ZZ TEST Mila turns 6":
//
//   1. the part shows one row per moment: food and drinks at one minute are ONE row, Party ends from
//      the end time, the start and the end fixed (Event's), a row hidden kept in its place, marked;
//      the draft holds the words key by key (a joined row: each member's own), never the joined words;
//   2. add: a new moment takes the id made on the device, who runs it from the picker (staff by
//      name, a role with its number, an outside company), and is sent whole under that id; a second
//      press of the same row adds nothing new, and a Save sent twice sends the same body (the server
//      stores it once);
//   3. change: an activity's fields by its id, only what changed; a new time on a row the BEO makes
//      is a new time of its field, each key of a joined row, with the Food & Drinks version;
//   4. hide and show: a row the BEO makes asks first (the question's words), its keys hidden; shown
//      again; a new activity is removed, never hidden; an activity removed is not hidden too;
//   5. words on a row: set, added to, cleared (null), key by key;
//   6. the same moment (D3): "Birthday cake" at the cake's 16:00 offers "Cake moment"; Add these words
//      puts it on the cake's row and makes no activity; Keep as its own activity keeps it, marked; a
//      joined row names its member ("Drinks"); another minute offers nothing; the same activity at
//      its minute is "Already in the plan";
//   7. a show on the POS bill (D26 B) is read-only money: its mark with the POS's amount, a show with
//      no activity has no time to change; an activity added by hand is "not charged";
//   8. an older typed row (D24): kept, marked as a likely repeat; "Remove this one" sends removeRows;
//   9. the window's own refusals before sending, and the server's two refusals read from a 409;
//  10. nothing changed: nothing to send.
//  12. SCRUM-1127: each row's line in pieces with their tones, as the part tones them: an outside
//      company's mark neutral, a show on the POS bill green, a likely repeat amber and first, an
//      activity with no time or no name an amber "Not set" first; rows the BEO makes plain; the
//      party's end plain; the chosen moment's line the same.
//
// Run from apps/oto-app: npx tsx tests/beo-programme-window.check.ts
import assert from "node:assert/strict";
import { buildBeoProgramme, type BeoProgrammeSource } from "../shared/beoProgramme";
import {
  addMoment,
  addWordsToMoment,
  hideQuestionOf,
  programmeBodyOf,
  programmeDraftOf,
  programmeRefusalOf,
  programmeRefusalOfAnswer,
  windowCountOf,
  windowRowsOf,
  withActivity,
  withActivityRemoved,
  withRowHidden,
  withRowTime,
  withRowTimeRemoved,
  withTypedRowRemoved,
  withWords,
  chosenSourceOf,
  type ProgrammeAnswer,
  type ProgrammeDraft,
} from "../client/src/components/beo/record/windows/programmeWindowModel";
import { quoteAnswer } from "./fixtures/till-billing";

let checks = 0;
const failed: string[] = [];
const check = (title: string, fn: () => void) => {
  try {
    fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
};

const MILA = "11111111-1111-4111-8111-000000001096";
const MAGIC = "a1a1a1a1-0000-4000-8000-000000001096";
const BUBBLE = "b2b2b2b2-0000-4000-8000-000000001096";
const NEW_ID = "c3c3c3c3-0000-4000-8000-000000001096";
const TYPED = "d4d4d4d4-0000-4000-8000-000000001096";
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const HOSTS = { "e-nok": "ZZ Nok", "e-ploy": "ZZ Ploy" } as Record<string, string>;
const ROLES = { "role-anim": "ZZ TEST Animator" } as Record<string, string>;
const names = (type: string, id: string) => (type === "role" ? ROLES[id] : HOSTS[id]) ?? null;

/** The party as the server reads it; a check may change it before building the list. */
const sourceOf = (over: Partial<BeoProgrammeSource> = {}): BeoProgrammeSource => ({
  startTime: "14:00",
  endTime: "17:00",
  suppressedSources: [],
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30" } },
  kitchenPlan: {
    foodRequired: true,
    cakeMode: "EXTERNAL",
    cakeTime: "16:00",
    cakeNotes: "Candles",
    menus: {
      adultsMode: "own", adultsDiffer: true, kidsFoodTime: "14:45", adultsFoodTime: "15:30",
      kids: [{ id: "k1", itemName: "Margherita", quantity: 2 }],
      adults: [{ id: "a1", itemName: "Pad Thai", quantity: 4 }],
    },
  },
  barPlan: { serviceTime: "14:30", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] },
  activities: [
    { id: MAGIC, customName: "Magician", startTime: "15:00", notes: null, outsideCompany: true, people: [], peopleEntries: [] },
    {
      id: BUBBLE, customName: "ZZ TEST Bubble Show", startTime: "15:45", notes: "Near the stage", outsideCompany: false,
      person: "ZZ Nok", people: ["ZZ Nok"], peopleEntries: [{ type: "employee", id: "e-nok", targetId: "t-nok", label: "ZZ Nok", count: null }],
    },
  ],
  rows: [],
  stepWords: [{ sourceKey: "guests_arrive", words: "photo zone, free play" }],
  billedShows: [{ id: "sel-1", name: "ZZ TEST Bubble Show", billable: true }],
  ...over,
});
const answerOf = (src: BeoProgrammeSource = sourceOf()): ProgrammeAnswer => ({ version: V.programme, partVersions: { ...V }, programme: buildBeoProgramme(src) });
const quote = () => {
  const q = quoteAnswer(MILA);
  q.quote.lines.push({ role: "entertainment", label: "ZZ TEST Bubble Show", quantity: 1, unitSatang: 150_000, totalSatang: 150_000 });
  return { status: "ok" as const, billing: q, readAt: "2026-12-02T08:00:00.000Z" };
};
const bodyOf = (draft: ProgrammeDraft, seed: ProgrammeDraft) => programmeBodyOf({ draft, seed, versions: { ...V } });

check("1. one row per moment: the list in time order, food and drinks at one minute ONE row, Party ends, the start and end fixed, a hidden row kept and marked; words held key by key", () => {
  // The bar at the kids' minute: one row, its two keys, each member's own words.
  const src = sourceOf({
    barPlan: { serviceTime: "14:45", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] },
    stepWords: [{ sourceKey: "guests_arrive", words: "photo zone, free play" }, { sourceKey: "bar_service", words: "juice first" }],
    suppressedSources: ["adults_food"],
  });
  const answer = answerOf(src);
  const seed = programmeDraftOf(answer);
  const rows = windowRowsOf(answer, seed, quote());
  assert.deepEqual(rows.map((r) => [r.time, r.label, r.made, r.hidden]), [
    ["13:30", "Setup ready", true, false],
    ["14:00", "Guests arrive", true, false],
    ["14:45", "Food and drinks: kids' menu, bar", true, false],
    ["15:00", "Magician", false, false],
    ["15:30", "Adults' menu served", true, true],
    ["15:45", "ZZ TEST Bubble Show", false, false],
    ["16:00", "Cake moment", true, false],
    ["17:00", "Party ends", true, false],
  ]);
  const joined = rows.find((r) => r.keys.length > 1)!;
  assert.deepEqual(joined.keys, ["kids_food", "bar_service"]);
  assert.deepEqual(joined.members.map((m) => [m.key, m.label, m.words]), [["kids_food", "Kids' menu served", ""], ["bar_service", "Drinks", "juice first"]]);
  assert.deepEqual(seed.words, { setup_ready: "", guests_arrive: "photo zone, free play", kids_food: "", bar_service: "juice first", adults_food: "", cake: "", party_end: "" }, "each member's own words, never the joined row's");
  assert.deepEqual(seed.times, { setup_ready: "13:30", kids_food: "14:45", bar_service: "14:45", adults_food: "15:30", cake: "16:00" }, "only the times a Food & Drinks field holds");
  const arrive = rows.find((r) => r.key === "guests_arrive")!;
  const end = rows.find((r) => r.key === "party_end")!;
  assert.deepEqual([arrive.timeEdit, arrive.locked, end.timeEdit, end.locked], [false, "start", false, "end"], "start and end are changed in Event");
  assert.equal(arrive.sub, "photo zone, free play · The party's start, in Event");
  assert.match(rows.find((r) => r.key === "adults_food")!.sub, /^Hidden from the print · /);
  assert.equal(windowCountOf(rows), "8 moments, 13:30 to 17:00");
  assert.equal(bodyOf(seed, seed), null, "nothing changed: nothing to send");
});

check("2. add: a new moment under the id made on the device, who runs it from the picker, sent whole; a second press adds nothing new; the same Save twice is the same body", () => {
  const answer = answerOf();
  const seed = programmeDraftOf(answer);
  const rows = windowRowsOf(answer, seed);
  const first = addMoment({ draft: seed, rows, id: NEW_ID, time: "1530", name: "Face painting", who: "role:role-anim", names });
  assert.equal(first.kind, "added");
  const draft = (first as { draft: ProgrammeDraft }).draft;
  assert.deepEqual(draft.activities[NEW_ID], { id: NEW_ID, name: "Face painting", time: "15:30", note: "", outsideCompany: false, people: [{ type: "role", id: "role-anim", targetId: "", label: "ZZ TEST Animator", count: 1 }], isNew: true });
  // Enter and then a click on Add, before the box was emptied: the same id, nothing new.
  const second = addMoment({ draft, rows: windowRowsOf(answer, draft), id: NEW_ID, time: "15:30", name: "Face painting", who: "role:role-anim", names });
  assert.equal(second.kind, "added");
  assert.deepEqual(Object.keys((second as { draft: ProgrammeDraft }).draft.activities).filter((id) => id === NEW_ID), [NEW_ID]);
  assert.deepEqual((second as { draft: ProgrammeDraft }).draft, draft, "the draft is unchanged by a second press");
  const body = bodyOf(draft, seed);
  assert.deepEqual(body, { version: V.programme, activities: [{ id: NEW_ID, name: "Face painting", time: "15:30", people: [{ type: "role", id: "role-anim", count: 1 }] }] });
  assert.deepEqual(bodyOf(draft, seed), body, "a Save sent again carries the same id: the server stores it once");
  // Staff by name; an outside company.
  const staff = addMoment({ draft: seed, rows, id: NEW_ID, time: "16:30", name: "Balloon twisting", who: "employee:e-ploy", names }) as { draft: ProgrammeDraft };
  assert.deepEqual(bodyOf(staff.draft, seed)!.activities, [{ id: NEW_ID, name: "Balloon twisting", time: "16:30", people: [{ type: "employee", id: "e-ploy" }] }]);
  const outside = addMoment({ draft: seed, rows, id: NEW_ID, time: "16:30", name: "Puppet show", who: "outside", names }) as { draft: ProgrammeDraft };
  assert.deepEqual(bodyOf(outside.draft, seed)!.activities, [{ id: NEW_ID, name: "Puppet show", time: "16:30", outsideCompany: true }]);
  const listed = windowRowsOf(answer, draft).find((r) => r.activityId === NEW_ID)!;
  assert.deepEqual([listed.time, listed.who, listed.isNew, listed.sub], ["15:30", "1 × ZZ TEST Animator", true, "Added by hand · not charged"]);
  // The words checked first.
  assert.deepEqual(addMoment({ draft: seed, rows, id: NEW_ID, time: "", name: "Face painting", who: "", names }), { kind: "error", words: "Type a time, for example 15:00." });
  assert.deepEqual(addMoment({ draft: seed, rows, id: NEW_ID, time: "15:30", name: "  ", who: "", names }), { kind: "error", words: "Type what happens." });
});

check("3. change: an activity's fields by its id, only what changed; a new time on a row the BEO makes is its field's, each key of a joined row, with the Food & Drinks version", () => {
  const src = sourceOf({ barPlan: { serviceTime: "14:45", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] } });
  const answer = answerOf(src);
  const seed = programmeDraftOf(answer);
  let draft = withActivity(seed, MAGIC, { time: "15:10", note: "Photo after the show", people: [{ type: "employee", id: "e-ploy", targetId: "", label: "ZZ Ploy", count: null }] });
  draft = withActivity(draft, BUBBLE, { note: "Near the stage" }); // unchanged: not sent
  const joined = windowRowsOf(answer, draft).find((r) => r.keys.length > 1)!;
  draft = withRowTime(draft, joined, "15:00");
  const cake = windowRowsOf(answer, draft).find((r) => r.key === "cake")!;
  draft = withRowTime(draft, cake, "16:15");
  const arrive = windowRowsOf(answer, draft).find((r) => r.key === "guests_arrive")!;
  assert.deepEqual(withRowTime(draft, arrive, "15:00"), draft, "Guests arrive keeps the party's start (Event)");
  const body = bodyOf(draft, seed)!;
  assert.deepEqual(body.activities, [{ id: MAGIC, time: "15:10", note: "Photo after the show", people: [{ type: "employee", id: "e-ploy" }] }]);
  assert.deepEqual(body.times, [{ key: "kids_food", time: "15:00" }, { key: "bar_service", time: "15:00" }, { key: "cake", time: "16:15" }]);
  assert.equal(body.foodVersion, V.food, "a new time writes Food & Drinks: its version goes with it");
  assert.equal("words" in body || "hide" in body, false);
  // A person of before kept as it is.
  const bubble = seed.activities[BUBBLE]!;
  assert.deepEqual(bodyOf(withActivity(seed, BUBBLE, { people: [...bubble.people, { type: "role", id: "role-anim", targetId: "", label: "ZZ TEST Animator", count: 2 }] }), seed)!.activities, [
    { id: BUBBLE, people: [{ type: "employee", id: "e-nok" }, { type: "role", id: "role-anim", count: 2 }] },
  ]);
  // Outside company on and the name changed.
  assert.deepEqual(bodyOf(withActivity(seed, BUBBLE, { name: "ZZ TEST Bubbles" }), seed)!.activities, [{ id: BUBBLE, name: "ZZ TEST Bubbles" }]);
});

check("4. hide and show: a row the BEO makes asks first, its keys hidden; shown again; the time removed instead; a new activity is removed, never hidden; an activity removed is not hidden too", () => {
  const answer = answerOf(sourceOf({ suppressedSources: ["cake"] }));
  const seed = programmeDraftOf(answer);
  const rows = windowRowsOf(answer, seed);
  const bar = rows.find((r) => r.key === "bar_service")!;
  assert.equal(hideQuestionOf(bar), "The drinks are still planned for 14:30. Hide the row on the print only, or remove the time?");
  assert.equal(hideQuestionOf(rows.find((r) => r.key === "setup_ready")!), "The setup is still planned for 13:30. Hide the row on the print only, or remove the time?");
  const cake = rows.find((r) => r.key === "cake")!;
  assert.equal(cake.hidden, true);
  let draft = withRowHidden(seed, bar, true);
  draft = withRowHidden(draft, cake, false);
  draft = withRowHidden(draft, rows.find((r) => r.key === `entertainment::${MAGIC}`)!, true);
  assert.deepEqual([bodyOf(draft, seed)!.hide, bodyOf(draft, seed)!.show], [["bar_service", `entertainment::${MAGIC}`], ["cake"]]);
  // "Remove the time": the field has no time; the row leaves the list.
  const timeless = withRowTimeRemoved(seed, bar);
  assert.deepEqual(bodyOf(timeless, seed)!.times, [{ key: "bar_service", time: "" }]);
  assert.equal(windowRowsOf(answer, timeless).some((r) => r.key === "bar_service"), false);
  // A new activity is never hidden (its key is not the stored list's yet): taking it off removes it.
  const added = (addMoment({ draft: seed, rows, id: NEW_ID, time: "16:30", name: "Disco", who: "", names }) as { draft: ProgrammeDraft }).draft;
  const hiddenNew = withRowHidden(added, { keys: [`entertainment::${NEW_ID}`] }, true);
  assert.equal(((bodyOf(hiddenNew, seed)!.hide as string[] | undefined) ?? []).includes(`entertainment::${NEW_ID}`), false);
  assert.equal(bodyOf(withActivityRemoved(added, NEW_ID, false), seed), null, "a new row removed before Save sends nothing");
  // A stored activity removed and hidden: removed only.
  const gone = withActivityRemoved(withRowHidden(seed, { keys: [`entertainment::${MAGIC}`] }, true), MAGIC, true);
  assert.deepEqual(bodyOf(gone, seed), { version: V.programme, removeActivities: [MAGIC] });
  assert.equal(windowRowsOf(answer, gone).some((r) => r.activityId === MAGIC), false);
});

check("5. words on a row the BEO makes: set, added to, cleared (null), key by key", () => {
  const answer = answerOf();
  const seed = programmeDraftOf(answer);
  const draft = withWords(withWords(seed, "cake", "Candles on the left"), "guests_arrive", "  ");
  assert.deepEqual(bodyOf(draft, seed)!.words, [{ key: "guests_arrive", words: null }, { key: "cake", words: "Candles on the left" }]);
  assert.match(windowRowsOf(answer, draft).find((r) => r.key === "cake")!.sub, /Candles on the left/);
});

check("6. the same moment (D3): \"Birthday cake\" at 16:00 offers the Cake moment; Add these words makes no activity; Keep as its own activity keeps it; a joined row names its member; another minute offers nothing; the same activity is \"Already in the plan\"", () => {
  const answer = answerOf();
  const seed = programmeDraftOf(answer);
  const rows = windowRowsOf(answer, seed);
  const offered = addMoment({ draft: seed, rows, id: NEW_ID, time: "16:00", name: "Birthday cake", who: "", names });
  assert.deepEqual(offered, { kind: "same", key: "cake", label: "Cake moment", time: "16:00", words: "Birthday cake" });
  const words = addWordsToMoment(seed, "cake", "Birthday cake");
  assert.deepEqual(bodyOf(words, seed), { version: V.programme, words: [{ key: "cake", words: "Birthday cake" }] }, "no new row: the words go on the cake's row");
  assert.deepEqual(addWordsToMoment(withWords(seed, "cake", "Candles"), "cake", "Birthday song").words.cake, "Candles, Birthday song", "added after the row's own words");
  const kept = addMoment({ draft: seed, rows, id: NEW_ID, time: "16:00", name: "Birthday cake", who: "", names, keep: true }) as { kind: string; draft: ProgrammeDraft };
  assert.equal(kept.kind, "added");
  assert.deepEqual(bodyOf(kept.draft, seed)!.activities, [{ id: NEW_ID, name: "Birthday cake", time: "16:00", keepAsActivity: true }]);
  assert.equal(addMoment({ draft: seed, rows, id: NEW_ID, time: "16:30", name: "Birthday cake", who: "", names }).kind, "added", "another minute: its own activity");
  // Thai and Russian words, as the shared list holds them.
  assert.equal((addMoment({ draft: seed, rows, id: NEW_ID, time: "16:00", name: "เค้กวันเกิด", who: "", names }) as { kind: string }).kind, "same");
  assert.equal((addMoment({ draft: seed, rows, id: NEW_ID, time: "16:00", name: "Торт", who: "", names }) as { kind: string }).kind, "same");
  // A joined row: the member it names.
  const joinedAnswer = answerOf(sourceOf({ barPlan: { serviceTime: "14:45", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] } }));
  const joinedSeed = programmeDraftOf(joinedAnswer);
  assert.deepEqual(addMoment({ draft: joinedSeed, rows: windowRowsOf(joinedAnswer, joinedSeed), id: NEW_ID, time: "14:45", name: "Juice for everyone", who: "", names }), { kind: "same", key: "bar_service", label: "Drinks", time: "14:45", words: "Juice for everyone" });
  // The same activity at its minute.
  assert.deepEqual(addMoment({ draft: seed, rows, id: NEW_ID, time: "15:00", name: "magician!", who: "", names }), { kind: "already", words: "Already in the plan: 15:00 Magician. Nothing was added." });
});

check("7. a show on the POS bill (D26 B): its mark with the POS's amount, read-only money; a show with no activity has no time to change; an outside company's never on the bill", () => {
  const answer = answerOf();
  const rows = windowRowsOf(answer, programmeDraftOf(answer), quote());
  const bubble = rows.find((r) => r.activityId === BUBBLE)!;
  assert.deepEqual([bubble.billed, bubble.who, bubble.sub], [{ amount: "฿1,500" }, "ZZ Nok", "On the POS bill ฿1,500 · Near the stage"]);
  const magic = rows.find((r) => r.activityId === MAGIC)!;
  assert.deepEqual([magic.billed, magic.who, magic.sub], [null, "Outside company", "Outside company · not on the POS bill"]);
  const alone = answerOf(sourceOf({ activities: [] }));
  const show = windowRowsOf(alone, programmeDraftOf(alone), quote()).find((r) => r.origin === "billed_show")!;
  assert.deepEqual([show.time, show.timeEdit, show.billed, show.label], ["", false, { amount: "฿1,500" }, "ZZ TEST Bubble Show"]);
  // Nothing about a show's money is ever sent.
  assert.doesNotMatch(JSON.stringify(bodyOf(withActivity(programmeDraftOf(answer), BUBBLE, { time: "15:50" }), programmeDraftOf(answer))), /price|amount|billable|satang/i);
});

check("8. an older typed row (D24): kept, marked as a likely repeat; \"Remove this one\" sends removeRows; \"Keep both\" sends nothing", () => {
  const answer = answerOf(sourceOf({ rows: [{ id: TYPED, label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }] }));
  const seed = programmeDraftOf(answer);
  const typed = windowRowsOf(answer, seed).find((r) => r.typedRowId === TYPED)!;
  // SCRUM-1127: the likely repeat (amber) leads its line, so a line cut short still shows it.
  assert.deepEqual([typed.time, typed.timeEdit, typed.repeatOf, typed.sub], ["16:00", false, { key: "cake", label: "Cake moment" }, "Looks like a repeat of \"Cake moment\" · Typed on the timeline"]);
  const removed = withTypedRowRemoved(seed, TYPED);
  assert.deepEqual(bodyOf(removed, seed), { version: V.programme, removeRows: [TYPED] });
  assert.equal(windowRowsOf(answer, removed).some((r) => r.typedRowId === TYPED), false);
  assert.equal(bodyOf(seed, seed), null);
});

check("9. the window's own refusals before sending; the server's two refusals of a new activity read from its 409", () => {
  const answer = answerOf();
  const seed = programmeDraftOf(answer);
  assert.equal(programmeRefusalOf(seed), null);
  assert.equal(programmeRefusalOf(withActivity(seed, MAGIC, { name: "  " })), "An activity has no name: type what happens, or remove it.");
  assert.equal(programmeRefusalOf(withActivity(seed, MAGIC, { time: "25:99" })), "The time of \"Magician\" is not a time such as 15:00.");
  const added = (addMoment({ draft: seed, rows: windowRowsOf(answer, seed), id: NEW_ID, time: "16:30", name: "Disco", who: "", names }) as { draft: ProgrammeDraft }).draft;
  assert.equal(programmeRefusalOf(withActivity(added, NEW_ID, { time: "" })), "\"Disco\" needs its time, for example 15:00.");
  assert.equal(programmeRefusalOf({ ...seed, times: { ...seed.times, cake: "4pm" } }, (k) => (k === "cake" ? "Cake moment" : k)), "The time of \"Cake moment\" is not a time such as 15:00.");
  assert.deepEqual(
    programmeRefusalOfAnswer({ error: "This is already \"Cake moment\" at 16:00.", code: "BEO_PROGRAMME_SAME_MOMENT", activityId: NEW_ID, key: "cake", rowKey: "cake", label: "Cake moment", time: "16:00", words: "Birthday cake" }, 409),
    { kind: "same", activityId: NEW_ID, key: "cake", label: "Cake moment", time: "16:00", words: "Birthday cake", error: "This is already \"Cake moment\" at 16:00." },
  );
  assert.deepEqual(
    programmeRefusalOfAnswer({ error: "Already in the plan: 15:00 Magician. Nothing was added.", code: "BEO_PROGRAMME_ALREADY_IN_PLAN", activityId: NEW_ID, existingId: MAGIC, time: "15:00" }, 409),
    { kind: "already", activityId: NEW_ID, error: "Already in the plan: 15:00 Magician. Nothing was added." },
  );
  assert.equal(programmeRefusalOfAnswer({ error: "Changed by ZZ TEST Host B at 15:40", code: "BEO_PART_CHANGED", part: "programme" }, 409), null, "the frame's own refusal");
});

check("10. a draft restored or loaded again: an activity the list no longer holds is sent whole under its id, never as a change of fields alone", () => {
  const answer = answerOf();
  const seed = programmeDraftOf(answer);
  const withoutMagic = { ...seed, activities: Object.fromEntries(Object.entries(seed.activities).filter(([id]) => id !== MAGIC)) };
  const draft = withActivity(seed, MAGIC, { note: "Photo after the show" });
  assert.deepEqual(bodyOf(draft, withoutMagic)!.activities, [{ id: MAGIC, name: "Magician", time: "15:00", note: "Photo after the show", outsideCompany: true }]);
});

check("11. an older activity stored with no name (the side sheet's Add Act stores one at once) is named as every reader names it and never blocks a Save that does not send it; named or emptied here, it is checked", () => {
  const NAMELESS = "e5e5e5e5-0000-4000-8000-000000001096";
  const src = sourceOf();
  const answer = answerOf({ ...src, activities: [...(src.activities ?? []), { id: NAMELESS, customName: "", startTime: "16:30", notes: null, outsideCompany: false, people: [], peopleEntries: [] }] });
  const seed = programmeDraftOf(answer);
  const row = windowRowsOf(answer, seed).find((r) => r.activityId === NAMELESS)!;
  assert.equal(row.label, answer.programme.rows.find((r) => r.activity?.id === NAMELESS)!.label, "the list's own word for it, as the record and the Day-of view say it");
  assert.notEqual(row.label, "New moment");
  // Named nothing, it is no twin of a new "Entertainment" at its minute (the route compares names).
  assert.equal(addMoment({ draft: seed, rows: windowRowsOf(answer, seed), id: NEW_ID, time: "16:30", name: row.label, who: "", names }).kind, "added");
  // Words on Guests arrive: nothing of the nameless activity is sent, so nothing of it is refused.
  const words = withWords(seed, "guests_arrive", "photo zone first");
  assert.equal(programmeRefusalOf(words, undefined, seed), null);
  assert.deepEqual(bodyOf(words, seed), { version: V.programme, words: [{ key: "guests_arrive", words: "photo zone first" }] });
  // Its time changed alone: sent without a name, which the route does not ask of a stored activity.
  const moved = withActivity(seed, NAMELESS, { time: "16:45" });
  assert.equal(programmeRefusalOf(moved, undefined, seed), null);
  assert.deepEqual(bodyOf(moved, seed)!.activities, [{ id: NAMELESS, time: "16:45" }]);
  // A name typed is checked; a stored name emptied here, and a new activity with none, are still refused.
  assert.equal(programmeRefusalOf(withActivity(seed, NAMELESS, { name: "x".repeat(201) }), undefined, seed), `"${"x".repeat(40)}…" is longer than 200 characters.`);
  assert.equal(programmeRefusalOf(withActivity(seed, MAGIC, { name: " " }), undefined, seed), "An activity has no name: type what happens, or remove it.");
  const added = (addMoment({ draft: seed, rows: windowRowsOf(answer, seed), id: NEW_ID, time: "16:30", name: "Disco", who: "", names }) as { draft: ProgrammeDraft }).draft;
  assert.equal(programmeRefusalOf(withActivity(added, NEW_ID, { name: "" }), undefined, seed), "An activity has no name: type what happens, or remove it.");
});

check("12. SCRUM-1127: each row's line in pieces with their tones (outside company neutral, on the POS bill green, a likely repeat amber, an activity's \"Not set\" amber and first; rows the BEO makes plain; the party's end plain), the chosen moment's line the same", () => {
  const NAMELESS = "e5e5e5e5-0000-4000-8000-000000001127";
  const UNTIMED = "f6f6f6f6-0000-4000-8000-000000001127";
  const src = sourceOf({ rows: [{ id: TYPED, label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }] });
  const answer = answerOf({
    ...src,
    activities: [
      ...(src.activities ?? []),
      { id: NAMELESS, customName: "", startTime: "16:30", notes: null, outsideCompany: false, people: [], peopleEntries: [] },
      { id: UNTIMED, customName: "ZZ TEST Face painting", startTime: null, notes: "Near the door", outsideCompany: false, people: [], peopleEntries: [] },
    ],
  });
  const seed = programmeDraftOf(answer);
  const rows = windowRowsOf(answer, seed, quote());
  const parts = (pick: (r: (typeof rows)[number]) => boolean) => rows.find(pick)!.subParts.map((p) => [p.words, p.tone]);
  assert.deepEqual(parts((r) => r.activityId === MAGIC), [["Outside company · not on the POS bill", "neutral"]], "a plain fact, never amber or red");
  assert.deepEqual(parts((r) => r.activityId === BUBBLE), [["On the POS bill ฿1,500", "green"], ["Near the stage", null]], "settled with the POS");
  assert.deepEqual(parts((r) => r.typedRowId === TYPED), [["Looks like a repeat of \"Cake moment\"", "amber"], ["Typed on the timeline", null]], "needs a person");
  assert.deepEqual(parts((r) => r.activityId === NAMELESS), [["Name not set", "amber"], ["Added by hand · not charged", null]]);
  assert.deepEqual(parts((r) => r.activityId === UNTIMED), [["Time not set", "amber"], ["Added by hand · not charged", null], ["Near the door", null]]);
  // Rows the BEO makes stay quiet: plain words only, never a tint.
  for (const r of rows.filter((x) => x.made)) assert.ok(r.subParts.every((p) => p.tone === null), r.label);
  // `sub` is the pieces' words, as before.
  for (const r of rows) assert.equal(r.sub, r.subParts.map((p) => p.words).join(" · "), r.label);
  // The party's end alone is plain; every other time in strong ink.
  assert.deepEqual(rows.filter((r) => r.end).map((r) => r.label), ["Party ends"]);
  // A new moment typed with a time and a name lacks nothing; its name emptied, it says so.
  const added = (addMoment({ draft: seed, rows, id: NEW_ID, time: "16:50", name: "Disco", who: "outside", names }) as { draft: ProgrammeDraft }).draft;
  const disco = windowRowsOf(answer, added, quote()).find((r) => r.activityId === NEW_ID)!;
  assert.deepEqual(disco.subParts.map((p) => [p.words, p.tone]), [["Outside company · not on the POS bill", "neutral"]]);
  const emptied = windowRowsOf(answer, withActivity(added, NEW_ID, { name: "" }), quote()).find((r) => r.activityId === NEW_ID)!;
  assert.deepEqual(emptied.subParts.map((p) => [p.words, p.tone]), [["Name not set", "amber"], ["Outside company · not on the POS bill", "neutral"]]);
  // The chosen moment's line under its title.
  const line = (pick: (r: (typeof rows)[number]) => boolean, outside = false) => chosenSourceOf(rows.find(pick)!, { outsideCompany: outside }).map((p) => [p.words, p.tone]);
  assert.deepEqual(line((r) => r.activityId === BUBBLE), [["On the POS bill ฿1,500", "green"]]);
  assert.deepEqual(line((r) => r.activityId === MAGIC, true), [["Outside company · not on the POS bill", "neutral"]]);
  assert.deepEqual(line((r) => r.activityId === NAMELESS), [["Added by hand · not charged", null]]);
  assert.deepEqual(line((r) => r.typedRowId === TYPED), [["Looks like a repeat of \"Cake moment\"", "amber"], ["Typed on the timeline", null]]);
  assert.deepEqual(line((r) => r.key === "cake"), [["Made by the BEO · Cake time, in Food & Drinks", null]]);
});

console.log(`beo-programme-window.check: ${checks} checks passed`);
if (failed.length) console.log(`FAILED: ${failed.join(" | ")}`);
process.exit(failed.length === 0 && checks === 12 ? 0 : 1);
