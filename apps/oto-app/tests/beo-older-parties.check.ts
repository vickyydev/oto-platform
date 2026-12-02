// seed: its own: one park group of ZZ TEST parties, made here, every word invented. Not a
// Playwright file. Needs a database whose otoapp schema the app's migrator has built (0064 included).
//
// SCRUM-1103 (BEO redesign story K: older parties and one-time data; BUILD_PLAN.md 1.1 M8, 1.2,
// section 7 row K, D8, D24; PART_ROUTES.md 10 and 13.5): the one-off job's moves on a real database.
//
//   K1, the allergies' one home:
//   - the allergy lines of Special Requests ("Allergy:", "Allergies -", Thai and Russian labels) and
//     the Day-of dietary notes move into the Allergies box, each line once: a line the box already
//     says is not added again; the box keeps what it held, character for character;
//   - nothing else of a note changes by one character; a line that only mentions an allergy, or is
//     only a label, stays;
//   - a party with nothing to move is untouched, its saved time too; a past party and an archived
//     party are never touched (the archived one counted);
//   - a line that says there is no allergy ("Allergy: none", Thai, Russian) and a question stay
//     where they were typed (D8: never red with the word none, never "all clear"); every line the
//     Allergies value showed before the move it still shows after;
//   - the dry run changes nothing and says counts only; a second run moves 0;
//   - every changed field has its before-image in the job's own table, which only its owner can
//     read; the undo restores every field exactly; a party edited since the move is not put back
//     over the edit; verify names (by id) a party whose box lost a moved line to a later Save;
//   - a failure in the middle of a party leaves that party whole;
//   - each moved party has one Activity Logbook row, counts and places only, no allergy's words;
//   the keys of before (story D's alias, PART_ROUTES.md 13.5):
//   - a stored row ticked on the Day-of view, a hidden row and words under a serving time's key of
//     before take the stable key, the tick kept; the keys agree with the app's own generator rule
//     (madeStepRowsOf, movedHiddenKeys); a key whose stable key already holds a row is left;
//   K2, the owner's list:
//   - a typed row that repeats a row the BEO makes at its minute is listed, exactly as the
//     Programme part marks it; a row that only shares a word, or names a moment at another minute,
//     is not; archived, cancelled and past parties are not read;
//   the job as the launcher sends it:
//   - the bundle (tools/data/beo-older-parties.mjs) runs on node with only pg beside it, prints
//     counts, and seals K2's list for the launcher's key: opened, it is the list;
//   - it refuses a database it was not told by name, and a database of several operators unless
//     one is named (then only that one's parties are read); K2's folder is never inside a checkout.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-older-parties.check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { insideCheckout } from "../script/beo-older-parties";
import {
  allergyMoveOf,
  allergyOfLine,
  ensureMovesTable,
  hiddenKeysMoved,
  keyMoveOf,
  linesWithBreaks,
  MOVES_TABLE,
  olderPartiesRepeats,
  readOlderParty,
  runOlderPartiesMove,
  stepKeysOf,
  typedRepeatsOf,
  undoOlderPartiesMove,
  verifyOlderPartiesMove,
  withoutLines,
  type BeoKClient,
} from "../server/lib/beoOlderParties";
import { beoAllergyOf } from "../shared/beoAllergy";
import { buildBeoProgramme } from "../shared/beoProgramme";
import { activityTypes } from "../shared/schema";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-older-parties.check: DATABASE_URL is not set");
  process.exit(2);
}
// The app's own readers (the generator's keys, the Programme part's source) are imported below; their
// module reads these settings when it loads. A check's own, as the route checks give them.
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "test";
process.env.OBJECT_STORAGE ??= "local";

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 3 });
const q = async (text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any -- a check reads whatever the row holds
const run = randomBytes(3).toString("hex");
const tenant = randomUUID();
const branch = randomUUID();
const TODAY = "2099-01-01";
const UPCOMING = "2099-12-12";
const PAST = "2098-12-31";

const slug = `zz-1103-${run}`;
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1103 ${run}`, slug]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [branch, tenant, `ZZ TEST 1103 park ${run}`, randomUUID()]);
// Another operator, with an upcoming party of its own holding an allergy line: never read unless named.
const otherTenant = randomUUID();
const otherBranch = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [otherTenant, `ZZ TEST 1103 other ${run}`, `zz-1103-other-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [otherBranch, otherTenant, `ZZ TEST 1103 other park ${run}`, randomUUID()]);
const DATABASE = String((await q("select current_database() as name"))[0]!.name);
// A role the schema's default privileges give every new table: the job's table must not be readable by it.
const reader = `zz_k_reader_${run}`;
let readerMade = false;
try {
  await q(`create role ${reader} nologin`);
  await q(`alter default privileges in schema otoapp grant select on tables to ${reader}`);
  readerMade = true;
} catch {
  console.log("  (this login may not make roles: the job's table is checked against PUBLIC only)");
}

