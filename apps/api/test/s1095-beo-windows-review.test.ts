import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1095 house review: the BEO record's edit windows (BEO redesign story C), this lane's
 * part: the frame every window shares (open from the part's Edit, seeded once with the part's
 * version, one Save through the part's own route, the refusal kept on screen with the typing,
 * the leave question, the device draft, the part read again after a Save) and C1, the Event
 * window (the package applied at Save in one transaction, add-ons D11, Other extra D10, the
 * contact line D4, the whole plan moved with the start D25); and C2, the Food & Drinks window (the
 * one Allergies value, typed counts, Add a dish from the POS menu, the adults' own menu D6, the
 * cake without a price D12, a price only for a dish not on the POS menu D16, today's paid-line
 * refusal and additional-bill question, the phone's two sheets D3); C3, the Notes window (D5, the
 * phone's notes sheet, an amount in a note waiting for the owner B27/R-10); C4, "Save first?" before
 * a print and before anything the family is sent, the menu link and the reset of the family's
 * choices in the Food & Drinks window; and More's Rename, Change park and Archive….
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each
 * with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md sections 4, 9, 14 and 16). The
 * lane's checks run in the HR app: tests/beo-move-plan.check.ts and
 * tests/beo-event-window.check.ts (pure), tests/beo-event-window-routes.check.ts (the route
 * against a private database), tests/beo-event-window-ui.check.ts (the record and the window
 * under jsdom, in CI); C2's tests/beo-food-window.check.ts (pure), tests/beo-food-window-routes.check.ts
 * (the Food & Drinks route against a private database) and tests/beo-food-window-ui.check.ts; C3's
 * tests/beo-notes-window.check.ts (pure) and tests/beo-notes-window-ui.check.ts; C4's and More's
 * tests/beo-record-actions-ui.check.ts (both under jsdom, in CI).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
