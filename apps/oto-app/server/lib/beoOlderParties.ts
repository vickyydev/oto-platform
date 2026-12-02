import { saysNoAllergy } from "@shared/beoAllergy";
import { beoTimedMadeSteps, type BeoTimelineSource } from "@shared/beoTimeline";
import { buildBeoProgramme, type BeoProgrammeSource } from "@shared/beoProgramme";

/**
 * SCRUM-1103 (BEO redesign story K: older parties and one-time data; BUILD_PLAN.md 1.1 M8, 1.2,
 * section 7 row K, D8, D24; PART_ROUTES.md 10 and 13.5). THE ONE-TIME MOVES OF THE UPCOMING
 * PARTIES, run once per database by a one-off job (script/beo-older-parties.ts), never by the app.
 *
 * K1, the allergies' one home (D8 A). Until now an upcoming party could hold an allergy in three
 * places, which the one Allergies value joins (shared/beoAllergy.ts): the Allergies box
 * (`core_events.allergies_notes`), the Day-of view's "Dietary Notes" (`beo_kitchen_plans.dietary_notes`)
 * and the lines of Special Requests that begin "Allergy:" (AI Fill wrote them there before story G).
 * The move puts the two older places into the box:
 *   - every line of the Day-of dietary notes that holds a word, and every line of Special Requests
 *     that begins with an allergy label and a colon or a dash ("Allergy:", "Allergies -", "ALLERGY：",
 *     "Food allergy:", "แพ้:", "อาการแพ้:", "Аллергия:"), its label taken off ("Allergy: peanuts" goes
 *     in as "peanuts");
 *   - the box keeps what it holds, character for character, and gains each moved line once: a line
 *     whose words the box already holds on a line of its own (case, punctuation and a label aside)
 *     is not added again;
 *   - a line leaves its old place only in the transaction that leaves it in the box; nothing else
 *     of a note changes by one character (the line goes with one line break: its own, or the one
 *     before it when it is the last line); a place left empty is emptied (null);
 *   - a line that is only a label ("Allergies:" over a list) stays where it is, as does a line that
 *     only mentions an allergy further on ("cake with no nuts, allergy"): neither is a line the
 *     Allergies value reads;
 *   - a line that says there is no allergy ("Allergy: none", "No allergies", Thai and Russian,
 *     `saysNoAllergy`) and a question ("Allergy: nuts?") are no allergy recorded (D8): they stay
 *     where they were typed and are counted (`noneLeft`, `questionsLeft`), so the record's Allergy
 *     cell never shows "none" in red and a question is asked, not recorded;
 *   - an archived party is not touched (counted: `archivedWithLine`, `archivedWithOldKeys`).
 *
 * The keys of before (PART_ROUTES.md 13.5). Story D keyed a dish's own serving time by its group or
 * line ("kids_food::grp:dessert") instead of its time ("kids_food::13:00"), and moves a party's
 * stored rows and hidden keys only when that party is saved again (the generator), reading the old
 * key through an alias for one release. The sweep the alias needs before it goes is here: for every
 * upcoming party, a stored row the Day-of view ticks (its tick with it), a hidden key and words on a
 * row still under a serving time's key of before take the stable key, by the generator's own rule
 * (`generateTimelineFromBeo`, `movedHiddenKeys`): a key of before no step stands for now, or whose
 * stable key already holds a row, is left as it is.
 *
 * K2, the owner's one-time list (D24 A): the upcoming parties' older typed timeline rows that read
 * like a repeat of a row the BEO makes at the same minute, exactly as the Programme part marks them
 * (`buildBeoProgramme`'s `repeatOf`, the same-moment guard's rule and word list). It changes nothing.
 *
 * Every move: a DRY RUN that changes nothing and says counts only; each party in a transaction of its
 * own under the BEO's write lock and the party's row lock (as every BEO writer); a before-image of
 * every changed field in the job's own table (`job_beo_k_moves`), so `undoOlderPartiesMove` restores
 * it exactly; one Activity Logbook row per moved party (`beo_data_moved`: what kind of line moved
 * from where, counts only); a second run finds nothing to move. Past parties are never read for a
 * move, archived ones are counted and never moved, and a run reads one operator's parties (the job
 * names it). The party's saved time (`updated_at`) is left as it is: the move is not an edit. After
 * a move, `verifyOlderPartiesMove` names any party whose box a later Save wrote without a moved line.
 *
 * No text of a party ever leaves this module but into the database it came from, and K2's list into
 * the hands of the caller: the counts are what is printed.
 */

/** The smallest client the moves need: node-postgres's Client or PoolClient. */
export interface BeoKClient {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

// ─── K1: the allergy lines (pure) ───────────────────────────────────────────────

/** The labels a line of Special Requests begins with when it is an allergy line, in the park's three languages. */
const ALLERGY_LABEL = "(?:food[ \\t]+allerg(?:y|ies)|allergic[ \\t]+to|allerg(?:y|ies|ic|ens?)|อาการแพ้|ภูมิแพ้|แพ้อาหาร|แพ้|(?:пищевая[ \\t]+)?аллерг(?:ия|ии|ены|ен))";
/** An optional bullet, the label, a colon (or a full-width one) or a dash with a space after it, then the allergy. */
const ALLERGY_LINE = new RegExp(`^[ \\t]*(?:[-•*·][ \\t]+)?${ALLERGY_LABEL}[ \\t]*(?:[:：]|[-–—](?=[ \\t]))[ \\t]*(.*?)[ \\t]*$`, "iu");

/** The allergy a labelled line names ("Allergy: peanuts" names "peanuts"); null when the line is no allergy line, "" when it is only a label. */
export function allergyOfLine(line: string): string | null {
  const m = ALLERGY_LINE.exec(line);
  return m ? m[1] ?? "" : null;
}

/** A question ("Allergy: nuts?"): something to ask the family, not an allergy recorded. */
export const isQuestion = (text: string): boolean => /[?？][ \t]*$/.test(text);

/** A line's words as two lines are compared: its label aside, then case, spacing and punctuation aside. */
export function allergyWordsKey(line: string): string {
  const named = allergyOfLine(line);
  return (named === null ? line : named)
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");
}

/** A text as its lines, each with the line break that ends it ("" for the last): joined back, the text exactly. */
export function linesWithBreaks(text: string): Array<{ line: string; end: string }> {
  const out: Array<{ line: string; end: string }> = [];
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ line: m[1] ?? "", end: m[2] ?? "" });
    if (!m[2]) break;
  }
  return out;
}