/** An invented party: 14:00 to 17:00, kids 14:45, drinks 14:30, cake 16:00. */
async function party(title: string, opts: { date?: string; requests?: string | null; allergies?: string | null; dietary?: string | null; archived?: boolean; status?: string; other?: boolean } = {}) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, status, is_archived, special_requests, allergies_notes, updated_at, beo_steps_done_at)
     values ($1, $2, $3, 'birthday', $4, $5, '14:00', '17:00', $6, $7, $8, $9, '2001-02-03 04:05:06', now())`,
    [id, opts.other ? otherTenant : tenant, opts.other ? otherBranch : branch, `ZZ TEST Mila ${title} ${run}`, opts.date ?? UPCOMING, opts.status ?? "upcoming", !!opts.archived, opts.requests ?? null, opts.allergies ?? null],
  );
  await q("insert into beo_kitchen_plans (event_id, food_required, cake_mode, cake_time, menus, dietary_notes, updated_at) values ($1, true, 'EXTERNAL', '16:00', $2::jsonb, $3, '2001-02-03 04:05:06')", [
    id,
    JSON.stringify({ kids: [{ id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2 }], adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45" }),
    opts.dietary ?? null,
  ]);
  await q("insert into beo_bar_plans (event_id, service_time, items) values ($1, '14:30', $2::jsonb)", [id, JSON.stringify([{ id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6 }])]);
  return id;
}

/** Everything the moves could touch, of these parties: every column, saved times included. */
async function snapshot(ids: string[]) {
  return {
    events: await q("select * from core_events where id = any($1::uuid[]) order by id", [ids]),
    kitchen: await q("select * from beo_kitchen_plans where event_id = any($1::uuid[]) order by event_id", [ids]),
    rows: await q("select * from beo_timeline_items where event_id = any($1::uuid[]) order by id", [ids]),
    words: await q("select * from beo_timeline_step_words where event_id = any($1::uuid[]) order by id", [ids]),
  };
}
const logbook = async (id: string) =>
  (await q("select * from activity_log where activity_type = 'beo_data_moved' and metadata_json like $1 order by created_at, id", [`%"eventId":"${id}"%`])).map((r) => Object.assign(r, { meta: JSON.parse(String(r.metadata_json)) }));
const images = async (id: string) => (await q(`select * from ${MOVES_TABLE} where event_id = $1 order by id`, [id]).catch(() => []));
const tableThere = async () => (await q("select to_regclass($1) is not null as present", [MOVES_TABLE]))[0]!.present === true;

/** One connection, as the job holds one. */
async function withClient<T>(fn: (client: BeoKClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client as unknown as BeoKClient);
  } finally {
    client.release();
  }
}
const scope = { today: TODAY, tenantId: tenant };

// The ZZ TEST allergies: invented words, checked never to reach a logbook row.
const SECRET_WORDS = /zz ?peanut|zz ?sesame|zz ?kiwi|zz ?mango|zz ?prawn|zz ?oat|zz ?soy|ZZ ПЕЧЕНЬЕ|ZZ กุ้ง/i;

try {
  // ─── K1, pure ────────────────────────────────────────────────────────────────

  await check("the allergy lines it moves: the label in the park's three languages, a colon (or a full-width one) or a spaced dash, an optional bullet; a label alone, a line that only mentions an allergy, a hyphenated word and a sentence with no label are not moved", () => {
    const named: Array<[string, string | null]> = [
      ["Allergy: ZZ peanuts", "ZZ peanuts"],
      ["allergies:ZZ sesame", "ZZ sesame"],
      ["ALLERGY： ZZ kiwi ", "ZZ kiwi"],
      ["Allergies - ZZ mango", "ZZ mango"],
      ["  - Allergy: ZZ prawns", "ZZ prawns"],
      ["Food allergy: ZZ oat", "ZZ oat"],
      ["Allergic: ZZ soy", "ZZ soy"],
      ["Allergic to: ZZ soy", "ZZ soy"],
      ["แพ้: ZZ กุ้ง", "ZZ กุ้ง"],
      ["แพ้อาหาร: ZZ กุ้ง", "ZZ กุ้ง"],
      ["อาการแพ้ - ZZ กุ้ง", "ZZ กุ้ง"],
      ["Аллергия: ZZ ПЕЧЕНЬЕ", "ZZ ПЕЧЕНЬЕ"],
      ["АЛЛЕРГИИ: ZZ ПЕЧЕНЬЕ", "ZZ ПЕЧЕНЬЕ"],
      ["Allergies:", ""],
      ["Allergy-free ZZ TEST cake please", null],
      ["Allergic to ZZ peanuts", null],
      ["ZZ TEST cake, no nuts (allergy)", null],
      ["Balloons: ZZ TEST blue", null],
    ];
    for (const [line, want] of named) assert.equal(allergyOfLine(line), want, line);
  });

  await check("a line goes from a note with one line break (its own, or the one before it when it is the last), every other character kept, CRLF and blank lines too", () => {
    const text = "ZZ TEST balloons\r\nAllergy: ZZ peanuts\r\n\r\nZZ TEST photo\nAllergy: ZZ sesame";
    assert.equal(linesWithBreaks(text).map((p) => p.line + p.end).join(""), text, "split and joined back: the text exactly");
    assert.equal(withoutLines(text, new Set([1])), "ZZ TEST balloons\r\n\r\nZZ TEST photo\nAllergy: ZZ sesame");
    assert.equal(withoutLines(text, new Set([4])), "ZZ TEST balloons\r\nAllergy: ZZ peanuts\r\n\r\nZZ TEST photo");
    assert.equal(withoutLines(text, new Set([1, 4])), "ZZ TEST balloons\r\n\r\nZZ TEST photo");
    assert.equal(withoutLines("Allergy: ZZ peanuts\nZZ TEST photo", new Set([0])), "ZZ TEST photo");
    assert.equal(withoutLines("Allergy: ZZ peanuts", new Set([0])), null, "nothing left: emptied");
  });

  await check("the move of one party: the Day-of lines first, then Requests' (the order the Allergies value showed them in), each once; a line the box already says is not added again; the box kept exactly; a label alone stays", () => {
    const move = allergyMoveOf({
      allergiesNotes: "ZZ peanuts  \n",
      specialRequests: "ZZ TEST photo at 15:00\nAllergy: zz peanuts.\nAllergies:\nAllergy: ZZ sesame\nallergy: ZZ SESAME",
      dietaryNotes: "ZZ kiwi\n\n----\nAllergy: ZZ mango",
    });
    assert.equal(move.changed, true);
    assert.equal(move.after.allergiesNotes, "ZZ peanuts  \nZZ kiwi\nZZ mango\nZZ sesame", "held text kept, new lines under it, once each");
    assert.equal(move.after.specialRequests, "ZZ TEST photo at 15:00\nAllergies:", "the allergy lines gone, the label alone and the request kept");
    assert.equal(move.after.dietaryNotes, "\n----", "a line with no word stays where it was");
    assert.deepEqual(move.moved, { special_requests: 3, day_of_dietary_notes: 2 });
    assert.deepEqual([move.alreadyThere, move.added, move.labelsLeft], [2, 3, 1]);
    const nothing = allergyMoveOf({ allergiesNotes: "ZZ oat", specialRequests: "ZZ TEST photo, no allergy talk", dietaryNotes: null });
    assert.equal(nothing.changed, false);
    assert.deepEqual(nothing.after, { allergiesNotes: "ZZ oat", specialRequests: "ZZ TEST photo, no allergy talk", dietaryNotes: null });
  });

  await check("D8: a line that says there is no allergy (English, Thai, Russian) and a question stay where they were typed, counted; the box never gains 'none'; an allergy beside them still moves", () => {
    const requests = "Allergy: none\nAllergies: No allergies.\nAllergy: ไม่มี\nАллергия: нет\nAllergy: N/A\nAllergy: ZZ nuts?\nAllergic to: ZZ kiwi";
    const move = allergyMoveOf({ allergiesNotes: null, specialRequests: requests, dietaryNotes: "None\nAllergy:\nZZ mango\nAsk about ZZ sesame？" });
    assert.equal(move.after.allergiesNotes, "ZZ mango\nZZ kiwi", "the two allergies, and nothing that says none");
    assert.equal(move.after.specialRequests, "Allergy: none\nAllergies: No allergies.\nAllergy: ไม่มี\nАллергия: нет\nAllergy: N/A\nAllergy: ZZ nuts?", "the none lines and the question stay, as typed");
    assert.equal(move.after.dietaryNotes, "None\nAllergy:\nAsk about ZZ sesame？");
    assert.deepEqual(move.moved, { special_requests: 1, day_of_dietary_notes: 1 });
    assert.deepEqual([move.noneLeft, move.questionsLeft, move.labelsLeft], [6, 2, 1]);
    const onlyNone = allergyMoveOf({ allergiesNotes: null, specialRequests: "ZZ TEST cake at 16:00\nAllergy: none", dietaryNotes: "No allergies" });
    assert.equal(onlyNone.changed, false, "nothing to move: the party is not touched");
    // What the record's cell reads for it (shared/beoAllergy.ts): nothing recorded, never "none" in red, never "all clear".
    assert.equal(beoAllergyOf({ specialRequests: "ZZ TEST cake at 16:00\nAllergy: none", dietaryNotes: "No allergies" }).state, "none_recorded");
  });

  // ─── K1 and the keys, on the database ──────────────────────────────────────

  const moving = await party("moving", { requests: "ZZ TEST balloons, blue\r\nAllergy: ZZ peanuts\r\nZZ TEST photo at 15:00", allergies: "ZZ sesame", dietary: "ZZ kiwi\nZZ sesame" });
  const doubled = await party("doubled", { requests: "Allergy: ZZ oat", allergies: "zz oat" });
  const untouched = await party("untouched", { requests: "ZZ TEST photo, cake with no nuts (allergy)", allergies: "ZZ mango" });
  const past = await party("past", { date: PAST, requests: "Allergy: ZZ prawns", dietary: "ZZ prawns" });
  const archived = await party("archived", { archived: true, status: "tentative", requests: "Аллергия: ZZ ПЕЧЕНЬЕ" });
  const saysNone = await party("says none", { requests: "ZZ TEST cake at 16:00\r\nAllergy: none\r\nAllergies: No allergies.", dietary: "None" });
  const asks = await party("asks", { requests: "Allergy: ZZ nuts?" });
  const otherOperator = await party("other operator", { other: true, requests: "Allergy: ZZ prawns" });
  const ours = [moving, doubled, untouched, past, archived, saysNone, asks, otherOperator];

  // A party stored the old way (story D's keys of before): the dessert ticked under its time's key, the coffee hidden under its, words under the fries' old key.
  const oldKeys = await party("old keys");
  await q("update beo_kitchen_plans set menus = $2::jsonb where event_id = $1", [oldKeys, JSON.stringify({
    kids: [{ id: "zz-k1", itemName: "ZZ TEST Pizza", quantity: 2 }, { id: "zz-k2", itemName: "ZZ TEST Skewers", quantity: 2, serviceTime: "16:30", serviceGroup: "ZZ Dessert" }, { id: "zz-k3", itemName: "ZZ TEST Fries", quantity: 1, serviceTime: "15:15" }],
    adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45",
  })]);
  await q("update beo_bar_plans set items = $2::jsonb where event_id = $1", [oldKeys, JSON.stringify([{ id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6 }, { id: "zz-b2", itemName: "ZZ TEST Coffee", quantity: 2, serviceTime: "16:45" }])]);
  await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, assigned_to_type, is_system_generated, source_key, is_completed, completed_at, sort_order) values ($1, 'Kids'' menu served', 150, 'KITCHEN_RESPONSIBLE', true, 'kids_food::16:30', true, now(), 1)", [oldKeys]);
  await q("insert into beo_timeline_step_words (event_id, source_key, words) values ($1, 'kids_food::15:15', 'ZZ TEST fries by the window')", [oldKeys]);
  await q("update core_events set suppressed_timeline_sources = array['bar_service::16:45', 'cake'] where id = $1", [oldKeys]);
  // A key whose stable key already holds a row: the old row is left as it is.
  const both = await party("both keys");
  await q("update beo_kitchen_plans set menus = $2::jsonb where event_id = $1", [both, JSON.stringify({
    kids: [{ id: "zz-k1", itemName: "ZZ TEST Pizza", quantity: 2 }, { id: "zz-k2", itemName: "ZZ TEST Skewers", quantity: 2, serviceTime: "16:30", serviceGroup: "ZZ Dessert" }],
    adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45",
  })]);
  await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, assigned_to_type, is_system_generated, source_key, is_completed, sort_order) values ($1, 'Kids'' menu served', 150, 'KITCHEN_RESPONSIBLE', true, 'kids_food::16:30', true, 1), ($1, 'Kids'' menu served', 150, 'KITCHEN_RESPONSIBLE', true, 'kids_food::grp:zz dessert', false, 2)", [both]);
  ours.push(oldKeys, both);
  const before = await snapshot(ours);

  await check("the keys of before agree with the app's own generator: the same steps and keys of before (madeStepRowsOf), the same hidden keys moved (movedHiddenKeys)", async () => {
    const read = await import(pathToFileURL(join(APP_DIR, "server", "lib", "beoTimelineRead.ts")).href);
    for (const id of [oldKeys, both, moving]) {
      const party = await withClient((c) => readOlderParty(c, id, { lock: false, stepWords: true }));
      const theirs: Map<string, { legacyKey?: string }> = read.madeStepRowsOf(party!.source.startTime, party!.source);
      const mine = stepKeysOf(party!.source.startTime ?? null, party!.source);
      assert.deepEqual([...mine.entries()], [...theirs.entries()].map(([key, row]) => [key, row.legacyKey ? { legacyKey: row.legacyKey } : {}]), id);
      assert.deepEqual(hiddenKeysMoved(party!.hidden, mine), read.movedHiddenKeys(party!.hidden, theirs), id);
    }
  });

  await check("the dry run changes nothing, not even the job's table, and says counts only: parties looked at, parties with a line, lines by place, lines already in Allergies, the keys", async () => {
    const tableBefore = await tableThere();
    const counts = await withClient((c) => runOlderPartiesMove(c, { mode: "dry", ...scope }));
    assert.deepEqual(await snapshot(ours), before, "every field of every party as it was");
    assert.equal(await tableThere(), tableBefore, "the job's table neither made nor dropped");
    for (const id of ours) assert.equal((await logbook(id)).length, 0, "no logbook row");
    assert.equal(counts.looked, 8, "eight upcoming parties of this operator: the past one and the other operator's are not read");
    assert.deepEqual([counts.archived, counts.archivedWithLine, counts.archivedWithOldKeys], [1, 1, 0], "the archived party is counted with its line, never moved");
    assert.equal(counts.partiesWithLine, 2, "the moving and the doubled party");
    assert.deepEqual(counts.lines, { special_requests: 2, day_of_dietary_notes: 2 });
    assert.equal(counts.alreadyInAllergies, 2, "the doubled party's oat, the moving party's sesame");
    assert.equal(counts.added, 2);
    assert.deepEqual([counts.noneLeft, counts.questionsLeft, counts.labelsLeft], [3, 1, 0], "the 'none' lines and the question stay where they were typed");
    assert.deepEqual([counts.partiesWithOldKeys, counts.keys.rows, counts.keys.ticked, counts.keys.hidden, counts.keys.words, counts.keys.left], [1, 1, 1, 1, 1, 1]);
    assert.equal(counts.partiesMoved, 3);
    assert.ok(!SECRET_WORDS.test(JSON.stringify(counts)), "counts only");
  });

  await check("a failure in the middle of a party leaves that party whole: nothing of it written, no before-image, no logbook row", async () => {
    await assert.rejects(withClient((c) => runOlderPartiesMove(c, { mode: "apply", runId: randomUUID(), ...scope, failAfterFirstWrite: true })), /ZZ TEST: a failure/);
    assert.deepEqual(await snapshot(ours), before, "every party as it was");
    for (const id of ours) {
      assert.equal((await images(id)).length, 0);
      assert.equal((await logbook(id)).length, 0);
    }
  });

  const canRead = async (role: string) => (await q(`select has_table_privilege($1, $2, 'select') as can`, [role, `otoapp.${MOVES_TABLE}`]))[0]!.can === true;
  await check("the job's table (the before-images: the notes' own words) is its owner's alone: not PUBLIC's, not a role the schema's default privileges give a new table; a grant made since is taken back at the next run", async () => {
    assert.equal(await tableThere(), true, "made by the first apply");
    assert.equal(await canRead("public"), false);
    if (readerMade) assert.equal(await canRead(reader), false, "the default privilege taken back");
    await q(`grant select on ${MOVES_TABLE} to public`);
    if (readerMade) await q(`grant select on ${MOVES_TABLE} to ${reader}`);
    await withClient((c) => ensureMovesTable(c));
    assert.equal(await canRead("public"), false);
    if (readerMade) assert.equal(await canRead(reader), false);
  });

  const runId = randomUUID();
  await check("the move: each line once in Allergies, the box kept, nothing else of a note changed by one character; a party with nothing to move untouched (its saved time too); a past, an archived and another operator's party untouched; a 'none' line and a question left as typed; every line the Allergies value showed, it still shows", async () => {
    const counts = await withClient((c) => runOlderPartiesMove(c, { mode: "apply", runId, ...scope }));
    assert.equal(counts.partiesMoved, 3);
    const after = await snapshot(ours);
    const ev = (id: string) => after.events.find((e) => e.id === id)!;
    const was = (id: string) => before.events.find((e) => e.id === id)!;
    assert.equal(ev(moving).allergies_notes, "ZZ sesame\nZZ kiwi\nZZ peanuts", "Day-of lines, then Requests'; sesame not twice");
    assert.equal(ev(moving).special_requests, "ZZ TEST balloons, blue\r\nZZ TEST photo at 15:00", "the request lines exactly as typed");
    assert.equal(after.kitchen.find((k) => k.event_id === moving)!.dietary_notes, null, "the Day-of box emptied: all of it is in Allergies");
    assert.equal(ev(doubled).allergies_notes, "zz oat", "a double is not added");
    assert.equal(ev(doubled).special_requests, null, "and its line leaves Requests: Allergies says it");
    for (const id of [moving, doubled]) {
      assert.deepEqual(ev(id).updated_at, was(id).updated_at, "the move is not an edit: the saved time stays");
      const { allergies_notes: _a, special_requests: _s, ...rest } = ev(id);
      const { allergies_notes: _b, special_requests: _t, ...restBefore } = was(id);
      assert.deepEqual(rest, restBefore, "no other field of the party changed");
    }
    // What the record's cell, the prints and the Day-of view read (shared/beoAllergy.ts): nothing lost, nothing red that says none.
    const readOf = (snap: typeof after, id: string) => {
      const e = snap.events.find((x) => x.id === id)!;
      return beoAllergyOf({ allergiesNotes: e.allergies_notes, dietaryNotes: snap.kitchen.find((k) => k.event_id === id)?.dietary_notes, specialRequests: e.special_requests });
    };
    const key = (line: string) => line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    for (const id of ours) {
      const shown = new Set((readOf(after, id).text ?? "").split("\n").map(key));
      for (const line of (readOf(before, id).text ?? "").split("\n").filter(Boolean)) assert.ok(shown.has(key(line)), `a line the Allergies value showed is still shown (${id})`);
    }
    assert.equal(readOf(after, saysNone).state, "none_recorded", "'Allergy: none' is no allergy: 'No allergy recorded. Ask the family.', never 'none' in red");
    for (const id of [untouched, past, both, archived, saysNone, asks, otherOperator]) {
      assert.deepEqual(after.events.find((e) => e.id === id), was(id), "untouched, its saved time too");
      assert.deepEqual(after.kitchen.find((k) => k.event_id === id), before.kitchen.find((k) => k.event_id === id));
    }
    assert.deepEqual(after.rows.filter((r) => r.event_id === both), before.rows.filter((r) => r.event_id === both), "a key whose stable key holds a row: left");
    // The keys of before, with the tick.
    const ticked = after.rows.find((r) => r.event_id === oldKeys)!;
    assert.deepEqual([ticked.source_key, ticked.is_completed], ["kids_food::grp:zz dessert", true], "the Day-of tick kept under the stable key");
    assert.deepEqual(ev(oldKeys).suppressed_timeline_sources, ["bar_service::line:zz-b2", "cake"], "the hidden row under its stable key, the rest kept in order");
    assert.equal(after.words.find((w) => w.event_id === oldKeys)!.source_key, "kids_food::line:zz-k3", "the words under the stable key");
    assert.deepEqual(ev(oldKeys).updated_at, was(oldKeys).updated_at);
    // Read with the alias of before gone: the stable keys alone find the tick, the hidden row and the words.
    const party = await withClient((c) => readOlderParty(c, oldKeys, { lock: false, stepWords: true }));
    const stableOnly = buildBeoProgramme({ ...party!.source, rows: party!.source.rows!.filter((r) => !/::\d{2}:\d{2}$/.test(r.sourceKey ?? "")) });
    const dessert = stableOnly.rows.find((r) => r.time === "16:30")!;
    assert.deepEqual([dessert.key, dessert.isCompleted], ["kids_food::grp:zz dessert", true]);
    assert.deepEqual(stableOnly.hidden.map((r) => r.key), ["cake", "bar_service::line:zz-b2"], "in time order: the cake's 16:00, the coffee's 16:45");
    assert.equal(stableOnly.rows.find((r) => r.time === "15:15")!.words, "ZZ TEST fries by the window");
  });

  await check("every changed field has its before-image in the job's own table; each moved party one logbook row of counts and places, no allergy's words", async () => {
    assert.deepEqual((await images(moving)).map((i) => `${i.table_name}.${i.column_name}`), ["core_events.allergies_notes", "core_events.special_requests", "beo_kitchen_plans.dietary_notes"]);
    assert.equal((await images(moving))[1]!.before_value, "ZZ TEST balloons, blue\r\nAllergy: ZZ peanuts\r\nZZ TEST photo at 15:00", "the before-image exactly");
    assert.deepEqual((await images(oldKeys)).map((i) => `${i.table_name}.${i.column_name}`), ["core_events.suppressed_timeline_sources", "beo_timeline_items.source_key", "beo_timeline_step_words.source_key"]);
    for (const id of [untouched, past, both, archived, saysNone, asks, otherOperator]) assert.equal((await images(id)).length, 0);
    const [row] = await logbook(moving);
    assert.equal(row!.summary_text, `BEO "ZZ TEST Mila moving ${run}": one-time move: 3 allergy lines moved into Allergies (1 from Requests, 2 from the Day-of dietary notes; 1 already there)`);
    assert.deepEqual(row!.meta, { eventId: moving, job: "beo-k", run: runId, moved: { special_requests: 1, day_of_dietary_notes: 2, alreadyThere: 1, added: 2 } });
    assert.equal(row!.created_by, null);
    assert.equal(row!.tenant_id, tenant);
    assert.equal(row!.branch_id, branch);
    const [keys] = await logbook(oldKeys);
    assert.equal(keys!.summary_text, `BEO "ZZ TEST Mila old keys ${run}": one-time move: 1 timeline row, 1 hidden row, 1 row of words kept under the timeline's new keys`);
    for (const id of ours) for (const r of await logbook(id)) assert.ok(!SECRET_WORDS.test(`${r.summary_text} ${r.metadata_json}`), "no allergy's words in a logbook row");
    for (const id of [untouched, past, both, archived, saysNone, asks, otherOperator]) assert.equal((await logbook(id)).length, 0);
    assert.ok((activityTypes as readonly string[]).includes("beo_data_moved"), "the app knows the row's type");
  });

  let afterMove: Awaited<ReturnType<typeof snapshot>>;
  await check("a second run moves 0: nothing written, no new before-image, no new logbook row", async () => {
    afterMove = await snapshot(ours);
    const imagesBefore = (await q(`select count(*)::int as n from ${MOVES_TABLE}`))[0]!.n;
    const counts = await withClient((c) => runOlderPartiesMove(c, { mode: "apply", runId: randomUUID(), ...scope }));
    assert.equal(counts.partiesMoved, 0);
    assert.deepEqual([counts.partiesWithLine, counts.partiesWithOldKeys], [0, 0]);
    assert.deepEqual(await snapshot(ours), afterMove);
    assert.equal((await q(`select count(*)::int as n from ${MOVES_TABLE}`))[0]!.n, imagesBefore);
    for (const id of ours) assert.ok((await logbook(id)).length <= 1);
    const dry = await withClient((c) => runOlderPartiesMove(c, { mode: "dry", ...scope }));
    assert.equal(dry.partiesMoved, 0, "and a dry run after it finds nothing either");
  });

  await check("verify: every line the run took is still in the Allergies box; a Save from a page read before the move (the Day-of view's box, no part version) that writes the box without them is named by id, nothing changed", async () => {
    const fine = await withClient((c) => verifyOlderPartiesMove(c, { runId }));
    assert.deepEqual(fine, { parties: 2, linesTaken: 4, partiesMissing: 0, linesMissing: 0, missingIds: [] });
    const box = afterMove.events.find((e) => e.id === moving)!.allergies_notes;
    await q("update core_events set allergies_notes = 'ZZ sesame' where id = $1", [moving]);
    const lost = await withClient((c) => verifyOlderPartiesMove(c, { runId }));
    assert.deepEqual(lost, { parties: 2, linesTaken: 4, partiesMissing: 1, linesMissing: 2, missingIds: [moving] }, "the kiwi and the peanuts, by count; the party by id");
    assert.ok(!SECRET_WORDS.test(JSON.stringify(lost)));
    await q("update core_events set allergies_notes = $2 where id = $1", [moving, box]);
  });

  await check("the undo of one party of a run (--party) puts back that party only, exactly; the run's other parties stay moved", async () => {
    const one = await withClient((c) => undoOlderPartiesMove(c, { runId, undoRunId: randomUUID(), eventId: oldKeys }));
    assert.deepEqual([one.partiesRestored, one.changedSince, one.alreadyUndone], [1, 0, 0]);
    const now = await snapshot(ours);
    for (const part of ["events", "kitchen", "rows", "words"] as const) {
      const of = (snap: typeof now) => snap[part].filter((r) => (part === "events" ? r.id : r.event_id) === oldKeys);
      assert.deepEqual(of(now), of(before), `the one party put back exactly (${part})`);
    }
    for (const id of [moving, doubled]) assert.deepEqual(now.events.find((e) => e.id === id), afterMove.events.find((e) => e.id === id), "the run's other parties stay moved");
    const dry = await withClient((c) => runOlderPartiesMove(c, { mode: "dry", ...scope }));
    assert.deepEqual([dry.partiesMoved, dry.partiesWithOldKeys], [1, 1], "a run again would move that party again");
  });

  await check("the undo restores every field exactly, its tick and keys too; a party edited since the move is left as edited; a second undo puts nothing back twice", async () => {
    await q("update core_events set special_requests = 'ZZ TEST typed after the move' where id = $1", [doubled]);
    const edited = (await snapshot([doubled])).events[0];
    const undo = await withClient((c) => undoOlderPartiesMove(c, { runId, undoRunId: randomUUID() }));
    assert.deepEqual([undo.partiesRestored, undo.changedSince, undo.alreadyUndone], [1, 1, 1], "the party put back alone before is not put back twice");
    assert.deepEqual(undo.changedSinceIds, [doubled], "the party edited since, by its id only");
    const now = await snapshot(ours);
    const restored = (id: string) => ({
      events: now.events.filter((e) => e.id === id),
      kitchen: now.kitchen.filter((k) => k.event_id === id),
      rows: now.rows.filter((r) => r.event_id === id),
      words: now.words.filter((w) => w.event_id === id),
    });
    for (const id of [moving, oldKeys]) {
      assert.deepEqual(restored(id), {
        events: before.events.filter((e) => e.id === id),
        kitchen: before.kitchen.filter((k) => k.event_id === id),
        rows: before.rows.filter((r) => r.event_id === id),
        words: before.words.filter((w) => w.event_id === id),
      }, `every field of the party exactly as before the move (${id})`);
    }
    assert.deepEqual(now.events.find((e) => e.id === doubled), edited, "an edit made after the move is never written over");
    const [, put] = await logbook(moving);
    assert.equal(put!.meta.undo, true);
    assert.ok(!SECRET_WORDS.test(`${put!.summary_text} ${put!.metadata_json}`));
    const again = await withClient((c) => undoOlderPartiesMove(c, { runId, undoRunId: randomUUID() }));
    assert.deepEqual([again.partiesRestored, again.alreadyUndone, again.changedSince], [0, 2, 1]);
  });

  // ─── K2, the owner's list ──────────────────────────────────────────────────

  const repeats = await party("repeats");
  // A typed row at the cake's 16:00 named like it; one at the kids' menu's 14:45 that only shares a word; one at the drinks' 14:30 named like no moment; the cake named at another minute.
  for (const [label, offset, order] of [["ZZ TEST Birthday cake", 120, 1], ["ZZ TEST Kids' games", 45, 2], ["ZZ TEST Barbie dance", 30, 3], ["ZZ TEST Cake photos", 60, 4]] as const) {
    await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, is_system_generated, sort_order) values ($1, $2, $3, false, $4)", [repeats, label, offset, order]);
  }
  const hiddenRepeats = await party("repeats archived", { archived: true });
  const cancelledRepeats = await party("repeats cancelled", { status: "cancelled" });
  const pastRepeats = await party("repeats past", { date: PAST });
  for (const id of [hiddenRepeats, cancelledRepeats, pastRepeats]) {
    await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, is_system_generated, sort_order) values ($1, 'ZZ TEST Birthday cake', 120, false, 1)", [id]);
  }

  await check("K2: a typed row that repeats a row the BEO makes at its minute is listed; one that only shares a word, or names a moment at another minute, is not; archived, cancelled and past parties are not read; nothing is changed", async () => {
    const all = [repeats, hiddenRepeats, cancelledRepeats, pastRepeats];
    const was = await snapshot(all);
    const { looked, parties, list } = await withClient((c) => olderPartiesRepeats(c, scope));
    assert.deepEqual(await snapshot(all), was, "a report changes nothing");
    assert.equal(parties, 1);
    assert.ok(looked >= 1);
    assert.deepEqual(list, [{ date: UPCOMING, park: `ZZ TEST 1103 park ${run}`, party: `ZZ TEST Mila repeats ${run}`, time: "16:00", typedRow: "ZZ TEST Birthday cake", repeats: "Cake moment" }]);
  });

  await check("K2 marks exactly what the Programme part marks: the app's own source of the party gives the same repeats", async () => {
    const read = await import(pathToFileURL(join(APP_DIR, "server", "lib", "beoProgrammeRead.ts")).href);
    const { db } = await import(pathToFileURL(join(APP_DIR, "server", "db.ts")).href);
    const appSource = await read.programmeSourceOf(db, repeats);
    const party = await withClient((c) => readOlderParty(c, repeats, { lock: false, stepWords: true }));
    assert.deepEqual(typedRepeatsOf(party!.source), typedRepeatsOf(appSource));
    assert.deepEqual(buildBeoProgramme(party!.source), buildBeoProgramme(appSource), "the whole list the same, read either way");
    const { pool: appPool } = await import(pathToFileURL(join(APP_DIR, "server", "db.ts")).href);
    await appPool.end();
  });

  // ─── The job as the launcher sends it ──────────────────────────────────────

  await check("the bundle the launcher sends runs on node with only pg beside it: counts only in its lines; K2's list sealed for the launcher's key, opened it is the list", async () => {
    const launcher = await import(pathToFileURL(join(APP_DIR, "..", "..", "tools", "data", "beo-older-parties.mjs")).href);
    const bundle: string = await launcher.bundleJob();
    const keys = launcher.listKeys();
    const jobRun = (options: Record<string, unknown>) => {
      const command: string = launcher.jobCommand(launcher.jobScript(bundle, options), "oto-app-staging");
      const code = /^node -e "(.*)"$/.exec(command)![1]!;
      // The job's own line, read from stdin here (a Windows command line holds 32 KB; Render's runs it with -e).
      const out = spawnSync(process.execPath, ["-"], { cwd: APP_DIR, env: { ...process.env, DATABASE_URL }, input: code, encoding: "utf8", timeout: 120_000 });
      return { status: out.status, stderr: out.stderr, lines: out.stdout.split(/\r?\n/).filter(Boolean) };
    };
    const runJob = (options: Record<string, unknown>) => {
      const out = jobRun(options);
      assert.equal(out.status, 0, out.stderr);
      return out.lines;
    };
    const named = { database: DATABASE, tenant: slug };
    const dry = runJob({ mode: "dry-run", today: TODAY, ...named });
    assert.ok(dry.every((l) => l.startsWith("BEO-K ")), "every line is the job's own");
    assert.ok(dry.some((l) => l.startsWith("BEO-K dry-run {")) && dry.some((l) => l.startsWith("BEO-K done ")));
    const dryCounts = JSON.parse(dry.find((l) => l.startsWith("BEO-K dry-run "))!.slice("BEO-K dry-run ".length));
    const scoped = await withClient((c) => runOlderPartiesMove(c, { mode: "dry", today: TODAY, tenantId: tenant }));
    assert.equal(dryCounts.looked, scoped.looked, "only the named operator's parties are read");
    const lines = runJob({ mode: "repeats", today: TODAY, publicKey: keys.publicKey, ...named });
    const printed = lines.filter((l) => !l.startsWith("BEO-K-LIST "));
    assert.ok(!printed.some((l) => /ZZ TEST/.test(l)), "no title and no row in the printed lines");
    assert.ok(!lines.some((l) => /ZZ TEST|Birthday cake/.test(l)), "nor in the sealed ones");
    const csv: string = launcher.openList(lines, keys.privateKey);
    assert.ok(csv.startsWith('"Date","Park","Party","Time","Typed row","Looks like a repeat of"\r\n'));
    assert.ok(csv.includes(`"${UPCOMING}","ZZ TEST 1103 park ${run}","ZZ TEST Mila repeats ${run}","16:00","ZZ TEST Birthday cake","Cake moment"`));
    // The sealed list in parts, as a longer list comes: read back in order; one part missing, no list at all.
    const sealed = lines.filter((l) => l.startsWith("BEO-K-LIST ")).map((l) => l.split(" ")[2]!).join("");
    const half = Math.ceil(sealed.length / 2);
    const parts = [`BEO-K-LIST 2/2 ${sealed.slice(half)}`, `BEO-K-LIST 1/2 ${sealed.slice(0, half)}`];
    assert.equal(launcher.openList(parts, keys.privateKey), csv);
    assert.throws(() => launcher.openList(parts.slice(1), keys.privateKey), /incomplete/);
    assert.throws(() => launcher.openList(printed, keys.privateKey), /no list/);
    assert.throws(() => launcher.openList(lines, launcher.listKeys().privateKey), "another key cannot open it");

    // Never a database it was not told by name, never another operator's parties, never the list inside a checkout.
    const was = await snapshot(ours);
    const imagesWere = (await q(`select count(*)::int as n from ${MOVES_TABLE}`))[0]!.n;
    for (const [options, refusal] of [
      [{ mode: "apply", run: randomUUID(), tenant: slug }, /runs only on a database named to it/],
      [{ mode: "apply", run: randomUUID(), tenant: slug, database: "zz_not_this_database" }, /refused: this database is not zz_not_this_database/],
      [{ mode: "dry-run", today: TODAY, database: DATABASE }, /operators: name one/],
      [{ mode: "apply", run: randomUUID(), today: TODAY, database: DATABASE, tenant: "zz-no-such-operator" }, /no single operator named/],
      [{ mode: "repeats", today: TODAY, ...named, outDir: APP_DIR }, /never written inside a git checkout/],
    ] as const) {
      const out = jobRun(options);
      assert.equal(out.status, 1, JSON.stringify(options));
      assert.ok(out.lines.length === 1 && out.lines[0]!.startsWith("BEO-K error ") && refusal.test(out.lines[0]!), `${out.lines.join(" | ")} for ${JSON.stringify(options)}`);
    }
    assert.deepEqual(await snapshot(ours), was, "a refused job changes nothing");
    assert.equal((await q(`select count(*)::int as n from ${MOVES_TABLE}`))[0]!.n, imagesWere);
    assert.throws(() => launcher.outFolder(APP_DIR), /never written inside a git checkout/);
    assert.equal(insideCheckout(APP_DIR), true);
    assert.equal(insideCheckout(tmpdir()), false);
    assert.equal(typeof launcher.outFolder(tmpdir()), "string");
  });

  await check("the keys move's pure rule: no step for a key of before, or its stable key already held, leaves it; a ticked row keeps its tick", () => {
    const rows = new Map<string, { legacyKey?: string }>([["kids_food", {}], ["kids_food::grp:zz dessert", { legacyKey: "kids_food::16:30" }], ["kids_food::line:zz-k3", { legacyKey: "kids_food::15:15" }]]);
    const move = keyMoveOf({
      rows,
      hidden: ["kids_food::15:15", "kids_food::09:00"],
      storedRows: [{ id: "r1", sourceKey: "kids_food::16:30", isCompleted: true }, { id: "r2", sourceKey: "kids_food::09:00" }],
      words: [{ id: "w1", sourceKey: "kids_food::15:15" }, { id: "w2", sourceKey: "kids_food::line:zz-k3" }],
    });
    assert.deepEqual(move.hiddenAfter, ["kids_food::line:zz-k3", "kids_food::09:00"]);
    assert.equal(move.hiddenMoved, 1);
    assert.deepEqual(move.rows, [{ id: "r1", from: "kids_food::16:30", to: "kids_food::grp:zz dessert", ticked: true }]);
    assert.deepEqual(move.words, [], "the stable key already holds words: the old ones are left");
    assert.equal(move.left, 2, "a row with no step now, and words whose stable key is held");
  });

  console.log(`beo-older-parties.check: ${checks} checks passed`);
} finally {
  if (readerMade) await q(`drop owned by ${reader}`).then(() => q(`drop role ${reader}`)).catch(() => console.log(`  (the role ${reader} could not be dropped)`));
  await pool.end();
}
process.exit(checks === 18 ? 0 : 1);