/** The code of a source with its comments taken out, so words in a comment never pass a pin. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
const RECORD = 'client/src/components/beo/record';
const record = (file: string) => source(`${RECORD}/${file}`);
const windowFiles = (readdirSync(APP(`${RECORD}/windows`)) as string[]).filter((f) => /\.(ts|tsx)$/.test(f));
const frame = record('BeoRecord.tsx');
const windows = record('windows/index.tsx');
const partWindow = record('windows/usePartWindow.ts');
const frameUi = record('windows/PartWindow.tsx');
const draft = record('useWindowDraft.ts');
const model = record('windows/eventWindowModel.ts');
const eventWindow = record('windows/EventWindow.tsx');
const partRoutes = source('server/beo-part-routes.ts');
const bodies = source('server/lib/beoPartBodies.ts');
const move = source('server/lib/beoMovePlan.ts');
const foodModel = record('windows/foodWindowModel.ts');
const foodWindow = record('windows/FoodWindow.tsx');
const editor = source('client/src/components/beo/beo-event-editor.tsx');
const notesModel = record('windows/notesWindowModel.ts');
const notesWindow = record('windows/NotesWindow.tsx');
const renameWindow = record('windows/RenameWindow.tsx');
const familyLinks = record('familyLinks.ts');
const changePark = record('ChangeParkDialog.tsx');
const context = record('RecordContext.tsx');

/** The text of a function or a handler, from its opening to the next marker. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1095 review: the window frame', () => {
  it('pin: Edit opens the part\'s window when it has one, today\'s side sheet otherwise (R9); a phone opens only the notes\' and the allergy\'s (D3)', () => {
    const edit = between(code(frame), 'const edit = useCallback(', '\n  );\n');
    expect(edit).toContain('if (windowOpensOn(part, layout)) {\n        setOpenWindow(part);');
    expect(edit).toContain('setOlderForm({ autoFill: null });');
    expect(between(windows, 'export const RECORD_WINDOWS', '};')).toContain('event: EventWindow,');
    expect(between(windows, 'export function windowOpensOn(', '\n}\n')).toContain('return layout !== "phone" || part === "notes" || part === "food";');
    // More keeps the older form until K4; the record's read is held still only under that form.
    expect(code(frame)).toContain('{ id: "older-form", label: "Edit in the older BEO form"');
    expect(code(frame)).toContain('const { beoRead, reads, activitiesSettled } = useRecordReads(eventId, { live: olderForm === null });');
  });

  it('pin: a window is seeded once, from the read of the moment it opens, never again while it is open (PART_ROUTES 14.3)', () => {
    // SCRUM-1096 (D4): the Programme opens on its own list, with the versions that read answered (`versionsOf`).
    expect(code(partWindow)).toContain('const [opening] = useState(() => ({ seed: spec.seedOf(beo), versions: { ...(spec.versionsOf ? spec.versionsOf() : beo.partVersions ?? {}) } as PartVersions }));');
    expect(code(draft)).toContain('const [held, setHeld] = useState(() => ({ seed: seedNow, draft: seedNow, versions: versionsNow }));');
    // Only the person's own action re-seeds: Restore, or Load the newest after a refusal.
    expect((code(draft).match(/setHeld\(\{ seed:/g) ?? []).length).toBe(2);
  });

  it('pin: a Save goes only to the part\'s own route, PUT, with the body the window builds; a 409 keeps the draft and shows the server\'s words', () => {
    const save = between(code(partWindow), 'const save = useCallback(', '}, [close, eventId, label, refresh, toast]);');
    expect(save).toContain('res = await fetch(s.path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "include" });');
    expect(save).toContain('if (res.status === 409 && answer?.code === "BEO_PART_CHANGED") {');
    expect(save.indexOf('stateRef.current.forget();', save.indexOf('if (res.ok) {'))).toBeGreaterThan(-1);
    expect(save).toContain('await refresh();');
    // A refusal never forgets the draft: forget() is called only when nothing is to be sent, or the Save went through.
    const refused = save.slice(save.indexOf('const words ='));
    expect(refused).not.toContain('forget');
    // No window writes anything else: no side-sheet Save, no package route, no billing.
    for (const file of windowFiles) {
      const text = code(record(`windows/${file}`));
      expect(text, file).not.toMatch(/apiRequest\(|package-snapshot|\/beo\/billing|method: "(POST|PATCH|DELETE)"/);
    }
    // C4: the one other writer a window calls is the family's link (familyLinks.ts), after "Save first?",
    // and it writes only today's four routes of that link.
    const writers = windowFiles.filter((file) => /from "\.\.\/familyLinks"/.test(record(`windows/${file}`)));
    expect(writers).toEqual(['FoodWindow.tsx']);
    const posted = [...code(familyLinks).matchAll(/apiRequest\("(\w+)", (`[^`]*`|"[^"]*")/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(posted).toEqual([
      'GET `/api/beo/set-menu-selections/${encodeURIComponent(eventId)}`',
      'POST "/api/beo/set-menu-selections"',
      'POST "/api/beo/set-menu-selections"',
      'POST `/api/beo/set-menu-selections/${encodeURIComponent(eventId)}/reset`',
    ]);
    // SCRUM-1116: the link reaches the family's chat only through the send window's Send (who receives
    // it and the exact words first): familyLinks.ts names the preview and the send and posts neither;
    // the Food & Drinks window opens the record's send window (FamilySendHost), never the send.
    expect(code(familyLinks)).toContain('return { previewPath: `${path}/preview`, sendPath: path, fallback: "The menu link was not sent." };');
    expect(code(foodWindow)).toContain('openFamilySend(menuLinkSendAsk(eventId), (outcome) => {');
    expect(code(foodWindow)).not.toMatch(/\/beo\/menu-link/);
  });

  it('pin: the device draft is kept per person, party and part, in try/catch, never written over while the one of before waits for its answer, and gone after Save or Close without saving', () => {
    expect(draft).toContain('`beo-window-draft:v1:${userId ?? "anyone"}:${eventId}:${part}`');
    for (const fn of ['export function readStoredDraft<D>(', 'export function writeStoredDraft<D>(', 'export function removeStoredDraft(']) {
      expect(between(draft, fn, '\n}\n'), fn).toContain('try {');
    }
    const keep = between(code(draft), '  useEffect(() => {\n    if (stored) return;', '}, [held, dirty, stored, storageKey]);');
    expect(keep).toContain('writeStoredDraft<D>(storageKey,');
    expect(code(frame)).toContain('for (const draft of Object.values(draftsRef.current)) draft?.discard?.();');
    // SCRUM-1101: the window's banners are one component the window and a new party's step both draw.
    expect(code(frameUi)).toContain('<WindowBanners controller={c} timeZone={timeZone} />');
    expect(code(record('windows/WindowBanners.tsx'))).toContain('Restore your unsaved changes from {clockWordsOf(c.offer.at, timeZone) ?? "before"}?');
  });

  it('pin: "Load the newest" puts the person\'s own rows on top of the newest list row by row, never their whole list of before over it (the review of the lane: the family\'s new choice was dropped)', () => {
    const merge = between(code(draft), 'export function mergeOwnChanges<D>(', '\n}\n');
    expect(merge).toContain('? mergeOwnRows(rows[0], rows[1], rows[2])');
    const rows = between(code(draft), 'function mergeOwnRows(', '\n}\n');
    expect(rows).toContain('if (before && !own) continue;');
    // A line of before given an id by its place is never matched by it.
    expect(between(code(draft), 'function rowsById(', '\n}\n')).toContain('/_held_\\d+$/.test(row.id)');
  });

  it('pin: the window sizes itself to the visible screen, so Save stays above a tablet\'s keyboard (risk C2); every rule of the look stays under the record', () => {
    expect(code(frameUi)).toContain('window.visualViewport');
    const styles = record('recordStyles.ts');
    expect(styles).toContain('max-height:min(904px,calc(var(--br-vvh,100vh) - 32px))');
    expect(styles).toContain('.beo-rec-scrim.br-win-scrim{z-index:55;');
  });
});

describe('SCRUM-1095 review: the Event window (C1)', () => {
  it('pin: the Save sends only the Event part: its version and the fields that changed, never another part\'s field or a deposit', () => {
    const body = between(code(model), 'export function eventBodyOf(', '\n}\n');
    expect(body).toContain('const body: Record<string, unknown> = { version: versions.event ?? "" };');
    expect(body).not.toMatch(/allerg|decoration|requests|finalMessage|reminders|prepayment|deposit|activities|kitchen|slipsTime/i);
    expect(code(eventWindow)).toContain('path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/event`,');
  });

  it('pin: the package is applied at Save, by the part route, in its one transaction (the snapshot code reused, risk C1)', () => {
    const save = between(partRoutes, 'async function saveEventPart(', '\n}\n');
    expect(save).toContain('await applyPackageSnapshot(tx, { eventId: party.id, template: template! });');
    expect(save.indexOf('const saved = await db.transaction(async (tx) => {')).toBeLessThan(save.indexOf('await applyPackageSnapshot(tx,'));
    // The window never calls today's package routes.
    expect(code(eventWindow)).not.toContain('package-snapshot');
  });

  it('pin: an add-on row holds only the fields the person changed, so after "Load the newest" another person\'s price, count or billing is never sent back as it was (the review of the lane)', () => {
    expect(code(model)).toContain('return { ...draft, addOns: { ...draft.addOns, [key]: { ...(draft.addOns[key] ?? {}), ...change } } };');
    expect(code(eventWindow)).toContain('const setRow = (row: AddOnRow, change: AddOnDraft) => update((d) => addOnChangeOf(d, row.key, change));');
  });

  it('pin: no money is typed in the window but an add-on\'s price (D11) and the Other extra\'s (D10); the cake has none here', () => {
    expect((code(eventWindow).match(/inputMode="decimal"/g) ?? []).length).toBe(2);
    // The Event window holds no cake (D12: the cake has no price, and it is Food & Drinks').
    expect(code(model)).not.toMatch(/cake/i);
  });

  it('pin: Move all travels in the Event Save: the minutes the start moved, both versions read, refused past midnight, refused when Food & Drinks or the Programme moved, all in the Save\'s transaction', () => {
    const schema = between(bodies, 'export const eventPartBodySchema', 'export type EventPartBody');
    expect(schema).toContain('movePlan: z');
    expect(schema).toContain('foodVersion: version,');
    expect(schema).toContain('programmeVersion: version,');
    expect(schema.trimEnd().endsWith('.strict();')).toBe(true);
    const save = between(partRoutes, 'async function saveEventPart(', '\n}\n');
    const tx = save.indexOf('const saved = await db.transaction(async (tx) => {');
    expect(save.indexOf('if (foodBefore !== body.movePlan.foodVersion) await refuseChanged(tx, party, "food", foodBefore!);')).toBeGreaterThan(tx);
    expect(save.indexOf('if (programmeBefore !== body.movePlan.programmeVersion) await refuseChanged(tx, party, "programme", programmeBefore!);')).toBeGreaterThan(tx);
    expect(save).toContain('if (!from || !to || to.minute - from.minute !== body.movePlan.minutes) {');
    expect(save.indexOf('plan = await movePlanIn(tx, party.id, body.movePlan.minutes);')).toBeGreaterThan(tx);
    expect(save).toContain('if (past) refuse(400, `The plan was not moved: ${past.what} at ${past.time} would pass midnight.');
    expect(save).toContain('type: "beo_plan_moved",');
    // Counts and times only in the record, never a name.
    expect(between(save, 'type: "beo_plan_moved",', '});')).not.toMatch(/customName|itemName|label/);
  });

  it('pin: every time of the plan moves (setup, both menus, a dish\'s and a drink\'s own, an old service block, the bar, the cake, each activity), the slips time does not', () => {
    const pure = between(code(move), 'export function movedPlanOf(', '\n}\n');
    for (const time of ['menus.kidsFoodTime', 'menus.adultsFoodTime', 'shiftLines(menus[list]', 'block.time', 'k.cakeTime', 'plan.barPlan.serviceTime', 'plan.barPlan.items', 'held.readyBy', 'a.startTime']) {
      expect(pure, time).toContain(time);
    }
    expect(pure).not.toMatch(/slips/i);
    // Keys of before a move apart are rewritten latest first (earliest first moving back): the words' key
    // is unique per party (the review of the lane).
    const write = between(code(move), 'export async function movePlanIn(', '\n}\n');
    expect(write).toContain('for (const w of moveOrderOf(words, minutes)) {');
    expect(write).toContain('for (const r of moveOrderOf(rows, minutes)) {');
  });

  it('pin: the window asks once when the start moves (D25) and Save waits for the answer', () => {
    expect(code(eventWindow)).toContain('Move the whole plan by ${signedMinutes(delta)}?');
    expect(code(eventWindow)).toContain('pendingMove.current ? "The start moved: choose Move all or Only the start first." : eventRefusalOf(');
    // A restored draft whose start moved without Move all is asked again, never saved unasked (the review of the lane).
    expect(code(eventWindow)).toContain('setMoveBase(how?.restore && !draft.moveAll ? seed.start : draft.start);');
  });
});

describe('SCRUM-1095 review: the Food & Drinks window (C2)', () => {
  it('pin: Food & Drinks\' Edit opens its own window; on a phone the allergy and the kitchen notes each open a sheet that sends only that box (D3)', () => {
    expect(between(windows, 'export const RECORD_WINDOWS', '};')).toContain('food: FoodWindow,');
    expect(code(foodWindow)).toContain('if (layout === "phone") return <FoodPhoneSheet onClose={onClose} focus={focus ?? "allergy"} />;');
    const sheet = between(code(foodWindow), 'function FoodPhoneSheet(', '\n}\n');
    expect(sheet).toContain('if (allergy) body.allergies = allergy.allergies;');
    expect(sheet).toContain('if (full && "kitchenNotes" in full) body.kitchenNotes = full.kitchenNotes;');
    expect(sheet).not.toMatch(/body\.(kids|adults|bar|cake|setup|setMenu|foodRequired|slipsTime)\b/);
    expect(code(record('panes/FoodPane.tsx'))).toContain('onClick={() => edit("food", "kitchenNotes")}');
  });

  it('pin: the Save sends only the Food & Drinks part, its version and what changed; never another part\'s field, a deposit or a cake price', () => {
    const body = between(code(foodModel), 'export function foodBodyOf(', '\n}\n');
    expect(body).toContain('const body: Record<string, unknown> = { version: versions.food ?? "" };');
    expect(body).not.toMatch(/prepayment|deposit|cakePrice|specialRequests|finalMessage|startTime|eventDate|childName/i);
    expect(code(foodWindow)).toContain('path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/food`,');
  });

  it('pin: the Allergy box is the one Allergies value: seeded from its own place among the value\'s sources, written as allergies; the older places are named, never copied in (D8)', () => {
    expect(code(foodModel)).toContain('allergy: (beo.allergy?.sources ?? []).find((s) => s.source === "allergies")?.text ?? "",');
    expect(between(code(foodModel), 'export function foodBodyOf(', '\n}\n')).toContain('if (notesDiffer("allergy")) body.allergies = notesOrNull(draft.allergy);');
    expect(code(foodWindow)).toContain('const elsewhere = (read.allergy?.sources ?? []).filter((s) => s.source !== "allergies");');
  });

  it('pin: the adults\' food is its own (D6): Own starts with their own dishes only; nothing copies the kids\' menu into it (the sales team\'s report)', () => {
    expect(code(foodModel)).toContain('adults: adultsMode === "own" ? storedAdults : [],');
    const body = between(code(foodModel), 'export function foodBodyOf(', '\n}\n');
    expect(body).toContain('...(adultsDishes ? { lines: draft.adults } : {}),');
    expect(between(body, 'body.adults = {', '};')).not.toContain('kids');
    expect(code(foodWindow)).not.toMatch(/adults:\s*\[?\s*\.\.\.d(raft)?\.kids/);
  });

  it('pin: no money is typed but a dish\'s price the POS menu does not have (D16); the cake has no price (D12)', () => {
    expect((code(foodWindow).match(/inputMode="decimal"/g) ?? []).length).toBe(2);
    expect(code(foodWindow)).toContain('const priced = !inTheSet(line) && !codeOf(line);');
    expect(code(foodModel) + code(foodWindow)).not.toMatch(/cakePrice|cakeIncluded/);
    // A dish picked from the POS menu takes the POS's name, code and price (today's pick, shared/tillMenu.ts).
    expect(between(code(foodModel), 'export function lineFromMenu(', '\n}\n')).toContain('lineWithTillItem(');
  });

  it('pin: a line the POS has taken money for is never lowered, removed or put in the set, and the window says why in today\'s words (SCRUM-1002)', () => {
    expect(between(code(foodModel), 'export function paidLinesHeldOf(', '\n}\n')).toContain('paidLinesOf({ kids: seed.kids, adults: seed.adults, adultsDiffer: seed.adultsMode === "own" }, seed.bar, paid)');
    expect(between(code(foodModel), 'export function paidChangeRefusal(', '\n}\n')).toContain('if (next === null || inTheSet(next) || beoQuantityOf(next.quantity) < paid) return paidRefusalWords(line, paid);');
    expect(code(foodModel)).toContain('return `${BEO_PAID_LINE_REFUSAL} ${nameOf(line) || "This item"}: ${paid} billed and paid at the POS.`;');
    const change = between(code(foodWindow), 'const changeLine = (', '\n  };\n');
    expect(change.indexOf('const refused = paidChangeRefusal(was, next, held);')).toBeGreaterThan(-1);
    expect(change.indexOf('const refused = paidChangeRefusal(was, next, held);')).toBeLessThan(change.indexOf('update('));
    expect(code(foodWindow)).toContain('const refused = adultsModeRefusal(draft, to, held);');
  });

  it('pin: a settled party asks today\'s additional-bill question before the Save, word for word, only when the Save may bill (SCRUM-1001)', () => {
    const question = /export const BILL_AT_SAVE_QUESTION = "([^"]+)";/.exec(foodModel)![1]!;
    expect(editor).toContain(`window.confirm("${question}")`);
    expect(between(code(foodWindow), 'function billQuestionOf(', '\n}\n')).toContain('return bodyBillsAtSave(body) && mayBillOf(draft, till)');
    // The window and the phone's kitchen-notes sheet both ask it: the route bills after any Save that
    // writes the kitchen plan, the kitchen notes alone included (the review of the lane).
    expect(between(code(foodWindow), 'function FoodPlanWindow(', '\n}\n')).toContain('askBeforeSave: ({ draft, body }) => billQuestionOf(draft, body, readsRef.current.till),');
    expect(between(code(foodWindow), 'function FoodPhoneSheet(', '\n}\n')).toContain('askBeforeSave: ({ draft, body }) => billQuestionOf(draft, body, readsRef.current.till),');
    expect(between(code(foodModel), 'export function mayBillOf(', '\n}\n')).toContain('return mayBillAtSave(approved, reading);');
    const save = between(code(partWindow), 'const save = useCallback(', '}, [close, eventId, label, refresh, toast]);');
    const ask = save.indexOf('const ask = answeredYes.current ? null : s.askBeforeSave?.({ draft, seed, body }) ?? null;');
    expect(ask).toBeGreaterThan(-1);
    expect(ask).toBeLessThan(save.indexOf('res = await fetch(s.path'));
  });

  it('pin: + Add a dish searches the POS menu, a tap picks, Enter never does; an older party\'s lists are kept by the route (the older copy read)', () => {
    const add = between(code(foodWindow), 'function AddDish(', '\n}\n');
    expect(add).toContain('tillMenuSearch(pool, search)');
    expect(add).toContain('if (e.key === "Enter") e.preventDefault();');
    expect(add).toContain('onClick={() => pick(item)}');
    const save = between(partRoutes, 'async function saveFoodPart(', '\n}\n');
    expect(save).toContain('const storedKids = Array.isArray(menus.kids) ? menus.kids : linesIn(older.kids);');
    expect(save).toContain('kids: body.kids?.lines ?? storedKids,');
    expect(save).toContain('adults: mode === undefined ? storedAdults : mode === "own" ? body.adults?.lines ?? (storedMode === "own" ? storedAdults : []) : [],');
  });
});

describe('SCRUM-1095 review: the Notes window (C3)', () => {
  it('pin: Notes\' Edit opens its own window (a sheet on a phone, D3); it saves only the Notes part, its version and the boxes that changed, never a price', () => {
    expect(between(windows, 'export const RECORD_WINDOWS', '};')).toContain('notes: NotesWindow,');
    expect(code(notesWindow)).toContain('path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/notes`,');
    expect(code(notesWindow)).toContain('title={phone ? "Edit the notes" : "Edit Notes"}');
    const body = between(code(notesModel), 'export function notesBodyOf(', '\n}\n');
    expect(body).toContain('const body: Record<string, unknown> = { version: versions.notes ?? "" };');
    expect(body).not.toMatch(/price|deposit|prepayment|allerg|kitchen|eventDate|startTime|title/i);
    // A reminder left as it was keeps its stored id, so the route keeps its kind and any older price (PART_ROUTES 6).
    expect(between(code(notesModel), 'export function remindersOf(', '\n}\n')).toContain('return { id: kept!.id, description: kept!.description, notes: kept!.notes };');
  });

  it('pin: the requests box is read for the window by the Notes part\'s own reader (notesPaneOf), the record\'s one reader of it; each box says who reads it (D5)', () => {
    expect(code(notesModel)).toContain('const { boxes } = notesPaneOf(beo);');
    expect(code(notesModel) + code(notesWindow)).not.toMatch(/specialRequests|internalStaffNotes/);
    for (const words of ['"Printed on the Staff BEO"', '"For the team. Nothing here goes on the POS bill"', '"For the family. Not printed"']) expect(code(notesWindow)).toContain(words);
  });

  it('pin: an amount typed into the notes for the team is said to wait for the owner (B27/R-10, as every Notes board draws it); nothing is refused for it', () => {
    expect(code(notesModel)).toContain('export const NOTE_AMOUNT = /฿\\s?\\d|\\d[\\d,.]*\\s?(baht|thb)\\b/i;');
    expect(between(code(notesModel), 'export function notesRefusalOf(', '\n}\n')).not.toMatch(/AMOUNT|Amount/);
  });
});

describe('SCRUM-1095 review: C4 and More', () => {
  it('pin: "Save first?" is the record\'s, over every window: a print asks Save and print / Print the saved version, a link Save and continue; going on saves each draft as its own Save does', () => {
    const outside = between(code(frame), 'const beforeOutside = useCallback(', '\n    [ask],\n  );');
    expect(outside).toContain('if (held.length === 0) return true;');
    expect(outside).toContain('if (!draft || !(await draft.save())) return false;');
    expect(code(context)).toContain('beforeOutside: (action: OutsideAction) => Promise<boolean>;');
  });

  it('pin: the Food & Drinks window\'s "Send the menu link" and ⋯ "Reset the family\'s choices" go through "Save first?" and then the family\'s link; a link for another set menu and a reset are asked first', () => {
    expect(code(foodWindow)).toContain('if (!(await beforeOutside({ kind: "send", what: "The menu link" }))) return;');
    expect(code(foodWindow)).toContain('if (!(await beforeOutside({ kind: "send", what: "Resetting the family\'s choices" }))) return;');
    expect(code(familyLinks)).toContain('title: "Send a new menu link?",');
    expect(code(familyLinks)).toContain('title: "Reset the family\'s choices?",');
    // The link is for the set menu the BEO has SAVED, never a window's draft.
    expect(code(familyLinks)).toContain('const read = queryClient.getQueryData<');
  });

  it('pin: More holds Rename, Change park and Archive… for a manager, never on a phone (D3); Rename saves the name only, through the Event part\'s route with its version and a draft of its own', () => {
    const more = between(code(frame), 'const moreItems: MoreItem[] = !beo', '];\n');
    expect(between(more, ': phone', ': [\n          ...(canEdit')).not.toMatch(/rename|change-park|archive/);
    expect(more).toContain('{ id: "rename", label: "Rename", group: 3, onSelect: () => setRenaming(true) },');
    expect(more).toContain('{ id: "archive", label: "Archive…", group: 3, onSelect: () => void archive() },');
    expect(code(renameWindow)).toContain('draftName: "rename",');
    expect(code(renameWindow)).toContain('path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/event`,');
    expect(between(code(model), 'export function renameBodyOf(', '\n}\n')).toContain('{ version: versions.event ?? "", event: { title: name } }');
  });

  it('pin: Change park sends the park only, with today\'s write (the server keeps its park-group and access rule); Archive… asks first and uses today\'s archive', () => {
    expect(code(changePark)).toContain('await apiRequest("PATCH", `/api/admin/events/${encodeURIComponent(eventId)}`, { branchId: to });');
    expect(code(changePark)).toContain('const choices = (parks.data ?? []).filter((p) => !p.archived || p.id === branchId);');
    const archive = between(code(frame), 'const archive = async () => {', '\n  };\n');
    expect(archive.indexOf('title: "Archive this party?",')).toBeLessThan(archive.indexOf('await apiRequest("POST", `/api/admin/events/${encodeURIComponent(eventId)}/archive`, { archived: true });'));
  });
});

describe('SCRUM-1095 review: what still stands after this lane', () => {
  // Notes joined in C3 (pin above); the Programme's window came with story D's D4 (SCRUM-1096).
  it('pin (was FINDING MEDIUM, story D4): the Programme has its window on the same frame, so no Edit opens today\'s side sheet over the record; that sheet stays in More (R9)', () => {
    expect(between(windows, 'export const RECORD_WINDOWS', '};')).toContain('programme: ProgrammeWindow,');
  });

  // SCRUM-1138 (fault 3): fixed; held word for word by tests/beo-reminders-print.check.ts.
  it('pin (was FINDING LOW, story F or L, the papers): a reminder (not billed) typed in the Notes window is still stored as the older POS line items\' "extra" kind (PART_ROUTES 6, 8.2), and the Staff BEO prints the reminders under their own label ("Reminders (not billed)") in Notes, never among the extras on the bill, which hold only what the POS bills', () => {
    const pdf = code(source('server/pdf.ts'));
    expect(between(pdf, 'const extraNames = [', '].filter(Boolean);')).not.toContain('pd?.items');
    expect(pdf).toContain('export const BEO_REMINDERS_TITLE = "Reminders (not billed)";');
    expect(pdf).toContain("reminders.length ? { title: BEO_REMINDERS_TITLE, content: reminders.join('\\n') } : null,");
    expect(between(pdf, 'export function beoPdfRemindersOf(', '\n}\n')).toContain('.filter((item) => item.type !== "included")');
  });

  it.fails('FINDING (LOW, owner, B27/R-10): an amount typed into the notes for the team prints on the Staff BEO as typed (the 19 November ruling) although D16 says the Staff BEO prints no money; the window says it waits for the owner; prescribed fix: the owner rules; if no, the Staff BEO leaves amounts out of the notes (story F or L)', () => {
    expect(code(source('server/pdf.ts'))).toMatch(/NOTE_AMOUNT|noteHoldsAmount/);
  });

  it.fails('FINDING (LOW, owner, B20): a drink\'s "Who drinks it" (Everyone, Kids, Adults) is kept on the drink as the approved board draws it, but no print or POS reads it until the owner rules; prescribed fix: the owner rules; yes, the Staff BEO and the Kitchen sheet print it on the bar line (story F or L); no, the control goes and the key is left unread', () => {
    // The two papers print the bar from the one kitchen builder (story F): it would read the drink's own key.
    expect(code(source('server/lib/beoKitchenLines.ts')) + code(source('server/pdf.ts'))).toMatch(/\b(line|item|drink)\.audience\b/);
  });

  it.fails('FINDING (LOW, pre-existing, SCRUM-1002): the server keeps a paid line from being lowered or removed but not from being put in the set (its SET mark), so a client other than this window (today\'s editor\'s SET badge) can take a paid extra off the bill\'s approved lines; the window refuses it; prescribed fix: keepPaidBeoLines (shared/beoPaidLines.ts) keeps a held line\'s source too', () => {
    expect(between(source('shared/beoPaidLines.ts'), 'const keepIn = (', '\n  };\n')).toMatch(/source/);
  });

  it.fails('FINDING (LOW, owner\'s ruling): an add-on changed on a party already settled at the POS changes nothing on its sale and refunds nothing; the window says so but lets it be changed, as today\'s editor does (no rule exists for add-ons, SCRUM-1002 covers the kitchen and bar lines); prescribed fix: the owner rules whether add-ons lock once the party is settled', () => {
    expect(code(eventWindow)).toMatch(/settled \? \(\s*<span[^]*disabled/);
  });

  it.fails('FINDING (LOW, story K3 and Q8): no package has its "Other extra (type its price)" line yet, and Settings has no switch for it, so "+ Add an extra with its price" shows on no party until K3; the window says the package has no such line; prescribed fix: K3 adds the line per package on the owner\'s word (Q8), with Settings\' "Name typed on the party" (BUILD_PLAN 4.8)', () => {
    expect(source('client/src/components/beo/birthday-packages-settings.tsx')).toContain('nameTypedPerParty');
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1095: the move and the windows\' models pure (tests/beo-move-plan.check.ts, tests/beo-event-window.check.ts, tests/beo-food-window.check.ts, tests/beo-notes-window.check.ts); the Event and the Food & Drinks routes against a private database (tests/beo-event-window-routes.check.ts, tests/beo-food-window-routes.check.ts)',
  async () => {
    for (const [file, passed] of [['tests/beo-move-plan.check.ts', 'beo-move-plan.check: 5 checks passed'], ['tests/beo-event-window.check.ts', 'beo-event-window.check: 8 checks passed'], ['tests/beo-food-window.check.ts', 'beo-food-window.check: 8 checks passed'], ['tests/beo-notes-window.check.ts', 'beo-notes-window.check: 5 checks passed']]) {
      const pure = spawnSync(process.execPath, [runner, file!], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
      expect(pure.status, pure.stderr || pure.stdout).toBe(0);
      expect(pure.stdout).toContain(passed);
    }
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      for (const [file, passed] of [['tests/beo-event-window-routes.check.ts', 'beo-event-window-routes.check: 7 checks passed'], ['tests/beo-food-window-routes.check.ts', 'beo-food-window-routes.check: 6 checks passed']]) {
        const result = spawnSync(process.execPath, [runner, file!], {
          cwd: APP(''),
          env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
          encoding: 'utf8',
          timeout: 240_000,
        });
        expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
        expect(result.stdout).toContain(passed);
      }
    } finally {
      await drop();
    }
  },
  540_000,
);