/**
 * The text with the lines at these places taken out, every other character kept: a line goes with
 * its own line break, or, when it is the last line, with the break before it. Null when nothing is left.
 */
export function withoutLines(text: string, drop: ReadonlySet<number>): string | null {
  const parts = linesWithBreaks(text).map((p) => ({ ...p }));
  const kept: Array<{ line: string; end: string }> = [];
  parts.forEach((part, i) => {
    if (!drop.has(i)) {
      kept.push(part);
      return;
    }
    if (part.end === "" && kept.length > 0) kept[kept.length - 1]!.end = "";
  });
  const left = kept.map((p) => p.line + p.end).join("");
  return left === "" ? null : left;
}

/** The fields of a party K1 reads and writes. */
export interface AllergyPlaces {
  allergiesNotes: string | null;
  specialRequests: string | null;
  dietaryNotes: string | null;
}

export type AllergySource = "special_requests" | "day_of_dietary_notes";

/** What K1 does to one party. `changed` is false when nothing moves (the party is not touched). */
export interface AllergyMove {
  changed: boolean;
  after: AllergyPlaces;
  /** Lines taken from each place. */
  moved: Record<AllergySource, number>;
  /** Of those, lines whose words the box already held (or an earlier moved line brought): not added again. */
  alreadyThere: number;
  /** Lines added to the box. */
  added: number;
  /** Lines that are only an allergy label ("Allergies:" over a list), left where they are. */
  labelsLeft: number;
  /** Lines that say there is no allergy ("Allergy: none", `saysNoAllergy`), left where they are (D8). */
  noneLeft: number;
  /** Lines that ask ("Allergy: nuts?"), left where they are: a question is not an allergy recorded. */
  questionsLeft: number;
}

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null);

/**
 * K1 for one party (pure): the Day-of dietary notes' lines, then the Special Requests' allergy lines
 * (the order the Allergies value has always shown them in), each added to the box once, each taken
 * from its old place.
 */
export function allergyMoveOf(places: AllergyPlaces): AllergyMove {
  const box = textOf(places.allergiesNotes);
  const requests = textOf(places.specialRequests);
  const dietary = textOf(places.dietaryNotes);
  const have = new Set(linesWithBreaks(box ?? "").map((p) => allergyWordsKey(p.line)).filter(Boolean));
  const add: string[] = [];
  const moved: Record<AllergySource, number> = { special_requests: 0, day_of_dietary_notes: 0 };
  let alreadyThere = 0;
  let labelsLeft = 0;
  let noneLeft = 0;
  let questionsLeft = 0;
  /** A line that names no allergy (D8) or asks one stays where it is: true when it does, counted. */
  const stays = (words: string): boolean => {
    if (saysNoAllergy(words)) {
      noneLeft += 1;
      return true;
    }
    if (isQuestion(words)) {
      questionsLeft += 1;
      return true;
    }
    return false;
  };
  /** The box holds these words once the move is written: added now, or there already. */
  const take = (words: string) => {
    const key = allergyWordsKey(words);
    if (have.has(key)) {
      alreadyThere += 1;
      return;
    }
    have.add(key);
    add.push(words);
  };

  // The Day-of view's "Dietary Notes": every line of it is the party's dietary or allergy note (D8 A:
  // the box merges into Allergies), a label in front taken off. A line with no word at all (a row of
  // dashes) says nothing to move and stays, as do a label alone, a "none" and a question.
  let dietaryAfter = dietary;
  if (dietary) {
    const drop = new Set<number>();
    linesWithBreaks(dietary).forEach((part, i) => {
      const line = part.line.trim();
      if (!/[\p{L}\p{N}]/u.test(line)) return;
      const named = allergyOfLine(line);
      if (named !== null && !allergyWordsKey(named)) {
        labelsLeft += 1;
        return;
      }
      const words = named ?? line;
      if (stays(words)) return;
      drop.add(i);
      moved.day_of_dietary_notes += 1;
      take(words);
    });
    if (drop.size > 0) dietaryAfter = withoutLines(dietary, drop);
  }

  // Special Requests: the lines that begin with an allergy label. A label with no allergy after it stays.
  let requestsAfter = requests;
  if (requests) {
    const drop = new Set<number>();
    linesWithBreaks(requests).forEach((part, i) => {
      const named = allergyOfLine(part.line);
      if (named === null) return;
      if (!allergyWordsKey(named)) {
        labelsLeft += 1;
        return;
      }
      if (stays(named)) return;
      drop.add(i);
      moved.special_requests += 1;
      take(named);
    });
    if (drop.size > 0) requestsAfter = withoutLines(requests, drop);
  }

  let boxAfter = box;
  if (add.length > 0) {
    const lines = add.join("\n");
    boxAfter = !box ? lines : /[\r\n]$/.test(box) ? `${box}${lines}` : `${box}\n${lines}`;
  }
  const changed = moved.special_requests + moved.day_of_dietary_notes > 0;
  return {
    changed,
    after: { allergiesNotes: boxAfter, specialRequests: requestsAfter, dietaryNotes: dietaryAfter },
    moved,
    alreadyThere,
    added: add.length,
    labelsLeft,
    noneLeft,
    questionsLeft,
  };
}

// ─── The keys of before (pure) ──────────────────────────────────────────────────

/**
 * The stored automatic rows the timeline's timed steps make, by key, each with its serving time's key
 * of before when it has one: `madeStepRowsOf` (server/lib/beoTimelineRead.ts) to the letter, without
 * its words, offsets and roles (only the keys move). Read from 14:00 for a party with no start, and
 * nothing for a start the generator cannot read, as the generator does.
 */
