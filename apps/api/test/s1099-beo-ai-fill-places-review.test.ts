import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1099 house review: AI Fill puts times and outside shows in their place (BEO redesign
 * story G: G1 the form read, G2 the resolver, G3 the approval, G4 the review, Fetch from chat
 * and Load into Editor; BUILD_PLAN 2.5, 2.3, 2.2; D6, D8, D22, D23, D27, D28, D29, D30).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each
 * with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 19). The checks of the lane
 * run in the HR app: tests/beo-fill-times.check.ts (the reads, no database) and
 * tests/beo-fill-approve-places.check.ts (the approval, the review and Load into Editor against
 * a private database).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
const approve = source('server/lib/beoAiApprove.ts');
const shared = source('shared/beoAiFill.ts');
const aiRoutes = source('server/ai-routes.ts');
const resolver = source('server/lib/beoCatalogueFill.ts');
const formRead = source('server/lib/aiFill.ts');
const reviewLib = source('client/src/lib/beo-ai-review.ts');
const reviewUi = source('client/src/components/beo/beo-ai-review.tsx');
const fetchLib = source('client/src/lib/beo-fetch-from-chat.ts');
const loadLib = source('client/src/lib/beo-load-programme.ts');
const editor = source('client/src/components/beo/beo-event-editor.tsx');
const ci = readFileSync(fileURLToPath(new URL('../../../.github/workflows/ci.yml', import.meta.url)), 'utf8');

/** The text of a function, from its opening to the next marker. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1099 review: the approval writes each value in its place (G3)', () => {
  const programme = between(approve, 'async function writeProgramme(', '\nexport async function approveBeoAiFill(');
  const approval = between(approve, 'export async function approveBeoAiFill(', '\n}\n');

  it('pin: no typed timeline row is written any more (D22); the programme is written in the approval\'s own transaction, after its fields and before its record', () => {
    expect(approve).not.toContain('beoTimelineItems');
    expect(approve).not.toContain('offsetFromStartMinutes');
    const tx = approval.indexOf('const accepted = await db.transaction(async (tx) => {');
    const write = approval.indexOf('await writeProgramme(tx, {');
    expect(write).toBeGreaterThan(tx);
    expect(write).toBeGreaterThan(approval.indexOf('// SCRUM-827: the POS box (Party Details)'));
    expect(write).toBeLessThan(approval.indexOf('await input.recordActivity('));
  });

  it('pin: a show the park\'s list lacks is an activity marked Outside company with its note, never Special Requests text, never a show on the POS bill (D28)', () => {
    // The Special Requests line of before (`${show.name} x ${show.quantity} - entertainment and price unresolved; requested time …`).
    expect(approve).not.toContain('- entertainment and price unresolved`');
    expect(approve).not.toContain('`requested time ${show.time}`');
    expect(approve).not.toContain('unresolvedShows');
    // SCRUM-1170: it is marked "Outside company" only when the review says an outside company runs it (the
    // text said so); a review of before sends the mark for each such show, so it writes what it always wrote.
    expect(programme).toContain('entries.push({ name: e.name, time: e.time ?? null, note, outsideCompany: e.outsideCompany === true, moveTime, kind: e.outsideCompany === true ? "outside" : "typed" });');
    expect(programme).toContain('outsideCompany: entry.outsideCompany,');
    // Only a show of the park's list is a selection (the POS bill's line).
    expect(approval).toContain('const approvedEntertainment = body.entertainment.filter((show) => !!show.templateId);');
  });

  it('pin: an activity held by the same name is not added again; its other time moves only when the person took the chat\'s, else it is answered (D27, D29)', () => {
    expect(programme).toContain('const held = acts.find((a) => fold(a.customName) === fold(entry.name));');
    expect(programme).toContain('if (entry.moveTime) {');
    expect(programme).toContain('offered.push({ name: held.customName ?? entry.name, chat: entry.time, held: heldTime! });');
    expect(programme).toContain('if (offered.length > 0) notWritten.times = offered;');
  });

  it('pin: a moment of the chat\'s own named like a moment the BEO makes at its minute is that moment\'s words (D3\'s guard), and words go only where a moment has none (D23)', () => {
    // SCRUM-1127: an activity's short name and its note are the chat's words whole: both find its moment.
    expect(programme).toContain('const whole = entry.note ? `${entry.name} ${entry.note}` : entry.name;');
    expect(programme).toContain('const same = sameMomentOf(whole, beoClockOf(entry.time)?.minute ?? null, moments);');
    expect(programme).toContain('words.set(same.key, joinedWords(words.get(same.key), whole));');
    expect(programme).toContain('if (held?.words.trim()) {');
    expect(programme).toContain('.onConflictDoNothing({ target: [beoTimelineStepWords.eventId, beoTimelineStepWords.sourceKey] });');
  });

  it('pin: the allergies are merged into the Allergies box, never replacing it and never in Special Requests (D8)', () => {
    expect(approval).toContain('const merged = allergiesMerged(ev?.allergiesNotes ?? null, details.allergies);');
    expect(approval).toContain('eventUpdates.allergiesNotes = merged;');
    expect(reviewLib).toContain('allergy: "allergies" };');
    expect(reviewLib).not.toContain('`Allergy: ${r.text}`');
  });

  it('pin: the adults\' mode is stored only as asked; not asked, the stored mode stays (D6)', () => {
    expect(approval).toContain('...(modeAsked ? { adultsMode: modeAsked } : {}),');
    // SCRUM-1097 (D6): not asked, the adults' food the BEO holds (`adultsModeOf`) decides it.
    expect(approval).toContain('(modeAsked === undefined && adultsModeOf(menus, { beoStepsDoneAt: ev?.beoStepsDoneAt ?? null }) === "own")');
    expect(shared).toContain('adultsMode: z.enum(BEO_AI_ADULTS_MODES).optional(),');
  });

  it('pin: the body takes the new keys strictly: the programme\'s activities, the words by a moment\'s key, the allergies, a show\'s outside company and a moved time', () => {
    expect(shared).toContain('programmeActivities: z');
    expect(shared).toContain('stepWords: z.array(z.object({ key: z.enum(SAME_MOMENT_KEYS), words: text(ACTIVITY_NOTE_MAX) }).strict())');
    expect(shared).toContain('allergies: text(4000).optional(),');
    expect(shared).toContain('outsideCompany: z.boolean().optional(),');
    expect(shared).toContain('moveTime: z.literal(true).optional(),');
  });

  /**
   * FINDING (low; story I or K): the approval's programme writes move the Programme part's version
   * but leave no row the part's refusal can name (the approval's own row is `beo_ai_fill`, not one
   * of BEO_PART_ROW_TYPES), so a Programme window open meanwhile is refused "Changed elsewhere"
   * instead of "Changed by … at …". Nothing is lost: the window is refused, never overwritten.
   * Prescribed fix: give the approval's row `part: "programme"` (and "food", "event", "notes" as
   * it moves them) with the part versions it left, and add `beo_ai_fill` to BEO_PART_ROW_TYPES.
   */
  it.fails('FINDING: an approval that changes the programme is named by no part refusal', () => {
    expect(approval).toContain('partVersions');
  });
});

