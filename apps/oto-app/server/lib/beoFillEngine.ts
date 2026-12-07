import { chatClockOf, isCalendarDay } from "@shared/beoClock";
import { EXPECTED_EXTRA_MAX } from "@shared/beoGuestsSocks";
import {
  BEO_FILL_FIELDS,
  BEO_FILL_NOTE_BOXES,
  BEO_FILL_REST_KINDS,
  BEO_FILL_SECTIONS,
  BEO_FILL_TOTALS,
  FILL_NOT_SAID,
  beoFillAnswerSchema,
  beoFillFieldsBrief,
  type BeoFillAnswer,
  type BeoFillAnswerLine,
  type BeoFillTotalOf,
} from "@shared/beoFillFields";
import { tillItemOf, type BeoAiCatalogueView, type BeoAiFillMode, type BeoAiFrom, type BeoAiProposal, type BeoAiReadLine } from "@shared/beoAiFill";
import type { TranscriptRef } from "./beoCatalogueFill";

/**
 * THE AI FILL ENGINE (SCRUM-1170): ONE READ OF A TEXT INTO THE BEO'S OWN FIELDS.
 *
 * Two faces, one engine. Staff paste a message they have already confirmed with the family
 * (a CONFIRMATION: everything in it is a fact, all of it is filled), or the Inbox hands over a
 * conversation with a family (a CONVERSATION: only what was agreed is filled). Which one a
 * pasted text is, the engine tells from the text itself (`fillModeOf`): nobody chooses.
 *
 * The read is one model call. It is handed the text with every line numbered, today's date at
 * the park, and the park's own lists with their ids (`fillListsOf`: the packages offered at
 * that park with both day prices, the set menus and their slots, the POS menu with its prices,
 * the entertainment list). It answers in the structure generated from the field map
 * (shared/beoFillFields.ts), which the API enforces. There is no setting, no saved prompt and
 * no second read: the instruction below is the only one.
 *
 * What the model picks, the code checks (`rawOfFillAnswer`): an id is the list's item only
 * when the list handed over holds it; any other id is dropped and the item stays in the text's
 * own words. The answer is then turned into the shape `resolveCatalogueAnswer` has always read,
 * so every rule the review and the approval already keep (the later line wins, a question
 * nobody answered, a timed step put in its place) holds for this read as it did before.
 */

export const FILL_MODES = ["confirmation", "conversation"] as const;

/** A chat export's own line start: "[12/09/2026, 14:02] Name:" or "12/09/26, 14:02 - Name:". */
const EXPORT_STAMP = /^[ \t]*(?:\[\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}[:.]\d{2}[^\]\n]{0,12}\]|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[AaPp]\.?[Mm]\.?)?\s*[-–])\s*[^:\n]{1,40}:/u;
/** "Name: words" at a line's start: a speaker in a chat, a label ("Date: 12 September") in a confirmation. */
const NAMED_START = /^[ \t]*([^\s:\d[][^:\n]{0,39}?)[ \t]*:(?=\s|$)/u;

/**
 * Which face a PASTED text is. A conversation is made of turns with speakers: two lines stamped
 * as a chat export writes them; or lines that start with a name ("Team:", "Family:", "Mum:"),
 * at least half of the text, said by three speakers at most, the two who speak most having
 * four turns in five. A confirmation's labels ("Date:", "Start time:", "Kids:", "Cake:") are
 * many names said once each, and a label its total says again ("Tickets:") is a few lines
 * among many, so neither is taken for a speaker. Anything else is one composed message: a
 * confirmation.
 */
export function fillModeOf(text: string): BeoAiFillMode {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => /[\p{L}\p{N}]/u.test(l));
  if (lines.filter((l) => EXPORT_STAMP.test(l)).length >= 2) return "conversation";
  const speakers = new Map<string, number>();
  for (const l of lines) {
    const name = NAMED_START.exec(l)?.[1]?.replace(/[^\p{L}\p{N} ]+/gu, "").trim().toLowerCase();
    if (name) speakers.set(name, (speakers.get(name) ?? 0) + 1);
  }
  const turns = [...speakers.values()].sort((a, b) => b - a);
  const named = turns.reduce((a, b) => a + b, 0);
  const twoMost = (turns[0] ?? 0) + (turns[1] ?? 0);
  const dialogue = [...speakers.keys()].some(name => /^(team|staff|park|family|parent|mum|mom|dad|команда|семья|мама|папа|парк|ทีมงาน|ผู้ปกครอง)$/iu.test(name)) || (turns.length >= 2 && turns[0]! >= 2);
  return dialogue && turns.length >= 1 && turns.length <= 3 && twoMost * 5 >= named * 4 && named * 2 >= lines.length ? "conversation" : "confirmation";
}

/** Split pasted speakers before attributing agreement or receipt of money. An unidentified sender cannot confirm receipt for the park. */
export function pastedTurns(text: string, at: string) {
  const turns: Array<{ id: string; author: "staff" | "customer"; at: string; text: string }> = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamp = EXPORT_STAMP.exec(raw)?.[0];
    const start = stamp ? stamp.replace(/^.*(?:\]|\s[-–])\s*/u, "") : NAMED_START.exec(raw)?.[0];
    if (start || !turns.length) {
      const staff = /^(?:team|staff|park|manager|команда|парк|менеджер|ทีมงาน|พนักงาน)\s*:$/iu.test(start?.trim() ?? "");
      turns.push({ id: `pasted-${turns.length + 1}`, author: staff ? "staff" : "customer", at, text: raw });
    } else {
      turns[turns.length - 1]!.text += "\n" + raw;
    }
  }
  return turns;
}

/** A confirmation's lines, numbered from 1: every line that holds a letter or a digit. */
export function confirmationLines(text: string): Array<{ n: number; text: string }> {
  const out: Array<{ n: number; text: string }> = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    out.push({ n: out.length + 1, text: line });
  }
  return out;
}

/** A confirmation as the model reads it ("12| Pizza Margherita — 2 × 400 = 800") and as the proposal quotes it. */
export function renderConfirmation(text: string, at: string): { text: string; refs: TranscriptRef[] } {
  const lines = confirmationLines(text);
  return {
    text: lines.map((l) => `${l.n}| ${l.text}`).join("\n"),
    refs: lines.map((l) => ({ line: l.n, id: "pasted", source: "team" as const, at, ruling: true, text: l.text })),
  };
}

// --- The park's lists, as the model is handed them --------------------------------------------

export interface FillLists {
  /** The lists as text, stable for one park's catalogue (so the API can cache it). */
  text: string;
  /** The short id the model is given for each of the park's items, to the item's own id. */
  packages: Map<string, string>;
  addOns: Map<string, { packageId: string; lineId: string }>;
  setMenus: Map<string, string>;
  slots: Map<string, { setMenuId: string; itemId: string }>;
  entertainment: Map<string, string>;
}

const baht = (satang: number | null | undefined): string => (typeof satang === "number" ? String(Math.round(satang) / 100) : "");
const cell = (v: string | number | null | undefined): string => String(v ?? "").replace(/[|\n]+/g, " ").trim();

/**
 * The lists of the party's park with a short id for every item ("P1", "A3", "M2", "S14",
 * "E7"; a POS item keeps its own code): shorter to answer and impossible to mistype into
 * another park's id, since only the ids handed over are read back.
 */