export function stepKeysOf(startTime: string | null, src: BeoTimelineSource): Map<string, { legacyKey?: string }> {
  const startTimeParts = startTime?.split(":").map(Number) || [14, 0];
  const startTotalMin = startTimeParts[0]! * 60 + startTimeParts[1]!;
  const rows = new Map<string, { legacyKey?: string }>();
  for (const step of beoTimedMadeSteps(src)) {
    const offsetMinutes = step.clock.minute - startTotalMin;
    if (Number.isNaN(offsetMinutes)) continue;
    rows.set(step.key, step.legacyKey && step.legacyKey !== step.key ? { legacyKey: step.legacyKey } : {});
  }
  return rows;
}

/** The hidden keys with each key of before moved to its step's key (`movedHiddenKeys` to the letter); null when none moved. */
export function hiddenKeysMoved(hidden: readonly string[], rows: Map<string, { legacyKey?: string }>): string[] | null {
  const byLegacy = new Map<string, string>();
  for (const [key, row] of rows) if (row.legacyKey) byLegacy.set(row.legacyKey, key);
  let moved = false;
  const next: string[] = [];
  for (const key of hidden) {
    const to = rows.has(key) ? key : byLegacy.get(key) ?? key;
    if (to !== key) moved = true;
    if (!next.includes(to)) next.push(to);
  }
  return moved ? next : null;
}

/** A stored row or a row of words that carries a source key. */
export interface KeyedRow {
  id: string;
  sourceKey: string | null;
  isCompleted?: boolean;
}

/** What the move of keys does to one party. */
export interface KeyMove {
  changed: boolean;
  /** The hidden keys after, when they move. */
  hiddenAfter: string[] | null;
  /** Hidden keys of before moved. */
  hiddenMoved: number;
  /** Stored rows the Day-of view ticks, re-keyed (each keeps its tick). */
  rows: Array<{ id: string; from: string; to: string; ticked: boolean }>;
  /** Rows of words on a row the BEO makes, re-keyed. */
  words: Array<{ id: string; from: string; to: string }>;
  /** Rows under a key of before left as they are: no step stands for it now, or its stable key already holds one. */
  left: number;
}

const SERVING_KEY_OF_BEFORE = /^(?:kids_food|adults_food|bar_service)::\d{2}:\d{2}$/;

/** The move of keys for one party (pure), by the generator's rule. `storedRows` are its system rows in the order the readers take them (the last of one key wins). */
export function keyMoveOf(input: {
  rows: Map<string, { legacyKey?: string }>;
  hidden: readonly string[];
  storedRows: readonly KeyedRow[];
  words: readonly KeyedRow[];
}): KeyMove {
  const { rows } = input;
  const hiddenAfter = hiddenKeysMoved(input.hidden, rows);
  const legacyKeys = new Set([...rows.values()].map((r) => r.legacyKey).filter((key): key is string => !!key));
  const hiddenMoved = hiddenAfter ? input.hidden.filter((key) => !rows.has(key) && legacyKeys.has(key)).length : 0;
  const plan = (held: readonly KeyedRow[]) => {
    const byKey = new Map<string, KeyedRow>();
    for (const row of held) if (row.sourceKey) byKey.set(row.sourceKey, row);
    const moves: Array<{ row: KeyedRow; from: string; to: string }> = [];
    for (const [key, { legacyKey }] of rows) {
      if (!legacyKey || rows.has(legacyKey) || byKey.has(key)) continue;
      const row = byKey.get(legacyKey);
      if (!row) continue;
      moves.push({ row, from: legacyKey, to: key });
      byKey.delete(legacyKey);
      byKey.set(key, row);
    }
    const movedIds = new Set(moves.map((m) => m.row.id));
    const left = held.filter((r) => !movedIds.has(r.id) && !!r.sourceKey && SERVING_KEY_OF_BEFORE.test(r.sourceKey) && !rows.has(r.sourceKey)).length;
    return { moves, left };
  };
  const stored = plan(input.storedRows);
  const words = plan(input.words);
  const out: KeyMove = {
    changed: false,
    hiddenAfter,
    hiddenMoved,
    rows: stored.moves.map((m) => ({ id: m.row.id, from: m.from, to: m.to, ticked: !!m.row.isCompleted })),
    words: words.moves.map((m) => ({ id: m.row.id, from: m.from, to: m.to })),
    left: stored.left + words.left,
  };
  out.changed = !!hiddenAfter || out.rows.length > 0 || out.words.length > 0;
  return out;
}

// ─── Reading a party ────────────────────────────────────────────────────────────

/** One upcoming party as the moves and the list read it. */
export interface OlderParty {
  id: string;
  tenantId: string;
  branchId: string | null;
  park: string | null;
  title: string;
  eventDate: string;
  isArchived: boolean;
  status: string;
  places: AllergyPlaces;
  kitchenPlanId: string | null;
  /** Allergy lines in the party's other notes, counted for the owner, never moved (counts only). */
  labelledElsewhere: Record<string, number>;
  hidden: string[];
  source: BeoProgrammeSource;
  storedRows: KeyedRow[];
  words: KeyedRow[];
}

const str = (value: unknown): string | null => (typeof value === "string" ? value : value == null ? null : String(value));
const num = (value: unknown): number | null => (typeof value === "number" ? value : value == null ? null : Number(value));
const bool = (value: unknown): boolean => value === true;

/** The upcoming birthday parties, by the park's own day (its time zone, else Bangkok's): their ids, in date order. */
export async function upcomingPartyIds(
  client: BeoKClient,
  opts: { today?: string; tenantId?: string; includeArchived?: boolean } = {},
): Promise<string[]> {
  const { rows } = await client.query(
    `select e.id
       from core_events e
       left join branches b on b.id = e.branch_id
      where e.event_type = 'birthday'
        and e.event_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        and e.event_date >= coalesce($1::text, to_char((now() at time zone coalesce(b.timezone, 'Asia/Bangkok'))::date, 'YYYY-MM-DD'))
        and ($2::uuid is null or e.tenant_id = $2::uuid)
        and ($3::boolean or not e.is_archived)
      order by e.event_date, e.start_time, e.id`,
    [opts.today ?? null, opts.tenantId ?? null, opts.includeArchived !== false],
  );
  return rows.map((r) => String(r.id));
}

/** Whether the app's migration 0064 (story A) is in: the table of words on a row the BEO makes. */
async function hasStepWords(client: BeoKClient): Promise<boolean> {
  const { rows } = await client.query(`select to_regclass('beo_timeline_step_words') is not null as present`);
  return rows[0]?.present === true;
}