describe('SCRUM-1099 review: the review, Fetch from chat and Load into Editor (G4)', () => {
  it('pin: the review always shows the kids\', adults\' and bar time rows (D29), the outside show\'s own keep with its note (D28), the activities and the words, and the adults\' menu "Not chosen" unless said (D6)', () => {
    expect(reviewUi).toContain('{time(state.kidsFoodTime, "kidsFoodTime", "Kids\' food")}');
    expect(reviewUi).toContain('{time(state.adultsFoodTime, "adultsFoodTime", "Adults\' food")}');
    expect(reviewUi).toContain('{time(state.barServiceTime, "barServiceTime", "Bar service")}');
    expect(reviewUi).not.toContain('Keep as an unresolved request');
    expect(reviewLib).toContain('export const OUTSIDE_SHOW_KEEP = "Add as an activity · Outside company";');
    expect(reviewUi).toContain('data-testid="input-ai-review-outside-note"');
    expect(reviewUi).toContain('<option value="">Not chosen</option>');
    expect(reviewUi).not.toContain('data-testid="ai-review-timeline-step"');
  });

  it('pin: the review is read with what the BEO holds, and sends no typed step (D22)', () => {
    expect(aiRoutes.split('held: await programmeHeldOf(db, event.id),').length - 1).toBe(2);
    expect(between(reviewLib, 'export function approveDetailsOf(', '\n}\n')).not.toContain('out.timeline =');
    expect(reviewLib).toContain('out.programmeActivities = activities.map(');
  });

  it('pin: Fetch from chat lists the programme\'s changes to read, applies none of them (D30), and offers the allergies beside the box (D8)', () => {
    expect(fetchLib).toContain('list("programme", "Programme", NONE, `${a.time} ${a.name}`, a.from);');
    expect(fetchLib).toContain('if (allergies.length > 0) beside("allergiesNotes", allergies);');
    expect(between(fetchLib, 'export function applyFetchChanges(', '\n}\n')).not.toContain('programme');
  });

  it('pin (SCRUM-1170): the server places no free-text read for Load into Editor any more: there is one read and the review is the one way out; a programme a form still holds goes through the programme\'s one Save, no typed row', () => {
    // The form read and the function that placed its steps went with the one read.
    expect(resolver).not.toContain('placedFromFill');
    expect(aiRoutes).not.toContain('placedKeyOf(');
    expect(aiRoutes).toContain('res.json({ proposals: filled.proposals, review });');
    expect(loadLib).toContain('await apiRequest("PUT", `/api/events/${encodeURIComponent(eventId)}/beo/programme`, loaded.body);');
    expect(loadLib).toContain('keepAsActivity: true');
    const apply = between(editor, 'const handleAiFillApply = async () => {', '\n  };\n');
    expect(apply).not.toContain('/beo/timeline');
    expect(apply).not.toContain('writeLoadedProgramme(');
    const save = between(editor, 'const saveMutation = useMutation({', 'const handleSave = async () => {');
    expect(save).toContain('programmeNotice = await writeLoadedProgramme(eventId, held);');
  });

  it('pin (the review): a chat\'s adults\' food beside another the BEO holds is offered, never applied silently (D6, D27)', () => {
    expect(approve).toContain('adultsMode: adultsModeOf(plan?.menus, event ? { beoStepsDoneAt: event.beoStepsDoneAt ?? null } : undefined),');
    expect(reviewLib).toContain('if (held && held !== "unset" && held !== said.value) {');
    expect(reviewLib).toContain('...adultsModeOpening(p.adultsMode, review.held?.adultsMode),');
    expect(reviewUi).toContain('data-testid="checkbox-ai-review-adults-mode-offer"');
  });

  it('pin (the review): a step naming nothing but a moment with a field, at another time, is never a second row (P12)', () => {
    const place = between(resolver, 'export function placeStep(', '\n}\n');
    const rule = place.indexOf('if (named.length === 1 && !wordsOf(named[0]!)) {');
    expect(rule).toBeGreaterThan(-1);
    expect(rule).toBeLessThan(place.indexOf('addActivity(p, step, from);'));
  });

  it('pin (SCRUM-1170): an allergy is read once, into the Allergies box, by the one read: no second read proposes it again, and the saved prompts are read by nothing', () => {
    // The form read's own allergy field, and the code that joined it to the conversation's, are gone.
    expect(resolver).not.toContain('fill.event?.allergies');
    expect(formRead).not.toContain('BeoFillSchema');
    expect(formRead).not.toContain('readSetting');
    // The Allergies box is the field map's own notes box, which the one read's structure is generated from.
    const map = source('shared/beoFillFields.ts');
    expect(map).toContain('{ key: "allergy", part: "food", label: "Allergies", to: "details.requests[allergy]", ask: "an allergy or a food intolerance, one note each, never said again in another box" },');
    // The times and the adults' food each have their one field there too.
    for (const key of ['time("kidsFoodTime", "food", "Kids\' food time", "event.kidsFoodTime"', 'time("adultsFoodTime", "food", "Adults\' food time", "event.adultsFoodTime"', 'time("drinksTime", "food", "Bar time", "event.barServiceTime"', 'choice("adultsFood", "food", "Adults\' food", "event.adultsMode", ["own", "same", "none"]']) {
      expect(map, key).toContain(key);
    }
  });

  it('pin: the app job runs the lane\'s two checks', () => {
    expect(ci).toContain('run: npx tsx tests/beo-fill-times.check.ts');
    expect(ci).toContain('run: npx tsx tests/beo-fill-approve-places.check.ts');
  });

  /**
   * FINDING (low; story C2, the client lane): the side-sheet editor has no Allergies box, so the
   * allergies Load into Editor or Fetch from chat add to it are seen only in the toast or the
   * fetch's row until Save writes them (the record's header and Food & Drinks show them after).
   * Prescribed fix: the Food & Drinks window of story C (C2) holds the Allergies box; until the
   * side sheet retires (K4), it shows the box read-only beside Kitchen notes.
   */
  it.fails('FINDING: the side sheet shows no Allergies box for what AI Fill adds to it', () => {
    expect(editor).toContain('data-testid="input-allergies-notes"');
  });
});