export function fillListsOf(c: BeoAiCatalogueView): FillLists {
  const lists: FillLists = { text: "", packages: new Map(), addOns: new Map(), setMenus: new Map(), slots: new Map(), entertainment: new Map() };
  const out: string[] = [];
  const menuAlias = new Map<string, string>();
  c.setMenus.forEach((m, i) => {
    menuAlias.set(m.id, `M${i + 1}`);
    lists.setMenus.set(`M${i + 1}`, m.id);
  });
  out.push("PACKAGES offered at this park (id | name | weekday price | weekend price | kids included | adults included | hours | its set menu)");
  if (c.packages.length === 0) out.push("(this park offers no package)");
  let addOn = 0;
  c.packages.forEach((p, i) => {
    const id = `P${i + 1}`;
    lists.packages.set(id, p.id);
    out.push([id, cell(p.name), baht(p.priceWeekday ?? p.basePrice), baht(p.priceWeekend ?? p.basePrice), p.kidsIncluded ?? "", p.adultsIncluded ?? "", p.hours ?? "", (p.setMenuTemplateId && menuAlias.get(p.setMenuTemplateId)) || ""].join(" | "));
    const included = p.lines.filter((l) => l.included);
    if (included.length > 0) out.push(`  includes: ${included.map((l) => cell(l.label)).join("; ")}`);
    for (const l of p.lines.filter((x) => !x.included)) {
      addOn += 1;
      lists.addOns.set(`A${addOn}`, { packageId: p.id, lineId: l.id });
      out.push(`  ADD-ON A${addOn} | ${cell(l.label)} | ${baht(l.unitPrice)}${l.priceIsFrom ? " and up" : ""}${l.unitLabel ? ` per ${cell(l.unitLabel)}` : ""}`);
    }
  });
  out.push("", "SET MENUS (id | name), each with its SLOTS (slot id | what it is | the options to choose from, or always)");
  if (c.setMenus.length === 0) out.push("(none)");
  let slot = 0;
  for (const m of c.setMenus) {
    out.push(`${menuAlias.get(m.id)} | ${cell(m.name)}`);
    for (const item of m.items) {
      slot += 1;
      lists.slots.set(`S${slot}`, { setMenuId: m.id, itemId: item.id });
      out.push(`  S${slot} | ${cell(item.label)} | ${item.type === "choice_group" ? item.options.map(cell).join(" / ") : "always"}`);
    }
  }
  out.push("", "POS MENU: every dish and drink this park's till sells (code | name | category | made at | price)");
  const till = c.till ?? [];
  if (till.length === 0) out.push("(not read)");
  for (const t of till) out.push([cell(t.code), cell(t.name), cell(t.category), t.station, baht(t.priceSatang)].join(" | "));
  out.push("", "ENTERTAINMENT the park runs (id | name | category | price | per | minutes)");
  if (c.entertainment.length === 0) out.push("(none)");
  c.entertainment.forEach((e, i) => {
    lists.entertainment.set(`E${i + 1}`, e.id);
    out.push([`E${i + 1}`, cell(e.name), cell(e.category), `${baht(e.price)}${e.priceIsFrom ? " and up" : ""}`, cell(e.unit), e.durationMinutes ?? ""].join(" | "));
  });
  lists.text = out.join("\n");
  return lists;
}

// --- The instruction ---------------------------------------------------------------------------

/**
 * The one instruction. Nothing in it changes between two fills (so the API can cache it with
 * the park's lists after it); the text, the kind it is and today's date come after, in the
 * message.
 */
export const FILL_INSTRUCTION = `You fill in a play park's party record (the BEO) from a text about one children's party. Staff look over what you filled before anything is saved. They count on two things: every detail the text gives is in the field it belongs to, and nothing is filled that the text does not say.

THE TEXT
Every line is numbered. It comes as one of two kinds, named above it:
- CONFIRMATION: one message the team wrote and has already confirmed with the family, often a list with prices and totals. Everything in it is agreed. Fill all of it: staff pasted it to make the record, and a detail you leave out is one they must type by hand.
- CONVERSATION: a chat between the family and the park's team, oldest line first. Each line says who wrote it ([family] or [team]) and when. A line marked RULING is the team's confirmation; there may be none. Fill only what was agreed: where two lines speak of the same thing the later line wins, whoever wrote it; what the family asked for and no later line changed still stands; an offer or a question nobody answered is not agreed and is left out, and so is a wish the team declined.
The text may be in English, Russian, Thai or a mix. Read it in its own language. Keep names, dishes and notes in the text's own words, never translated.

THE ANSWER
The structure of your answer is fixed: every key of it is written every time.
- A field the text does not speak to takes its own "not said": "" for words, a time, a day or an id; -1 for a number; not_said for a choice. Never a default, a usual time or a guess: staff cannot tell a guess from a fact.
- "line" is the number of the line a value comes from; in a conversation, the line that rules it. The fields' lines are listed in "at": one entry for each field you gave a value.
- A time is HH:MM on the 24-hour clock. A day is YYYY-MM-DD: a day and month with no year is the next such day on or after today for something still to come (the party), and the latest such day on or before today for something already done (a deposit paid).
- Money is baht, as a plain number: "3,311 бат" is 3311.

${beoFillFieldsBrief()}

HOW THE LINES WORK
- Put confirmed shows, workshops, dishes, drinks, package add-ons and set-menu choices in their own entries. Use the ID of the exact option offered by this park when it matches. A general note cannot substitute for an entry. Give an unlisted named show its own programme activity with the agreed time. An outside provider, an included activity and a separately paid native option have different effects on the record: keep the distinction the text gives.
- One item of the text is one entry of "lines", in the one section it belongs to. Give "qty" (1 when the text gives no number), "price" (the price of ONE, only when the text writes it or writes a total for a single one) and "total" (the line's own total, only when the text writes it). "2 × 400 = 800" is qty 2, price 400, total 800. "Entry for 11 adults — 2,750" is qty 11, price -1, total 2750. Never work out a price the text does not write.
- "name" is the item in the text's own words, with its size or serving when the text gives one ("Apple juice, decanter 1 liter"). "note" is anything else the text says of that one item ("no cheese", "included in the package").
- A table's heading says whose food it is: dishes under the kids' table are kids_food and its drinks kids_drink; under the adults' table adults_food and adults_drink.
- For each dish and drink set billing to included if its line or heading says it comes from the package, pending_price if the team still needs to confirm its price, and usual otherwise. Keep an included portion and a paid portion of the same dish as separate entries. Use usual for other sections.
- The text's schedule: the party's start is the field startTime, the cake's time is cakeTime, a time for the food or the drinks is kidsFoodTime, adultsFoodTime or drinksTime (one time for "food and drinks" with nobody named is kidsFoodTime and drinksTime; adultsFoodTime only when the text times the adults' own food), a show's time is that show's own "time". Only a moment that is none of those is a "moment" line.
- A show, game or workshop is one "show" line even when the text names it twice, once with its time and once with its price: one entry with both, its "line" the one with the price. A show that has its time is not a "moment" as well. Keep the named characters and instructions for immediately after the show on its note when they have no time of their own.
- When the park supplies the cake, its price goes only in cakePrice. Keep the flavour and any flexible timing instructions in the cake note. A separate fee for a cake the family brings is a charge.
- A note about one dish ("no cheese on the pizza") is that dish's "note", not a note of its own.

THE PARK'S LISTS AND THEIR IDS
After this instruction come the lists of the park this party is at. Where a section takes an id, give the id of the park's own item when the text means that item, in whatever language it names it ("Пицца Маргарита" and "พิซซ่ามาร์การิต้า" are the POS menu's Margherita). The price helps to tell two near names apart: a dish the text prices at 180 is the item sold at 180, not its namesake at 255.
- Only an id that is in the lists. When the park has no such item, or the text's item is clearly another thing (a decanter of juice at 302 is not the glass at 50), leave "id" empty and keep the text's words: the line is kept as a typed line, nothing is lost.
- A package is the park's own when the text names it, or when it names a package at a price that is that package's price for the party's day. A package the park does not offer keeps its name and price with an empty id.
- Put a room or zone named as the party's location in the location field. Only make an add-on when the text explicitly orders the add-on separately.
- A set menu's choice names the slot's id and, in "option", one of that slot's options exactly as listed. A set menu the text says was chosen without saying the choices has no set_choice lines.
- A dish already in the set menu is a line when the text orders more of it or explicitly gives a serving count from the package. For a named fixed package portion, make a kids_food or adults_food entry with billing included and the exact count. A scheduled staff action during the party is a moment with its own time, even when it prepares a room for a named show.

NOTES, TOTALS AND THE REST
- "notes": each thing the text says that is no field and no line goes to the one box it belongs to, in the text's own words, one note for one line of the text.
- A line that only gives the price or the make-up of a charge you listed ("432 THB per ticket, including 1 adult + 1 child") is that charge again: its words go in the charge's "note" and its line is a repeat, not a note of the team's.
- A line that states a rule of the deal is a note of the team's, in its own words, even when it also explains a charge: why a promotion applies, that an amount is credited toward food and drinks, that something is free or unlimited, how a remaining sum was worked out.
- The list of what a package includes: when you gave the package its id, the park's own record already says what it includes, so each line of that list is a repeat of the package's line; only what it says of the cake (its maker, its flavour) and of balloons or decoration is a note, in the cake's and the decoration's box. When the park does not offer the package (no id), each line of the list is a note of the team's, so staff see what the family was promised.
- "totals": each of these totals the text writes, so staff can see it beside what was filled: kids_table and adults_table are those tables' totals; menu is all food and drinks; charges is everything that is not food or drink; final is what the family pays in all. Any other sum (a remainder still to pay, a credit) is a note of the team's.
- "rest": every line that fills nothing of its own, so that each line of the text is accounted for: heading (a title with no detail of its own), greeting (a greeting, thanks or sign-off), repeat (it only says again, or only explains, what line "of" already gave: a count in a heading, a charge listed a second time under the total, a show's line in the schedule when its entry's line is the one with the price).
Every numbered line of a confirmation ends up either as the line of at least one value, note or total, or in "rest".`;