/** One party read whole; with `lock`, under the BEO's write lock and the party's row lock (inside the caller's transaction). */
export async function readOlderParty(client: BeoKClient, id: string, opts: { lock: boolean; stepWords: boolean }): Promise<OlderParty | null> {
  const forUpdate = opts.lock ? " for update of e" : "";
  if (opts.lock) await client.query("select pg_advisory_xact_lock(hashtext($1::text))", [id]);
  const [event] = (await client.query(
    `select e.id, e.tenant_id, e.branch_id, b.name as park, e.title, e.event_date, e.start_time, e.end_time, e.is_archived, e.status,
            e.allergies_notes, e.special_requests, e.internal_staff_notes, e.cake_notes, e.suppressed_timeline_sources
       from core_events e left join branches b on b.id = e.branch_id
      where e.id = $1${forUpdate}`,
    [id],
  )).rows;
  if (!event) return null;
  const [kitchen] = (await client.query(
    `select id, food_required, menus, simplified_menus, service_schedule, cake_mode, cake_time, cake_notes, cake_quantity, dietary_notes, kitchen_notes
       from beo_kitchen_plans where event_id = $1${opts.lock ? " for update" : ""}`,
    [id],
  )).rows;
  const [setup] = (await client.query(`select setup_required, setup_tasks, setup_items, setup_deadline_offset_minutes from beo_setup_plans where event_id = $1`, [id])).rows;
  const [bar] = (await client.query(`select service_time, items from beo_bar_plans where event_id = $1`, [id])).rows;
  const [billing] = (await client.query(`select add_ons->'partyDetails'->>'notes' as pos_notes from beo_event_billing where event_id = $1`, [id])).rows;
  const acts = (await client.query(`select id, custom_name, start_time, notes, outside_company from beo_entertainment_items where event_id = $1 order by sort_order, created_at, id`, [id])).rows;
  const rows = (await client.query(
    `select id, label, offset_from_start_minutes, is_system_generated, source_key, is_completed, assigned_to_type, sort_order
       from beo_timeline_items where event_id = $1 order by sort_order, created_at, id${opts.lock ? " for update" : ""}`,
    [id],
  )).rows;
  const words = opts.stepWords
    ? (await client.query(`select id, source_key, words from beo_timeline_step_words where event_id = $1 order by updated_at, id${opts.lock ? " for update" : ""}`, [id])).rows
    : [];
  const shows = (await client.query(`select id, name, billable from beo_entertainment_selections where event_id = $1 order by sort_order, created_at, id`, [id])).rows;

  const labelledElsewhere: Record<string, number> = {};
  const countLabelled = (field: string, value: unknown) => {
    const n = linesWithBreaks(textOf(value) ?? "").filter((p) => allergyOfLine(p.line)).length;
    if (n > 0) labelledElsewhere[field] = n;
  };
  countLabelled("kitchen_notes", kitchen?.kitchen_notes);
  countLabelled("internal_staff_notes", event.internal_staff_notes);
  countLabelled("cake_notes", event.cake_notes);
  countLabelled("kitchen_cake_notes", kitchen?.cake_notes);
  countLabelled("pos_notes", billing?.pos_notes);

  const hidden = Array.isArray(event.suppressed_timeline_sources) ? (event.suppressed_timeline_sources as unknown[]).map(String) : [];
  const source: BeoProgrammeSource = {
    startTime: str(event.start_time),
    endTime: str(event.end_time),
    suppressedSources: hidden,
    setupPlan: setup
      ? {
        setupRequired: bool(setup.setup_required),
        setupTasks: setup.setup_tasks,
        setupItems: Array.isArray(setup.setup_items) ? (setup.setup_items as unknown[]).map(String) : null,
        setupDeadlineOffsetMinutes: num(setup.setup_deadline_offset_minutes),
      }
      : null,
    kitchenPlan: kitchen
      ? {
        foodRequired: bool(kitchen.food_required),
        menus: kitchen.menus,
        simplifiedMenus: kitchen.simplified_menus,
        serviceSchedule: kitchen.service_schedule,
        cakeMode: str(kitchen.cake_mode),
        cakeTime: str(kitchen.cake_time),
        cakeNotes: str(kitchen.cake_notes),
        cakeQuantity: num(kitchen.cake_quantity),
      }
      : null,
    barPlan: bar ? { serviceTime: str(bar.service_time), items: bar.items } : null,
    activities: acts.map((a) => ({
      id: String(a.id),
      customName: str(a.custom_name),
      startTime: str(a.start_time),
      person: null,
      people: [],
      notes: str(a.notes),
      outsideCompany: bool(a.outside_company),
      peopleEntries: [],
    })),
    rows: rows.map((r) => ({
      id: String(r.id),
      label: String(r.label),
      offsetFromStartMinutes: Number(r.offset_from_start_minutes),
      isSystemGenerated: bool(r.is_system_generated),
      sourceKey: str(r.source_key),
      isCompleted: bool(r.is_completed),
      assignedToType: str(r.assigned_to_type),
      sortOrder: num(r.sort_order),
    })),
    stepWords: words.map((w) => ({ sourceKey: String(w.source_key), words: String(w.words) })),
    billedShows: shows.map((s) => ({ id: String(s.id), name: String(s.name), billable: s.billable !== false })),
  };
  return {
    id: String(event.id),
    tenantId: String(event.tenant_id),
    branchId: str(event.branch_id),
    park: str(event.park),
    title: String(event.title),
    eventDate: String(event.event_date),
    isArchived: bool(event.is_archived),
    status: String(event.status),
    places: { allergiesNotes: str(event.allergies_notes), specialRequests: str(event.special_requests), dietaryNotes: str(kitchen?.dietary_notes) },
    kitchenPlanId: kitchen ? String(kitchen.id) : null,
    labelledElsewhere,
    hidden,
    source,
    storedRows: rows.filter((r) => bool(r.is_system_generated)).map((r) => ({ id: String(r.id), sourceKey: str(r.source_key), isCompleted: bool(r.is_completed) })),
    words: words.map((w) => ({ id: String(w.id), sourceKey: str(w.source_key) })),
  };
}

