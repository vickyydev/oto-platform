// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1138 (fault 3, the verification of 3 December 2026: A43, F5): THE
// REMINDERS PRINT AS REMINDERS. Lines typed in the Notes window under
// "Reminders (not billed)" are kept as Party Details' old POS line items of
// kind "extra" (server/beo-part-routes.ts, PART_ROUTES 6); the POS never reads
// them and never charges them (SCRUM-822; the verification's C-U4). The Staff
// BEO printed every such line under "Extras on the bill". On ZZ TEST parties:
//
//   1. the failing case as the verification saw it: two reminders and no
//      show on the POS bill: no "Extras on the bill", and the Notes block
//      lists both under "Reminders (not billed)";
//   2. reminders beside a show the POS bills: the show alone is an extra on
//      the bill, the reminders under their own label;
//   3. reminders stored before (an older party's Party Details line with a
//      note) print the same way, read as stored: nothing is saved again;
//   4. a Party Details line kept as "included" stays in the package's
//      "Included", as before; the record's Notes part and the paper say a
//      reminder in the same words;
//   5. a party with no reminder prints no "Reminders" heading.
//
// The POS's side (its plan and its bill read nothing of Party Details) is held
// by tests/beo-papers-routes.check.ts on a database.
//
// Run from apps/oto-app: npx tsx tests/beo-reminders-print.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1138";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
// The PDF module reads the app's config, which wants a database address; nothing here connects to one.
process.env.DATABASE_URL ??= "postgres://zz-test-1138@127.0.0.1:1/none";

const { beoPdfHtml, beoKitchenSheetHtml, BEO_REMINDERS_TITLE } = await import("../server/pdf");
const { normalParty, milaParty } = await import("./fixtures/beo-staff-print");
const { notesPaneOf, reminderLineOf } = await import("../client/src/components/beo/record/paneModel");
type PdfData = import("../server/pdf").BeoPdfData;

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

const noIcon = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "");
const textOf = (html: string) => noIcon(html).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();
/** One block of the Staff BEO, by its `data-part`. */
const part = (html: string, name: string) => {
  const at = html.indexOf(`data-part="${name}"`);
  if (at < 0) return "";
  const end = html.indexOf("</section>", at);
  return html.slice(at, end < 0 ? undefined : end);
};
/** The reminders' block of the Notes, each reminder on its own line as printed (white-space: pre-wrap). */
const remindersOf = (html: string): string[] | null => {
  const notes = part(html, "notes");
  const m = new RegExp(`<p class="note-title">${BEO_REMINDERS_TITLE.replace(/[()]/g, "\\$&")}</p>\\s*<p class="note-text">([\\s\\S]*?)</p>`).exec(notes);
  return m ? m[1]!.split("\n").map((l) => textOf(l)) : null;
};

/** A reminder as the Notes window stores it (beo-part-routes.ts: kind "extra", no price), as the print reads it. */
const reminder = (label: string, notes?: string) => ({ id: randomUUID(), label, type: "extra", ...(notes ? { notes } : {}) });
/** The verification's party 1: two reminders, no show on the POS bill. */
const withReminders = (items: Array<{ label: string; type: string; notes?: string }>, over: Partial<PdfData> = {}): PdfData => ({
  ...normalParty,
  partyDetails: { packageName: "ZZ TEST Weekend Birthday", items },
  ...over,
});
const TWO = [reminder("ZZ TEST give the family the goodie bags at the end"), reminder("ZZ TEST ask for a review card")];

await check("the failing case: two reminders and no show on the POS bill: no 'Extras on the bill' at all; both under 'Reminders (not billed)' in Notes", async () => {
  const html = await beoPdfHtml(withReminders(TWO));
  const party = textOf(part(html, "party"));
  assert.equal(party.includes("Extras on the bill"), false, party);
  assert.equal(party.includes("goodie bags") || party.includes("review card"), false, party);
  assert.deepEqual(remindersOf(html), ["ZZ TEST give the family the goodie bags at the end", "ZZ TEST ask for a review card"]);
  assert.equal(BEO_REMINDERS_TITLE, "Reminders (not billed)");
  // Nowhere else on the paper is a reminder called an extra or a charge.
  assert.equal(/Extras on the bill|on the POS bill/.test(textOf(part(html, "notes"))), false);
});