/** Today at the park, the kind of text and the text: what changes between two fills. */
export function fillUserMessage(input: { mode: BeoAiFillMode; text: string; today: string; park: string | null }): string {
  return `Today is ${input.today}${input.park ? ` at ${input.park}, the park this party is at` : ""}.

${input.mode === "confirmation" ? "CONFIRMATION" : "CONVERSATION"}
${input.text}`;
}

// --- The read ----------------------------------------------------------------------------------

/** One call of the model, as the engine asks for it: a check scripts this, never a key. */
export interface FillModelRequest {
  /** The instruction, then the park's lists: the second is where the API's cache ends. */
  system: [string, string];
  user: string;
  schema: Record<string, unknown>;
  maxTokens: number;
}

export interface FillModelAnswer {
  /** Why the model stopped: "end_turn" for a whole answer, "max_tokens" for one cut, "refusal" for one declined. */
  stopReason: string | null;
  text: string;
  model: string;
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}

export type FillModel = (request: FillModelRequest) => Promise<FillModelAnswer>;

export type FillReadFailure = "not_configured" | "cut" | "refused" | "unreadable" | "model_error";

export const FILL_READ_MESSAGES: Record<FillReadFailure, string> = {
  not_configured: "AI is not available on this server. Ask the system administrator.",
  cut: "The text is too long for AI Fill to read in one go, so nothing was filled in. Paste it in two parts.",
  refused: "AI Fill could not read this text, so nothing was filled in. Fill the BEO by hand, or try again.",
  unreadable: "The AI's answer could not be read, so nothing was filled in. Try again.",
  model_error: "The AI did not answer just now, so nothing was filled in. Try again in a moment.",
};

export interface FillReadFacts {
  outcome: "filled" | FillReadFailure;
  mode: BeoAiFillMode;
  model: string | null;
  attempts: number;
  /** From the button's call to the answer read, in milliseconds. */
  ms: number;
  inputChars: number;
  usage?: FillModelAnswer["usage"];
}

export type FillRead =
  | { ok: true; answer: BeoFillAnswer; facts: FillReadFacts }
  | { ok: false; reason: FillReadFailure; message: string; status: number; facts: FillReadFacts };

/** The answer's length the first call allows, and the one the second allows when the first was cut. */
export const FILL_MAX_TOKENS = [24_000, 64_000] as const;

const withoutBullet = (text: string) => text.replace(/^[\s•*\p{Extended_Pictographic}\uFE0F\u200D]+/u, "").trim();
const nameKey = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();

function numberedSourceLines(numbered: string): Map<number, string> {
  const source = new Map<number, string>();
  for (const row of numbered.split("\n")) {
    const match = /^(\d+)\| (.*)$/u.exec(row);
    if (match) source.set(Number(match[1]), withoutBullet(match[2]!));
  }
  return source;
}