/** Both moves of one party (pure). The keys move only where the app's story A tables are (`stepWords`). */
export function olderPartyMoveOf(party: OlderParty): { allergy: AllergyMove; keys: KeyMove } {
  return {
    allergy: allergyMoveOf(party.places),
    keys: keyMoveOf({ rows: stepKeysOf(party.source.startTime ?? null, party.source), hidden: party.hidden, storedRows: party.storedRows, words: party.words }),
  };
}

// ─── The job's own table: before-images for the undo ───────────────────────────

/** The job's own table. Not the app's: no migration makes it, nothing of the app reads it, no foreign key holds a party. */
export const MOVES_TABLE = "job_beo_k_moves";

export async function ensureMovesTable(client: BeoKClient): Promise<void> {
  await client.query(`create table if not exists ${MOVES_TABLE} (
    id bigserial primary key,
    run_id uuid not null,
    event_id uuid not null,
    move text not null,
    table_name text not null,
    row_id text not null,
    column_name text not null,
    before_value jsonb,
    after_value jsonb,
    moved_at timestamptz not null default now(),
    undone_at timestamptz,
    undone_by_run uuid
  )`);
  await client.query(`create index if not exists ${MOVES_TABLE}_run on ${MOVES_TABLE} (run_id)`);
  await client.query(`create index if not exists ${MOVES_TABLE}_event on ${MOVES_TABLE} (event_id)`);
  // SCRUM-1103 review: the before-images hold the notes' own words (a child's allergy among them),
  // so the table is its owner's alone, the login that reads and writes those notes: whatever the
  // schema's default privileges give a new table (a reporting or read-only role) is taken back, on
  // every run, before a word is written into it.
  await client.query(`revoke all on table ${MOVES_TABLE} from public`);
  const { rows } = await client.query(
    `select distinct a.grantee::regrole::text as grantee
       from pg_class c cross join lateral aclexplode(c.relacl) a
      where c.oid = to_regclass($1) and a.grantee <> 0 and a.grantee <> c.relowner`,
    [MOVES_TABLE],
  );
  for (const row of rows) await client.query(`revoke all on table ${MOVES_TABLE} from ${String(row.grantee)}`);
}

/** The fields the moves write, and the only ones the undo restores. */
const WRITABLE: Record<string, { table: string; column: string; id: string; array?: boolean }> = {
  "core_events.allergies_notes": { table: "core_events", column: "allergies_notes", id: "id" },
  "core_events.special_requests": { table: "core_events", column: "special_requests", id: "id" },
  "core_events.suppressed_timeline_sources": { table: "core_events", column: "suppressed_timeline_sources", id: "id", array: true },
  "beo_kitchen_plans.dietary_notes": { table: "beo_kitchen_plans", column: "dietary_notes", id: "id" },
  "beo_timeline_items.source_key": { table: "beo_timeline_items", column: "source_key", id: "id" },
  "beo_timeline_step_words.source_key": { table: "beo_timeline_step_words", column: "source_key", id: "id" },
};

type Stored = string | string[] | null;

async function writeField(client: BeoKClient, field: string, rowId: string, value: Stored): Promise<void> {
  const w = WRITABLE[field];
  if (!w) throw new Error(`not a field the move writes: ${field}`);
  await client.query(`update ${w.table} set ${w.column} = $1${w.array ? "::text[]" : ""} where ${w.id} = $2`, [value, rowId]);
}

async function readField(client: BeoKClient, field: string, rowId: string): Promise<{ found: boolean; value: Stored }> {
  const w = WRITABLE[field];
  if (!w) throw new Error(`not a field the move writes: ${field}`);
  const { rows } = await client.query(`select ${w.column} as value from ${w.table} where ${w.id} = $1 for update`, [rowId]);
  if (rows.length === 0) return { found: false, value: null };
  const v = rows[0]!.value;
  return { found: true, value: Array.isArray(v) ? (v as unknown[]).map(String) : str(v) };
}

const sameStored = (a: Stored, b: Stored): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ─── The Activity Logbook row ───────────────────────────────────────────────────

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the logbook says of one party's move: counts and places, never a line's words. */
export function movedWords(allergy: AllergyMove | null, keys: KeyMove | null): string {
  const said: string[] = [];
  if (allergy?.changed) {
    const from: string[] = [];
    if (allergy.moved.special_requests) from.push(`${allergy.moved.special_requests} from Requests`);
    if (allergy.moved.day_of_dietary_notes) from.push(`${allergy.moved.day_of_dietary_notes} from the Day-of dietary notes`);
    const total = allergy.moved.special_requests + allergy.moved.day_of_dietary_notes;
    said.push(`${plural(total, "allergy line")} moved into Allergies (${from.join(", ")}${allergy.alreadyThere ? `; ${allergy.alreadyThere} already there` : ""})`);
  }
  if (keys?.changed) {
    const parts: string[] = [];
    if (keys.rows.length) parts.push(plural(keys.rows.length, "timeline row"));
    if (keys.hiddenMoved) parts.push(plural(keys.hiddenMoved, "hidden row"));
    if (keys.words.length) parts.push(plural(keys.words.length, "row of words", "rows of words"));
    said.push(`${parts.join(", ")} kept under the timeline's new keys`);
  }
  return `one-time move: ${said.join("; ")}`;
}

/** The party named as the logbook names a BEO (`BEO "<title>": …`, server/lib/beoActivity.ts). */
const onBeo = (title: string, said: string): string => `BEO "${title || "untitled"}": ${said}`.slice(0, 2000);

async function logbookRow(client: BeoKClient, party: { id: string; tenantId: string; branchId: string | null; title: string }, summary: string, metadata: Record<string, unknown>): Promise<void> {
  await client.query(
    `insert into activity_log (branch_id, activity_type, summary_text, metadata_json, created_by, tenant_id)
     values ($1::varchar, 'beo_data_moved', $2, $3, null, coalesce((select tenant_id from branches where id = $1::varchar), $4::uuid))`,
    [party.branchId, onBeo(party.title, summary), JSON.stringify({ eventId: party.id, ...metadata }), party.tenantId],
  );
}

// ─── K1 and the keys: the run ───────────────────────────────────────────────────