await check("reminders beside a show the POS bills: the show alone is on 'Extras on the bill', the reminders under their own label", async () => {
  const html = await beoPdfHtml({ ...milaParty, partyDetails: { items: TWO } });
  const party = textOf(part(html, "party"));
  assert.ok(party.includes("Extras on the bill: ZZ TEST Bubble Show · deposit and bill on the POS, no money on this sheet"), party);
  assert.equal(/goodie bags|review card/.test(party), false, party);
  assert.deepEqual(remindersOf(html), ["ZZ TEST give the family the goodie bags at the end", "ZZ TEST ask for a review card"]);
  // A show on the bill and no reminder: the extras line as before, no reminders heading.
  const showOnly = await beoPdfHtml(milaParty);
  assert.ok(textOf(part(showOnly, "party")).includes("Extras on the bill: ZZ TEST Bubble Show"));
  assert.equal(remindersOf(showOnly), null);
});

await check("reminders stored before (an older party's Party Details line, its note) print as reminders, read as stored, never saved again", async () => {
  // The fixture's older party: "ZZ TEST Photo zone" kept as an extra with the note "PRO", never billed by the POS.
  const html = await beoPdfHtml(normalParty);
  assert.equal(textOf(part(html, "party")).includes("Extras on the bill"), false);
  assert.deepEqual(remindersOf(html), ["ZZ TEST Photo zone · PRO"]);
  // A line with no kind of its own is a reminder too, as the record's Notes part lists it.
  assert.deepEqual(remindersOf(await beoPdfHtml(withReminders([{ label: "ZZ TEST bring the tape", type: "" }]))), ["ZZ TEST bring the tape"]);
  // The paper reads what is stored: the data handed to it is not changed.
  const data = withReminders(TWO);
  const before = JSON.stringify(data);
  await beoPdfHtml(data);
  assert.equal(JSON.stringify(data), before);
});

await check("a line kept as 'included' stays in the package's 'Included' as before; the record's Notes part and the paper say a reminder in the same words", async () => {
  const html = await beoPdfHtml(withReminders([{ label: "ZZ TEST Kids' table", type: "included" }, reminder("ZZ TEST Photo frame", "bring tape")]));
  assert.ok(textOf(part(html, "party")).includes("Included: 10 kids + 4 adults, play, basic program, cake (ice cream), ZZ TEST Kids' table"));
  assert.deepEqual(remindersOf(html), ["ZZ TEST Photo frame · bring tape"]);
  const pane = notesPaneOf({ partyDetails: { items: [{ id: "r1", description: "ZZ TEST Photo frame", notes: "bring tape", type: "extra" }] } } as never);
  assert.equal(pane.boxes.reminders.map(reminderLineOf)[0], "ZZ TEST Photo frame · bring tape");
});

await check("the Notes block keeps its order: the requests, the reminders, the POS notes; a party with none prints no reminders heading; the Kitchen sheet prints none", async () => {
  const html = await beoPdfHtml(withReminders(TWO, { specialRequests: "ZZ TEST a photo with the magician", partyDetails: { items: TWO, notes: "ZZ TEST POS note" } }));
  const notes = textOf(part(html, "notes"));
  const at = ["Special Requests", "Reminders (not billed)", "POS notes"].map((w) => notes.indexOf(w));
  assert.ok(at.every((i) => i >= 0) && at[0]! < at[1]! && at[1]! < at[2]!, notes);
  assert.equal(remindersOf(await beoPdfHtml(withReminders([]))), null);
  assert.equal(/Reminders|goodie bags/.test(textOf(await beoKitchenSheetHtml(withReminders(TWO)))), false);
});

if (failed.length > 0) {
  console.error(`\nbeo-reminders-print.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-reminders-print.check: ${checks} checks passed`);