/** Keep explicit wording from a numbered confirmation when the read chose the same field and line. */
function keepConfirmationWording(answer: BeoFillAnswer, numbered: string): void {
  const source = numberedSourceLines(numbered);
  const child = answer.fields.childName;
  if (typeof child?.v === "string" && child.v) {
    // A labelled possessive birthday title gives the complete name before its age.
    const full = /^birthday\s*:\s*([\p{L}\p{M} .'’-]{1,200})['’]s\s+\d+(?:st|nd|rd|th)\s+birthday\s*$/iu.exec(source.get(child.line) ?? "")?.[1]?.trim();
    if (full?.toLowerCase().endsWith(" " + child.v.toLowerCase())) child.v = full;
  }

  const counts = new Map<number, number>();
  for (const item of answer.lines) counts.set(item.line, (counts.get(item.line) ?? 0) + 1);
  const chargeNotes = new Map<number, string>();
  for (const item of answer.lines) {
    const line = source.get(item.line);
    if (!line || counts.get(item.line) !== 1) continue;
    if (item.section === "show" && item.qty > 1 && item.total > 0) {
      const cited = [item.line, ...answer.rest.filter(r => r.kind === "repeat" && r.of === item.line).map(r => r.line)];
      const groups = cited.map(n => /\s((?:for\s+(\d+)\s+(?:children|kids|guests)|для\s+(\d+)\s+(?:детей|гостей)|สำหรับเด็ก\s+(\d+)\s+คน))\s+[–—-]\s*([\d,.]+)\s*(?:THB|บาท|бат|฿)$/iu.exec(source.get(n) ?? ""))
        .filter(m => m && Number(m[2] ?? m[3] ?? m[4]) === item.qty && Number(m[5]!.replace(/,/g, "")) === item.total);
      if (groups.length === 1) {
        const match = groups[0]!;
        const group = match[1]!;
        const quotedName = nameKey(match.input.slice(0, match.index));
        // The roster size and total are structured fields; keep their source wording
        // when the note merely repeats them, retaining any separate staff instruction.
        const extra = item.note.trim();
        const numbers = (extra.match(/\d+(?:,\d{3})*(?:\.\d+)?/gu) ?? []).map(x => Number(x.replace(/,/g, "")));
        const groupWords = (extra.match(/[\p{L}\p{M}]+/gu) ?? []).every(w =>
          /^(?:for|of|per|each|children|kids|guests|thb|total|для|на|за|детей|ребёнка|ребенка|гостей|бат|всего|итого|คน|บาท|สำหรับเด็ก)$/iu.test(w));
        // The model may copy the whole priced label into the note. Strip the name
        // only when it belongs to this same activity and the rest is exactly the quoted group.
        const nameAndGroup = quotedName.length > 0 && ` ${nameKey(item.name)} `.includes(` ${quotedName} `)
          && nameKey(extra) === `${quotedName} ${nameKey(group)}`;
        if (!extra || nameAndGroup || nameKey(group).includes(nameKey(extra)) || (groupWords && numbers.includes(item.qty) && numbers.every(n => n === item.qty || n === item.total || n === item.price))) item.note = group;
      }
    }
    if (item.section === "charge") {
      const price = /^(.+?)(?:\s+[–—]\s*|:\s*)[\d,.]+\s*(?:THB|บาท|бат|฿)(?:\s*[–—]\s*(.+))?$/iu.exec(line);
      if (price && price[1]!.length <= 200 && item.total >= 0) {
        item.name = price[1]!.trim();
        const term = price[2]?.trim();
        if (term && (!item.note || term.includes(item.note))) item.note = term;
      }
      // A surcharge can be itemised as "+1 child 550 THB" and repeated in the totals
      // under another name. Both citations identify the same priced row.
      const cited = [item.line, ...answer.rest.filter(r => r.kind === "repeat" && r.of === item.line).map(r => r.line)];
      const signed = cited.map(n => /^(\+(\d+)\s+[^:,;=]{1,80}?)\s+([\d,]+(?:\.\d{1,2})?)\s*(?:THB|บาท|бат|฿)$/iu.exec(source.get(n) ?? ""))
        .filter(m => m && Number(m[2]) === item.qty && Number(m[3]!.replace(/,/g, "")) === item.total);
      if (signed.length === 1) item.name = signed[0]![1]!.trim();
      // An unnamed multiplication can repeat a labelled charge in the totals.
      // Match its quantity, unit and total before using that label and unit description.
      const quoted = cited.map(n => source.get(n) ?? "");
      const multiplication = quoted.some(q => {
        const m = /^(\d+)\s*[×x]\s*([\d,.]+)\s*(?:THB|บาท|бат|฿)?\s*=\s*([\d,.]+)\s*(?:THB|บาท|бат|฿)$/iu.exec(q);
        return m && Number(m[1]) === item.qty && Number(m[2]!.replace(/,/g, "")) === item.price && Number(m[3]!.replace(/,/g, "")) === item.total;
      });
      if (multiplication) {
        const totals = quoted.map(q => /^([^:]{1,120}):\s*([\d,.]+)\s*(?:THB|บาท|бат|฿)$/iu.exec(q))
          .filter(m => m && Number(m[2]!.replace(/,/g, "")) === item.total);
        if (totals.length === 1) item.name = totals[0]![1]!.trim();
        const terms = quoted.filter(q => {
          const unit = /^([\d,.]+)\s*(?:THB|บาท|бат|฿)\s+\p{L}/iu.exec(q);
          return unit && Number(unit[1]!.replace(/,/g, "")) === item.price;
        });
        if (terms.length === 1 && (!item.note || nameKey(terms[0]!).includes(nameKey(item.note)))) item.note = terms[0]!;
      }
      if (item.note) chargeNotes.set(item.line, item.note);
    } else if (item.section === "show" && !item.id && item.time) {
      // The detail and its shorter timetable repeat describe one custom activity.
      // Prefer its explicitly labelled name so replay cannot create a second activity.
      const cited = [item.line, ...answer.rest.filter(r => r.kind === "repeat" && r.of === item.line).map(r => r.line)];
      const headings = cited.map(n => /^(?:entertainment|show|анимация|шоу|กิจกรรมบันเทิง|การแสดง)\s*:\s*([^,;.!?]{1,120})(?:,.*|\.)?$/iu.exec(source.get(n) ?? ""))
        .filter(m => m !== null);
      if (headings.length === 1 && !/[\d][\d,.]*\s*(?:THB|บาท|бат|฿)/iu.test(cited.map(n => source.get(n)).join(" "))) {
        const title = headings[0]![1]!.replace(/\s+รวมอยู่ในแพ็กเกจ$/u, "").trim();
        const words = nameKey(item.name).split(/\s+/u);
        const full = nameKey(title).split(/\s+/u);
        if (words.length >= 2 && words.every(w => full.includes(w))) item.name = title;
      }
    } else if (!item.id && ["kids_drink", "adults_drink", "drink"].includes(item.section)) {
      // A single decanter line can give both its serving and its multiplication.
      const serving = /^(.+?)\s+[–—]\s*(\d+\s+[\p{L}\p{M} ]+)\s*×\s*[\d,.]+\s*=/u.exec(line);
      if (serving && item.name.toLowerCase().startsWith(serving[1]!.toLowerCase())) {
        item.name = serving[1] + " — " + serving[2]!.trim();
      }
      const measured = /^(.{1,120}?)\s+[–—]\s*(\d+)\s+([\p{L}\p{M} ]{1,30}\s*\([^()]{1,60}\))$/u.exec(line);
      if (measured && Number(measured[2]) === item.qty && nameKey(item.name).startsWith(nameKey(measured[1]!))) {
        item.name = measured[1]!.trim() + " — " + measured[3]!.trim();
      }
    }
  }

  answer.notes = answer.notes.filter(note => {
    if (note.box === "team" && chargeNotes.get(note.line)?.toLowerCase() === note.text.toLowerCase()) return false;
    const line = source.get(note.line);
    if (line) {
      const words = withoutBullet(note.text);
      if (words === line || words === line.replace(/^[^:]{1,32}:\s*/u, "")) note.text = line;
    }
    return true;
  });
}

/**
 * The one read. Asked once more, and only once, when the answer was cut (with a longer limit),
 * declined or not readable; an answer cut twice fills nothing and says so, never half a BEO.
 */
export async function readFill(
  model: FillModel | null,
  input: { mode: BeoAiFillMode; text: string; inputChars: number; today: string; park: string | null; lists: FillLists; now?: () => number },
): Promise<FillRead> {
  const clock = input.now ?? Date.now;
  const started = clock();
  const facts = (outcome: FillReadFacts["outcome"], attempts: number, answer?: FillModelAnswer): FillReadFacts => ({
    outcome,
    mode: input.mode,
    model: answer?.model ?? null,
    attempts,
    ms: clock() - started,
    inputChars: input.inputChars,
    ...(answer?.usage ? { usage: answer.usage } : {}),
  });
  const fail = (reason: FillReadFailure, attempts: number, answer?: FillModelAnswer): FillRead => ({
    ok: false,
    reason,
    message: FILL_READ_MESSAGES[reason],
    status: reason === "not_configured" ? 503 : 502,
    facts: facts(reason, attempts, answer),
  });
  if (!model) return fail("not_configured", 0);
  const request = (maxTokens: number): FillModelRequest => ({
    system: [FILL_INSTRUCTION, `THE LISTS OF THIS PARK\n${input.lists.text}`],
    user: fillUserMessage(input),
    schema: beoFillAnswerSchema(),
    maxTokens,
  });
  let last: FillReadFailure = "model_error";
  let answered: FillModelAnswer | undefined;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      // A cut answer is asked again with room for the longest message; any other with the same.
      answered = await model(request(last === "cut" ? FILL_MAX_TOKENS[1] : FILL_MAX_TOKENS[0]));
    } catch {
      last = "model_error";
      continue;
    }
    if (answered.stopReason === "max_tokens") last = "cut";
    else if (answered.stopReason === "refusal") last = "refused";
    else {
      const answer = readFillAnswer(answered.text);
      if (answer) {
        if (input.mode === "confirmation") keepConfirmationWording(answer, input.text);
        return { ok: true, answer, facts: facts("filled", attempt, answered) };
      }
      last = "unreadable";
    }
  }
  return fail(last, 2, answered);
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const oneOf = (v: unknown, allowed: readonly string[]): string | null => {
  // The API does not hold an enum's capitals: compared without them.
  const said = typeof v === "string" ? v.trim().toLowerCase() : "";
  return allowed.find((a) => a.toLowerCase() === said) ?? null;
};
const wholeLine = (v: unknown): number => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 0);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : -1);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * The model's answer, read: the API holds its structure, and this holds it again (a scripted
 * answer in a check, an enum's capitals). An entry whose section, box or kind the map does not
 * know is left out; a whole answer that is no object is unreadable.
 */
export function readFillAnswer(text: string): BeoFillAnswer | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.fields)) return null;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : []);
  const keys = BEO_FILL_FIELDS.map((f) => f.key);
  const at = new Map<string, number>();
  for (const a of list(parsed.at)) {
    const key = oneOf(a.key, keys);
    if (key && !at.has(key)) at.set(key, wholeLine(a.line));
  }
  const fields: BeoFillAnswer["fields"] = {};
  for (const f of BEO_FILL_FIELDS) {
    const raw = parsed.fields[f.key];
    if (raw === undefined || raw === null) continue;
    const v = f.kind === "count" || f.kind === "baht" ? num(raw) : f.kind === "choice" ? (oneOf(raw, [...(f.values ?? []), FILL_NOT_SAID]) ?? FILL_NOT_SAID) : str(raw);
    fields[f.key] = { v, line: at.get(f.key) ?? 0 };
  }
  const sections = BEO_FILL_SECTIONS.map((s) => s.key);
  const boxes = BEO_FILL_NOTE_BOXES.map((b) => b.key);
  return {
    fields,
    lines: list(parsed.lines).flatMap((l) => {
      const section = oneOf(l.section, sections);
      const name = str(l.name);
      if (!section || (!name && !str(l.id))) return [];
      const qty = typeof l.qty === "number" && Number.isInteger(l.qty) && l.qty > 0 ? l.qty : 1;
      const billing = l.billing === "included" || l.billing === "pending_price" ? l.billing : undefined;
      return [{ section, id: str(l.id), name, qty, price: num(l.price), total: num(l.total), time: str(l.time), option: str(l.option), note: str(l.note), ...(billing ? { billing } : {}), line: wholeLine(l.line) }];
    }),
    notes: list(parsed.notes).flatMap((n) => {
      const box = oneOf(n.box, boxes);
      const words = str(n.text);
      return box && words ? [{ box, text: words, line: wholeLine(n.line) }] : [];
    }),
    totals: list(parsed.totals).flatMap((t) => {
      const of = oneOf(t.of, BEO_FILL_TOTALS);
      return of && num(t.amount) >= 0 ? [{ of, amount: num(t.amount), line: wholeLine(t.line) }] : [];
    }),
    rest: list(parsed.rest).flatMap((r) => {
      const kind = oneOf(r.kind, BEO_FILL_REST_KINDS);
      return kind && wholeLine(r.line) > 0 ? [{ line: wholeLine(r.line), kind, of: wholeLine(r.of) }] : [];
    }),
  };
}