export interface MoveCounts {
  /** Upcoming birthday parties read. */
  looked: number;
  /** Of those, archived: read for the counts below, never moved. */
  archived: number;
  /** Archived parties holding an allergy line a move would take (left as they are). */
  archivedWithLine: number;
  /** Archived parties holding a key of before (left as they are). */
  archivedWithOldKeys: number;
  /** Parties with an allergy line to move. */
  partiesWithLine: number;
  /** Lines by where they are (or were) kept. */
  lines: Record<AllergySource, number>;
  /** Lines whose words the box already held. */
  alreadyInAllergies: number;
  /** Lines added to the box. */
  added: number;
  /** "Allergies:" lines with nothing after them, left where they are. */
  labelsLeft: number;
  /** Lines that say there is no allergy, left where they are (D8): never in the box, never red. */
  noneLeft: number;
  /** Lines that ask ("Allergy: nuts?"), left where they are: for a person to ask the family. */
  questionsLeft: number;
  /** Allergy lines in other notes (kitchen notes, the final message, cake notes, the older POS notes): counted, never moved. */
  labelledElsewhere: Record<string, number>;
  /** Parties with a key of before to move. */
  partiesWithOldKeys: number;
  keys: { rows: number; ticked: number; hidden: number; words: number; left: number };
  /** False on a database before the app's migration 0064: the keys are not read there. */
  keysRead: boolean;
  /** Parties changed (in a dry run: that would change). */
  partiesMoved: number;
}

const emptyCounts = (): MoveCounts => ({
  looked: 0,
  archived: 0,
  archivedWithLine: 0,
  archivedWithOldKeys: 0,
  partiesWithLine: 0,
  lines: { special_requests: 0, day_of_dietary_notes: 0 },
  alreadyInAllergies: 0,
  added: 0,
  labelsLeft: 0,
  noneLeft: 0,
  questionsLeft: 0,
  labelledElsewhere: {},
  partiesWithOldKeys: 0,
  keys: { rows: 0, ticked: 0, hidden: 0, words: 0, left: 0 },
  keysRead: true,
  partiesMoved: 0,
});

function addCounts(c: MoveCounts, party: OlderParty, allergy: AllergyMove, keys: KeyMove): void {
  c.looked += 1;
  if (party.isArchived) {
    // SCRUM-1103 review: an archived party is never moved; what it holds is counted for the owner.
    c.archived += 1;
    if (allergy.changed) c.archivedWithLine += 1;
    if (keys.changed) c.archivedWithOldKeys += 1;
    return;
  }
  for (const [field, n] of Object.entries(party.labelledElsewhere)) c.labelledElsewhere[field] = (c.labelledElsewhere[field] ?? 0) + n;
  c.labelsLeft += allergy.labelsLeft;
  c.noneLeft += allergy.noneLeft;
  c.questionsLeft += allergy.questionsLeft;
  c.keys.left += keys.left;
  if (allergy.changed) {
    c.partiesWithLine += 1;
    c.lines.special_requests += allergy.moved.special_requests;
    c.lines.day_of_dietary_notes += allergy.moved.day_of_dietary_notes;
    c.alreadyInAllergies += allergy.alreadyThere;
    c.added += allergy.added;
  }
  if (keys.changed) {
    c.partiesWithOldKeys += 1;
    c.keys.rows += keys.rows.length;
    c.keys.ticked += keys.rows.filter((r) => r.ticked).length;
    c.keys.hidden += keys.hiddenMoved;
    c.keys.words += keys.words.length;
  }
  if (allergy.changed || keys.changed) c.partiesMoved += 1;
}

export interface MoveOptions {
  /** "dry": read in one read-only transaction, change nothing. "apply": move, party by party. */
  mode: "dry" | "apply";
  /** The run's id (the undo's key). Required to apply. */
  runId?: string;
  /** The day that counts as today (YYYY-MM-DD); else each park's own today. */
  today?: string;
  /** One park group only (the checks' own rows). */
  tenantId?: string;
  /** Checks only: fail after the first write of the first party that moves, to prove that party is left whole. */
  failAfterFirstWrite?: boolean;
}

/**
 * K1 and the move of keys over every upcoming birthday party that is not archived (an archived one
 * is read for its counts only). A dry run reads in one read-only
 * transaction and writes nothing (not even the job's table). An apply moves each party in its own
 * transaction: the BEO's write lock, the party's row lock, the writes, their before-images, the
 * logbook row, then commit; a failure rolls that party back whole and stops the run (a run again
 * carries on: what moved is not found again).
 */
export async function runOlderPartiesMove(client: BeoKClient, opts: MoveOptions): Promise<MoveCounts> {
  const counts = emptyCounts();
  if (opts.mode === "dry") {
    await client.query("begin transaction read only");
    try {
      counts.keysRead = await hasStepWords(client);
      for (const id of await upcomingPartyIds(client, opts)) {
        const party = await readOlderParty(client, id, { lock: false, stepWords: counts.keysRead });
        if (!party) continue;
        const { allergy, keys } = olderPartyMoveOf(party);
        addCounts(counts, party, allergy, counts.keysRead ? keys : noKeys());
      }
    } finally {
      await client.query("rollback");
    }
    return counts;
  }

  if (!opts.runId || !/^[0-9a-f-]{36}$/i.test(opts.runId)) throw new Error("an apply needs its run id (a uuid)");
  await ensureMovesTable(client);
  counts.keysRead = await hasStepWords(client);
  let failArmed = !!opts.failAfterFirstWrite;
  for (const id of await upcomingPartyIds(client, opts)) {
    await client.query("begin");
    try {
      const party = await readOlderParty(client, id, { lock: true, stepWords: counts.keysRead });
      if (!party) {
        await client.query("rollback");
        continue;
      }
      const moves = olderPartyMoveOf(party);
      const allergy = moves.allergy;
      const keys = counts.keysRead ? moves.keys : noKeys();
      // An archived party is counted, never moved (SCRUM-1103 review).
      if (party.isArchived || (!allergy.changed && !keys.changed)) {
        addCounts(counts, party, allergy, keys);
        await client.query("rollback");
        continue;
      }
      const images: Array<{ move: string; field: string; rowId: string; before: Stored; after: Stored }> = [];
      const write = async (move: string, field: string, rowId: string, before: Stored, after: Stored) => {
        if (sameStored(before, after)) return;
        await writeField(client, field, rowId, after);
        images.push({ move, field, rowId, before, after });
        if (failArmed) {
          failArmed = false;
          throw new Error("ZZ TEST: a failure after the first write");
        }
      };
      if (allergy.changed) {
        await write("allergy_lines", "core_events.allergies_notes", party.id, party.places.allergiesNotes, allergy.after.allergiesNotes);
        await write("allergy_lines", "core_events.special_requests", party.id, party.places.specialRequests, allergy.after.specialRequests);
        if (party.kitchenPlanId) await write("allergy_lines", "beo_kitchen_plans.dietary_notes", party.kitchenPlanId, party.places.dietaryNotes, allergy.after.dietaryNotes);
      }
      if (keys.changed) {
        if (keys.hiddenAfter) await write("timeline_keys", "core_events.suppressed_timeline_sources", party.id, party.hidden, keys.hiddenAfter);
        for (const r of keys.rows) await write("timeline_keys", "beo_timeline_items.source_key", r.id, r.from, r.to);
        for (const w of keys.words) await write("timeline_keys", "beo_timeline_step_words.source_key", w.id, w.from, w.to);
      }
      for (const image of images) {
        await client.query(
          `insert into ${MOVES_TABLE} (run_id, event_id, move, table_name, row_id, column_name, before_value, after_value)
           values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
          [opts.runId, party.id, image.move, WRITABLE[image.field]!.table, image.rowId, WRITABLE[image.field]!.column, JSON.stringify(image.before), JSON.stringify(image.after)],
        );
      }
      await logbookRow(client, party, movedWords(allergy, keys), {
        job: "beo-k",
        run: opts.runId,
        moved: allergy.changed ? { ...allergy.moved, alreadyThere: allergy.alreadyThere, added: allergy.added } : undefined,
        keys: keys.changed ? { rows: keys.rows.length, ticked: keys.rows.filter((r) => r.ticked).length, hidden: keys.hiddenMoved, words: keys.words.length } : undefined,
      });
      await client.query("commit");
      addCounts(counts, party, allergy, keys);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
  return counts;
}

const noKeys = (): KeyMove => ({ changed: false, hiddenAfter: null, hiddenMoved: 0, rows: [], words: [], left: 0 });

// ─── The undo ───────────────────────────────────────────────────────────────────

export interface UndoCounts {
  /** Parties of the run put back as they were. */
  partiesRestored: number;
  /** Fields restored. */
  fields: number;
  /** Parties left as they are: a field the run moved has changed since (or its row is gone). */
  changedSince: number;
  /** Their ids, for a person to look at (ids only). */
  changedSinceIds: string[];
  /** Parties of the run already put back. */
  alreadyUndone: number;
}

/**
 * Puts back every field a run moved, exactly as it was before, party by party in a transaction of
 * its own under the same locks; a party any of whose fields changed since the run is left as it is
 * and counted (an edit made after the move is never written over). Twice-safe: a party put back is
 * not put back again. With `eventId`, only that party of the run is put back (a proof on one invented
 * party, or one party a person found wrong); the run's other parties stay moved.
 */
export async function undoOlderPartiesMove(client: BeoKClient, opts: { runId: string; undoRunId: string; eventId?: string }): Promise<UndoCounts> {
  const counts: UndoCounts = { partiesRestored: 0, fields: 0, changedSince: 0, changedSinceIds: [], alreadyUndone: 0 };
  await ensureMovesTable(client);
  const { rows: events } = await client.query(
    `select event_id, bool_and(undone_at is not null) as undone from ${MOVES_TABLE}
      where run_id = $1 and ($2::uuid is null or event_id = $2::uuid) group by event_id order by min(id)`,
    [opts.runId, opts.eventId ?? null],
  );
  for (const ev of events) {
    const eventId = String(ev.event_id);
    if (ev.undone === true) {
      counts.alreadyUndone += 1;
      continue;
    }
    await client.query("begin");
    try {
      await client.query("select pg_advisory_xact_lock(hashtext($1::text))", [eventId]);
      const [party] = (await client.query(`select id, tenant_id, branch_id, title from core_events where id = $1 for update`, [eventId])).rows;
      const { rows: images } = await client.query(
        `select id, move, table_name, row_id, column_name, before_value, after_value from ${MOVES_TABLE}
          where run_id = $1 and event_id = $2 and undone_at is null order by id desc`,
        [opts.runId, eventId],
      );
      let conflict = !party;
      const restore: Array<{ field: string; rowId: string; before: Stored }> = [];
      for (const image of images) {
        const field = `${String(image.table_name)}.${String(image.column_name)}`;
        const now = await readField(client, field, String(image.row_id));
        if (!now.found || !sameStored(now.value, image.after_value as Stored)) {
          conflict = true;
          break;
        }
        restore.push({ field, rowId: String(image.row_id), before: image.before_value as Stored });
      }
      if (conflict) {
        await client.query("rollback");
        counts.changedSince += 1;
        counts.changedSinceIds.push(eventId);
        continue;
      }
      for (const r of restore) await writeField(client, r.field, r.rowId, r.before);
      await client.query(`update ${MOVES_TABLE} set undone_at = now(), undone_by_run = $3 where run_id = $1 and event_id = $2 and undone_at is null`, [opts.runId, eventId, opts.undoRunId]);
      const allergyFields = images.filter((i) => i.move === "allergy_lines").length;
      const keyFields = images.length - allergyFields;
      await logbookRow(
        client,
        { id: eventId, tenantId: String(party!.tenant_id), branchId: str(party!.branch_id), title: String(party!.title) },
        `one-time move put back (${[allergyFields ? plural(allergyFields, "allergy field") : "", keyFields ? plural(keyFields, "timeline key") : ""].filter(Boolean).join(", ")})`,
        { job: "beo-k", run: opts.runId, undoRun: opts.undoRunId, undo: true, fields: restore.length },
      );
      await client.query("commit");
      counts.partiesRestored += 1;
      counts.fields += restore.length;
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
  return counts;
}

export interface VerifyCounts {
  /** Parties of the run whose allergy lines moved (and not put back). */
  parties: number;
  /** Lines the run took from Requests or the Day-of notes. */
  linesTaken: number;
  /** Parties whose Allergies box no longer says one of them. */
  partiesMissing: number;
  /** Lines taken that the box no longer says. */
  linesMissing: number;
  /** Their ids, for a person to look at (ids only; the lines are in the job's table). */
  missingIds: string[];
}

/** The lines of `before` that are not in `after`, each line once for each time it went (by its text). */
function linesTaken(before: Stored, after: Stored): string[] {
  const left = new Map<string, number>();
  for (const p of linesWithBreaks(typeof after === "string" ? after : "")) left.set(p.line, (left.get(p.line) ?? 0) + 1);
  const taken: string[] = [];
  for (const p of linesWithBreaks(typeof before === "string" ? before : "")) {
    const n = left.get(p.line) ?? 0;
    if (n > 0) left.set(p.line, n - 1);
    else taken.push(p.line);
  }
  return taken;
}

/**
 * SCRUM-1103 review (a person's Save while the job runs): changes nothing. For every party a run
 * moved allergy lines on, whether the Allergies box still says every line the run took from
 * Requests and the Day-of notes. The Day-of view's Allergies box and the side-sheet editor write
 * the box whole with no part version, so one opened before the move and saved after it can write
 * the box without the moved lines; the lines are kept in the job's table, and this names the
 * parties (ids only) for a person to put them back. Run after every apply.
 */
export async function verifyOlderPartiesMove(client: BeoKClient, opts: { runId: string }): Promise<VerifyCounts> {
  const counts: VerifyCounts = { parties: 0, linesTaken: 0, partiesMissing: 0, linesMissing: 0, missingIds: [] };
  const { rows: present } = await client.query(`select to_regclass($1) is not null as present`, [MOVES_TABLE]);
  if (present[0]?.present !== true) return counts;
  await client.query("begin transaction read only");
  try {
    const { rows: images } = await client.query(
      `select event_id, column_name, before_value, after_value from ${MOVES_TABLE}
        where run_id = $1 and move = 'allergy_lines' and undone_at is null and column_name in ('special_requests', 'dietary_notes')
        order by id`,
      [opts.runId],
    );
    const byEvent = new Map<string, string[]>();
    for (const image of images) {
      const keys = linesTaken(image.before_value as Stored, image.after_value as Stored).map(allergyWordsKey).filter(Boolean);
      byEvent.set(String(image.event_id), [...(byEvent.get(String(image.event_id)) ?? []), ...keys]);
    }
    for (const [eventId, taken] of byEvent) {
      counts.parties += 1;
      counts.linesTaken += taken.length;
      const [event] = (await client.query(`select allergies_notes from core_events where id = $1`, [eventId])).rows;
      const box = new Set(linesWithBreaks(textOf(event?.allergies_notes) ?? "").map((p) => allergyWordsKey(p.line)).filter(Boolean));
      const missing = taken.filter((key) => !box.has(key)).length;
      if (missing > 0) {
        counts.partiesMissing += 1;
        counts.linesMissing += missing;
        counts.missingIds.push(eventId);
      }
    }
  } finally {
    await client.query("rollback");
  }
  return counts;
}

/** The runs in the job's table: parties and fields moved, and put back (counts only). */
export async function moveRuns(client: BeoKClient): Promise<Array<{ run: string; first: string; parties: number; fields: number; undone: number }>> {
  const { rows: present } = await client.query(`select to_regclass($1) is not null as present`, [MOVES_TABLE]);
  if (present[0]?.present !== true) return [];
  const { rows } = await client.query(
    `select run_id::text as run, min(moved_at)::text as first, count(distinct event_id)::int as parties, count(*)::int as fields,
            count(undone_at)::int as undone
       from ${MOVES_TABLE} group by run_id order by min(moved_at)`,
  );
  return rows.map((r) => ({ run: String(r.run), first: String(r.first), parties: Number(r.parties), fields: Number(r.fields), undone: Number(r.undone) }));
}

// ─── K2: the owner's list ───────────────────────────────────────────────────────

/** One older typed row that looks like a repeat of a row the BEO makes, as the owner's list says it. */
export interface TypedRepeat {
  date: string;
  park: string;
  party: string;
  time: string;
  typedRow: string;
  repeats: string;
}

/** The typed rows of one party the Programme part marks "Looks like a repeat of …" (pure). */
export function typedRepeatsOf(source: BeoProgrammeSource): Array<{ time: string; typedRow: string; repeats: string }> {
  return buildBeoProgramme(source)
    .rows.filter((row) => row.origin === "typed" && row.repeatOf)
    .map((row) => ({ time: row.time ?? "", typedRow: row.label, repeats: row.repeatOf!.label }));
}

/**
 * K2: every upcoming birthday party that is not archived or cancelled, and its typed rows that look
 * like a repeat (D24). Read in one read-only transaction; changes nothing.
 */
export async function olderPartiesRepeats(client: BeoKClient, opts: { today?: string; tenantId?: string } = {}): Promise<{ looked: number; parties: number; list: TypedRepeat[] }> {
  await client.query("begin transaction read only");
  try {
    const stepWords = await hasStepWords(client);
    const list: TypedRepeat[] = [];
    let looked = 0;
    const parties = new Set<string>();
    for (const id of await upcomingPartyIds(client, { ...opts, includeArchived: false })) {
      const party = await readOlderParty(client, id, { lock: false, stepWords });
      if (!party || party.status === "cancelled") continue;
      looked += 1;
      for (const r of typedRepeatsOf(party.source)) {
        parties.add(party.id);
        list.push({ date: party.eventDate, park: party.park ?? "", party: party.title, ...r });
      }
    }
    return { looked, parties: parties.size, list };
  } finally {
    await client.query("rollback");
  }
}

/** The owner's list as a spreadsheet's rows (CSV, one quoted field each). */
export function repeatsCsv(list: readonly TypedRepeat[]): string {
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const head = ["Date", "Park", "Party", "Time", "Typed row", "Looks like a repeat of"];
  return [head, ...list.map((r) => [r.date, r.park, r.party, r.time, r.typedRow, r.repeats])].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