// --- The reader: what the routes ask a fill of --------------------------------------------------

/** A text read: the answer checked against the park's lists, in the shape the resolver reads, and what it holds beyond that shape. */
export interface FillReading {
  raw: Record<string, unknown>;
  beyond: FillBeyond;
}

export interface FillReaderInput {
  mode: BeoAiFillMode;
  /** The text with its lines numbered. */
  text: string;
  inputChars: number;
  today: string;
  park: string | null;
  catalogue: BeoAiCatalogueView;
}

export type FillReaderResult = ({ ok: true; facts: FillReadFacts } & FillReading) | Extract<FillRead, { ok: false }>;

/** What a BEO fill asks: one text read against one park's catalogue. The routes take it as a dependency; a check scripts it. */
export type FillReader = (input: FillReaderInput) => Promise<FillReaderResult>;

/**
 * The confirmation can name an included activity twice: its full name in the package
 * details and a shorter one in the timetable. Together they identify an actual
 * Programme row even if the model chose a generic paid show or only wrote a note.
 */
function placeIncludedActivities(answer: BeoFillAnswer, source: Map<number, string>, catalogue: BeoAiCatalogueView): void {
  const schedule = [...source].flatMap(([line, text]) => {
    const m = /^(\d{1,2}:\d{2})\s*[–—-]\s*(.+)$/u.exec(text);
    const time = m && chatClockOf(m[1]!)?.time;
    return m && time ? [{ line, time, name: m[2]! }] : [];
  });
  const outside = /outside|external|third.party|family.{0,25}(?:book|bring|hire)|сторонн|подрядчик|приглаш[её]н|ภายนอก|จ้างเอง/iu;
  const uncertain = /\b(?:if|maybe|not|optional|or|cancelled|canceled|declined|proposed)\b|возможно|отмен|на выбор|или |ไม่รวม|อาจจะ|ยกเลิก|[?]/iu;
  const namesOf = (text: string): string[] => (nameKey(text).match(/[\p{L}\p{M}\d]+(?:[-’'][\p{L}\p{M}\d]+)*/gu) ?? [])
    .filter(t => !/^(?:show|entertainment|character|party|birthday|program(?:me)?|шоу|анимация|с|персонажем|โชว์|โชว์ตัวการ์ตูน)$/iu.test(t));
  for (const [line, text] of source) {
    const h = /^(?:entertainment|show|анимация|шоу|กิจกรรมบันเทิง|การแสดง)\s*:\s*([^,;.!?]{1,120}?)(?:,\s*|\s+)(included in (?:the |our )?package|входит в пакет|รวมอยู่ในแพ็กเกจ)[.!]?$/iu.exec(text);
    if (!h || uncertain.test(text) || outside.test(text)) continue;
    const name = h[1]!.trim();
    const terms = namesOf(name);
    if (!terms.length) continue;
    const slots = schedule.filter(row => !uncertain.test(row.name) && namesOf(row.name).join(" ") === terms.join(" "));
    if (slots.length !== 1) continue;
    const slot = slots[0]!;
    if (schedule.filter(row => row.time === slot.time).length !== 1) continue;
    const related = new Set([line, slot.line]);
    for (const n of related) {
      for (const r of answer.rest) if (r.kind === "repeat" && r.of > 0) {
        if (r.line === n) related.add(r.of);
        if (r.of === n) related.add(r.line);
      }
    }
    const mentionsAct = (v: string) => terms.every(t => namesOf(v).includes(t));
    const cited = [...source].filter(([n, v]) => related.has(n) || mentionsAct(v)).map(([, v]) => v);
    if (cited.some(v => outside.test(v) || uncertain.test(v) || /[\d,.]+\s*(?:THB|บาท|бат|฿)|฿\s*\d/iu.test(v))) continue;
    const candidates = answer.lines.filter(l => (l.section === "show" || l.section === "outside_show")
      && (related.has(l.line) || (l.time === slot.time && namesOf(l.name).join(" ") === terms.join(" "))));
    if (candidates.length > 1) continue;
    const held = candidates[0];
    const free = catalogue.entertainment.filter(e => nameKey(e.name) === nameKey(name) && e.price === 0);
    const id = free.length === 1 ? "E" + (catalogue.entertainment.indexOf(free[0]!) + 1) : "";
    const detail = held?.note?.trim();
    const hasDetail = detail && !nameKey(text).includes(nameKey(detail)) && cited.some(v => nameKey(v).includes(nameKey(detail)));
    const note = hasDetail ? h[2] + ". " + detail : h[2]!;
    const activity: BeoFillAnswerLine = { section: "show", id, name, time: slot.time, line, qty: held?.qty ?? 1, price: -1, total: -1, option: "", note };
    if (held) Object.assign(held, activity);
    else answer.lines.push(activity);
    answer.notes = answer.notes.filter(n => !(n.box === "team" && n.line === line && nameKey(n.text) === nameKey(text)));
    if (!answer.rest.some(r => r.line === slot.line && r.kind === "repeat" && r.of === line))
      answer.rest.push({ line: slot.line, kind: "repeat", of: line });
  }
}

/**
 * A single fully priced confirmation line can identify a native option even if
 * the model omitted its ID. Never infer a paid option from a similar name,
 * another branch, an outside provider, a bare note, or a package inclusion.
 */
function matchQuotedOptions(answer: BeoFillAnswer, numbered: string, catalogue: BeoAiCatalogueView, lists: FillLists): void {
  const source = numberedSourceLines(numbered);
  placeIncludedActivities(answer, source, catalogue);
  const pkgLine = answer.lines.find(l => l.section === "package");
  const packageId = pkgLine && lists.packages.get(pkgLine.id.toUpperCase());
  const pkg = catalogue.packages.find(p => p.id === packageId);
  const menuLine = answer.lines.find(l => l.section === "set_menu");
  const menuId = (menuLine && lists.setMenus.get(menuLine.id.toUpperCase())) ?? pkg?.setMenuTemplateId;
  const menu = catalogue.setMenus.find(m => m.id === menuId);
  for (const item of answer.lines) {
    if (item.section !== "set_choice" || item.id || !menu || !item.option) continue;
    const label = nameKey(source.get(item.line) ?? "");
    const slots = menu.items.filter(s => s.type === "choice_group" && s.options.some(o =>
      nameKey(o) === nameKey(item.option) && label === nameKey(`${s.label}: ${o}`)));
    if (slots.length === 1) item.id = [...lists.slots].find(([, s]) => s.setMenuId === menuId && s.itemId === slots[0]!.id)?.[0] ?? "";
  }
  const offers = [
    ...catalogue.entertainment.map((e, index) => ({ section: "show", id: `E${index + 1}`, name: e.name, price: e.price })),
    ...(pkg?.lines ?? []).filter(l => !l.included).map(l => ({
      section: "add_on", id: [...lists.addOns].find(([, a]) => a.lineId === l.id && a.packageId === pkg?.id)?.[0],
      name: l.label, price: l.unitPrice,
    })),
    ...(catalogue.till ?? []).map(t => ({ section: t.station, id: t.code, name: t.name, price: t.priceSatang })),
  ];
  for (const item of answer.lines) {
    if (!item.id && item.billing === "included") {
      const station = DRINK_SECTIONS[item.section] ? "bar" : ["kids_food", "adults_food"].includes(item.section) ? "kitchen" : null;
      if (station) {
        const exact = offers.filter((offer) => offer.section === station && nameKey(offer.name) === nameKey(item.name));
        if (exact.length === 1 && exact[0]!.id) item.id = exact[0]!.id;
      }
    }
    if (item.id || item.note || item.qty !== 1) continue;
    const section = item.section;
    const kind = section === "kids_food" || section === "adults_food" ? "kitchen"
      : DRINK_SECTIONS[section] ? "bar" : section;
    if (!["show", "add_on", "kitchen", "bar"].includes(kind)) continue;
    const line = source.get(item.line) ?? "";
    const text = section === "show" ? line.replace(/^(?:entertainment|show|анимация|шоу|กิจกรรมบันเทิง|การแสดง)\s*:\s*/iu, "") : line;
    const quote = /^(.{1,160}?)(?:\s+[–—-]\s+|:\s*)(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:THB|บาท|бат|฿)$/iu.exec(text);
    if (!quote || nameKey(item.name) !== nameKey(quote[1]!)) continue;
    const price = Number(quote[2]!.replace(/,/g, ""));
    if (price <= 0 || (item.price >= 0 && item.price !== price) || (item.total >= 0 && item.total !== price)) continue;
    const matches = offers.filter(o => o.section === kind && nameKey(o.name) === nameKey(item.name) && o.price === Math.round(price * 100));
    if (matches.length === 1 && matches[0]!.id) item.id = matches[0]!.id;
  }
}

/** The engine's reader: the one model call (`readFill`), its answer checked against the lists it was handed. */
export const engineFillReader =
  (model: FillModel | null): FillReader =>
  async (input) => {
    const lists = fillListsOf(input.catalogue);
    const read = await readFill(model, { mode: input.mode, text: input.text, inputChars: input.inputChars, today: input.today, park: input.park, lists });
    if (!read.ok) return read;
    if (input.mode === "confirmation") matchQuotedOptions(read.answer, input.text, input.catalogue, lists);
    return { ok: true, facts: read.facts, ...rawOfFillAnswer(read.answer, lists, input.catalogue) };
  };

/** Nothing beyond the resolver's shape: what a reading holds when its answer gave none of it. */
export const emptyFillBeyond = (): FillBeyond => ({
  extras: [], totals: [], park: null, packageNotOffered: null, deposit: null, usedLines: new Set(), timed: [], rest: [],
});

// --- The answer, checked against the park's lists ----------------------------------------------

const DRINK_SECTIONS: Record<string, "kids" | "adults" | "everyone"> = { kids_drink: "kids", adults_drink: "adults", drink: "everyone" };
const MENU_OF: Record<string, "kids" | "adults" | "bar"> = { kids_food: "kids", adults_food: "adults", kids_drink: "bar", adults_drink: "bar", drink: "bar" };
const CAKE_MODES: Record<string, string> = { park: "INTERNAL", family: "EXTERNAL", none: "NONE" };

/** What the read gave beyond the shape `resolveCatalogueAnswer` reads: put on the proposal after it. */
export interface FillBeyond {
  extras: NonNullable<BeoAiProposal["extras"]>;
  totals: NonNullable<BeoAiProposal["totals"]>;
  park: { value: string; line: number } | null;
  /** A package the text names that the park does not offer. */
  packageNotOffered: { name: string; price: number | null; line: number } | null;
  /** The deposit as the text says it, an amount or none. */
  deposit: { amount: number | null; date: string | null; paid: boolean; line: number; receiptLine: number } | null;
  /** Every line of the text a value, a note or a total came from. */
  usedLines: Set<number>;
  /** Each time an item of the read carries, with the item's own line: the schedule's line that wrote the time is the item's too. */
  timed: Array<{ line: number; time: string }>;
  rest: BeoFillAnswer["rest"];
}

const setPath = (target: Record<string, unknown>, path: string, value: unknown): void => {
  const keys = path.split(".");
  let at = target;
  for (const key of keys.slice(0, -1)) {
    if (!isRecord(at[key])) at[key] = {};
    at = at[key] as Record<string, unknown>;
  }
  at[keys[keys.length - 1]!] = value;
};

/**
 * The answer in the shape the resolver reads (the `catalogue` section of before), every id
 * checked against the lists the model was handed: a short id the lists do not hold, an add-on
 * of another package, a slot of another set menu and a POS code the park's menu lacks are no
 * id at all, and the item stays in the text's own words. Nothing is dropped for not matching.
 */
export function rawOfFillAnswer(answer: BeoFillAnswer, lists: FillLists, catalogue: BeoAiCatalogueView): { raw: Record<string, unknown>; beyond: FillBeyond } {
  const raw: Record<string, unknown> = {};
  const used = new Set<number>();
  const use = (line: number) => {
    if (line > 0) used.add(line);
    return line > 0 ? { line } : {};
  };
  const beyond: FillBeyond = { ...emptyFillBeyond(), usedLines: used, rest: answer.rest };

  // The one-value fields, each to the place the map names.
  const cake: Record<string, unknown> = {};
  let cakeLine = 0;
  const deposit: { amount?: number; date?: string; paid?: boolean; paidLine?: number; line: number } = { line: 0 };
  let socksNote: string | null = null;
  for (const f of BEO_FILL_FIELDS) {
    const given = answer.fields[f.key];
    if (!given) continue;
    const v = given.v;
    const said = f.kind === "count" || f.kind === "baht" ? typeof v === "number" && v >= 0 : typeof v === "string" && v !== "" && v !== FILL_NOT_SAID;
    if (!said) continue;
    const text = typeof v === "string" ? (f.max ? v.slice(0, f.max) : v) : "";
    if (f.kind === "day" && !isCalendarDay(text)) continue;
    if (f.kind === "time" && !chatClockOf(text, { twelveHour: true })) continue;
    if (f.kind === "count" && (typeof v !== "number" || !Number.isInteger(v) || v > 100_000)) continue;
    if (f.key === "childAge" && Number(v) > 120) continue;
    if ((f.key === "extraKids" || f.key === "extraAdults") && (Number(v) < 1 || Number(v) > EXPECTED_EXTRA_MAX)) continue;
    if (f.key === "socksNote" && answer.fields.socks?.v !== "other") continue;
    if (f.key === "cakeInPackage" && ["family", "none"].includes(String(answer.fields.cake?.v))) continue;
    if (f.key === "park") beyond.park = { value: text, line: given.line };
    else if (f.key === "socksNote") socksNote = text;
    else if (f.to.startsWith("cake.")) {
      cake[f.to.slice(5)] = f.key === "cake" ? CAKE_MODES[text] : f.key === "cakeInPackage" ? text === "yes" : v;
      cakeLine ||= given.line;
    } else if (f.to.startsWith("deposit.")) {
      if (f.key === "depositAmount") deposit.amount = v as number;
      else if (f.key === "depositDate") deposit.date = text;
      else {
        deposit.paid = text === "paid";
        deposit.paidLine = given.line;
      }
      deposit.line ||= given.line;
    } else setPath(raw, f.to, { value: typeof v === "string" ? text : v, ...use(given.line) });
    use(given.line);
  }
  if (socksNote && isRecord(raw.event) && isRecord(raw.event.socks)) raw.event.socks.note = socksNote;

  // The notes, each to its box.
  const requests: Array<Record<string, unknown>> = [];
  const joined = new Map<string, { text: string[]; line: number }>();
  for (const n of answer.notes) {
    use(n.line);
    if (n.box === "allergy" || n.box === "decoration" || n.box === "team") {
      requests.push({ kind: n.box === "team" ? "special_request" : n.box, text: n.text.slice(0, 1000), ...use(n.line) });
    } else {
      const held = joined.get(n.box) ?? { text: [], line: n.line };
      held.text.push(n.text);
      joined.set(n.box, held);
    }
  }
  if (requests.length > 0) raw.requests = requests;
  const box = (key: string, max: number, sep: string) => {
    const held = joined.get(key);
    return held ? { value: held.text.join(sep).slice(0, max), ...use(held.line) } : null;
  };
  const kitchen = box("kitchen", 4000, "\n");
  if (kitchen) raw.kitchenNotes = kitchen;
  const setupNotes = box("setup", 4000, "\n");
  if (setupNotes) setPath(raw, "setup.notes", setupNotes);
  const cakeNotes = box("cake", 1000, "; ");
  if (cakeNotes) {
    cake.notes = cakeNotes.value;
    cakeLine ||= joined.get("cake")!.line;
  }
  // "In the package" is the park's cake's own switch: a family's cake has none.
  const priceOf = (l: BeoFillAnswerLine): number | undefined => (l.price >= 0 ? l.price : l.total >= 0 && l.qty === 1 ? l.total : undefined);
  const sameCakeCharges = cake.mode === "INTERNAL" && cake.included !== true
    ? answer.lines.filter((l) => l.section === "charge"
        && (l.line === cakeLine || l.line === answer.fields.cakePrice?.line || nameKey(String(cake.notes ?? "")) === nameKey(l.name))
        && /\bcake\b|เค้ก|торт/iu.test(l.name)
        && !/fee|corkage|service|delivery|ค่าบริการ|сбор/iu.test(l.name))
    : [];
  if (sameCakeCharges.length === 1 && (priceOf(sameCakeCharges[0]!) ?? 0) > 0) cake.price ??= priceOf(sameCakeCharges[0]!);
  if (cake.mode !== "INTERNAL") {
    delete cake.included;
    delete cake.price;
  }
  if (Object.keys(cake).length > 0) raw.cake = { ...cake, ...(cake.mode ? {} : { mode: "NOT_SAID" }), ...use(cakeLine) };
  if (deposit.amount !== undefined || deposit.date || deposit.paid !== undefined) {
    const amount = deposit.amount !== undefined && deposit.amount > 0 ? Math.round(deposit.amount) : null;
    beyond.deposit = { amount, date: deposit.date && /^\d{4}-\d{2}-\d{2}$/.test(deposit.date) ? deposit.date : null, paid: deposit.paid === true, line: deposit.paidLine || deposit.line, receiptLine: deposit.paidLine ?? 0 };
    if (amount !== null) raw.deposit = { amount, paid: deposit.paid === true, ...(beyond.deposit.date ? { date: beyond.deposit.date } : {}), ...use(deposit.line) };
  }

  // The lines, each to its section, its id checked.
  const packageLine = answer.lines.find((l) => l.section === "package");
  const packageId = packageLine ? lists.packages.get(packageLine.id.toUpperCase()) ?? null : null;
  const pkg = packageId ? catalogue.packages.find((p) => p.id === packageId) : undefined;
  const setMenuLine = answer.lines.find((l) => l.section === "set_menu");
  const namedMenuId = setMenuLine ? lists.setMenus.get(setMenuLine.id.toUpperCase()) ?? null : null;
  const partyMenuId = namedMenuId ?? pkg?.setMenuTemplateId ?? null;
  const menuLines: Array<Record<string, unknown>> = [];
  const addOns: Array<Record<string, unknown>> = [];
  const choices: Array<Record<string, unknown>> = [];
  const entertainment: Array<Record<string, unknown>> = [];
  const timeline: Array<Record<string, unknown>> = [];
  const tasks: Array<Record<string, unknown>> = [];
  const reminders: Array<Record<string, unknown>> = [];
  for (const l of answer.lines) {
    const price = priceOf(l);
    const priced = price !== undefined ? { chatPrice: price } : {};
    const quotedTotal = l.total >= 0 ? { quotedTotal: { amount: l.total, quantity: l.qty } } : {};
    if (l.time && l.line > 0) beyond.timed.push({ line: l.line, time: l.time });
    switch (l.section) {
      case "package":
        if (l !== packageLine) break;
        if (pkg) raw.package = { templateId: pkg.id, said: l.name, ...priced, ...use(l.line) };
        else { beyond.packageNotOffered = { name: l.name, price: price ?? null, line: l.line }; use(l.line); }
        break;
      case "add_on": {
        const known = lists.addOns.get(l.id.toUpperCase());
        const where = String(answer.fields.location?.v ?? "");
        if ((price ?? 0) <= 0 && l.total <= 0 && where && nameKey(l.name) === nameKey(where)) {
          use(l.line);
          break;
        }
        // An add-on is the chosen package's own line; any other is a charge in the text's words.
        if (known && pkg && known.packageId === pkg.id) addOns.push({ lineId: known.lineId, said: l.name, quantity: l.qty, ...priced, ...use(l.line) });
        else { beyond.extras.push(extraOf(l)); use(l.line); }
        break;
      }
      case "charge":
        use(l.line);
        if (!sameCakeCharges.includes(l) || typeof cake.price !== "number") beyond.extras.push(extraOf(l));
        break;
      case "set_menu":
        if (l === setMenuLine) raw.setMenu = { templateId: namedMenuId, said: l.name, ...use(l.line) };
        break;
      case "set_choice": {
        const slot = lists.slots.get(l.id.toUpperCase());
        // A slot of the party's own set menu; any other choice is a dish in the text's words.
        choices.push({ itemId: slot && slot.setMenuId === partyMenuId ? slot.itemId : undefined, option: l.option || l.name, said: l.name, ...(l.note ? { notes: l.note } : {}), ...use(l.line) });
        break;
      }
      case "kids_food":
      case "adults_food":
      case "kids_drink":
      case "adults_drink":
      case "drink": {
        // A code of this park's POS menu when it was read; else one the set menus name.
        const code = l.id && ((catalogue.till?.length ?? 0) > 0 ? tillItemOf(catalogue, l.id)?.code : catalogue.food.find((f) => f.code.toUpperCase() === l.id.toUpperCase())?.code);
        menuLines.push({
          productCode: code || null,
          itemName: l.name || l.id,
          menu: MENU_OF[l.section],
          quantity: l.qty,
          notInMenu: !code,
          ...((price ?? 0) <= 0 && l.total <= 0 && (l.billing === "included" || l.billing === "pending_price") ? { billing: l.billing } : {}),
          ...quotedTotal,
          ...(DRINK_SECTIONS[l.section] ? { audience: DRINK_SECTIONS[l.section] } : {}),
          ...priced,
          ...(l.note ? { notes: l.note.slice(0, 1000) } : {}),
          ...(l.option ? { option: l.option } : {}),
          ...use(l.line),
        });
        break;
      }
      case "show":
      case "outside_show": {
        const outside = l.section === "outside_show";
        const templateId = outside ? null : lists.entertainment.get(l.id.toUpperCase()) ?? null;
        // The read's short name for a show the list lacks; the text's own words are its line.
        entertainment.push({ templateId, name: l.name, quantity: l.qty, ...priced, ...quotedTotal, ...(l.time ? { time: l.time } : {}), ...(outside ? { outsideCompany: true } : {}), ...(l.note ? { note: l.note.slice(0, 500) } : {}), ...use(l.line) });
        break;
      }
      case "moment":
        if (l.time) timeline.push({ time: l.time, label: [l.name, l.note].filter(Boolean).join(", ").slice(0, 300), ...use(l.line) });
        else requests.push({ kind: "special_request", text: [l.name, l.note].filter(Boolean).join(", ").slice(0, 1000), ...use(l.line) });
        break;
      case "setup_task":
        if (l.time && l.time > String(answer.fields.startTime?.v ?? "")) {
          timeline.push({ time: l.time, label: [l.name, l.note].filter(Boolean).join(", ").slice(0, 300), ...use(l.line) });
        } else {
          tasks.push({ label: l.name.slice(0, 300), ...(l.note ? { notes: l.note.slice(0, 1000) } : {}), ...use(l.line) });
        }
        break;
      case "reminder":
        reminders.push({ description: [l.name, l.note].filter(Boolean).join(", ").slice(0, 500), type: "extra", ...use(l.line) });
        break;
      default:
        break;
    }
  }
  if (requests.length > 0) raw.requests = requests;
  if (addOns.length > 0) raw.addOns = addOns;
  if (choices.length > 0) raw.setMenu = { ...(isRecord(raw.setMenu) ? raw.setMenu : {}), choices };
  if (menuLines.length > 0) raw.menuLines = menuLines;
  if (entertainment.length > 0) raw.entertainment = entertainment;
  if (timeline.length > 0) raw.timeline = timeline;
  if (tasks.length > 0) setPath(raw, "setup.tasks", tasks);
  if (reminders.length > 0) setPath(raw, "pos.items", reminders);

  // The text's own totals, each beside the sum of the lines filled for it.
  const lineSum = (sections: readonly string[]): number | null => {
    const lines = answer.lines.filter((l) => sections.includes(l.section));
    if (lines.length === 0) return null;
    let sum = 0;
    for (const l of lines) {
      const amount = l.total >= 0 ? l.total : l.price >= 0 ? l.price * l.qty : null;
      if (amount === null) return null;
      sum += amount;
    }
    return Math.round(sum * 100) / 100;
  };
  const SUM_OF: Partial<Record<BeoFillTotalOf, readonly string[]>> = {
    kids_table: ["kids_food", "kids_drink"],
    adults_table: ["adults_food", "adults_drink"],
    menu: ["kids_food", "adults_food", "kids_drink", "adults_drink", "drink"],
    charges: ["charge", "add_on", "show", "outside_show", "package"],
  };
  for (const t of answer.totals) {
    use(t.line);
    const sections = SUM_OF[t.of as BeoFillTotalOf];
    const filled = sections ? lineSum(sections) : null;
    beyond.totals.push({ of: t.of as BeoFillTotalOf, amount: t.amount, filled, differs: filled !== null && Math.abs(filled - t.amount) >= 0.005, line: t.line });
  }
  return { raw, beyond };
}

function extraOf(l: BeoFillAnswerLine): NonNullable<BeoAiProposal["extras"]>[number] {
  return {
    name: l.name,
    quantity: l.qty,
    unitPrice: l.price >= 0 ? l.price : null,
    total: l.total >= 0 ? l.total : l.price >= 0 ? Math.round(l.price * l.qty * 100) / 100 : null,
    ...(l.note ? { note: l.note } : {}),
    line: l.line,
  };
}

/** Whether a line writes a clock time ("18:00", "18.00", "6:00 PM" for 18:00). */
function writesTime(text: string, time: string): boolean {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const mm = String(m).padStart(2, "0");
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return new RegExp(`(?<!\\d)0?${h}[:.]${mm}(?!\\d)`).test(text) || new RegExp(`(?<!\\d)0?${twelve}[:.]${mm}\\s*${h >= 12 ? "p" : "a"}\\.?m`, "i").test(text);
}

/**
 * The read's lines for the review: each line of a confirmation, whether a value came from it,
 * and what the read called it otherwise. An item the text names twice (a workshop in the
 * schedule with its time, and in the prices) is one entry with one line: the other line, the
 * one that writes the item's time, is the item's too, so it is never listed as not placed.
 */
export function readLinesOf(refs: readonly TranscriptRef[], beyond: Pick<FillBeyond, "usedLines" | "rest" | "timed">): BeoAiReadLine[] {
  const used = new Set(beyond.usedLines);
  for (const t of beyond.timed) {
    const own = refs.find((r) => r.line === t.line)?.text ?? "";
    if (writesTime(own, t.time)) continue;
    const schedule = refs.filter((r) => !used.has(r.line) && writesTime(r.text ?? "", t.time));
    if (schedule.length === 1) used.add(schedule[0]!.line);
  }
  return refs.map((r) => {
    const rest = beyond.rest.find((x) => x.line === r.line);
    const placed = used.has(r.line);
    // A repeat stands only when the line it repeats was placed or is itself accounted for.
    const seen = new Set<number>();
    let target = rest;
    while (target?.kind === "repeat" && !used.has(target.of) && !seen.has(target.line)) {
      seen.add(target.line);
      const next = target.of;
      target = beyond.rest.find(x => x.line === next);
    }
    const restStands = !!target && (target.kind !== "repeat" || used.has(target.of));
    return { n: r.line, text: r.text ?? "", placed, ...(!placed && rest && restStands ? { rest: rest.kind as BeoAiReadLine["rest"], ...(rest.kind === "repeat" ? { of: rest.of } : {}) } : {}) };
  });
}

/** A value's place in the text, as the proposal carries it. */
export const fromOfLine = (refs: readonly TranscriptRef[], line: number, fallback: BeoAiFrom): BeoAiFrom => {
  const ref = line > 0 ? refs.find((r) => r.line === line) : undefined;
  if (!ref) return { source: fallback.source, at: fallback.at, line: null };
  const quote = (ref.text ?? "").replace(/\s+/g, " ").trim();
  return { source: ref.source, at: ref.at, line: ref.line, ...(quote ? { quote: quote.length <= 120 ? quote : `${quote.slice(0, 119).trimEnd()}…` } : {}) };
};

// --- The proposal ------------------------------------------------------------------------------

const bahtWords = (amount: number): string => `฿${amount.toLocaleString("en", { maximumFractionDigits: 2 })}`;
const dayWords = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};

/** "This branch does not offer Birthday Package 20,900": the review's words for a package the park does not sell. */
export const packageNotOfferedWords = (name: string, price: number | null): string =>
  `This branch does not offer ${name}${price !== null ? ` ${price.toLocaleString("en", { maximumFractionDigits: 2 })}` : ""}`;

/**
 * What the review says of a deposit the text calls paid, by how the party's park takes
 * deposits. Where the POS takes them nothing is typed; where the park types them, only a
 * deposit with an amount can be.
 */
export function depositNoticeOf(d: { amount: number | null; date: string | null; paid: boolean }, at: "typed" | "pos"): string | null {
  if (!d.paid) return null;
  const what = `The message says a deposit${d.amount !== null ? ` of ${bahtWords(d.amount)}` : ""} was paid${d.date ? ` on ${dayWords(d.date)}` : ""}`;
  if (at === "pos") return `${what}: take it at the POS`;
  return d.amount === null ? `${what} and names no amount: type the deposit in Money once the amount is known` : null;
}

/**
 * The read's answer as the proposal the review shows and "Approve and create" writes: the
 * answer checked against the park's lists (`rawOfFillAnswer`), resolved by the rules the review
 * has always kept (`resolveCatalogueAnswer`), then what the form holds beyond the proposal of
 * before: the charges that are not dishes, the text's totals beside what was filled, a bar
 * line's table, the deposit by the park's own way of taking deposits, a package the park does
 * not offer, and the park the text names.
 */
export function proposalOfFill(input: {
  reading: FillReading;
  catalogue: BeoAiCatalogueView;
  refs: TranscriptRef[];
  /** Whether "The POS takes deposits here" is on at the party's park. */
  posTakesDeposits: boolean;
  resolve: (raw: unknown, catalogue: BeoAiCatalogueView, refs: TranscriptRef[]) => BeoAiProposal;
}): BeoAiProposal {
  const { raw, beyond } = input.reading;
  const proposal = input.resolve(raw, input.catalogue, input.refs);
  const team: BeoAiFrom = { source: input.refs.every((r) => r.source === "team") ? "team" : "family", at: null, line: null };
  const from = (line: number) => fromOfLine(input.refs, line, team);

  if (beyond.extras.length > 0) proposal.extras = beyond.extras.map((e) => ({ ...e, from: from(e.line) }));
  if (beyond.totals.length > 0) proposal.totals = beyond.totals.map((t) => ({ ...t, from: from(t.line) }));
  if (beyond.park) proposal.parkNamed = { value: beyond.park.value, from: from(beyond.park.line) };
  if (beyond.packageNotOffered) {
    const { name, price, line } = beyond.packageNotOffered;
    const words = packageNotOfferedWords(name, price);
    proposal.packageNotOffered = { name, price, words, from: from(line) };
    // The line is kept: the review's "not in the catalogue" line, in the text's own words.
    proposal.otherLines.push({ text: price !== null ? `${name} — ${bahtWords(price)}` : name, chatPrice: price, from: from(line) });
  }
  if (beyond.deposit) {
    const at = input.posTakesDeposits ? "pos" : "typed";
    const depositFrom = from(beyond.deposit.line);
    const { amount, date, paid } = beyond.deposit;
    proposal.depositRead = {
      amount,
      date,
      paid,
      at,
      // A family's own word that it paid is a claim; the team's (a pasted confirmation is the team's) is the park's record.
      typed: at === "typed" && paid && amount !== null && depositFrom.source === "team" && input.refs.some(ref => ref.line === beyond.deposit?.receiptLine && ref.source === "team"),
      notice: depositNoticeOf(beyond.deposit, at),
      from: depositFrom,
    };
    // Not typed: the text's own words stay with the team, so nobody has to remember them.
    const words = depositFrom.quote;
    if (paid && !proposal.depositRead.typed && words && !proposal.details.requests.some((r) => r.text === words)) {
      proposal.details.requests.push({ kind: "special_request", text: words, from: depositFrom });
    }
  }
  return proposal;
}
