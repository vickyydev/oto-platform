import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import {
  beoSetMenuTemplates,
  birthdayPackageTemplates,
  entertainmentPackageTemplates,
  packageLineItemTemplates,
} from "@shared/schema";
import {
  BEO_AI_ADULTS_MODES,
  BEO_AI_CAKE_MODES,
  BEO_AI_MENUS,
  BEO_AI_MENU_BILLING,
  BEO_AI_QUOTE_MAX,
  BEO_AI_REQUEST_KINDS,
  asksForMore,
  beoEventTitleOf,
  emptyBeoAiDetails,
  foodNameFor,
  foodNamesFor,
  foodOfSetMenus,
  foodOptionNamed,
  codedLineNameOf,
  setMenuOptionOf,
  tillItemOf,
  laterLineWins,
  type BeoAiCatalogueView,
  type BeoAiDetails,
  type BeoAiFrom,
  type BeoAiMenu,
  type BeoAiMenuLine,
  type BeoAiProposal,
  type BeoAiRequestKind,
  type BeoAiSetMenuItem,
  type BeoAiSource,
  type BeoAiSourced,
  type BeoAiStepKey,
} from "@shared/beoAiFill";
import { chatClockOf, isCalendarDay } from "@shared/beoClock";
import { momentWordsIn } from "@shared/beoSameMoment";
import { EXPECTED_EXTRA_MAX, SOCKS_ARRANGEMENTS, SOCKS_NOTE_MAX } from "@shared/beoGuestsSocks";
import { isTillPartyEventType } from "@shared/tillBilling";
import { parkClockAt } from "./aiFill";
import { capitalisedName } from "./beoFillWording";
import type { InboxTranscriptLine } from "./inboxConfirmation";
import type { DbExecutor } from "./packageSnapshot";

/**
 * THE BEO FILLED FROM A TEXT AND MATCHED TO THE PARK'S CATALOGUE (SCRUM-815), the server's
 * half: the catalogue, the conversation as it is numbered, and the rules that turn a read's
 * answer into the proposal the review shows.
 *
 * SCRUM-1170: the read itself is the engine's (server/lib/beoFillEngine.ts): one model call
 * whose answer the API holds to the BEO's field map, in place of the two free-text reads this
 * file used to instruct. The engine hands `resolveCatalogueAnswer` its answer in the shape the
 * conversation's read always had (the package, set menu and choices, add-ons, entertainment and
 * menu lines by id; the counts, times, cake and deposit; the requests and the timed steps; each
 * with the line it came from). `resolveCatalogueAnswer` checks every id against the catalogue
 * (an id it does not hold is a line in the text's own words), and the source of every value is
 * the line's author, never the model's say-so.
 *
 * The food the fill matches to is what the park's set menus name with a till
 * product code (SCRUM-803) and, SCRUM-944 (Phase C), the party's park's till
 * menu itself (`catalogue.till`, read through SCRUM-905's door,
 * server/lib/beoFillTillMenu.ts): a code is accepted only when one of the two
 * holds it, and anything else is a line marked `notInMenu`.
 */

/**
 * The park's catalogue for one party: what the review shows and the model is
 * handed. The park's clock is SCRUM-814's (`AiRouteDeps.parkPlace`), read once
 * per fill, not here.
 */
export type BeoCatalogue = BeoAiCatalogueView;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

/** A set menu's items as the review and the model read them; an item off its shape is left out. */
function setMenuItemsOf(items: unknown): BeoAiSetMenuItem[] {
  if (!Array.isArray(items)) return [];
  const out: BeoAiSetMenuItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = str(item.id);
    const label = str(item.label);
    if (!id || !label) continue;
    if (item.type === "always_included") {
      out.push({ id, type: "always_included", label, productCode: str(item.productCode), qty: int(item.qty) });
    } else if (item.type === "choice_group" && Array.isArray(item.options)) {
      const options = item.options.filter((o): o is string => typeof o === "string" && o.trim() !== "");
      const codes: Record<string, string | null> = {};
      const given = item.optionProductCodes && typeof item.optionProductCodes === "object" ? (item.optionProductCodes as Record<string, unknown>) : {};
      for (const opt of options) codes[opt] = str(given[opt]);
      out.push({
        id,
        type: "choice_group",
        label,
        options,
        allowMultiple: item.allowMultiple === true,
        productCode: str(item.productCode),
        optionProductCodes: codes,
        qty: int(item.qty),
      });
    }
  }
  return out;
}

/**
 * The food the catalogue knows by till code: every set-menu dish with a code,
 * under the names the menus give it ("Margherita"; a group's own code with an
 * option, "Fried rice (Veggie)"). SCRUM-946: the rule is shared/beoAiFill.ts's,
 * so the review reads a code's names for the party's own set menu the same way.
 */
export { foodOfSetMenus };

/**
 * The catalogue for a party at `branchId`: the park group's active packages
 * sold at that park or at any park, their lines; its active set menus and
 * entertainment menu; the food those set menus code.
 */
export async function loadBeoCatalogue(db: DbExecutor, input: { tenantId: string; branchId: string | null }): Promise<BeoCatalogue> {
  const packages = await db
    .select()
    .from(birthdayPackageTemplates)
    .where(
      and(
        eq(birthdayPackageTemplates.tenantId, input.tenantId),
        eq(birthdayPackageTemplates.isActive, true),
        input.branchId
          ? or(isNull(birthdayPackageTemplates.branchId), eq(birthdayPackageTemplates.branchId, input.branchId))
          : isNull(birthdayPackageTemplates.branchId),
      ),
    )
    .orderBy(asc(birthdayPackageTemplates.sortOrder), asc(birthdayPackageTemplates.name));
  const lines = packages.length
    ? await db
        .select()
        .from(packageLineItemTemplates)
        .where(inArray(packageLineItemTemplates.packageTemplateId, packages.map((p) => p.id)))
        .orderBy(asc(packageLineItemTemplates.sortOrder))
    : [];
  const menus = await db
    .select()
    .from(beoSetMenuTemplates)
    .where(and(eq(beoSetMenuTemplates.tenantId, input.tenantId), eq(beoSetMenuTemplates.isActive, true)))
    .orderBy(asc(beoSetMenuTemplates.createdAt));
  const entertainment = await db
    .select()
    .from(entertainmentPackageTemplates)
    .where(and(eq(entertainmentPackageTemplates.tenantId, input.tenantId), eq(entertainmentPackageTemplates.isActive, true)))
    .orderBy(asc(entertainmentPackageTemplates.sortOrder), asc(entertainmentPackageTemplates.name));
  const setMenus = menus.map((m) => ({ id: m.id, name: m.name, items: setMenuItemsOf(m.items) }));
  return {
    packages: packages.map((p) => ({
      id: p.id,
      name: p.name,
      kidsIncluded: p.kidsIncluded,
      adultsIncluded: p.adultsIncluded,
      hours: p.hours,
      priceWeekday: p.priceWeekday,
      priceWeekend: p.priceWeekend,
      basePrice: p.basePrice,
      setMenuTemplateId: p.setMenuTemplateId,
      lines: lines
        .filter((l) => l.packageTemplateId === p.id)
        .map((l) => ({
          id: l.id,
          label: l.label,
          category: l.category,
          included: l.included,
          qtyDefault: l.qtyDefault,
          unitLabel: l.unitLabel,
          unitPrice: l.defaultUnitPrice,
          priceIsFrom: l.priceIsFrom,
        })),
    })),
    setMenus,
    entertainment: entertainment.map((e) => ({
      id: e.id,
      name: e.name,
      category: e.category,
      durationMinutes: e.durationMinutes,
      price: e.defaultPrice,
      unit: e.unit,
      priceIsFrom: e.priceIsFrom,
      billableByDefault: e.billableByDefault,
    })),
    food: foodOfSetMenus(setMenus),
  };
}

/**
 * No catalogue (a catalogue that could not be read is this). SCRUM-903: the
 * conversation is still read against it; every item the chat names is then a
 * line the catalogue lacks, for staff to keep or leave out.
 */
export const emptyCatalogue = (): BeoCatalogue => ({
  packages: [],
  setMenus: [],
  entertainment: [],
  food: [],
});

// --- The conversation, as the model reads it ------------------------------------------

/** One numbered line of the conversation the model read: who wrote it, when, and whether it is the ruling. */
export interface TranscriptRef {
  line: number;
  id: string;
  source: BeoAiSource;
  at: string;
  ruling: boolean;
  /**
   * SCRUM-903: the line as it was written, for the chat's words a value
   * carries (`quoteOf`). Server only: never sent to the screen whole, never
   * written to the activity row or a log line.
   */
  text?: string;
}

const foldQuote = (t: string) => t.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const clipQuote = (t: string) => {
  const one = t.replace(/\s+/g, " ").trim();
  return one.length <= BEO_AI_QUOTE_MAX ? one : `${one.slice(0, BEO_AI_QUOTE_MAX - 1).trimEnd()}…`;
};

/**
 * SCRUM-903 — the chat's words for a value, by Book Date's rule
 * (packages/assistant/src/book-date.ts `readBookDateProposal`): the model's
 * own words for it when the line really holds them, else the line itself,
 * each clipped to `BEO_AI_QUOTE_MAX` characters. Null with no line.
 */
export function quoteOf(
  words: string | null | undefined,
  lineText: string | null | undefined,
  /**
   * SCRUM-904: the value itself ("Party Room", 15, "11:00", 3000), to find
   * in a line too long to quote whole when the model's words are not in it.
   */
  hints: ReadonlyArray<string | number | null | undefined> = [],
): string | null {
  if (!lineText || !lineText.trim()) return null;
  const said = words?.trim();
  if (said && foldQuote(lineText).includes(foldQuote(said))) return clipQuote(said);
  const one = lineText.replace(/\s+/g, " ").trim();
  if (one.length <= BEO_AI_QUOTE_MAX) return one;
  // SCRUM-904: a long line (a team's whole confirmation) is quoted around the value's own words,
  // not by its first characters, which can stop before the words that matter.
  // SCRUM-927: and by the words that matter themselves — the sentence that says it, or, in a
  // sentence too long to quote, its clause — never the characters on either side of them.
  const found = findInLine(one, [said, ...hints]);
  return found ? wordsThatMatter(one, found.start, found.end) : clipQuote(one);
}

/**
 * SCRUM-927 (the 12 November proof quoted "…can't reach me, please call my
 * husband on …. We will transfer the 3,000 baht deposit tomorrow. (ZZ TEST)"
 * for the deposit): the sentence of a long line that holds [start, end); in a
 * sentence too long to quote whole, the clause holding it (between commas or
 * semicolons) when it says enough; else the part around it, as before.
 */
function wordsThatMatter(line: string, start: number, end: number): string {
  let from = 0;
  for (const m of line.slice(0, start).matchAll(/[.!?](?:\s+|$)/g)) from = (m.index ?? 0) + m[0].length;
  const stop = /[.!?](?=\s|$)/.exec(line.slice(end));
  const to = stop ? end + stop.index + 1 : line.length;
  const sentence = line.slice(from, to).trim();
  if (sentence && sentence.length <= BEO_AI_QUOTE_MAX) return sentence;
  let clauseFrom = from;
  for (const m of line.slice(from, start).matchAll(/[,;]\s*/g)) clauseFrom = from + (m.index ?? 0) + m[0].length;
  const clauseStop = /[,;]/.exec(line.slice(end, to));
  const clause = line.slice(clauseFrom, clauseStop ? end + clauseStop.index : to).trim();
  if (clause.length >= 12 && clause.length <= BEO_AI_QUOTE_MAX) return clause;
  return quoteAround(line, start, end);
}

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where in the line a value is written: its words, a number however grouped, a time however written. */
function findInLine(line: string, hints: ReadonlyArray<string | number | null | undefined>): { start: number; end: number } | null {
  const at = (re: RegExp) => {
    const m = re.exec(line);
    return m ? { start: m.index, end: m.index + m[0].length } : null;
  };
  for (const hint of hints) {
    if (hint === null || hint === undefined) continue;
    const text = String(hint).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
    if (time) {
      const h = Number(time[1]);
      const h12 = h % 12 === 0 ? 12 : h % 12;
      const mm = time[2]!;
      const hours = [...new Set([String(h), String(h).padStart(2, "0"), String(h12)])].join("|");
      const found =
        at(new RegExp(`(?<!\\d)(?:${hours})[:.]${mm}(?!\\d)`)) ??
        (mm === "00" ? at(new RegExp(`(?<!\\d)(?:${hours})\\s*(?:am|pm|a\\.m\\.|p\\.m\\.|h\\b|o'clock)`, "i")) : null);
      if (found) return found;
      continue;
    }
    if (/^\d+$/.test(text)) {
      // 3000 as "3,000", "3 000" or "3.000".
      const found = at(new RegExp(`(?<!\\d)${text.split("").map(escapeRe).join("[,.\\s]?")}(?!\\d)`));
      if (found) return found;
      continue;
    }
    const whole = at(new RegExp(escapeRe(text).replace(/ /g, "\\s+"), "iu"));
    if (whole) return whole;
  }
  // None is written whole: the longest word of them the line holds (words the model put in other words).
  for (const hint of hints) {
    if (typeof hint !== "string") continue;
    const words = hint.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4).sort((a, b) => b.length - a.length);
    for (const w of words) {
      const found = at(new RegExp(escapeRe(w), "iu"));
      if (found) return found;
    }
  }
  return null;
}

/** The part of a long line around [start, end), at most `BEO_AI_QUOTE_MAX` characters, "…" where it is cut. */
function quoteAround(line: string, start: number, end: number): string {
  const room = BEO_AI_QUOTE_MAX - 2;
  if (end - start >= room) return `${start > 0 ? "…" : ""}${line.slice(start, start + room - 1).trimEnd()}…`;
  let from = Math.max(0, start - Math.floor((room - (end - start)) / 2));
  let to = Math.min(line.length, from + room);
  from = Math.max(0, to - room);
  // Whole words at both ends where one is near.
  if (from > 0) {
    const space = line.indexOf(" ", from);
    if (space >= 0 && space < start && space - from <= 15) from = space + 1;
  }
  if (to < line.length) {
    const space = line.lastIndexOf(" ", to);
    if (space > end && to - space <= 15) to = space;
  }
  return `${from > 0 ? "…" : ""}${line.slice(from, to).trim()}${to < line.length ? "…" : ""}`;
}

/** `from` with the chat's words for the value, when its line is known. */
const withQuote = (
  from: BeoAiFrom,
  words: string | null | undefined,
  lineText: string | null | undefined,
  hints?: ReadonlyArray<string | number | null | undefined>,
): BeoAiFrom => {
  const quote = quoteOf(words, lineText, hints);
  return quote ? { ...from, quote } : from;
};

/** The longest conversation handed to the model at once; older lines go first (the ruling never). */
export const TRANSCRIPT_TEXT_MAX = 40_000;

/** "2026-11-05 14:30", the park's own clock (SCRUM-814's `parkClockAt`). */
function localTimeOf(iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const clock = parkClockAt(at, timeZone);
  return `${clock.date} ${clock.time}`;
}

/**
 * The conversation as the model reads it, oldest first, one numbered line per
 * message ("#3 [family] 2026-11-05 14:02: ..."), the ruling message marked
 * RULING; and what each number stands for, so a value's source is the line's
 * author whatever the model says. A ruling message the bounds left out is put
 * back in its place. Lines beyond `TRANSCRIPT_TEXT_MAX` characters are left
 * out oldest first; `cut` says so. SCRUM-903: with no ruling message (no team
 * message confirms the party yet) no line is marked, and the conversation is
 * read as it stands.
 */
export function renderTranscript(
  lines: InboxTranscriptLine[],
  ruling: { id: string; body: string; at: string } | null,
  timeZone: string,
): { text: string; refs: TranscriptRef[]; cut: boolean } {
  const isRuling = (l: InboxTranscriptLine) => ruling !== null && l.id === ruling.id;
  const all = !ruling || lines.some((l) => l.id === ruling.id)
    ? [...lines]
    : [...lines, { id: ruling.id, author: "staff" as const, at: ruling.at, text: ruling.body }].sort(
        (a, b) => Date.parse(a.at) - Date.parse(b.at),
      );
  const render = (l: InboxTranscriptLine, n: number) => {
    const who = l.author === "customer" ? "family" : "team";
    const mark = isRuling(l) ? `${who}, RULING` : who;
    const body = l.text.replace(/\r\n?/g, "\n").replace(/\n/g, "\n    ");
    return `#${n} [${mark}] ${localTimeOf(l.at, timeZone)}: ${body}`;
  };
  let kept = all;
  let cut = false;
  const size = (ls: InboxTranscriptLine[]) => ls.reduce((sum, l, i) => sum + render(l, i + 1).length + 1, 0);
  while (kept.length > 1 && size(kept) > TRANSCRIPT_TEXT_MAX) {
    const drop = kept.findIndex((l) => !isRuling(l));
    if (drop < 0) break;
    kept = kept.filter((_, i) => i !== drop);
    cut = true;
  }
  const refs = kept.map((l, i) => ({
    line: i + 1,
    id: l.id,
    source: (l.author === "customer" ? "family" : "team") as BeoAiSource,
    at: l.at,
    ruling: isRuling(l),
    text: l.text,
  }));
  return { text: kept.map((l, i) => render(l, i + 1)).join("\n"), refs, cut };
}

// --- Reading the model's catalogue answer ------------------------------------------------

const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");
const optStr = (max: number) =>
  z.preprocess((v) => (blank(v) ? undefined : typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : v), z.string().max(max).optional());
const optInt = (min: number) =>
  z.preprocess(
    (v) => (blank(v) ? undefined : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : v),
    z.number().int().min(min).max(100_000).optional(),
  );
/** Baht as the chat names it: 1500, "1,500", "1500฿". */
const optBaht = z.preprocess((v) => {
  if (blank(v)) return undefined;
  if (typeof v === "string") {
    const cleaned = v.replace(/[,\s฿]|THB|บาท|руб|бат/gi, "");
    return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : v;
  }
  return v;
}, z.number().min(0).max(100_000_000).optional());
const optSource = z.preprocess((v) => {
  if (typeof v !== "string") return undefined;
  const s = v.trim().toLowerCase();
  return s === "team" || s === "staff" ? "team" : s === "family" || s === "customer" ? "family" : undefined;
}, z.enum(["team", "family"]).optional());
// SCRUM-1099 (D29): the start of a range ("15:30-17:00") and a 12-hour time ("3.30 pm") are read
// as the time too (`chatClockOf`); anything else is no time, as before.
const optTime = z.preprocess((v) => chatClockOf(v, { twelveHour: true })?.time, z.string().optional()).describe("a time as HH:MM on the 24-hour clock");
const optDay = z.preprocess((v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : undefined), z.string().optional()).describe("a date as YYYY-MM-DD");
const ref = { line: optInt(1).describe("a whole number: the number of the conversation line it comes from"), source: optSource };
// The descriptions below are what the prompt's "fields the app requires" block says of each key (SCRUM-816).
const said = optStr(500).describe("the conversation's own words for it, exactly as written");
const chatPrice = optBaht.describe("a number in baht: only a price the conversation itself names for it");
const catalogueId = (what: string, max = 100) => optStr(max).describe(`${what}, or null when nothing in it fits`);

const PackageAnswer = z.object({ templateId: catalogueId("a package id from the park's catalogue"), said, chatPrice, ...ref });
const AddOnAnswer = z.object({
  lineId: catalogueId('an add-on line id of the chosen package (one of its lines whose "included" is false)'),
  said,
  quantity: optInt(0),
  chatPrice,
  ...ref,
});
/** The set menu as named; its `choices` are read apart, each leniently. */
const SetMenuAnswer = z.object({ templateId: catalogueId("a set menu id from the park's catalogue"), said, ...ref });
const ChoiceAnswer = z.object({
  itemId: optStr(100).describe("a choice group id of the chosen set menu"),
  option: optStr(300).describe("one of that choice group's options, written exactly as listed"),
  said,
  ...ref,
});
const MenuLineAnswer = z.object({
  productCode: catalogueId('a food code from the catalogue\'s "food"', 64),
  itemName: optStr(300).describe("the conversation's own words for the dish or drink"),
  menu: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : undefined), z.enum(BEO_AI_MENUS).optional()).describe(
    // SCRUM-829: the adults eat the kids' menu unless the conversation says otherwise.
    'one of "kids", "adults", "bar": "kids" for every dish the party eats, "adults" for each dish the adults eat when the conversation says their food differs from the kids\', "bar" for a drink',
  ),
  quantity: optInt(1),
  notInMenu: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()).describe(
    "true or false: true when no food code fits",
  ),
  chatPrice,
  ...ref,
});
const EntertainmentAnswer = z.object({
  templateId: catalogueId("an entertainment id from the park's catalogue"),
  said,
  quantity: optInt(1),
  chatPrice,
  // SCRUM-1099 (D28): a show an outside company runs is never the park's own line, whatever its name.
  outsideCompany: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()).describe(
    "true or false: true when an outside company runs the show or the family books it themselves",
  ),
  ...ref,
});
const SourcedText = z.object({ value: optStr(200), ...ref });
const SourcedCount = z.object({ value: optInt(0), ...ref });
const SourcedTime = z.object({ value: optTime, ...ref });
const CakeAnswer = z.object({
  // SCRUM-787: NOT_SAID (who brings the cake is not said) is read as no type at all.
  mode: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toUpperCase().replace(/[\s-]+/g, "_") : undefined),
    z.enum(["INTERNAL", "EXTERNAL", "NONE", "NOT_SAID"] as const satisfies readonly [...typeof BEO_AI_CAKE_MODES, "NOT_SAID"]).optional(),
  ),
  notes: optStr(1000).describe("the conversation's own words for the cake"),
  time: optTime,
  ...ref,
});
const DepositAnswer = z.object({
  amount: optBaht.describe("an amount in baht, as a number"),
  paid: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()).describe(
    "true or false: true only when the conversation says it was received",
  ),
  date: optDay,
  ...ref,
});
// SCRUM-827: the chat's requests and timed steps, each with its line.
const RequestAnswer = z.object({
  kind: z
    .preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : undefined), z.enum(BEO_AI_REQUEST_KINDS).optional())
    .describe('one of "special_request", "decoration", "activity"'),
  text: optStr(1000).describe("the conversation's own words for the wish or instruction"),
  ...ref,
});
const TimelineAnswer = z.object({
  time: optTime,
  label: optStr(300).describe("the conversation's own words for what happens at that time"),
  ...ref,
});

// --- SCRUM-904: the rest of the form, read from the conversation into the same section ----------

/** A value with the conversation's own words for it, and its line. */
const saidWords = optStr(500).describe("the conversation's own words for it, exactly as written");
const SaidText = (max: number, what: string) => z.object({ value: optStr(max).describe(what), said: saidWords, ...ref });
const SaidTime = z.object({ value: optTime, said: saidWords, ...ref });
const SaidDay = z.object({ value: optDay, said: saidWords, ...ref });
const SaidCount = z.object({ value: optInt(0).describe("a whole number"), said: saidWords, ...ref });
const SetupTaskAnswer = z.object({
  label: optStr(300).describe("the conversation's own words for the setup task"),
  notes: optStr(1000).describe("the conversation's own words"),
  ...ref,
});
const PosItemAnswer = z.object({
  description: optStr(500).describe("the conversation's own words for the item"),
  type: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : undefined), z.enum(["included", "extra"]).optional()).describe('one of "included", "extra"'),
  price: optBaht.describe("a number in baht: only a price the conversation itself names for it"),
  ...ref,
});
const dishNotes = optStr(1000).describe("the conversation's own note on that dish, exactly as written");
// SCRUM-904: the entries the rest of the form adds keys to, read whole: a plain entry schema would
// strip the dish's note and the show's time before the resolver sees them.
const ChoiceWithNotes = ChoiceAnswer.extend({ notes: dishNotes });
// SCRUM-926: the option of a dish whose code several options share, as the catalogue's "food" names it.
const quotedTotal = z.object({ amount: z.number().nonnegative(), quantity: z.number().int().positive() }).optional();
const MenuLineWithNotes = MenuLineAnswer.extend({
  notes: dishNotes,
  quotedTotal,
  billing: z.enum(BEO_AI_MENU_BILLING).optional(),
  audience: z.enum(["kids", "adults", "everyone"]).optional(),
  option: optStr(300).describe('one of that food code\'s "names", exactly as listed, when it carries several; left out when the conversation does not say which'),
});
const EntertainmentWithTime = EntertainmentAnswer.extend({
  quotedTotal,
  // SCRUM-1127: what a host would call it; `said` stays the chat's own words (its quote).
  name: optStr(200).describe("the show's short name, what a host would call it (\"magician\", \"face painting\"), at most four words, in the conversation's own language"),
  time: optTime,
  // SCRUM-1099 (D28): the show's own words ride with it, as its activity's note.
  note: optStr(500).describe("the conversation's other words about the show, exactly as written"),
});
/** SCRUM-1099 (D6): the adults' food as the conversation says it; nothing said is not chosen. */
const SaidAdultsMode = z.object({
  value: z
    .preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : undefined), z.enum(BEO_AI_ADULTS_MODES).optional())
    .describe('one of "own", "same", "none"'),
  said: saidWords,
  ...ref,
});
/**
 * SCRUM-1031: the socks arrangement as the editor's Socks field stores it — one of its three
 * options, case and spaces aside (anything else is no arrangement); "note" the conversation's own
 * words, only with "other", at most what the field holds.
 */
const SocksAnswer = z.object({
  value: z
    .preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : undefined), z.enum(SOCKS_ARRANGEMENTS).optional())
    .describe('one of "birthday_parent", "guests", "other"'),
  note: optStr(SOCKS_NOTE_MAX).describe("the conversation's own words for another arrangement, only with \"other\""),
  said: saidWords,
  ...ref,
});

/** One entry read leniently: an entry off its shape is left out, never fatal to the fill. */
function readOne<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, raw: unknown): T | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
/**
 * SCRUM-1099 (D29; AI_FILL_AND_PRINT.md 1.3, cause 7): a time the read gives bare ("barServiceTime":
 * "15:30") rather than as `{ value, said, line }` is read as its value, with no line of its own.
 */
function readTimeOne<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, raw: unknown): T | null {
  return readOne(schema, typeof raw === "string" ? { value: raw } : raw);
}
function readMany<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, raw: unknown, max = 60): T[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, max).map((r) => readOne(schema, r)).filter((r): r is T => r !== null);
}

const fold = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
/**
 * SCRUM-1131: whether a read's name only repeats the chat's words for it: the same letters and
 * digits in the same case, spacing and punctuation aside ("a magic show" beside "a magic show?").
 */
const onlyRepeats = (name: string, said: string | null | undefined): boolean => {
  const bare = (s: string) => s.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  return !!said && bare(name) !== "" && bare(name) === bare(said);
};

/**
 * The model's `catalogue` section, checked against the catalogue it was
 * handed: ids it does not hold, options a group does not list and codes the
 * food list lacks become free lines in the conversation's own words. Every
 * value's source is the author of the line it names, never the model's own
 * `source`: the ruling message's when it was read alone (`fallback`); in a
 * conversation, a line we do not hold (or none) is the family's — a default
 * for staff to check — unless every line read is the team's. The same item
 * named twice (an add-on, a set-menu choice, a dish, an entertainment) is one
 * entry: the later line's, whoever wrote it (`laterLineWins`, SCRUM-826 —
 * the rule the prompt states). The event's counts and times, the cake and
 * the deposit are one entry each: the model gives the line that rules them
 * under the same rule, and its author is the source.
 *
 * SCRUM-903: every value whose line is known carries the chat's words for it
 * (`from.quote`, `quoteOf`): the model's own words for the value — the
 * `said`, the dish's or the wish's words, the step's label, the cake's notes
 * — when that line holds them, else the line itself; the counts, the times,
 * the child and the deposit, which have no words of their own, the line.
 * The catalogue may be empty: every item is then a line the catalogue lacks,
 * for staff to keep or leave out.
 */
export function resolveCatalogueAnswer(
  raw: unknown,
  catalogue: BeoAiCatalogueView,
  refs: TranscriptRef[],
  /** The ruling message read alone (no conversation): every value is the team's. */
  fallback?: BeoAiFrom,
  /** SCRUM-903: that ruling message's text, for the chat's words a value carries. */
  fallbackText?: string,
): BeoAiProposal {
  const answer = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const allTeam = refs.length > 0 && refs.every((r) => r.source === "team");
  /** SCRUM-904: the text of the line a value names (the ruling message read alone: its text). */
  const lineTextOf = (entry: { line?: number }): string | null =>
    (entry.line ? refs.find((r) => r.line === entry.line)?.text : undefined) ?? (refs.length === 0 ? fallbackText ?? null : null);
  // SCRUM-904: `hints`, the value itself, for a line too long to quote whole (`quoteOf`).
  const fromOf = (entry: { line?: number; source?: BeoAiSource }, words?: string | null, ...hints: Array<string | number | null | undefined>): BeoAiFrom => {
    const known = entry.line ? refs.find((r) => r.line === entry.line) : undefined;
    if (known) return withQuote({ source: known.source, at: known.at, line: known.line }, words, known.text, hints);
    // The ruling message read alone: its words for the value when it holds them, else the message.
    if (fallback) return fallbackText ? withQuote({ source: fallback.source, at: fallback.at, line: fallback.line }, words, fallbackText, hints) : fallback;
    // A conversation holding only the team's lines (the ruling alone): the team's.
    if (allTeam) {
      return refs.length === 1
        ? withQuote({ source: "team", at: refs[0]!.at, line: refs[0]!.line }, words, refs[0]!.text, hints)
        : { source: "team", at: null, line: null };
    }
    return { source: "family", at: null, line: null };
  };
  /** Puts `entry` in `list`, or in place of the same item there when its line is the later. */
  const merge = <T extends { from: BeoAiFrom }>(list: T[], entry: T, same: (x: T) => boolean) => {
    const at = list.findIndex(same);
    if (at < 0) list.push(entry);
    else if (laterLineWins(entry.from, list[at]!.from)) list[at] = entry;
  };
  const proposal: BeoAiProposal = {
    package: null,
    addOns: [],
    setMenu: null,
    menuLines: [],
    entertainment: [],
    otherLines: [],
    event: {},
    cake: null,
    deposit: null,
    details: emptyBeoAiDetails(),
  };
  const other = (text: string | undefined, chatPrice: number | undefined, from: BeoAiFrom) => {
    if (text) proposal.otherLines.push({ text, chatPrice: chatPrice ?? null, from });
  };

  // The package.
  const pkgAnswer = readOne(PackageAnswer, answer.package);
  const pkg = pkgAnswer?.templateId ? catalogue.packages.find((p) => p.id === pkgAnswer.templateId) : undefined;
  if (pkgAnswer && pkg) {
    proposal.package = { templateId: pkg.id, said: pkgAnswer.said ?? null, chatPrice: pkgAnswer.chatPrice ?? null, from: fromOf(pkgAnswer, pkgAnswer.said) };
  } else if (pkgAnswer) {
    other(pkgAnswer.said, pkgAnswer.chatPrice, fromOf(pkgAnswer, pkgAnswer.said));
  }

  // Add-ons: the chosen package's lines it does not include.
  for (const a of readMany(AddOnAnswer, answer.addOns)) {
    const line = pkg?.lines.find((l) => l.id === a.lineId && !l.included);
    if (line) {
      const quantity = a.quantity && a.quantity > 0 ? a.quantity : 1;
      const entry = { lineId: line.id, quantity, said: a.said ?? null, chatPrice: a.chatPrice ?? null, from: fromOf(a, a.said) };
      merge(proposal.addOns, entry, (x) => x.lineId === line.id);
    } else {
      other(a.said, a.chatPrice, fromOf(a, a.said));
    }
  }

  // The set menu: the one named, else the chosen package's own.
  const setAnswer = readOne(SetMenuAnswer.extend({ choices: z.unknown() }), answer.setMenu);
  const named = setAnswer?.templateId ? catalogue.setMenus.find((m) => m.id === setAnswer.templateId) : undefined;
  const fromPackage = !named && pkg?.setMenuTemplateId ? catalogue.setMenus.find((m) => m.id === pkg.setMenuTemplateId) : undefined;
  const menu = named ?? fromPackage;
  if (setAnswer && !menu) {
    other(setAnswer.said, undefined, fromOf(setAnswer, setAnswer.said));
    // SCRUM-903: the choices of a set menu the catalogue lacks (with an empty catalogue, every
    // one) are dishes of their own for staff to keep or leave out, as an unlisted option is:
    // never dropped unseen.
    for (const c of readMany(ChoiceWithNotes, setAnswer.choices)) {
      const itemName = c.said ?? c.option;
      if (!itemName) continue;
      proposal.menuLines.push({
        menu: "kids", itemName, quantity: 1, productCode: null, matchedName: null, notInMenu: true, chatPrice: null,
        ...(c.notes ? { notes: c.notes } : {}), from: fromOf(c, itemName),
      });
    }
  }
  // SCRUM-958: set-menu choices whose only words in the chat are said for the adults.
  const adultsChoices: Array<{ group: Extract<BeoAiSetMenuItem, { type: "choice_group" }>; option: string; said: string | null; notes?: string; from: BeoAiFrom }> = [];
  if (menu) {
    const from = named && setAnswer ? fromOf(setAnswer, setAnswer.said) : proposal.package!.from;
    const chosen: Array<{ itemId: string; option: string; said: string | null; notes?: string; from: BeoAiFrom }> = [];
    for (const c of readMany(ChoiceWithNotes, setAnswer?.choices)) {
      const group = menu.items.find((i) => i.id === c.itemId && i.type === "choice_group") as
        | Extract<BeoAiSetMenuItem, { type: "choice_group" }>
        | undefined;
      const option = group && c.option ? group.options.find((o) => fold(o) === fold(c.option!)) : undefined;
      const cFrom = fromOf(c, c.said ?? c.option);
      // SCRUM-958 (the 12 November proof, thread A: "And chicken fried rice for the adults."):
      // a choice the chat says only for the adults never chooses for the kids. It is the adults'
      // own dish of the set menu (an adults' SET line, below); the kids' group stays unchosen.
      if (group && option && saidForTheAdults(c.said, lineTextOf(c))) {
        adultsChoices.push({ group, option, said: c.said ?? null, ...(c.notes ? { notes: c.notes } : {}), from: cFrom });
        continue;
      }
      if (!group || !option) {
        // A choice the set menu does not list: a dish of its own, for staff to decide.
        const itemName = c.said ?? c.option;
        if (itemName) {
          proposal.menuLines.push({
            menu: "kids", itemName, quantity: 1, productCode: null, matchedName: null, notInMenu: true, chatPrice: null,
            ...(c.notes ? { notes: c.notes } : {}), from: cFrom,
          });
        }
        continue;
      }
      // A group of one choice holds one option (the later line's, whoever wrote it);
      // a group of several holds each option once, its source the same way.
      // SCRUM-904: the chat's note on the dish rides with it.
      const entry = { itemId: group.id, option, said: c.said ?? null, ...(c.notes ? { notes: c.notes } : {}), from: cFrom };
      merge(chosen, entry, (x) => x.itemId === group.id && (!group.allowMultiple || x.option === option));
    }
    proposal.setMenu = { templateId: menu.id, from, choices: chosen };
  }

  // Dishes and drinks beyond the set menu.
  const codes = new Map(catalogue.food.map((f) => [f.code.toUpperCase(), f]));
  // SCRUM-946: a code's names are the party's own set menu's (the one proposed), never another's.
  const partyMenuId = proposal.setMenu?.templateId ?? null;
  for (const m of readMany(MenuLineWithNotes, answer.menuLines, 100)) {
    const food = m.productCode ? codes.get(m.productCode.trim().toUpperCase()) : undefined;
    // SCRUM-944: a code the till's menu holds is accepted as well, never one it lacks (a code the
    // model made up is a line the menu lacks, as before).
    const till = tillItemOf(catalogue, m.productCode);
    const names = food ? foodNamesFor(catalogue, food.code, partyMenuId) : [];
    const itemName = m.itemName ?? names[0] ?? till?.name;
    if (!itemName) continue;
    // SCRUM-944: a drink made at the bar goes to the bar plan, a dish to the kids' or the adults' list.
    // SCRUM-958: a dish whose words in the chat are said only for the adults is never the kids'.
    const asked = (m.menu ?? "kids") as BeoAiMenu;
    const said: BeoAiMenu = asked === "kids" && saidForTheAdults(m.itemName, lineTextOf(m)) ? "adults" : asked;
    const menu: BeoAiMenu = till ? (till.station === "bar" ? "bar" : said === "bar" ? "kids" : said) : said;
    // SCRUM-926: of the names one code carries (a set menu's options sharing it), the option the
    // read names when it is one of them, else the one the chat's words name; none (null) when
    // neither says which: staff choose it in the review, never the first option. SCRUM-944: any
    // other code the till sells is named by the till's own name.
    const shared = food ? foodOptionNamed(names, m.option) ?? foodNameFor(names, m.itemName) : null;
    const matchedName = food || till ? codedLineNameOf(names, till, shared) : null;
    const code = food?.code ?? till?.code ?? null;
    const fixed = m.billing === "included" && menu === "kids"
      ? catalogue.setMenus.find((s) => s.id === partyMenuId)?.items.find((item) =>
          item.type === "always_included" && (
            (!!code && !!item.productCode && code.toUpperCase() === item.productCode.toUpperCase())
            || [itemName, matchedName].some((name) => !!name && fold(name) === fold(item.label))
          ))
      : undefined;
    // SCRUM-946 (the lane's reviews): the chat's price is written as the price for each item, so a
    // total the chat gives for several ("2 pizzas for 900") is not one. SCRUM-958: the total is
    // kept beside the line, for its reason in the review; never a price each.
    // SCRUM-970 (the staging proof, thread I: the read gave "2 Margherita pizzas for 900" no price
    // at all, and the 900 was never said): the total is read from the chat's own words for the
    // dish, whatever the read returned (`chatTotalOf`). A price the read gives that the words show
    // to be that total, or one the chat never writes beside a total it does give (a figure the
    // read worked out), is the total; nothing is computed from it.
    const text = lineTextOf(m);
    const saidTotal = chatTotalOf(text, [m.itemName, matchedName, ...names, till?.name], m.quantity ?? 1);
    const total: { amount: number; quantity: number } | null =
      m.chatPrice === undefined
        ? saidTotal
        : chatPriceIsTotal(text, m.chatPrice, m.quantity ?? 1)
          ? { amount: m.chatPrice, quantity: m.quantity ?? 1 }
          : // The lane's reviews: never over a price the chat says is for each ("450/each",
            // "450 for each one"): that figure is the price, as before.
            saidTotal && !figureSaidEach(text, m.chatPrice) && (saidTotal.amount === m.chatPrice || !figureInLine(text, m.chatPrice))
            ? saidTotal
            : null;
    const line: BeoAiProposal["menuLines"][number] = {
      menu,
      itemName,
      quantity: m.quantity ?? 1,
      productCode: code,
      matchedName,
      notInMenu: !code,
      chatPrice: m.chatPrice !== undefined && !total ? m.chatPrice : null,
      ...(m.billing ? { billing: m.billing } : {}),
      ...(fixed ? { fixedSetItem: { itemId: fixed.id, defaultQuantity: fixed.qty ?? 1 } } : {}),
      ...(total ? { chatTotal: total } : m.chatPrice === undefined && m.quotedTotal && m.quotedTotal.quantity > 1 ? { chatTotal: m.quotedTotal } : {}),
      ...(menu === "bar" && m.audience ? { audience: m.audience } : {}),
      // SCRUM-904: the chat's note on the dish ("no cheese") rides on its line.
      ...(m.notes ? { notes: m.notes } : {}),
      from: fromOf(m, m.itemName),
    };
    // A dish the menu codes is one line per list (per option, when options share the code; a
    // line whose option is not said, by its words); one it lacks stays as the conversation said it.
    if (fixed) {
      merge(proposal.menuLines, line, (x) => x.fixedSetItem?.itemId === fixed.id);
    } else if (code) {
      merge(proposal.menuLines, line, (x) =>
        x.productCode === code && x.menu === menu && x.billing === line.billing && (x.audience ?? "everyone") === (line.audience ?? "everyone") && (matchedName ? x.matchedName === matchedName : x.matchedName === null && fold(x.itemName) === fold(itemName)),
      );
    }
    // SCRUM-904: the same dish the menu lacks named twice is one line too, the later line's.
    else merge(proposal.menuLines, line, (x) => x.productCode === null && x.menu === menu && x.billing === line.billing && (x.audience ?? "everyone") === (line.audience ?? "everyone") && fold(x.itemName) === fold(itemName));
  }
  // SCRUM-958: each choice said only for the adults, as the adults' line of that set-menu dish
  // with its option, written as a SET line on their own menu (one line per group and option; an
  // adults' line the read gave for the same dish is the same line, the later line's).
  for (const a of adultsChoices) {
    const code = a.group.optionProductCodes[a.option] ?? a.group.productCode ?? null;
    const names = code ? foodNamesFor(catalogue, code, partyMenuId) : [];
    const matchedName = names.find((n) => setMenuOptionOf(a.group, n) === a.option) ?? a.option;
    const line: BeoAiProposal["menuLines"][number] = {
      menu: "adults",
      itemName: a.said ?? a.option,
      quantity: 1,
      productCode: code,
      matchedName,
      notInMenu: false,
      chatPrice: null,
      setMenuItemId: a.group.id,
      ...(a.notes ? { notes: a.notes } : {}),
      from: a.from,
    };
    merge(proposal.menuLines, line, (x) =>
      x.menu === "adults" &&
      (x.setMenuItemId === a.group.id
        ? x.matchedName === matchedName
        : !!code && !!x.productCode && x.productCode.toUpperCase() === code.toUpperCase() && (x.matchedName === null || x.matchedName === matchedName)),
    );
  }
  // Entertainment: one line per entertainment the menu has; a free line as said.
  for (const raw of (Array.isArray(answer.entertainment) ? answer.entertainment : []).slice(0, 30)) {
    const e = readOne(EntertainmentWithTime, raw);
    if (!e) continue;
    // SCRUM-1099 (D28): a show an outside company runs is never the park's own line (nor its charge on
    // the POS bill), whatever id the read gave it: it is a free line, an activity marked "Outside company".
    const outside = e.outsideCompany === true;
    const t = e.templateId && !outside ? catalogue.entertainment.find((x) => x.id === e.templateId) : undefined;
    // SCRUM-1127: a show the list lacks is named as the read names it in short, else in the chat's words.
    // SCRUM-1131: the read's short name starts with a capital; the chat's own words (a name that only
    // repeats them, spacing and punctuation aside, or none) stay as the family typed them.
    const made = e.name && !onlyRepeats(e.name, e.said) ? capitalisedName(e.name) : e.name;
    const name = t?.name ?? made ?? e.said;
    if (!name) continue;
    // SCRUM-904: the show's time, when the chat gives one: the Entertainment Act's time.
    const time = e.time;
    // SCRUM-1099: a show given as a range ("15:00-16:00") keeps its end in its words ("until 16:00").
    const until = chatClockOf((raw as Record<string, unknown>).time, { twelveHour: true })?.until ?? null;
    const note = joinWords([e.note, until && time && until !== time ? `until ${until}` : null]);
    const entry = {
      templateId: t?.id ?? null,
      name,
      said: e.said ?? null,
      quantity: e.quantity ?? 1,
      chatPrice: e.chatPrice ?? null,
      ...(e.quotedTotal ? { chatTotal: e.quotedTotal } : {}),
      notInCatalogue: !t,
      ...(time ? { time } : {}),
      ...(outside ? { outsideCompany: true as const } : {}),
      ...(note ? { note } : {}),
      from: fromOf(e, e.said),
    };
    if (t) merge(proposal.entertainment, entry, (x) => x.templateId === t.id);
    else proposal.entertainment.push(entry);
  }

  // The event's own fields.
  const ev = answer.event && typeof answer.event === "object" ? (answer.event as Record<string, unknown>) : {};
  const childName = readOne(SourcedText, ev.childName);
  if (childName?.value) proposal.event.childName = { value: childName.value, from: fromOf(childName, null, childName.value) };
  for (const key of ["numChildren", "numAdults"] as const) {
    const v = readOne(SourcedCount, ev[key]);
    // SCRUM-904: the count's own words in a long line ("15 kids"), else the number.
    const words = key === "numChildren" ? ["kid", "child"] : ["adult"];
    if (v && v.value !== undefined) proposal.event[key] = { value: v.value, from: fromOf(v, null, ...words.map((w) => `${v.value} ${w}`), v.value) };
  }
  for (const key of ["startTime", "endTime"] as const) {
    const v = readTimeOne(SourcedTime, ev[key]);
    if (v?.value) proposal.event[key] = { value: v.value, from: fromOf(v, null, v.value) };
  }
  // SCRUM-904: the rest of the event the conversation gives, each with the chat's words for it.
  const date = readOne(SaidDay, ev.eventDate);
  if (date?.value && isCalendarDay(date.value)) {
    proposal.event.eventDate = { value: date.value, said: date.said ?? null, from: fromOf(date, date.said) };
  }
  const age = readOne(SaidCount, ev.childAge);
  if (age && age.value !== undefined && age.value <= 120) proposal.event.childAge = { value: age.value, from: fromOf(age, age.said, age.value) };
  // A number the chat writes out: its digits are in the line it names, never one the model made up.
  const phone = readOne(SaidText(60, ""), ev.whatsapp);
  if (phone?.value && phoneInLine(phone.value, lineTextOf(phone))) proposal.event.whatsapp = { value: phone.value, from: fromOf(phone, phone.said ?? phone.value) };
  for (const key of ["kidsFoodTime", "adultsFoodTime", "barServiceTime"] as const) {
    const v = readTimeOne(SaidTime, ev[key]);
    if (v?.value) proposal.event[key] = { value: v.value, from: fromOf(v, v.said, v.value) };
  }
  // SCRUM-1099 (D6): the adults' food as the chat says it ("same" only when it says so).
  const adultsMode = readOne(SaidAdultsMode, ev.adultsMode);
  if (adultsMode?.value) proposal.adultsMode = { value: adultsMode.value, said: adultsMode.said ?? null, from: fromOf(adultsMode, adultsMode.said) };
  // SCRUM-1031: the expected extra children and adults, only a count the family itself writes
  // (`guestCountStated`: never the team's offer or question, never a number the model worked out),
  // and the socks arrangement, one of the editor's options, its note only with "other".
  for (const key of ["expectedExtraKids", "expectedExtraAdults"] as const) {
    const v = readOne(SaidCount, ev[key]);
    if (!v || v.value === undefined || v.value < 1 || v.value > EXPECTED_EXTRA_MAX) continue;
    const from = fromOf(v, v.said, v.value);
    if (guestCountStated(v.value, from, refs, refs.length === 0 ? fallbackText : null)) proposal.event[key] = { value: v.value, from };
  }
  const socks = readOne(SocksAnswer, ev.socks);
  if (socks?.value) {
    const note = socks.value === "other" ? socks.note : undefined;
    proposal.event.socks = { value: socks.value, ...(note ? { note } : {}), from: fromOf(socks, socks.said ?? note, note) };
  }

  // SCRUM-904: a kids' dish that is a set-menu choice already is that choice, not a second line
  // (its note joins the choice) — only when it is the same order: no price of its own, and one of
  // it or one for each child. More of the dish, or a priced one, is an extra dish line of its own,
  // kept with its quantity and price.
  // SCRUM-946 (the lane's reviews): and a dish the set menu always includes is that dish, for the
  // kids and for the adults (whose own list copies the set menu's lines), as is an adults' line of
  // a choice made: with the till's codes (SCRUM-944) such a line would be an EXTRA at the till's
  // price, charging the family for what the set menu gives. Only the same order again: no price of
  // its own, at 1, the list's headcount or the set menu's own portions, and no word asking for
  // more ("extra fries", "дополнительно картошка фри" stay lines of their own), read in the chat's
  // own words (a line whose words are not held stays a line, as before). Its note, which no
  // set-menu line of these keeps, goes to Special requests with the dish's name, never dropped.
  if (proposal.setMenu && menu) {
    const choices = proposal.setMenu.choices;
    const kids = proposal.event.numChildren?.value ?? null;
    const adultsN = proposal.event.numAdults?.value ?? null;
    const group = (c: (typeof choices)[number]) =>
      menu.items.find((i) => i.id === c.itemId && i.type === "choice_group") as Extract<BeoAiSetMenuItem, { type: "choice_group" }> | undefined;
    const included = menu.items.filter((i): i is Extract<BeoAiSetMenuItem, { type: "always_included" }> => i.type === "always_included");
    const lineText = (from: BeoAiFrom): string | null =>
      (from.line ? refs.find((r) => r.line === from.line)?.text : undefined) ?? (refs.length === 0 ? fallbackText ?? null : null);
    const named = (l: (typeof proposal.menuLines)[number], name: string | null | undefined) =>
      !!name && (fold(name) === fold(l.itemName) || (!!l.matchedName && fold(name) === fold(l.matchedName)));
    const choiceOf = (l: (typeof proposal.menuLines)[number]) =>
      choices.find((c) => {
        const g = group(c);
        const code = g?.optionProductCodes[c.option] ?? null;
        if (code && l.productCode && code.toUpperCase() === l.productCode.toUpperCase()) return true;
        // SCRUM-926: options sharing the group's code are told apart by name ("Fried rice (Chicken)").
        return [c.option, c.said, g ? `${g.label} (${c.option})` : null].some((n) => named(l, n));
      });
    const noteToRequests = (l: (typeof proposal.menuLines)[number], dish: string) => {
      if (!l.notes) return;
      const text = `${dish}${l.menu === "adults" ? " (adults)" : ""}: ${l.notes}`;
      if (!proposal.details.requests.some((r) => fold(r.text) === fold(text))) proposal.details.requests.push({ kind: "special_request", text, from: l.from });
    };
    /**
     * SCRUM-958: the set menu's choice group a line is a dish of — by its till code (an option's
     * own, or the group's that its options share) or by the name of an option — with the option
     * the line names (null while it names none).
     */
    const setMenuDishOf = (l: (typeof proposal.menuLines)[number]) => {
      const code = l.productCode?.trim().toUpperCase() ?? "";
      for (const g of menu.items) {
        if (g.type !== "choice_group") continue;
        const ownCode = !!code && g.options.some((o) => g.optionProductCodes[o]?.trim().toUpperCase() === code);
        if (ownCode || (!!code && g.productCode?.trim().toUpperCase() === code)) {
          return { group: g, option: setMenuOptionOf(g, l.matchedName, l.productCode) };
        }
        const byName = g.options.find((o) => [o, `${g.label} (${o})`, `${o} ${g.label}`].some((n) => named(l, n)));
        if (byName) return { group: g, option: byName };
      }
      return undefined;
    };
    // SCRUM-958 (SCRUM-946's open point): an adults' line folded into the kids' set menu is kept
    // (the dish and the line that said it), so the review and the toast say so.
    const folded: NonNullable<BeoAiProposal["adultsFolded"]> = [];
    /**
     * SCRUM-958 (the lane's reviews): a line kept as an order of the family's own, when it is a
     * dish of the set menu's choice groups, says so (`ownOrder`), so Fetch from chat never takes it
     * for the set menu's line the BEO holds.
     */
    const kept = (l: (typeof proposal.menuLines)[number], own: boolean) => {
      if (own && !l.setMenuItemId && setMenuDishOf(l)) l.ownOrder = true;
      return true;
    };
    proposal.menuLines = proposal.menuLines.filter((l) => {
      if (l.menu === "bar" || l.billing) return true;
      // SCRUM-958: a line the chat gives a total for names a price too: its own order.
      if (l.chatPrice !== null || l.chatTotal) return kept(l, true);
      const count = l.menu === "kids" ? kids : adultsN;
      const sameOrder = l.quantity === 1 || (count !== null && l.quantity === count);
      if (l.menu === "kids" && sameOrder) {
        const same = choiceOf(l);
        if (same) {
          if (l.notes && !same.notes) same.notes = l.notes;
          return false;
        }
      }
      // Only on the chat's own words: a line whose words cannot be read stays a line, as before.
      const text = lineText(l.from);
      if (text === null) return kept(l, !sameOrder || asksForMore(l.itemName));
      if (moreAsked(l.itemName, text)) return kept(l, true);
      const item = included.find((i) => (!!i.productCode && !!l.productCode && i.productCode.toUpperCase() === l.productCode.toUpperCase()) || named(l, i.label));
      if (item && (sameOrder || l.quantity === (item.qty ?? 1))) {
        noteToRequests(l, item.label);
        if (l.menu === "adults") folded.push({ dish: item.label, from: l.from });
        return false;
      }
      const chosen = l.menu === "adults" && sameOrder ? choiceOf(l) : undefined;
      if (chosen) {
        noteToRequests(l, chosen.option);
        // The kids' choice it repeats, so the review takes the fold back when staff change that choice.
        folded.push({ dish: chosen.option, from: l.from, itemId: chosen.itemId, option: chosen.option });
        return false;
      }
      // SCRUM-958 (thread B: "fried rice for the adults please"): an adults' line of a dish the
      // set menu's choice groups give, in the table's own order, with no price and no word asking
      // for more, is the adults' SET line of that dish, never a charged EXTRA: the same reading as
      // a choice said for the adults. Its option, when the chat names none, waits for staff.
      if (l.menu === "adults" && sameOrder && !l.setMenuItemId) {
        const dish = setMenuDishOf(l);
        if (dish) {
          l.setMenuItemId = dish.group.id;
          if (l.notInMenu) {
            l.notInMenu = false;
            l.matchedName = dish.option;
          }
        }
      }
      return kept(l, !sameOrder);
    });
    // SCRUM-970 (the staging proof, thread G: the read gave "The adults will eat the same as the
    // kids, the Margherita pizza for them too." as the kids' set-menu choice, or dropped it, so no
    // fold was said): the chat's OWN words decide, whatever shape the read returned. Each sentence
    // of the conversation saying the adults eat the same as the kids is a fold of the dish it
    // names (the kids' choice, or a dish the set menu always gives), said once; one naming no dish
    // is said once, when nothing else is.
    const sentences = refs.length > 0
      ? refs.flatMap((r) => (r.text ? [{ text: r.text, from: { source: r.source, at: r.at, line: r.line } satisfies BeoAiFrom }] : []))
      : fallback && fallbackText ? [{ text: fallbackText, from: { source: fallback.source, at: fallback.at, line: fallback.line } satisfies BeoAiFrom }] : [];
    folded.push(...adultsSameAsKidsFolds(sentences, menu, choices, proposal.menuLines, folded));
    if (folded.length > 0) proposal.adultsFolded = folded;
    // SCRUM-958 (the lane's reviews: "For the adults chicken fried rice and shrimp fried rice"
    // wrote both uncharged): the set menu gives the adults one dish of a group of one choice, as
    // it gives the kids. One SET line per such group, the later line's (as the kids' choice is);
    // another option the chat names for them is an order of its own: an EXTRA, at its till or
    // chat price.
    for (const g of menu.items) {
      if (g.type !== "choice_group" || g.allowMultiple) continue;
      const set = proposal.menuLines.filter((l) => l.menu === "adults" && l.setMenuItemId === g.id);
      if (set.length < 2) continue;
      const stays = set.reduce((was, l) => (laterLineWins(l.from, was.from) ? l : was));
      for (const l of set) {
        if (l === stays) continue;
        delete l.setMenuItemId;
        l.ownOrder = true;
        // An extra line of the dish carries its till code (the option's own, else the group's).
        if (!l.productCode) {
          const option = setMenuOptionOf(g, l.matchedName);
          l.productCode = (option ? g.optionProductCodes[option] : undefined) ?? g.productCode ?? null;
          if (!l.productCode) l.notInMenu = true;
        }
      }
    }
  }

  // SCRUM-787: a cake the conversation times or describes without saying who brings it
  // is proposed with no type ("not said"): the BEO's cake type is left as it is.
  const cake = readOne(CakeAnswer, answer.cake);
  const cakeMode = cake?.mode && cake.mode !== "NOT_SAID" ? cake.mode : null;
  // SCRUM-904: how many cakes, whether it comes with the package and its price — only as the chat says them.
  const cakeMore = readOne(z.object({ quantity: optInt(1), included: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()), price: optBaht }), answer.cake);
  const cakeQuantity = cakeMore?.quantity !== undefined && cakeMore.quantity <= 20 ? cakeMore.quantity : undefined;
  const cakePrice = cakeMore?.price !== undefined ? Math.round(cakeMore.price) : undefined;
  // SCRUM-946: "In the package" is ticked only when the chat or the package says so, never by
  // default (the proof's confirmed party: "the park's cake at 15:00" came back included). The
  // model's `true` stands when the cake's line speaks of the package or of the cake being
  // included or free; the park's cake is the package's when the chosen package includes a cake.
  const cakeLine = cake ? lineTextOf(cake) ?? "" : "";
  const packageHasCake = !!pkg?.lines.some((l) => l.included && CAKE_WORDS.test(l.label));
  const cakeIncluded =
    cakeMore?.included === true
      ? (cakeSaidIncluded(cakeLine) || packageHasCake ? true : undefined)
      : cakeMore?.included === false
        ? false
        : cakeMode === "INTERNAL" && packageHasCake
          ? true
          : undefined;
  if (cake && (cakeMode || cake.time || cake.notes || cakeQuantity !== undefined || cakeIncluded !== undefined || cakePrice !== undefined)) {
    proposal.cake = {
      mode: cakeMode,
      notes: cake.notes ?? null,
      time: cake.time ?? null,
      ...(cakeQuantity !== undefined ? { quantity: cakeQuantity } : {}),
      ...(cakeIncluded !== undefined ? { included: cakeIncluded } : {}),
      ...(cakePrice !== undefined ? { price: cakePrice } : {}),
      from: fromOf(cake, cake.notes, cake.time),
    };
  }

  const deposit = readOne(DepositAnswer, answer.deposit);
  if (deposit && deposit.amount !== undefined && deposit.amount > 0) {
    proposal.deposit = { amount: Math.round(deposit.amount), paid: deposit.paid === true, date: deposit.date ?? null, from: fromOf(deposit, null, Math.round(deposit.amount)) };
  }

  // SCRUM-827: the chat's requests, one entry each; the same words again are the later line's.
  // SCRUM-904: an allergy is its own kind (kept in Special Requests, shown first).
  for (const r of readMany(RequestAnswer, answer.requests, 60)) {
    if (!r.text) continue;
    // SCRUM-946: a show the entertainment carries (approved, an Entertainment Act) is not Activities' text too.
    if ((r.kind ?? "special_request") === "activity" && namesOnlyShows(r.text, proposal.entertainment)) continue;
    const entry = { kind: (r.kind ?? "special_request") as BeoAiRequestKind, text: r.text, from: fromOf(r, r.text) };
    merge(proposal.details.requests, entry, (x) => x.kind === entry.kind && fold(x.text) === fold(entry.text));
  }
  // SCRUM-904: the rest of the form the conversation gives — the booking name, the location,
  // the setup plan, the POS box and the hosts — each with the chat's words for it.
  const sourced = (v: { value?: string; said?: string; line?: number; source?: BeoAiSource } | null): BeoAiSourced<string> | null =>
    v?.value ? { value: v.value, from: fromOf(v, v.said ?? v.value, v.value) } : null;
  const bookingName = sourced(readOne(SaidText(200, ""), ev.bookingName));
  if (bookingName) proposal.details.bookingName = bookingName;
  const locationText = sourced(readOne(SaidText(300, ""), ev.locationText));
  if (locationText) proposal.details.locationText = locationText;
  const setup = answer.setup && typeof answer.setup === "object" ? (answer.setup as Record<string, unknown>) : {};
  const readyBy = readTimeOne(SaidTime, setup.readyBy);
  if (readyBy?.value) proposal.details.setup.readyBy = { value: readyBy.value, from: fromOf(readyBy, readyBy.said, readyBy.value) };
  const responsible = sourced(readOne(SaidText(200, ""), setup.responsible));
  if (responsible) proposal.details.setup.responsible = responsible;
  const setupNotes = sourced(readOne(SaidText(4000, ""), setup.notes));
  if (setupNotes) proposal.details.setup.notes = setupNotes;
  // SCRUM-1030: the Kitchen Notes the conversation gives (how the food is handled or served).
  const kitchenNotes = sourced(readOne(SaidText(4000, ""), answer.kitchenNotes));
  if (kitchenNotes) proposal.details.kitchenNotes = kitchenNotes;
  for (const t of readMany(SetupTaskAnswer, setup.tasks, 50)) {
    if (!t.label) continue;
    const entry = { itemLabel: t.label, notes: t.notes ?? null, from: fromOf(t, t.label) };
    merge(proposal.details.setup.tasks, entry, (x) => fold(x.itemLabel) === fold(entry.itemLabel));
  }
  const pos = answer.pos && typeof answer.pos === "object" ? (answer.pos as Record<string, unknown>) : {};
  const posName = sourced(readOne(SaidText(300, ""), pos.name));
  if (posName) proposal.details.pos.name = posName;
  const posNotes = sourced(readOne(SaidText(4000, ""), pos.notes));
  if (posNotes) proposal.details.pos.notes = posNotes;
  for (const i of readMany(PosItemAnswer, pos.items, 50)) {
    if (!i.description) continue;
    const entry = {
      description: i.description,
      type: i.type === "extra" ? ("extra" as const) : ("included" as const),
      ...(i.price !== undefined ? { price: Math.round(i.price) } : {}),
      from: fromOf(i, i.description),
    };
    merge(proposal.details.pos.items, entry, (x) => fold(x.description) === fold(entry.description));
  }
  const team = answer.team && typeof answer.team === "object" ? (answer.team as Record<string, unknown>) : {};
  const partyHost = sourced(readOne(SaidText(200, ""), team.partyHost));
  const entertainmentHost = sourced(readOne(SaidText(200, ""), team.entertainmentHost));
  if (partyHost || entertainmentHost) {
    proposal.details.hosts = { ...(partyHost ? { partyHost } : {}), ...(entertainmentHost ? { entertainmentHost } : {}) };
  }

  // SCRUM-1099 (D6): "no food for the adults" beside a dish of the adults' own is no choice the chat
  // made: staff choose in the review.
  if (proposal.adultsMode?.value === "none" && proposal.menuLines.some((l) => l.menu === "adults")) delete proposal.adultsMode;

  // The chat's timed steps. SCRUM-946: read after the setup plan, so a setup task (which the
  // Timeline places itself) is not a step again. SCRUM-1099 (D22, D29): no step is a typed timeline
  // row any more — it times its own field when that is empty (the drinks, a menu, the cake, a show),
  // puts its other words on the moment the BEO makes, or is an activity proposal (`placeStep`).
  for (const t of readMany(TimelineAnswer, answer.timeline, 60)) {
    if (!t.time || !t.label) continue;
    placeStep({ time: t.time, label: t.label }, fromOf(t, t.label, t.time), proposal);
  }
  sortPlacedSteps(proposal.details);
  withoutActivityRepeats(proposal);
  return proposal;
}

// --- SCRUM-1099: the chat's timed steps, put in their place (BUILD_PLAN 2.5; D22, D23, D29) -------

/** The longest words on a moment the BEO makes (the programme's `words`) and the longest activity's name. */
export const STEP_WORDS_MAX = 500;
export const STEP_ACTIVITY_NAME_MAX = 200;

/** What the BEO already holds, for a step of the form's own read (`detailsFromFill`): its fields' times. */
export interface StepHeld {
  startTime?: string | null;
  endTime?: string | null;
  readyBy?: string | null;
  kidsFoodTime?: string | null;
  adultsFoodTime?: string | null;
  barServiceTime?: string | null;
  cakeTime?: string | null;
  cakeMode?: string | null;
}

/** Where one timed step went. */
export type StepPlaced =
  | { to: "moment"; key: BeoAiStepKey; moved: boolean; words: string | null }
  | { to: "show"; index: number; moved: boolean }
  | { to: "setup" }
  | { to: "activity" };

/** The moments whose time comes from a field of Food & Drinks, which a step may put its time in. */
const MOVABLE_MOMENTS: ReadonlySet<BeoAiStepKey> = new Set(["setup_ready", "bar_service", "kids_food", "adults_food", "cake"]);

/** The time the proposal (else the BEO) holds for a moment the BEO makes; null when none. */
function momentTimeOf(p: BeoAiProposal, key: BeoAiStepKey, held: StepHeld): string | null {
  switch (key) {
    case "setup_ready":
      return p.details.setup.readyBy?.value ?? held.readyBy ?? null;
    case "guests_arrive":
      return p.event.startTime?.value ?? held.startTime ?? null;
    case "party_end":
      return p.event.endTime?.value ?? held.endTime ?? null;
    case "bar_service":
      return p.event.barServiceTime?.value ?? held.barServiceTime ?? null;
    case "kids_food":
      return p.event.kidsFoodTime?.value ?? held.kidsFoodTime ?? null;
    case "adults_food":
      return p.event.adultsFoodTime?.value ?? held.adultsFoodTime ?? null;
    case "cake":
      return p.cake?.time ?? held.cakeTime ?? null;
  }
}

/** A step's time put in the empty field of the moment it names, with the step's line as its source. */
function moveIntoMoment(p: BeoAiProposal, key: BeoAiStepKey, time: string, from: BeoAiFrom): void {
  switch (key) {
    case "setup_ready":
      p.details.setup.readyBy = { value: time, from };
      return;
    case "bar_service":
      p.event.barServiceTime = { value: time, from };
      return;
    case "kids_food":
      p.event.kidsFoodTime = { value: time, from };
      return;
    case "adults_food":
      p.event.adultsFoodTime = { value: time, from };
      return;
    case "cake":
      if (p.cake) {
        p.cake.time = time;
        p.cake.timeFrom = from;
      } else {
        // A cake the chat times and says nothing more of: who brings it is "not said" (SCRUM-787).
        p.cake = { mode: null, notes: null, time, from };
      }
      return;
    case "guests_arrive":
    case "party_end":
      // The party's start and end are the Event's: never moved by a step.
      return;
  }
}

/** Words that only join a moment's name to the rest of a step ("served", "at", "and"). */
const STEP_FILLER = new Set([
  "served", "serve", "serving", "service", "is", "are", "starts", "start", "begins", "begin", "opens", "open", "ready", "time", "at", "on",
  "the", "a", "an", "and", "with", "then", "for", "of", "our", "my", "kids", "kid", "children", "adults", "adult", "everyone", "all",
  "guests", "guest", "party", "birthday", "park", "venue", "h", "pm", "am",
  "เสิร์ฟ", "เวลา", "และ", "и", "в", "с", "подача", "для",
]);
/** Marks at the start (an opening bracket is kept, for a pair around what is left) and at the end (a closing one is kept). */
const STEP_EDGE = /^[\s,;:.!?\-–—/|·+&)\]]+|[\s,;:.!?\-–—/|·+&([]+$/gu;
/** A time at the start or the end of a step's words ("15:00 Lunch", "Lunch 15:00-16:00"); one inside ("until 16:30") stays. */
const STEP_TIME_AT_EDGE =
  /^\s*\d{1,2}[:.]\d{2}(?:\s*(?:-|–|—|to|до|ถึง)\s*\d{1,2}[:.]\d{2})?(?:\s*(?:น\.|นาฬิกา|ч\.?))?|\d{1,2}[:.]\d{2}(?:\s*(?:-|–|—|to|до|ถึง)\s*\d{1,2}[:.]\d{2})?(?:\s*(?:น\.|นาฬิกา|ч\.?))?\s*$/gu;

/**
 * The words of a step left once the moments it names are taken out (`named`: where each stands, as
 * `momentWordsIn` finds them): "guests arrive, photos at the photo zone" is "photos at the photo
 * zone"; "cake and candles (park cake)" is "candles (park cake)"; null when nothing of its own is
 * left ("drinks served", "Kids' lunch").
 */
export function stepWordsBeside(label: string, named: ReadonlyArray<{ start: number; end: number }>): string | null {
  const text = label.normalize("NFC");
  let rest = text;
  for (const m of [...named].sort((a, b) => b.start - a.start)) {
    if (m.end > m.start) rest = `${rest.slice(0, m.start)} ${rest.slice(m.end)}`;
  }
  rest = rest.trim().replace(STEP_TIME_AT_EDGE, " ").replace(/\s+/g, " ");
  // Joining words and marks at both ends, then a whole pair of brackets around what is left.
  for (let i = 0; i < 6; i += 1) {
    const before = rest;
    rest = rest.replace(STEP_EDGE, "").trim();
    const lead = /^([\p{L}\p{M}]+)(?![\p{L}\p{M}\p{N}])/u.exec(rest);
    if (lead && STEP_FILLER.has(lead[1]!.toLowerCase())) rest = rest.slice(lead[0].length);
    if (rest === before) break;
  }
  if (/^\(([^()]*)\)$/.test(rest)) rest = rest.slice(1, -1).trim();
  const words = foldStepWordsOf(rest);
  if (words.length === 0 || words.every((w) => /^\d+$/.test(w) || STEP_FILLER.has(w))) return null;
  return clipWords(rest, STEP_WORDS_MAX);
}

const foldStepWordsOf = (text: string): string[] => fold(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const clipWords = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** Distinct words joined ("Photo after the show; until 16:00"), each once; null when none. */
export function joinWords(parts: ReadonlyArray<string | null | undefined>, max = STEP_WORDS_MAX): string | null {
  let out = "";
  for (const part of parts) {
    const words = part?.replace(/\s+/g, " ").trim();
    if (!words) continue;
    if (out && foldQuote(out).includes(foldQuote(words))) continue;
    out = out ? `${out}; ${words}` : words;
  }
  return out ? clipWords(out, max) : null;
}

/** Words on a moment the BEO makes, one entry per moment (a second step's words joined to the first's). */
function addStepWords(p: BeoAiProposal, key: BeoAiStepKey, time: string, words: string, from: BeoAiFrom): void {
  const list = (p.details.stepWords ??= []);
  const at = list.find((w) => w.key === key);
  if (!at) list.push({ key, time, words, from });
  else at.words = joinWords([at.words, words]) ?? at.words;
}

/** An activity proposal, once per name (the later line's, SCRUM-826's rule). */
function addActivity(p: BeoAiProposal, step: { time: string; label: string }, from: BeoAiFrom): void {
  const list = (p.details.activities ??= []);
  const entry = { name: clipWords(step.label.replace(/\s+/g, " ").trim(), STEP_ACTIVITY_NAME_MAX), time: step.time, from };
  const at = list.findIndex((a) => fold(a.name) === fold(entry.name));
  if (at < 0) list.push(entry);
  else if (laterLineWins(entry.from, list[at]!.from)) list[at] = entry;
}

/** The proposal's words and activities in clock order. */
export function sortPlacedSteps(d: BeoAiDetails): void {
  d.activities?.sort((a, b) => a.time.localeCompare(b.time));
  d.stepWords?.sort((a, b) => a.time.localeCompare(b.time));
}

/** A show's name as compared with a step's words: case, spacing and accents aside ("Piñata" is "Pinata"). */
const foldName = (s: string | null | undefined): string => (s ? fold(s).normalize("NFD").replace(/\p{M}/gu, "") : "");

/** Words a show or an act is called by, in the park's three languages. */
const SHOW_WORDS =
  /(^|[^\p{L}])(shows?|magic|magicians?|animators?|animation|performances?|performers?|clowns?|puppets?|bubbles?|painting|painters?|disco|dj|entertainers?|entertainment|mascots?)([^\p{L}]|$)|โชว์|มายากล|แอนิเมเตอร์|ระบายสี|ตัวตลก|หุ่นกระบอก|шоу|аниматор|фокусник|клоун|аквагрим|представлен|выступлен/iu;
/** Words saying a show ends ("16:15 Animator program ends"). */
const END_OF_SHOW = /(^|[^\p{L}])(ends?|ending|finish(es)?|over|until|till)([^\p{L}]|$)|จบ|สิ้นสุด|конец|заканчива|окончан/iu;

/** Whether a step and a show's words share a word of their own (four letters or more, joining words aside). */
function sharesAWord(step: string, names: ReadonlyArray<string | null | undefined>): boolean {
  const words = (s: string) => foldName(s).split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 4 && !SHOW_FILLER.has(w) && !STEP_FILLER.has(w));
  const own = new Set(words(step));
  return names.some((n) => !!n && words(n).some((w) => own.has(w)));
}

/**
 * The show of the proposal a step names (its name or the chat's words for it), the one at the step's
 * minute first. SCRUM-1099 (the ten check chats: the model wrote a timed show's step in other words,
 * often in another language than the show's own — "15:00 Magician performance" beside "A magician
 * from an outside company", "15:30 Magic show by external company" beside the Thai words): a step
 * naming no moment of the BEO, that calls itself a show or shares a word with one, is the one show
 * at its minute, or the one show before it when it says the show ends.
 */
function showOfStep(step: { time: string; label: string }, shows: BeoAiProposal["entertainment"]): number {
  const label = foldName(step.label);
  if (!label) return -1;
  const all = shows.map((e, i) => ({ e, i }));
  const named = all.filter(
    ({ e }) => [e.name, e.said].some((n) => { const show = foldName(n); return !!show && (show.includes(label) || label.includes(show)); }) || namesOnlyShows(step.label, [e]),
  );
  if (named.length > 0) return (named.find(({ e }) => e.time === step.time) ?? named.find(({ e }) => !e.time) ?? named[0])!.i;
  if (momentWordsIn(step.label).length > 0) return -1;
  const kin = all.filter(({ e }) => !!e.time && (SHOW_WORDS.test(step.label) || sharesAWord(step.label, [e.name, e.said])));
  // Of several, the one sharing a word with the step; else none (at one minute) or the latest (its end).
  const sharing = (list: typeof kin) => list.filter(({ e }) => sharesAWord(step.label, [e.name, e.said]));
  const atMinute = kin.filter(({ e }) => e.time === step.time);
  if (atMinute.length > 0) {
    const one = atMinute.length === 1 ? atMinute : sharing(atMinute);
    return one.length === 1 ? one[0]!.i : -1;
  }
  if (!END_OF_SHOW.test(step.label)) return -1;
  const before = kin.filter(({ e }) => e.time! < step.time);
  const shared = sharing(before);
  const latest = [...(shared.length > 0 ? shared : before)].sort((a, b) => b.e.time!.localeCompare(a.e.time!))[0];
  return latest?.i ?? -1;
}

/**
 * SCRUM-1099 (BUILD_PLAN 2.5; D22, D23, D29) — where one of the chat's timed steps goes, done on the
 * proposal itself. None is a typed timeline row any more:
 *   - a setup task before the party is the setup plan's (the Timeline places it): nothing more;
 *   - a step naming a show of the proposal is that show's: it gives the show its time when the show
 *     has none (with the step's line, `timeFrom`); at the show's time, or naming nothing but the
 *     show, it adds nothing; with words of its own at another time it is a moment of its own;
 *   - the party's start or end alone at their time ("Party starts", "17:00 the end"): nothing more;
 *   - a step naming a moment the BEO makes (the setup being ready, the guests arriving, the drinks,
 *     the kids' or the adults' food, the cake, the party's end; the word list of
 *     shared/beoSameMoment.ts, in English, Thai and Russian), or saying nothing but the food: at
 *     that moment's time, its other words go on the moment (`stepWords`); when that field has no
 *     time yet (and it is one of Food & Drinks, never the party's start or end), the step's time
 *     goes in it, with the step's line as its source, and its other words on the moment;
 *   - a step naming nothing but one such moment at another time is that moment's, never a second
 *     row: its time goes in a field of Food & Drinks the read leaves empty, else the field keeps its own;
 *   - anything else (a piñata, goody bags, a moment with words of its own at another time) is an
 *     activity proposal.
 * `held` is what the BEO already holds (the form's own read, `detailsFromFill`): a moment it times
 * already takes the step's words, and is never timed again.
 */
export function placeStep(step: { time: string; label: string }, from: BeoAiFrom, p: BeoAiProposal, held: StepHeld = {}): StepPlaced {
  const label = fold(step.label);
  if (!label) return { to: "setup" };
  // A setup task, which the Timeline places before the start itself (SCRUM-946's rule).
  const setup = p.details.setup;
  const start = p.event.startTime?.value ?? held.startTime ?? null;
  const readyBy = setup.readyBy?.value ?? held.readyBy ?? null;
  const beforeParty = (!!start && step.time <= start) || readyBy === step.time;
  if (beforeParty && setup.tasks.some((t) => { const task = fold(t.itemLabel); return !!task && label.includes(task); })) return { to: "setup" };
  // A timed instruction to prepare a room for a later show is its own staff activity.
  if (!beforeParty && /^(?:prepare\b|set\s*up\b|stage\b|подготов|настро|เตรียม|จัดเตรียม)/iu.test(label)) {
    addActivity(p, step, from);
    return { to: "activity" };
  }

  // A show of the proposal.
  const show = showOfStep(step, p.entertainment);
  if (show >= 0) {
    const e = p.entertainment[show]!;
    if (!e.time) {
      e.time = step.time;
      e.timeFrom = from;
      return { to: "show", index: show, moved: true };
    }
    if (e.time === step.time || namesOnlyShows(step.label, [e])) return { to: "show", index: show, moved: false };
    // Its end, said after it ("16:15 Animator program ends"): in its words.
    if (step.time > e.time && END_OF_SHOW.test(step.label)) {
      e.note = joinWords([e.note, `until ${step.time}`]) ?? e.note;
      return { to: "show", index: show, moved: false };
    }
  }

  // The party's start or end, said alone at its time.
  const end = p.event.endTime?.value ?? held.endTime ?? null;
  if (start === step.time && saysOnly(step.label, START_WORDS)) return { to: "moment", key: "guests_arrive", moved: false, words: null };
  if (end === step.time && saysOnly(step.label, END_WORDS)) return { to: "moment", key: "party_end", moved: false, words: null };

  // A moment the BEO makes, by the words the step names it with.
  const cakeless = (p.cake?.mode ?? held.cakeMode) === "NONE";
  let named = momentWordsIn(step.label).filter((m) => !(m.key === "cake" && cakeless));
  // "Lunch for the adults": the food the step names is the adults'.
  if (ADULT_WORDS.test(step.label) && !KID_WORDS.test(step.label) && !named.some((m) => m.key === "adults_food")) {
    named = named.map((m) => (m.key === "kids_food" ? { ...m, key: "adults_food" as const } : m));
  }
  // A step saying nothing but the food ("15:30 Nuggets", a dish of the menus): the kids' or the adults' food.
  if (named.length === 0 && saysOnlyFood(step.label, p)) {
    named = [{ key: ADULT_WORDS.test(step.label) && !KID_WORDS.test(step.label) ? "adults_food" : "kids_food", start: 0, end: 0 }];
  }
  const text = step.label.normalize("NFC");
  const wordsOf = (...ms: Array<{ start: number; end: number }>) => (ms.some((m) => m.end > m.start) ? stepWordsBeside(text, ms) : null);
  const onMoment = (key: BeoAiStepKey, moved: boolean, words: string | null): StepPlaced => {
    if (words) addStepWords(p, key, step.time, words, from);
    return { to: "moment", key, moved, words };
  };
  // At the party's end, a step naming the end is the end's ("17:00 Party ends / bar closes"): what
  // closes then is no service time.
  const ending = named.find((m) => m.key === "party_end" && momentTimeOf(p, m.key, held) === step.time);
  if (ending) return onMoment(ending.key, false, wordsOf(ending));
  // An empty field of Food & Drinks the step names takes its time (D29: "15:00 welcome drinks" is the
  // drinks at 15:00); the words of another moment at that minute are not its words.
  const empty = named.find((m) => MOVABLE_MOMENTS.has(m.key) && momentTimeOf(p, m.key, held) === null);
  if (empty) {
    const atMinute = named.filter((m) => m !== empty && momentTimeOf(p, m.key, held) === step.time);
    moveIntoMoment(p, empty.key, step.time, from);
    return onMoment(empty.key, true, wordsOf(empty, ...atMinute));
  }
  // A moment at the step's own time: its other words go on it.
  const same = named.find((m) => momentTimeOf(p, m.key, held) === step.time);
  if (same) return onMoment(same.key, false, wordsOf(same));
  // A step naming nothing but one moment the BEO makes, at another time than that moment holds, is
  // never a second row beside it (the sales team's report, P12: "15:15 Kids' food served" beside the
  // kids' food at 15:00). A field of Food & Drinks the read gives no time (only the BEO holds one: the
  // form's own read) takes the step's time, shown in that field; one the read timed already keeps its
  // time (the prompts put such a time in its field, so the field's is the read's own); the party's
  // start and end are the Event's, never moved by a step.
  if (named.length === 1 && !wordsOf(named[0]!)) {
    const only = named[0]!;
    if (MOVABLE_MOMENTS.has(only.key) && momentTimeOf(p, only.key, {}) === null) {
      moveIntoMoment(p, only.key, step.time, from);
      return onMoment(only.key, true, null);
    }
    return onMoment(only.key, false, null);
  }

  // A moment of its own: an activity of the programme, proposed (D22).
  addActivity(p, step, from);
  return { to: "activity" };
}

/** Words for the drinks or the bar, in the languages the park's chats are written in. */
const DRINKS_WORDS = /(^|[^\p{L}])(drinks?|bar|beverages?)([^\p{L}]|$)|เครื่องดื่ม|напит/iu;

/**
 * SCRUM-904: a timeline step the approval already puts on the Timeline
 * another way, so it is not proposed as a step of its own as well: a show the
 * proposal times (the same time, and the show's name or the chat's words for
 * it in the step's label, or the other way round), which approval writes as
 * an Entertainment Act at that time; and the drinks or the bar at the bar's
 * service time, which approval writes as the bar plan's service time. The
 * Timeline makes its own step of each (`generateTimelineFromBeo`), and a
 * step of the chat's beside it would be the same moment twice.
 */
export function timedElsewhere(
  step: { time: string; label: string },
  proposal: Pick<BeoAiProposal, "entertainment" | "event"> & Partial<Pick<BeoAiProposal, "cake" | "details" | "menuLines" | "setMenu">>,
): boolean {
  const label = fold(step.label);
  if (!label) return false;
  const show = proposal.entertainment.some(
    (e) => e.time === step.time && [e.name, e.said].some((n) => !!n && (fold(n).includes(label) || label.includes(fold(n)))),
  );
  if (show) return true;
  // SCRUM-1050: a step that only names a show of the entertainment that has a time, at any time:
  // the show's own step stands at its own time. A show with no time has no step of its own.
  if (namesOnlyShows(step.label, proposal.entertainment.filter((e) => !!e.time))) return true;
  if (proposal.event.barServiceTime?.value === step.time && DRINKS_WORDS.test(step.label)) return true;
  // SCRUM-1050: the kids' or the adults' food served at their time ("13:00 lunch", "pizza for the
  // kids"), which the Timeline makes its own step of ("Kids' menu served"): a step saying nothing
  // but that, its dishes and its time aside.
  const foodTimes = [proposal.event.kidsFoodTime?.value, proposal.event.adultsFoodTime?.value];
  if (foodTimes.includes(step.time) && saysOnlyFood(step.label, proposal)) return true;
  // SCRUM-946 (the 12 November proof): the Timeline makes its own steps of these too.
  // The party's start ("party starts", "from 14:00") beside the automatic Guests arrive, and its
  // end ("party ends", "to 16:30"): a step that says nothing but that, at that time.
  if (proposal.event.startTime?.value === step.time && saysOnly(step.label, START_WORDS)) return true;
  if (proposal.event.endTime?.value === step.time && saysOnly(step.label, END_WORDS)) return true;
  // SCRUM-941: the cake, which approval writes with its time, so the Timeline's Cake moment is
  // the one cake line at the cake's time ("16:00 cakes" beside it is the same moment twice).
  const cake = proposal.cake;
  if (cake?.time && cake.mode !== "NONE" && CAKE_WORDS.test(step.label)) return true;
  // A setup task, which the Timeline places before the start itself, and the setup's ready-by.
  // The lane's reviews: only a step before the party (at or before its start, or at the setup's
  // ready-by) whose words hold the whole task's: "15:30 Games" beside the task "Set up the games
  // corner" is a moment of the party, kept.
  const setup = proposal.details?.setup;
  const start = proposal.event.startTime?.value ?? null;
  const beforeParty = (!!start && step.time <= start) || setup?.readyBy?.value === step.time;
  if (beforeParty && setup?.tasks.some((t) => { const task = fold(t.itemLabel); return !!task && label.includes(task); })) return true;
  return setup?.readyBy?.value === step.time && SETUP_WORDS.test(step.label);
}

/** SCRUM-946: the words that only join a show's name to its time ("Bubble show at 14:00"). */
const SHOW_FILLER = new Set(["at", "the", "a", "an", "show", "shows", "and", "with", "please", "also", "for", "from", "time", "h", "pm", "am", "ตอน", "เวลา", "โชว์", "в", "шоу"]);
/**
 * SCRUM-946 (the 12 November proof: "Bubble show at 14:00" was written into
 * Activities beside the Bubble show's Entertainment Act): whether an
 * activity's words name a show the proposal's entertainment carries and
 * nothing else of their own — its name or the chat's words for it, its time
 * and joining words aside. An activity with words of its own ("a treasure
 * hunt", or a show beside one) stays.
 */
export function namesOnlyShows(text: string, entertainment: BeoAiProposal["entertainment"]): boolean {
  return namesOnlyThese(text, entertainment.flatMap((e) => [e.name, e.said]));
}

/** `namesOnlyShows` over any names: these words name one of them at least, and nothing else of their own. */
function namesOnlyThese(text: string, names: ReadonlyArray<string | null | undefined>): boolean {
  let rest = ` ${fold(text)} `;
  let named = false;
  for (const n of names) {
    const show = n ? fold(n) : "";
    if (show && rest.includes(show)) {
      rest = rest.split(show).join(" ");
      named = true;
    }
  }
  if (!named) return false;
  return rest.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).every((w) => /^\d+$/.test(w) || SHOW_FILLER.has(w));
}

/**
 * SCRUM-1099 (D22): an Activities wish that only names the shows and the activities the proposal
 * holds with their times ("Treasure hunt at 16:15" beside the activity "Treasure hunt") is those:
 * the same moment is not written twice.
 */
function withoutActivityRepeats(p: Pick<BeoAiProposal, "entertainment"> & { details: BeoAiDetails }): void {
  const names = [...p.entertainment.flatMap((e) => [e.name, e.said]), ...(p.details.activities ?? []).map((a) => a.name)];
  p.details.requests = p.details.requests.filter((r) => r.kind !== "activity" || !namesOnlyThese(r.text, names));
}

/** SCRUM-946: words saying a thing comes with the package, is included or free. */
const INCLUDED_WORDS = /includ|package|free|no charge|ฟรี|รวม|แพ็ก|แพค|включ|пакет|бесплатн/giu;
const CAKE_AT = /cakes?|เค้ก|торт/giu;
/**
 * SCRUM-946: whether a line says the cake comes with the package (is included,
 * is free): such words within a few words of the cake, in the same sentence.
 * A long confirmation naming the "Birthday package" far from "the park's cake
 * at 15:00" does not say so.
 */
export function cakeSaidIncluded(line: string): boolean {
  for (const sentence of line.split(/[.!?\n]+/)) {
    const cakes = [...sentence.matchAll(CAKE_AT)].map((m) => m.index ?? 0);
    if (cakes.length === 0) continue;
    const words = [...sentence.matchAll(INCLUDED_WORDS)].map((m) => m.index ?? 0);
    if (words.some((w) => cakes.some((c) => Math.abs(w - c) <= 40))) return true;
  }
  return false;
}
/**
 * SCRUM-946 (the lane's reviews): whether the chat asks for more of a dish —
 * in its words for it, or beside them in the same clause of its line ("Margherita
 * pizza, extra fries", "дополнительно картошка фри", "เพิ่มเฟรนช์ฟรายส์"). "With
 * the fries please" on a set menu that includes them asks for none.
 */
export function moreAsked(itemName: string, text: string | null): boolean {
  if (asksForMore(itemName)) return true;
  const name = fold(itemName);
  if (!text || !name) return false;
  const line = fold(text);
  for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + 1)) {
    const before = line.slice(Math.max(0, at - 30), at).split(/[,.;:!?\n]/).pop() ?? "";
    const after = line.slice(at + name.length, at + name.length + 15).split(/[,.;:!?\n]/)[0] ?? "";
    if (asksForMore(before) || asksForMore(after)) return true;
  }
  return false;
}
/**
 * SCRUM-958: words naming the adults, in the languages the park's chats are
 * written in. "Parents" only as whom a dish is for ("for the parents", "для
 * родителей"): the family writing is usually the parents ("The parents would
 * like the Hawaiian pizza" chooses for the kids).
 */
const ADULT_WORDS = /(^|[^\p{L}])(adults?|grown[- ]?ups?)([^\p{L}]|$)|(^|[^\p{L}])for (the )?parents([^\p{L}]|$)|ผู้ใหญ่|взросл|для родителей/iu;
/** SCRUM-958: words naming the kids. */
const KID_WORDS = /(^|[^\p{L}])(kids?|kiddies|child|children|little ones)([^\p{L}]|$)|เด็ก|дет[иейяскм]|ребён|ребен/iu;
/**
 * SCRUM-958: what ends the part of a line that says one thing: a stop, a
 * comma, a joining word. Never a colon: "Adults: chicken fried rice" is one
 * part, its label naming whom it is for.
 */
const PART_BREAK = /[.,;!?\n]|(?:^|\s)(?:and|but|while|whereas|plus)(?=\s)|(?:^|\s)(?:и|а|но)(?=\s)|และ|ส่วน|แต่/giu;
/** SCRUM-958: what ends a sentence, back to which a part's label is read. */
const HARD_STOP = /[.;!?\n]/g;
/** SCRUM-958: the words naming the kids or the adults, each whole, to take out of a phrase. */
const AUDIENCE_WORDS =
  /(?<!\p{L})(?:adults?|grown[- ]?ups?|parents|kids?|kiddies|children|child|little ones)(?!\p{L})|ผู้ใหญ่|เด็ก|(?<!\p{L})(?:взросл|дет|ребён|ребен|родител)\p{L}*/giu;
/** SCRUM-958: the words that only join whom a dish is for ("and the kids too", "и детям"). */
const AUDIENCE_FILLER = new Set(["the", "for", "all", "both", "too", "also", "as", "well", "our", "of", "them", "their", "to", "please", "s", "для", "всех", "всем", "тоже", "также", "обоих", "пожалуйста"]);
const THAI_FILLER = /ทั้งหมด|ทั้ง|ด้วย|สำหรับ|ค่ะ|ครับ|นะ|ทุกคน/gu;
/** SCRUM-958: whether a phrase names the kids or the adults and nothing else ("the kids", "both adults"). */
function onlyAudience(text: string): boolean {
  const rest = text.replace(AUDIENCE_WORDS, " ");
  if (rest === text) return false;
  return rest
    .replace(THAI_FILLER, " ")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .every((w) => AUDIENCE_FILLER.has(w) || /^\d+$/.test(w));
}
/**
 * SCRUM-958 (the lane's reviews): a headcount ("12 kids and 8 adults", "12
 * детей", "เด็ก 12 คน") says how many come, never whom a dish is for. Kept
 * only when the words give the dish to them: "for the 10 adults", "для 8
 * взрослых", "สำหรับผู้ใหญ่ 8 ท่าน".
 */
const HEADCOUNTS = [
  /(?<!\p{L})(for\s+the\s+)?\d+\s*(?:adults?|grown[- ]?ups?|parents|kids?|kiddies|children|child|little ones)(?!\p{L})/giu,
  /(?<!\p{L})(для\s+)?\d+\s*(?:взросл|дет|ребён|ребен|родител)\p{L}*/giu,
  /(สำหรับ\s*)?(?:(?:เด็ก|ผู้ใหญ่)\s*\d+\s*(?:คน|ท่าน)?|\d+\s*(?:คน\s*)?(?:เด็ก|ผู้ใหญ่))/gu,
];
const withoutHeadcounts = (text: string) => HEADCOUNTS.reduce((t, re) => t.replace(re, (m: string, giving?: string) => (giving ? m : " ")), text);
/** SCRUM-958: whom a phrase names: the adults, the kids, both or neither (a headcount names nobody). */
const audienceOf = (text: string) => {
  const words = withoutHeadcounts(text);
  return { adults: ADULT_WORDS.test(words), kids: KID_WORDS.test(words) };
};
/**
 * SCRUM-958 (the 12 November proof, thread A: "And chicken fried rice for the
 * adults."): whether the chat says a set-menu choice only for the adults. The
 * chat's words for it name the adults and not the kids; or, when they name
 * nobody, the part of their line that holds them (up to a stop, a comma or a
 * joining word: "Veggie fried rice for the kids and chicken fried rice for the
 * adults" is two parts) does. A joining word between whom a dish is for only
 * joins them ("for the adults and the kids", "for both adults and kids": both
 * named). A part naming nobody after a label of its sentence ("Adults: pizza,
 * chicken fried rice") is the label's. Words that name nobody anywhere
 * ("chicken fried rice") are the set menu's choice, as before.
 */
export function saidForTheAdults(said: string | null | undefined, lineText: string | null | undefined): boolean {
  const words = said?.trim() ?? "";
  if (!words) return false;
  const named = audienceOf(words);
  if (named.adults || named.kids) return named.adults && !named.kids;
  if (!lineText) return false;
  const line = fold(lineText);
  const at = line.indexOf(fold(words));
  if (at < 0) return false;
  const end = at + fold(words).length;
  // The line's breaks, but a joining word with only whom a dish is for on one side of it.
  const raw = [...line.matchAll(PART_BREAK)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, joining: !/^[.,;!?\n]$/.test(m[0]) }));
  const breaks = raw.filter((b, i) => {
    if (!b.joining) return true;
    const before = line.slice(i > 0 ? raw[i - 1]!.end : 0, b.start);
    const after = line.slice(b.end, i + 1 < raw.length ? raw[i + 1]!.start : line.length);
    return !onlyAudience(before) && !onlyAudience(after);
  });
  const from = breaks.filter((b) => b.end <= at).at(-1)?.end ?? 0;
  const to = breaks.find((b) => b.start >= end)?.start ?? line.length;
  const part = audienceOf(line.slice(from, to));
  if (part.adults || part.kids) return part.adults && !part.kids;
  // SCRUM-970 (the lane's reviews): "them" in a part naming nobody is whom its sentence names
  // first, its subject — "The adults the same as the kids, but chicken fried rice for them" and
  // "The adults will eat the same as the kids, the Margherita pizza for them too" are the adults'.
  if (THEM.test(line.slice(from, to))) {
    const first = firstAudienceOf(sentenceAround(line, at, end));
    if (first) return first === "adults";
  }
  // A part naming nobody: the label of its sentence before it, when there is one.
  const sentence = [...line.slice(0, from).matchAll(HARD_STOP)].at(-1);
  const lead = line.slice(sentence ? (sentence.index ?? 0) + 1 : 0, from);
  const colon = Math.max(lead.lastIndexOf(":"), lead.lastIndexOf(" - "), lead.lastIndexOf(" – "));
  if (colon < 0) return false;
  const label = audienceOf(lead.slice(0, colon));
  return label.adults && !label.kids;
}
/** SCRUM-970: "them" naming whom a dish is for ("for them", "them too", "для них", "им"). */
const THEM = /(?<!\p{L})them(?!\p{L})|(?<!\p{L})(?:для\s+них|им)(?!\p{L})|พวกเขา/iu;
/** SCRUM-970: the sentence of a line holding [start, end), up to its stops. */
function sentenceAround(line: string, start: number, end: number): string {
  const opens = [...line.slice(0, start).matchAll(HARD_STOP)].at(-1);
  const closes = /[.;!?\n]/.exec(line.slice(end));
  return line.slice(opens ? (opens.index ?? 0) + 1 : 0, closes ? end + closes.index : line.length);
}
/** SCRUM-970: whom a sentence names first, the adults or the kids (a headcount names nobody); null when neither. */
function firstAudienceOf(text: string): "adults" | "kids" | null {
  const words = withoutHeadcounts(text);
  const adults = ADULT_WORDS.exec(words)?.index ?? -1;
  const kids = KID_WORDS.exec(words)?.index ?? -1;
  if (adults < 0 && kids < 0) return null;
  return kids < 0 || (adults >= 0 && adults < kids) ? "adults" : "kids";
}
/**
 * SCRUM-970: words saying the adults eat what the kids eat, whatever else the sentence names —
 * "the same as the kids", "same food as the children", "the same for the adults", "the adults
 * will have the same", "ผู้ใหญ่ทานเหมือนเด็ก", "взрослым то же самое, что и детям".
 */
const SAME_AS_KIDS = [
  /(?<!\p{L})same\s+(?:\p{L}+\s+){0,2}as\s+(?:the\s+|our\s+|their\s+)?(?:kids?|children|child|kiddies|little ones)(?!\p{L})/iu,
  /(?<!\p{L})same\s+(?:(?:food|menu|meals?|dish(?:es)?)\s+)?for\s+(?:the\s+|all\s+)?(?:adults?|grown[- ]?ups?|parents)(?!\p{L})/iu,
  /(?<!\p{L})(?:adults?|grown[- ]?ups?)\s+(?:\p{L}+\s+){0,2}(?:the\s+)?same(?!\p{L})/iu,
  /เหมือน(?:กับ)?(?:ของ)?\s*(?:ที่)?\s*เด็ก/u,
  /ผู้ใหญ่[^.!?\n]{0,20}?เหมือนกัน/u,
  /(?<!\p{L})(?:то\s+же(?:\s+самое)?|так\s+же,?\s+как|как\s+(?:и\s+)?(?:у\s+)?дет\p{L}*)(?!\p{L})/iu,
];
/**
 * SCRUM-970: words giving the adults a dish too — "for the adults too", "the adults as well",
 * "for them too", "ผู้ใหญ่ด้วย", "взрослым тоже" — a fold only of a dish the sentence names.
 */
const FOR_ADULTS_TOO = [
  /(?<!\p{L})(?:for\s+)?(?:the\s+|all\s+)?(?:adults?|grown[- ]?ups?|parents)\s+(?:too|as well|also)(?!\p{L})/iu,
  /(?<!\p{L})for\s+them\s+(?:too|as well|also)(?!\p{L})/iu,
  /ผู้ใหญ่[^.!?\n]{0,40}?ด้วย/u,
  /(?<!\p{L})(?:(?:для\s+)?взросл\p{L}*|для\s+них|им)\s+(?:тоже|также)(?!\p{L})/iu,
];
/**
 * SCRUM-970 (the lane's reviews): words of eating or food — "eat", "food", "menu", "the adults
 * will have the same", "ทาน", "อาหาร", "едят", "меню" — that a sentence naming no dish must hold
 * to say the adults eat the same as the kids (unless it says nothing else, `onlySameWords`).
 */
const EATING =
  /(?<!\p{L})(?:eat|eats|eating|ate|food|foods|menu|menus|meal|meals|dish|dishes|order|orders|ordered|lunch|dinner|snacks?)(?!\p{L})|(?<!\p{L})(?:have|has|having|get|gets|take|takes|want|wants)\s+(?:(?:exactly|just|also|all)\s+)?(?:the\s+)?same(?:\s+(?:as|for|please|too)(?!\p{L})|(?!\s*\p{L}))|ทาน|กิน|อาหาร|เมนู|(?<!\p{L})(?:еда|еду|еды|едой|едят|едим|едите|ест|кушать|кушают|меню|блюд\p{L}*|заказ\p{L}*|питани\p{L}*)(?!\p{L})/iu;
/**
 * SCRUM-970 (the lane's reviews): words of what is not food — the time, a table, a price, paying,
 * a ticket, an age — beside "the same": "eat at the same time as the kids", "pay the same as the
 * kids", "the same table", "the same age group" never say the adults eat the kids' menu.
 */
const NOT_FOOD =
  /(?<!\p{L})(?:time|times|table|tables|seat|seats|sit|sits|sitting|price|prices|priced|rate|rates|cost|costs|fee|fees|pay|pays|paying|paid|charge|charged|ticket|tickets|entrance|entry|admission|discount|day|days|date|age|ages|room|rooms|place|places|way|group|groups|size|area|zone|level|session|slot|wristbands?|bands?|socks?)(?!\p{L})|ราคา|จ่าย|เวลา|โต๊ะ|อายุ|ห้อง|ค่า|(?<!\p{L})(?:цен|плат|стоим|врем|стол|возраст|сид|сад|билет)\p{L}*/iu;
/** SCRUM-970: the words that only say "the same" ("the same please", "то же самое, что и"). */
const SAME_FILLER = new Set(["same", "the", "as", "for", "please", "too", "also", "exactly", "just", "all", "то", "же", "самое", "что", "и", "так", "как", "у", "тоже", "также", "всё", "все"]);
/** SCRUM-970: whether a clause says only that the adults have the same ("The adults the same.", "Взрослым то же самое, что и детям"). */
function onlySameWords(clause: string): boolean {
  return fold(clause)
    .replace(AUDIENCE_WORDS, " ")
    .replace(THAI_FILLER, " ")
    .replace(/เหมือน|กัน|กับ|ของ|ที่/gu, " ")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .every((w) => AUDIENCE_FILLER.has(w) || SAME_FILLER.has(w));
}
/** SCRUM-970: words that give the adults something else, or deny the same: no fold is said. */
const NOT_THE_SAME =
  /(?<!\p{L})(?:but|except|instead|rather|apart|besides|plus|other than|different|differently|own|not|never|no longer)(?!\p{L})|n['’]t(?!\p{L})|(?<!\p{L})(?:кроме|вместо|но|не|плюс|отдельно)(?!\p{L})|แต่|ยกเว้น|แทน|ไม่|นอกจาก/iu;

/** SCRUM-970: the sentences of a line, in the line's own words. */
function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?]+(?=\s|$)|\n+/g)) {
    const end = (m.index ?? 0) + m[0].length;
    out.push(text.slice(from, end));
    from = end;
  }
  if (from < text.length) out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

type SentenceDish = { dish: string; itemId?: string; option?: string; start: number; end: number };

/**
 * SCRUM-970: the dishes of the party's set menu a sentence names — a choice group's option
 * ("Margherita"), or its label alone ("the pizza": the kids' choice of it), or a dish the set menu
 * always gives — the longest name where one holds another ("Chicken schnitzel", not "Chicken").
 */
function setMenuDishesIn(sentence: string, menu: { items: BeoAiSetMenuItem[] }, choices: ReadonlyArray<{ itemId: string; option: string }>): SentenceDish[] {
  const named = (name: string) => {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name.normalize("NFC").trim()).replace(/\s+/g, "\\s+")}(?:e?s)?(?![\\p{L}\\p{N}])`, "iu");
    const m = name.trim() ? re.exec(sentence) : null;
    return m ? { start: m.index, end: m.index + m[0].length } : null;
  };
  const found: SentenceDish[] = [];
  for (const item of menu.items) {
    if (item.type === "always_included") {
      const hit = named(item.label);
      if (hit) found.push({ dish: item.label, ...hit });
      continue;
    }
    const options = item.options.flatMap((option) => {
      const hit = named(option);
      return hit ? [{ dish: option, itemId: item.id, option, ...hit }] : [];
    });
    if (options.length > 0) {
      found.push(...options);
      continue;
    }
    const label = named(item.label);
    const kids = choices.filter((c) => c.itemId === item.id);
    if (label && kids.length === 1) found.push({ dish: kids[0]!.option, itemId: item.id, option: kids[0]!.option, ...label });
  }
  // A name inside a longer one is the longer one's ("chicken" of "chicken schnitzel").
  return found.filter((f) => !found.some((g) => g !== f && g.start <= f.start && g.end >= f.end && g.end - g.start > f.end - f.start));
}

/** SCRUM-970: the words of a sentence at [start, end) and up to 30 characters either side, within its clause. */
function wordsAround(sentence: string, start: number, end: number): string {
  const before = sentence.slice(Math.max(0, start - 30), start).split(/[,;]/).pop() ?? "";
  const after = sentence.slice(end, end + 30).split(/[,;]/)[0] ?? "";
  return before + sentence.slice(start, end) + after;
}

/** SCRUM-970: the clause of a sentence (between its commas and semicolons) holding [start, end); the sentence when it is short. */
function clauseAround(sentence: string, start: number, end: number): string {
  let from = 0;
  for (const m of sentence.slice(0, start).matchAll(/[,;]\s*/g)) from = (m.index ?? 0) + m[0].length;
  const stop = /[,;]/.exec(sentence.slice(end));
  const clause = sentence.slice(from, stop ? end + stop.index : sentence.length).trim().replace(/[.!?]+$/, "");
  return clause.length >= 12 ? clause : sentence;
}

/**
 * SCRUM-970 (the staging proof, thread G) — THE ADULTS EAT THE SAME AS THE KIDS, READ FROM THE
 * CHAT'S OWN WORDS. The fold of an adults' line was said only when the read returned one as an
 * adults' menu line; on staging the read gave the very words as the kids' set-menu choice (or
 * not at all), and nothing was said. Here every sentence of the conversation (`lines`, each
 * with its line) is read itself:
 *   - a sentence saying the adults eat the same as the kids ("the same as the kids", "for them
 *     too" when it names the adults, "for the adults too", and the Thai and Russian forms) and
 *     naming a dish of the set menu — the kids' choice of its group, or a dish it always gives —
 *     is a fold of that dish, the clause naming it its reason; it carries the kids' choice it
 *     repeats (`itemId`, `option`), so the review brings the adults' own SET line back when staff
 *     change that choice (SCRUM-958);
 *   - one naming no dish ("The adults will eat the same as the kids.") is said once, when no
 *     other fold is (`dish` is then the set menu's name) — only words about food: eating or
 *     food words, or nothing but "the same" ("The adults the same."), never the time, a table,
 *     a price or paying beside them, and never a headcount ("8 adults too");
 *   - no fold when the sentence gives the adults something else: another option of the group, a
 *     line of their own the read gave from it, "but", "instead", "except", a denial; nor for a
 *     group the proposal holds an adults' line of their own in; nor a second fold of a dish
 *     already folded (`existing`, the read's own adults' line folded, or another line saying
 *     it again: the family's words and the team's confirming them are one repeat).
 */
export function adultsSameAsKidsFolds(
  lines: ReadonlyArray<{ text: string; from: BeoAiFrom }>,
  menu: { name: string; items: BeoAiSetMenuItem[] },
  choices: ReadonlyArray<{ itemId: string; option: string }>,
  menuLines: ReadonlyArray<Pick<BeoAiMenuLine, "menu" | "setMenuItemId" | "from">>,
  existing: NonNullable<BeoAiProposal["adultsFolded"]>,
): NonNullable<BeoAiProposal["adultsFolded"]> {
  const out: NonNullable<BeoAiProposal["adultsFolded"]> = [];
  const adultsOwnGroups = new Set(menuLines.flatMap((l) => (l.menu === "adults" && l.setMenuItemId ? [l.setMenuItemId] : [])));
  let plain: (typeof out)[number] | null = null;
  for (const { text, from } of lines) {
    for (const sentence of sentencesOf(text)) {
      const adultsNamed = audienceOf(sentence).adults;
      const same = adultsNamed && SAME_AS_KIDS.some((re) => re.test(sentence));
      const too = FOR_ADULTS_TOO.some((re) => re.test(sentence)) && (adultsNamed || /(?<!\p{L})(?:adults?|grown[- ]?ups?|parents)(?!\p{L})|ผู้ใหญ่|взросл/iu.test(sentence));
      if ((!same && !too) || NOT_THE_SAME.test(sentence)) continue;
      // A line of the adults' own the read gave from this very sentence: the sentence gives them that.
      const own = menuLines.some(
        (l) => l.menu === "adults" && !l.setMenuItemId && l.from.line === from.line && !!l.from.quote && fold(sentence).includes(fold(l.from.quote)),
      );
      if (own) continue;
      const dishes = setMenuDishesIn(sentence, menu, choices);
      if (dishes.length === 0) {
        // "The adults will eat the same as the kids." — or "The adults too.", words naming only them.
        // The lane's reviews: only words about food — never "eat at the same time as the kids",
        // "pay the same as the kids", "the same table", nor "8 adults too" (a headcount names nobody).
        const words = SAME_AS_KIDS.map((re) => re.exec(sentence)).find((m) => !!m);
        const clause = words ? clauseAround(sentence, words.index, words.index + words[0].length) : sentence;
        const sameFood =
          same && !!words && !NOT_FOOD.test(wordsAround(sentence, words.index, words.index + words[0].length)) && (EATING.test(sentence) || onlySameWords(clause));
        const onlyThem = adultsNamed && onlyAudience(fold(sentence).replace(/[^\p{L}\p{M}\p{N}\s]/gu, " "));
        if ((sameFood || onlyThem) && !plain) plain = { dish: menu.name, from: withQuote(from, clause, text) };
        continue;
      }
      // Another option than the kids' choice, or a group the adults have a dish of their own in: not the same.
      const kids = (d: SentenceDish) => !d.itemId || choices.some((c) => c.itemId === d.itemId && c.option === d.option);
      if (dishes.some((d) => !kids(d) || (!!d.itemId && adultsOwnGroups.has(d.itemId)))) continue;
      // SCRUM-978 (SCRUM-976 point 2): the reason quotes the words that say the adults eat the same.
      // "Margherita pizza for the kids, and the same for the adults." quoted the kids' clause; the
      // dish's own clause is quoted only when it says so itself ("the Margherita pizza for them too").
      const sameWords = [...(same ? SAME_AS_KIDS : []), ...(too ? FOR_ADULTS_TOO : [])].map((re) => re.exec(sentence)).find((m) => !!m);
      const saysSame = (clause: string) => SAME_AS_KIDS.some((re) => re.test(clause)) || FOR_ADULTS_TOO.some((re) => re.test(clause));
      for (const d of dishes) {
        // One fold per dish: the family's words and the team's confirming them are one repeat of the kids' menu.
        const dup = [...existing, ...out].some((f) => (d.itemId ? f.itemId === d.itemId && f.option === d.option : !f.itemId && fold(f.dish) === fold(d.dish)));
        if (dup) continue;
        const dishClause = clauseAround(sentence, d.start, d.end);
        const reason = saysSame(dishClause) || !sameWords ? dishClause : clauseAround(sentence, sameWords.index, sameWords.index + sameWords[0].length);
        out.push({ dish: d.dish, from: withQuote(from, reason, text), ...(d.itemId ? { itemId: d.itemId, option: d.option } : {}) });
      }
    }
  }
  if (plain && existing.length === 0 && out.length === 0 && adultsOwnGroups.size === 0) out.push(plain);
  return out;
}

/**
 * SCRUM-946: words saying a price is for one item ("450 each", "по 450", "ถาดละ 450").
 * SCRUM-970 (the lane's reviews): "ละ" never as the end of "และ" ("and").
 * SCRUM-978 (SCRUM-976 point 6): "ต่อ" is "per" only before a count or a unit ("450 บาทต่อถาด",
 * "ต่อคน", "ต่อ 1 ชิ้น"), never inside another word: "ติดต่อ" (contact), "ต่อไป" (next).
 */
const PER_ITEM_WORDS =
  /(^|[^\p{L}])(each|per|apiece|a piece|ea)([^\p{L}]|$)|\/\s*(pc|pcs|piece|each)|(?<!แ)ละ|(?<!ติด)ต่อ\s*(?:\d|เซ็ต|เซต|(?:หนึ่ง\s*)?ถาด|ชิ้น|จาน|ที่|แก้ว|กล่อง|ท่าน|คน|หัว|ชุด|อัน|ลูก|ขวด|ถ้วย|ชาม|ไม้|ก้อน|เสิร์ฟ|หน่วย|ปอนด์|กระบอก|ออเดอร์)|за штуку|за шт|кажд|по\s*$/iu;
/** Thai "order more" followed by a count is a continuation, not a per-item qualifier. The original words stay intact. */
const saysPerItem = (text: string): boolean => PER_ITEM_WORDS.test(text.replace(/สั่ง\s*ต่อ(?=\s*(?:\d|หนึ่ง))/gu, "สั่งเพิ่ม"));
/** SCRUM-946: words saying a price is the total for several ("for 900", "900 in total", "всего 900"). */
const TOTAL_WORDS = /(^|[^\p{L}])(total|in all|altogether|together|for (both|all|the two|the three|them|everything))([^\p{L}]|$)|รวม|ทั้งหมด|всего|итого|вместе|за все|за обе|за оба/iu;
/**
 * SCRUM-946 (the lane's reviews): whether a line names a price as the total
 * for several of an item ("2 extra pizzas for 900 baht", "900 for both"),
 * not the price of one: written as the price for each item, the till would
 * charge it times the quantity. A price said for each ("at 450 each", "по
 * 450"), for one ("an extra pizza for 450"), or with nothing either way ("2
 * more at 450", the owner's ruling of 12 November), is the price of one.
 */
export function chatPriceIsTotal(text: string | null, price: number, quantity: number): boolean {
  if (!text || !(quantity > 1) || !(price > 0)) return false;
  // "for 900" is a total only after the count itself ("2 pizzas for 900"), never after one item.
  const count = new RegExp(`(^|[^0-9])${quantity}(?![0-9])|(^|[^\\p{L}])(${COUNT_WORDS[quantity] ?? "(?!)"})([^\\p{L}]|$)`, "iu");
  for (const { before, after } of figureSidesOf(text, price)) {
    if (saysPerItem(before) || saysPerItem(after)) continue;
    if ((/(^|[^\p{L}])(for|за)\s*(฿|thb|baht|бат\p{L}*)?\s*$/iu.test(before) && count.test(before)) || TOTAL_WORDS.test(before) || TOTAL_WORDS.test(after)) return true;
  }
  return false;
}
/**
 * SCRUM-946: each place a line writes a figure (its thousands apart or not, "1,800", "1 800"),
 * with the words of its clause before it and after it, lower case.
 */
function figureSidesOf(text: string, price: number): Array<{ before: string; after: string }> {
  const line = text.normalize("NFC").toLowerCase().replace(/(\d)[,\s.](?=\d{3}(?!\d))/g, "$1");
  const figure = String(price).replace(/\.0+$/, "");
  return [...line.matchAll(new RegExp(`(^|[^0-9])(${figure.replace(".", "[.]")})(?![0-9])`, "g"))].map((m) => {
    const at = (m.index ?? 0) + m[1]!.length;
    return {
      before: line.slice(Math.max(0, at - 60), at).split(/[,.;!?\n]/).pop() ?? "",
      after: line.slice(at + figure.length, at + figure.length + 25).split(/[,.;!?\n]/)[0] ?? "",
    };
  });
}
/**
 * SCRUM-970 (the lane's reviews): whether the line says a figure is the price of one item —
 * words for each beside it in its clause ("450 each", "450/each", "450 baht/ea", "450 for each
 * one", "по 450"), as `chatPriceIsTotal` reads them. Such a figure is never a total.
 */
export function figureSaidEach(text: string | null, price: number): boolean {
  if (!text || !(price > 0)) return false;
  return figureSidesOf(text, price).some(({ before, after }) => saysPerItem(before) || saysPerItem(after));
}
/** SCRUM-970: an amount's money word, before or after it: baht as the park's chats write it. */
const MONEY = String.raw`(?:฿|thb\.?|baht|บาท|бат\p{L}*|руб\p{L}*)`;
/** SCRUM-970: words saying a figure is the total for several ("900 total", "all for 900", "รวม 900", "всего 900"). */
const TOTAL_PHRASE = String.raw`(?:in\s+total|total(?:\s+of)?|altogether|all\s+together|together|in\s+all|all\s+for|for\s+(?:all|everything|both|them)|รวม(?:ทั้งหมด)?|ทั้งหมด|всего|итого|вместе|за\s+вс[её]|за\s+(?:обе|оба))`;
/** SCRUM-970: a count after the dish ("Margherita x2", "มาการิต้า 2 ถาด", "маргарита 2 шт"). */
const COUNT_AFTER = /^\s*(?:(?:x|×)\s*(\d{1,3})(?!\d)|(\d{1,3})\s*(?:x|×|pcs|pieces|portions|trays|ถาด|ชิ้น|จาน|ที่|แก้ว|กล่อง|шт\p{L}*|порци\p{L}*)(?!\p{L}))/iu;
/** SCRUM-970: a count word's number, 2 to 10, or "both". */
const countWordOf = (word: string): number | null => {
  const w = word.toLowerCase();
  if (w === "both" || w === "обе" || w === "оба") return 2;
  for (const [n, words] of Object.entries(COUNT_WORDS)) if (words.split("|").includes(w)) return Number(n);
  return null;
};
/** SCRUM-970: a figure the line writes, however its thousands are written ("1,800", "1 800"). */
export function figureInLine(text: string | null, amount: number): boolean {
  if (!text || !(amount > 0)) return false;
  const line = text.normalize("NFC").replace(/(\d)[,\s.](?=\d{3}(?!\d))/g, "$1");
  const figure = String(amount).replace(/\.0+$/, "").replace(".", "[.,]");
  return new RegExp(`(^|[^0-9])${figure}(?![0-9])`).test(line);
}
/**
 * SCRUM-970 (the staging proof, thread I: "2 Margherita pizzas for 900" came back with no price,
 * and the review never said the 900) — the total the chat gives for several of a dish, read from
 * the chat's own words for it, whatever the read returned: a clause of the line that names the
 * dish (`names`: the chat's words, the set menu's or the till's name) says "N <dish> for 900",
 * "900 for N", "900 total", "total 900", "all for 900", with baht, THB, ฿ or no unit, in English,
 * Thai or Russian ("2 пиццы маргарита за 900", "มาการิต้า 2 ถาด รวม 900 บาท"). Only for more than
 * one: a price said for one item ("a Pepperoni pizza at 300", "300 each", "по 300") is a price, and
 * "an extra pizza for 450" is the price of one. The count is the chat's ("2"), else the line's.
 * Null when the words give no such total. Nothing is computed from it.
 */
export function chatTotalOf(
  text: string | null,
  names: ReadonlyArray<string | null | undefined>,
  quantity: number,
): { amount: number; quantity: number } | null {
  if (!text) return null;
  const line = fold(text).replace(/(\d)[,\s.](?=\d{3}(?!\d))/g, "$1");
  // The dish's names the line holds: words with no figure in them first (the read's words may hold
  // the figure itself, "2 Margherita pizzas for 900"), the longest first; every place each is written.
  const held = [...new Set(names.map((n) => (n ? fold(n) : "")).filter((n) => n.length >= 3 && line.includes(n)))].sort(
    (a, b) => Number(/\d/.test(a)) - Number(/\d/.test(b)) || b.length - a.length,
  );
  const breaks = [...line.matchAll(TOTAL_CLAUSE_BREAK)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  for (const name of held) {
    for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + 1)) {
      const hit = totalInClause(line, breaks, at, at + name.length, quantity);
      if (hit) return hit;
    }
  }
  return null;
}
/** SCRUM-970: what ends the clause a dish's total is read in: a stop, a comma, a joining word. */
const TOTAL_CLAUSE_BREAK = /[,.;!?\n]|(?<!\p{L})(?:and|plus|also|и|а|плюс)(?!\p{L})|และ/giu;
/** SCRUM-970: the words that may follow a figure of money: a money word, a total, "for", "please", a stop. */
const AFTER_MONEY = new RegExp(String.raw`^\s*(?:$|[^\p{L}\s]|${MONEY}|${TOTAL_PHRASE}|(?:for|за|please|pls|thanks?|each|per|apiece|ea)(?!\p{L})|ค่ะ|ครับ|นะ|ละ|пожалуйста)`, "iu");
/**
 * SCRUM-978: a month's name, as the park's chats write it: English in full or short ("December",
 * "Dec", "Dec."), Thai in full or short ("ธันวาคม", "ธ.ค."), Russian in the form a date takes
 * ("декабря", "дек").
 */
const MONTH_NAME = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?!\p{L})|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|(?:ม\.ค|ก\.พ|มี\.ค|เม\.ย|พ\.ค|มิ\.ย|ก\.ค|ส\.ค|ก\.ย|ต\.ค|พ\.ย|ธ\.ค)\.?|(?:январ[ьяе]|феврал[ьяе]|марта?|апрел[ьяе]|ма[йяе]|июн[ьяе]|июл[ьяе]|августа?|сентябр[ьяе]|октябр[ьяе]|ноябр[ьяе]|декабр[ьяе]|янв|фев|мар|апр|авг|сен|окт|ноя|дек)\.?(?!\p{L})`;
const MONTH_AFTER = new RegExp(String.raw`^\s*(?:of\s+)?(?:${MONTH_NAME})`, "iu");
const MONTH_BEFORE = new RegExp(String.raw`(?<!\p{L})(?:${MONTH_NAME})\s*$`, "iu");
/** SCRUM-978: words of the clock after a figure: "3pm", "11 a.m.", "15h", "5 o'clock", "15 น.", "บ่าย 3 โมง", "в 15 ч". */
const CLOCK_AFTER = /^\s*(?:a\.?m\.?|p\.?m\.?|o['’]?clock|h(?:rs?)?|น\.|นาฬิกา|โมง|ทุ่ม|ч\.?|час\p{L}*)(?!\p{L})/iu;
/**
 * SCRUM-978 (SCRUM-976 point 1: "2 Margherita pizzas for 25/12" gave "The chat says ฿25 for 2"): a
 * figure that is part of a date or a clock time — another figure after a slash, a dot, a dash or a
 * colon ("25/12", "25.12.2026", "2026-12-25", "15:00") or before it ("12/25"), a figure written with
 * two decimals and no money word that reads as a day and month or a time ("25.12", "21.30"), the
 * clock's words after it ("3pm", "15 น.", "в 15 ч"), a month's name beside it ("25 December", "25 ธ.ค.",
 * "25 декабря", "December 25"). "for 900", "for 900 baht", "900 for 2" are none of these.
 */
function partOfDateOrTime(line: string, start: number, end: number, money: boolean): boolean {
  const before = line.slice(Math.max(0, start - 20), start);
  const after = line.slice(end, end + 20);
  const figure = line.slice(start, end);
  // Written close, as a date or a time is ("25/12", "15:00"); "x2 - 900 baht" is a count and a price.
  // A dot only after a day or an hour ("25.12", "21.30"): "900.50 baht" is money.
  if (/^[/\-–:]\d/.test(after) || (/^\.\d/.test(after) && Number(figure) <= 31)) return true;
  if (/\d[/\-–:]$/.test(before) || /(?<!\d)\d{1,2}\.$/.test(before)) return true;
  const dotted = /^(\d{1,2})[.,](\d{2})$/.exec(figure);
  if (dotted && !money) {
    const [whole, part] = [Number(dotted[1]), Number(dotted[2])];
    if ((whole >= 1 && whole <= 31 && part >= 1 && part <= 12) || (whole <= 23 && part <= 59)) return true;
  }
  return CLOCK_AFTER.test(after) || MONTH_AFTER.test(after) || MONTH_BEFORE.test(before);
}
/** SCRUM-970: the total in the clause of a line holding a dish's name at [dishStart, dishEnd), or null. */
function totalInClause(line: string, breaks: Array<{ start: number; end: number }>, dishStart: number, dishEnd: number, quantity: number) {
  const from = breaks.filter((b) => b.end <= dishStart).at(-1)?.end ?? 0;
  const stops = breaks.filter((b) => b.start >= dishEnd);
  let to = stops[0]?.start ?? line.length;
  // The next clause too when it names nothing but a figure ("2 Margherita pizzas, 900 for both").
  if (stops[0] && /[,;]/.test(line.slice(stops[0].start, stops[0].end))) {
    const next = line.slice(stops[0].end, stops[1]?.start ?? line.length);
    const words = next
      .replace(new RegExp(TOTAL_PHRASE, "giu"), " ")
      .replace(new RegExp(MONEY, "giu"), " ")
      .split(/[^\p{L}]+/u)
      .filter((w) => w && !["for", "the", "please", "pls", "is", "it", "that", "makes", "за", "пожалуйста", "ค่ะ", "ครับ", "นะ"].includes(w) && countWordOf(w) === null);
    if (/\d/.test(next) && words.length === 0) to = stops[1]?.start ?? line.length;
  }
  const clause = line.slice(from, to);
  const start = dishStart - from;
  const end = dishEnd - from;
  // The count the chat gives: one of the three words just before the dish ("2 large Margherita
  // pizzas", "two pizzas"), else after it ("x2", "2 ถาด", "2 шт").
  let said: number | null = null;
  for (const t of clause.slice(0, start).trim().split(/\s+/).filter(Boolean).slice(-3).reverse()) {
    const n = /^\d{1,3}$/.test(t) ? Number(t) : countWordOf(t);
    if (n !== null) {
      said = n;
      break;
    }
  }
  const afterCount = COUNT_AFTER.exec(clause.slice(end));
  if (said === null && afterCount) said = Number(afterCount[1] ?? afterCount[2]);
  // The figures of money in the clause: never a count ("2 pizzas", "x2", "12 kids"), a time or a
  // price for one ("300 each", "по 300"); under 20 only with a money word beside it.
  const figures = [...clause.matchAll(/(?<![\d.,:])(\d+(?:[.,]\d{1,2})?)(?!\d|[:.]\d{2}(?!\d))/g)].flatMap((m) => {
    const at = m.index ?? 0;
    const value = Number(m[1]!.replace(",", "."));
    const lead = clause.slice(Math.max(0, at - 14), at);
    const rest = clause.slice(at + m[1]!.length);
    const money = new RegExp(String.raw`${MONEY}\s*$`, "iu").test(lead) || new RegExp(String.raw`^\s*${MONEY}`, "iu").test(rest);
    if (/[x×]\s*$/i.test(lead) || !AFTER_MONEY.test(rest) || !(value > 0) || (value < 20 && !money)) return [];
    // SCRUM-978 (SCRUM-976 point 1): a figure of a date or a clock time is never a total ("for 25/12").
    // Read in the whole line: a stop ends the clause, and "25.12" or "21.30" is cut at its dot.
    if (partOfDateOrTime(line, from + at, from + at + m[1]!.length, money)) return [];
    const perItem =
      PER_ITEM_WORDS.test(lead) ||
      // The lane's reviews: "450/each", "450 baht/ea", "450 for each one", "450 for one".
      new RegExp(String.raw`^\s*${MONEY}?\s*(?:each|per|apiece|ea|a piece|/\s*(?:each|ea|pc|pcs|piece)|for\s+(?:each|one)|за\s*шт|кажд|ละ)(?!\p{L})`, "iu").test(rest) ||
      /(?<!\p{L})по\s*$/u.test(lead);
    return perItem ? [] : [{ value, at, end: at + m[1]!.length, lead, rest }];
  });
  const total = (amount: number, count: number | null) => (count !== null && count > 1 && count <= 100 && amount > count ? { amount, quantity: count } : null);
  for (const f of figures) {
    // "N <dish> for 900", "2 пиццы маргарита за 900".
    const between = f.at >= end ? clause.slice(end, f.at) : null;
    if (said !== null && between !== null && !/\d/.test(between) && new RegExp(String.raw`(?<!\p{L})(?:for|за)\s*(?:${MONEY}\s*)?$`, "iu").test(between)) {
      const hit = total(f.value, said);
      if (hit) return hit;
    }
    // "900 for 2", "900 baht for both", "900 за две", "900 baht for 2 Margherita".
    const forCount = new RegExp(String.raw`^\s*(?:${MONEY}\s*)?(?:for|за)\s+(?:the\s+|all\s+)?(\d{1,3}|\p{L}+)(?!\p{L})`, "iu").exec(f.rest);
    if (forCount) {
      const hit = total(f.value, /^\d+$/.test(forCount[1]!) ? Number(forCount[1]) : countWordOf(forCount[1]!));
      if (hit) return hit;
    }
  }
  // "900 total", "total 900", "all for 900", "รวม 900 บาท", "всего 900": anywhere in the clause.
  for (const f of figures) {
    const named =
      new RegExp(String.raw`${TOTAL_PHRASE}\s*(?:of\s*)?(?:${MONEY}\s*)?$`, "iu").test(f.lead) ||
      new RegExp(String.raw`^\s*(?:${MONEY}\s*)?${TOTAL_PHRASE}(?!\p{L})`, "iu").test(f.rest);
    if (!named) continue;
    const hit = total(f.value, said ?? quantity);
    if (hit) return hit;
  }
  return null;
}

/** SCRUM-946: a count written out, 2 to 10, in the languages the park's chats are written in. */
const COUNT_WORDS: Record<number, string> = {
  2: "two|both|два|две|สอง", 3: "three|три|สาม", 4: "four|четыре|สี่", 5: "five|пять|ห้า", 6: "six|шесть|หก",
  7: "seven|семь|เจ็ด", 8: "eight|восемь|แปด", 9: "nine|девять|เก้า", 10: "ten|десять|สิบ",
};
/** SCRUM-941: words for the cake, in the languages the park's chats are written in. */
const CAKE_WORDS = /(^|[^\p{L}])cakes?([^\p{L}]|$)|เค้ก|торт/iu;
/** SCRUM-946: words for getting the room ready. */
const SETUP_WORDS = /(^|[^\p{L}])(set ?up|ready|decorat\p{L}*)([^\p{L}]|$)|เตรียม|จัดห้อง|подготов|готов/iu;
/** SCRUM-946: the words a step that only marks the party's start or end is made of (and its time). */
const START_WORDS = new Set([
  "party", "the", "guests", "guest", "kids", "children", "everyone", "arrive", "arrives", "arrival", "arriving", "start", "starts", "starting",
  "begin", "begins", "beginning", "from", "at", "of", "birthday", "time", "open", "opens", "doors", "h", "pm", "am",
  // SCRUM-1050: the guests' arrival in other words ("welcome the guests", "check-in").
  "welcome", "welcoming", "check", "in", "checkin", "come", "comes", "coming",
  // SCRUM-1099: "Event starts" (the ten check chats' form read wrote it so).
  "event",
  "เริ่ม", "เริ่มงาน", "งาน", "เวลา", "начало", "начинается", "праздник", "вечеринка", "гости", "приходят", "с", "в",
]);
const END_WORDS = new Set([
  "party", "the", "guests", "kids", "children", "everyone", "end", "ends", "ending", "finish", "finishes", "finished", "over", "close",
  "closes", "until", "till", "to", "at", "of", "birthday", "time", "leave", "leaves", "goodbye", "bye", "h", "pm", "am", "event",
  "เลิก", "จบ", "จบงาน", "เลิกงาน", "งาน", "เวลา", "สิ้นสุด", "конец", "заканчивается", "праздник", "вечеринка", "до", "в",
]);
/** Whether a label holds only these words and numbers (its time): "party starts", "from 14:00". */
function saysOnly(label: string, words: ReadonlySet<string>): boolean {
  const parts = label.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return parts.length > 0 && parts.every((w) => /^\d+$/.test(w) || words.has(w));
}
/** SCRUM-1050: the words a step that only marks a food service is made of (its dishes and its time aside). */
const FOOD_WORDS = new Set([
  "food", "foods", "menu", "menus", "lunch", "dinner", "meal", "meals", "eat", "eating", "served", "serve", "serving", "service",
  "buffet", "snack", "snacks", "kids", "kid", "children", "adults", "adult", "parents", "everyone", "the", "for", "of", "a", "an",
  "and", "at", "time", "is", "f", "b", "h", "pm", "am",
  "อาหาร", "เสิร์ฟอาหาร", "ทานอาหาร", "เวลา", "еда", "обед", "ужин", "меню", "подача", "питание", "для", "детей", "взрослых", "в",
]);
/**
 * SCRUM-1050: whether a step says nothing but that the food is served: food words, the words of a
 * dish the proposal holds (its kids', adults' or set menu's), and numbers. "Lunch and games" is a
 * moment of its own, kept.
 */
function saysOnlyFood(label: string, proposal: Partial<Pick<BeoAiProposal, "menuLines" | "setMenu">>): boolean {
  const dishes = [
    ...(proposal.menuLines ?? []).filter((l) => l.menu !== "bar").flatMap((l) => [l.itemName, l.matchedName]),
    ...(proposal.setMenu?.choices ?? []).flatMap((c) => [c.option, c.said]),
  ];
  const dishWords = new Set(dishes.flatMap((d) => (d ? fold(d).split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 3) : [])));
  const parts = fold(label).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return parts.length > 0 && parts.every((w) => /^\d+$/.test(w) || FOOD_WORDS.has(w) || dishWords.has(w));
}

/**
 * SCRUM-904: a phone number the chat writes out, as the line holds it: 6 to
 * 15 digits, every one of them written in that line in that order (spaces,
 * dashes, dots, brackets and a leading + aside). A number the line does not
 * hold is the model's, never proposed.
 */
export function phoneInLine(value: string, lineText: string | null): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15 || !/^\+?[\d\s().-]+$/.test(value.trim())) return false;
  return !!lineText && lineText.replace(/\D/g, "").includes(digits);
}

/** SCRUM-1031: "one" written out, in the languages the park's chats are written in (2 to 10: `COUNT_WORDS`). */
const ONE_WORDS = new Set(["one", "один", "одна", "одного", "одну", "одной"]);
const THAI_ONE = "หนึ่ง";

/**
 * SCRUM-1031: whether a line writes the count `n`: as a figure that is no part of a date or a
 * clock time ("2 kids", "+2", never the 2 of "2 pm" or "2/12"), or as a word ("two", "both",
 * "สอง", "два"; "one", "หนึ่ง", "один").
 */
export function countWritten(text: string, n: number): boolean {
  const line = text.normalize("NFC");
  for (const m of line.matchAll(/(?<![\d.,:/])\d{1,3}(?!\d)/g)) {
    if (Number(m[0]) !== n) continue;
    const at = m.index ?? 0;
    if (!partOfDateOrTime(line, at, at + m[0].length, false)) return true;
  }
  const words = line.toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  if (n === 1 && (words.some((w) => ONE_WORDS.has(w)) || line.includes(THAI_ONE))) return true;
  if (words.some((w) => countWordOf(w) === n)) return true;
  // Thai is written without spaces between its words: the word is looked for in the line.
  const thai = COUNT_WORDS[n]?.split("|").find((w) => /\p{Script=Thai}/u.test(w));
  return !!thai && line.includes(thai);
}

/**
 * SCRUM-1031 — the owner's answer kept the expected extra guests as information on the BEO and
 * its print, and the SCRUM-1035 rule holds for them: a number is proposed only when the FAMILY
 * stated it. Kept when the value's line is the family's and writes the number (`countWritten`),
 * or when it is a pasted text that writes it (a paste names no author the app can tell: the person
 * who pasted it vouches for it, and the review shows it as the team's for them to check). A count
 * only the team writes (an offer, a question, a confirmation of the team's own), one the line does
 * not write (worked out of "my sister and her husband"), or one whose line is not held is never
 * the family's: left out.
 */
export function guestCountStated(
  value: number,
  from: BeoAiFrom,
  refs: readonly TranscriptRef[],
  /** The ruling message read alone (no conversation): the team's, so it states no family's count. */
  fallbackText?: string | null,
): boolean {
  const ref = from.line !== null ? refs.find((r) => r.line === from.line) : undefined;
  const text = ref?.text ?? (refs.length === 0 ? fallbackText ?? null : null);
  if (!text) return false;
  const pasted = ref?.id === PASTED_LINE_ID;
  if (from.source !== "family" && !pasted) return false;
  return countWritten(text, value);
}

// --- SCRUM-1035: a question the team asked and the family never answered ------------------

/** What ends a sentence: a question mark wherever it is; a stop, "!" or "。" before a space or the end; a new line. */
const SENTENCE_STOP = /[?？]|[.!。](?=\s|$)|\n/g;
/** A Thai sentence that asks with its particle and no question mark ("รับเค้กเพิ่มไหมคะ"). */
const THAI_ASKS = /(?:ไหม|มั้ย|มั๊ย|ไม๊|หรือเปล่า|รึเปล่า|หรือไม่)\s*(?:คะ|ค่ะ|ครับ|คับ|นะ|จ๊ะ|จ้ะ|จ้า)?\s*$/u;

type Sentence = { start: number; end: number; asks: boolean };

/**
 * One sentence of a line, as `sentencesOfLine` keeps it. Thai writes a confirmation and its
 * question as one run of clauses split by spaces, with no stop between them ("ยืนยันงานวันเสาร์
 * เวลา 14:00 เด็ก 15 คน รับเค้กเพิ่มไหมคะ"): there only the clause holding the question particle
 * asks, and the clauses before it say (SCRUM-1035 review).
 */
function pushSentence(out: Sentence[], line: string, start: number, end: number, endsWithMark: boolean): void {
  const text = line.slice(start, end).replace(/[?？]\s*$/u, "").trimEnd();
  if (!text.trim()) return;
  const thai = THAI_ASKS.exec(text);
  if (thai) {
    const clause = text.slice(0, thai.index).search(/\s\S*$/u);
    if (clause > 0 && text.slice(0, clause).trim()) {
      out.push({ start, end: start + clause, asks: false });
      out.push({ start: start + clause, end, asks: true });
      return;
    }
  }
  out.push({ start, end, asks: endsWithMark || !!thai });
}

/** The sentences of a line: where each starts and ends, and whether it asks. */
function sentencesOfLine(line: string): Sentence[] {
  const out: Sentence[] = [];
  let from = 0;
  for (const m of line.matchAll(SENTENCE_STOP)) {
    const stop = m.index ?? 0;
    pushSentence(out, line, from, stop + m[0].length, m[0] === "?" || m[0] === "？");
    from = stop + m[0].length;
  }
  if (line.slice(from).trim()) pushSentence(out, line, from, line.length, false);
  return out;
}

/**
 * Whether the sentence holding the value's words (the first of `words` the line holds, as
 * `quoteOf` finds them) asks, and where those words are. A line that holds none of them asks it
 * only when every sentence of it is a question; otherwise it cannot be told, and it does not ask.
 */
function questionIn(lineText: string, words: ReadonlyArray<string | number | null | undefined>): { asks: boolean; at: number | null } {
  const sentences = sentencesOfLine(lineText);
  if (sentences.length === 0) return { asks: false, at: null };
  const found = findInLine(lineText, words);
  if (!found) return { asks: sentences.every((s) => s.asks), at: null };
  return { asks: sentences.some((s) => s.asks && found.start >= s.start && found.start < s.end), at: found.start };
}

/**
 * SCRUM-1035: whether a line ASKS a value rather than says it: the sentence holding the value's
 * words (the first of `words` the line holds, as `quoteOf` finds them) is a question. A line that
 * holds none of them asks it only when every sentence of it is a question; otherwise it cannot be
 * told, and the value is not refused for it.
 */
export function saidAsQuestion(lineText: string, words: ReadonlyArray<string | number | null | undefined>): boolean {
  return questionIn(lineText, words).asks;
}

/** Whether a reply answers: a turn made only of questions ("Can you send me the address?") does not. */
const answersBack = (text: string): boolean => sentencesOfLine(text).some((s) => !s.asks);

/**
 * SCRUM-1035 review: whether the family answered what the team's line `line` asked: the FIRST turn
 * of the family's after it (its lines up to the next line of someone else's) answers, unless it
 * only asks back. A later turn of the family's is not taken for the answer: the family writes
 * something later in almost every chat ("Can you send me the address please?", "Thanks!").
 */
export function familyAnsweredAfter(refs: readonly TranscriptRef[], line: number): boolean {
  const after = refs.filter((r) => r.line > line).sort((a, b) => a.line - b.line);
  const first = after.findIndex((r) => r.source === "family");
  if (first < 0) return false;
  const turn: TranscriptRef[] = [];
  for (const r of after.slice(first)) {
    if (r.source !== "family") break;
    turn.push(r);
  }
  return turn.some((r) => answersBack(r.text ?? ""));
}

/** The id `/api/ai/parse-beo` gives the one line a pasted text is read as (`renderTranscript`). */
const PASTED_LINE_ID = "pasted";
/**
 * A speaker's name opening a line of a pasted exchange ("Mum: Yes please!", "[14:02, 19/11/2026]
 * Team: ...", "19/11/2026, 14:02 - Team: ..."): a name before a colon and a space, so "at 15:00"
 * names nobody.
 */
const SPEAKER = /^[ \t]*(?:\[[^\]\n]{3,40}\][ \t]*|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?[ \t]+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?[ \t]*(?:[AaPp]\.?[Mm]\.?)?[ \t]*[-–][ \t]*)?([^\s:\d[][^:\n]{0,39}?)[ \t]*:(?=\s)/u;

/**
 * SCRUM-1035 review: a pasted text holding a two-sided exchange, each turn opened by its
 * speaker's name (at most four words: "Team: Would you like the bubble show at 15:00?" then "Mum:
 * Yes please!"): the question at `at` is answered when the first turn of another speaker after it
 * answers (the rule of `familyAnsweredAfter`, by speaker, as a paste names nobody as the family).
 * A text with one speaker, or none, holds no answer.
 */
export function answeredInPaste(text: string, at: number): boolean {
  const turns: Array<{ speaker: string; start: number; text: string }> = [];
  let offset = 0;
  for (const raw of text.split("\n")) {
    const named = SPEAKER.exec(raw);
    const speaker = named && named[1]!.trim().split(/\s+/).length <= 4 ? fold(named[1]!) : null;
    if (speaker !== null || turns.length === 0) turns.push({ speaker: speaker ?? "", start: offset, text: named && speaker !== null ? raw.slice(named[0].length) : raw });
    else turns[turns.length - 1]!.text += `\n${raw}`;
    offset += raw.length + 1;
  }
  const asked = turns.reduce((found, t, i) => (t.start <= at ? i : found), -1);
  if (asked < 0) return false;
  const who = turns[asked]!.speaker;
  if (!who) return false;
  const next = turns.findIndex((t, i) => i > asked && t.speaker !== "" && t.speaker !== who);
  if (next < 0) return false;
  const reply: string[] = [];
  for (const t of turns.slice(next)) {
    if (t.speaker !== turns[next]!.speaker) break;
    reply.push(t.text);
  }
  return reply.some(answersBack);
}

/**
 * SCRUM-1035 review: a read-back ("So it's Saturday at 14:00 for 15 kids, right?") repeats what
 * the family itself asked: a value the family's own earlier line says (not asks) is the family's,
 * whatever the team's question repeating it, and is not refused for that question.
 */
function familySaidBefore(refs: readonly TranscriptRef[], line: number, words: ReadonlyArray<string | number | null | undefined>): boolean {
  // Words, never a bare number: a 12 the family wrote elsewhere ("the 12th") is not its 12 kids.
  const held = words.filter((w): w is string => typeof w === "string" && w.trim() !== "" && !/^\d+$/.test(w.trim()));
  if (held.length === 0) return false;
  return refs.some((r) => {
    if (r.source !== "family" || r.line >= line || !r.text) return false;
    const q = questionIn(r.text, held);
    return q.at !== null && !q.asks;
  });
}

/**
 * SCRUM-1035 — the owner's rule of 19 November: a question the team asked and the family never
 * answered is never written as agreed, on any field. A proposed value is such a question when its
 * line is the team's, its words in that line sit in a question (`saidAsQuestion`; its own words and
 * value first, then the chat's words it carries when they are a part of the line, never the whole
 * line), the family's first turn after it does not answer it (`familyAnsweredAfter`; in a pasted
 * exchange, the other speaker's: `answeredInPaste`), and no earlier line of the family's says it (a
 * read-back). The ruling message read alone (no conversation) knows no line after it: a question
 * it asks is unanswered. A value of the family's, the park's default or a template, or one whose
 * line is not known, is never refused here.
 */
export function unansweredQuestion(
  from: BeoAiFrom | null | undefined,
  refs: readonly TranscriptRef[],
  fallbackText: string | null | undefined,
  words: ReadonlyArray<string | number | null | undefined>,
  /** A single value's own words, for a read-back of the family's earlier line (`familySaidBefore`). */
  readBack: ReadonlyArray<string | number | null | undefined> = [],
): boolean {
  if (!from || from.source !== "team") return false;
  const ref = from.line !== null ? refs.find((r) => r.line === from.line) : undefined;
  const text = ref?.text ?? (refs.length === 0 ? fallbackText ?? null : null);
  if (!text || !text.trim()) return false;
  const quote = from.quote?.replace(/^…|…$/g, "").trim();
  const part = quote && foldQuote(quote) !== foldQuote(text) ? quote : null;
  const asked = questionIn(text, [...words, part]);
  if (!asked.asks) return false;
  if (!ref) return true;
  if (ref.id === PASTED_LINE_ID && asked.at !== null && answeredInPaste(text, asked.at)) return false;
  if (familySaidBefore(refs, ref.line, readBack)) return false;
  return !familyAnsweredAfter(refs, ref.line);
}

/**
 * SCRUM-1035 review: whether a dish's count or price that the value's own line does not hold
 * comes from a question of the team's nobody answered ("Shall we make it 3 pizzas?" to the
 * family's "We'd like pizza"): a line of the team's holding the dish's words and that number in
 * one asking sentence (times aside), with no answer after it (`familyAnsweredAfter`).
 */
function numberAskedOfDish(
  refs: readonly TranscriptRef[],
  fallbackText: string | null | undefined,
  from: BeoAiFrom,
  dish: ReadonlyArray<string | null | undefined>,
  value: number,
): boolean {
  const own = from.line !== null ? refs.find((r) => r.line === from.line)?.text : refs.length === 0 ? fallbackText : null;
  if (own && findInLine(own.replace(/\d{1,2}[:.]\d{2}/g, " "), [value])) return false;
  const team: Array<{ line: number; text: string }> =
    refs.length > 0
      ? refs.flatMap((r) => (r.source === "team" && r.text ? [{ line: r.line, text: r.text }] : []))
      : fallbackText
        ? [{ line: 0, text: fallbackText }]
        : [];
  return team.some((r) =>
    sentencesOfLine(r.text).some((s) => {
      if (!s.asks) return false;
      const sentence = r.text.slice(s.start, s.end);
      if (!findInLine(sentence, dish) || !findInLine(sentence.replace(/\d{1,2}[:.]\d{2}/g, " "), [value])) return false;
      return refs.length === 0 || !familyAnsweredAfter(refs, r.line);
    }),
  );
}

/**
 * SCRUM-1035: the proposal with every value a question nobody answered left out, field by field
 * (`unansweredQuestion`), so none reaches the review, Fetch from chat or the approval as agreed.
 * A package left out takes its add-ons and the set menu it brought with it; a set menu left out,
 * its choices; a kids' choice left out, the adults' fold that repeated it. The deposit keeps its
 * own rule, unchanged (a received deposit only as received; the money is the till's). Returns how
 * many values were left out (a count for the activity row; the review has no place for them, and
 * the team asks the family again).
 */
export function withoutUnansweredQuestions(
  p: BeoAiProposal,
  refs: readonly TranscriptRef[],
  fallbackText?: string | null,
): number {
  let refused = 0;
  const asked = (from: BeoAiFrom | null | undefined, ...words: Array<string | number | null | undefined>): boolean => askedOf(from, words, []);
  const askedOf = (from: BeoAiFrom | null | undefined, words: ReadonlyArray<string | number | null | undefined>, readBack: ReadonlyArray<string | number | null | undefined>): boolean => {
    const no = unansweredQuestion(from, refs, fallbackText, words, readBack);
    if (no) refused += 1;
    return no;
  };
  const keep = <T extends { from: BeoAiFrom }>(list: T[], words: (x: T) => Array<string | number | null | undefined>): T[] =>
    list.filter((x) => !asked(x.from, ...words(x)));
  // A value's own words before the value itself: "15 kids" is found as said, never the 15 of a "15:00".
  // A single value the family's own earlier line says is a read-back, not refused (the review).
  const one = <T extends { value: unknown; from: BeoAiFrom }>(v: T | null | undefined, ...words: Array<string | number | null | undefined>): T | null | undefined => {
    if (!v) return v;
    const value = typeof v.value === "string" || typeof v.value === "number" ? v.value : null;
    return askedOf(v.from, [...words, value], [...words, value]) ? null : v;
  };

  if (p.package && asked(p.package.from, p.package.said)) {
    const brought = !!p.setMenu && p.setMenu.from === p.package.from;
    p.package = null;
    refused += p.addOns.length;
    p.addOns = [];
    if (brought) {
      refused += p.setMenu!.choices.length;
      p.setMenu = null;
    }
  }
  p.addOns = keep(p.addOns, (a) => [a.said]);
  if (p.setMenu && p.setMenu.from !== p.package?.from && asked(p.setMenu.from)) {
    refused += p.setMenu.choices.length;
    p.setMenu = null;
  }
  const choicesBefore = p.setMenu?.choices ?? [];
  if (p.setMenu) p.setMenu.choices = keep(p.setMenu.choices, (c) => [c.said, c.option]);
  const choiceLeft = (itemId: string, option?: string) =>
    choicesBefore.some((c) => c.itemId === itemId && c.option === option) && !p.setMenu?.choices.some((c) => c.itemId === itemId && c.option === option);
  if (p.adultsFolded) {
    p.adultsFolded = p.adultsFolded.filter((f) => !(f.itemId && choiceLeft(f.itemId, f.option)) && !asked(f.from, f.dish));
    if (p.adultsFolded.length === 0) delete p.adultsFolded;
  }
  p.menuLines = keep(p.menuLines, (l) => [l.itemName, l.matchedName]);
  // A dish the family asked for keeps no count or price the family never said that the team only
  // asked about ("Shall we make it 3 pizzas?"): with no count it is one, as a dish always is.
  for (const l of p.menuLines) {
    const dish = [l.itemName, l.matchedName];
    if (l.quantity > 1 && numberAskedOfDish(refs, fallbackText, l.from, dish, l.quantity)) {
      l.quantity = 1;
      refused += 1;
    }
    if (l.chatPrice !== null && numberAskedOfDish(refs, fallbackText, l.from, dish, l.chatPrice)) {
      l.chatPrice = null;
      refused += 1;
    }
  }
  p.entertainment = keep(p.entertainment, (e) => [e.said, e.name, e.time]);
  // SCRUM-1099 (D29): a show's time a step gave (`timeFrom`) is that step's: left out on its own when
  // the team only asked it ("Shall we do the bubble show at 15:10?"); the show the family asked stays.
  for (const e of p.entertainment) {
    if (e.timeFrom && asked(e.timeFrom, e.time)) {
      delete e.time;
      delete e.timeFrom;
    }
  }
  p.otherLines = keep(p.otherLines, (o) => [o.text]);

  const ev = p.event;
  for (const key of ["childName", "startTime", "endTime", "childAge", "whatsapp", "kidsFoodTime", "adultsFoodTime", "barServiceTime"] as const) {
    const kept = one(ev[key] as BeoAiSourced<string | number> | undefined);
    if (!kept) delete ev[key];
  }
  const kids = ev.numChildren?.value;
  if (ev.numChildren && !one(ev.numChildren, `${kids} kid`, `${kids} child`)) delete ev.numChildren;
  const adults = ev.numAdults?.value;
  if (ev.numAdults && !one(ev.numAdults, `${adults} adult`)) delete ev.numAdults;
  if (ev.eventDate && askedOf(ev.eventDate.from, [ev.eventDate.said, ev.eventDate.value], [ev.eventDate.said, ev.eventDate.value])) delete ev.eventDate;
  // SCRUM-1031: the expected extra guests (a count the family stated, `guestCountStated`; asked in a
  // question nobody answered, as a pasted text may) and a socks arrangement the team only asked
  // about. The word "socks" finds the question; only the arrangement's own words are a read-back
  // of the family's (the family naming socks before is no answer to "Shall we put the socks on
  // your bill?").
  for (const [key, words] of [["expectedExtraKids", ["kid", "child"]], ["expectedExtraAdults", ["adult"]]] as const) {
    const n = ev[key]?.value;
    if (ev[key] && !one(ev[key], ...words.flatMap((w) => [`${n} more ${w}`, `${n} extra ${w}`, `${n} ${w}`]))) delete ev[key];
  }
  if (ev.socks && askedOf(ev.socks.from, [ev.socks.note, "socks", "sock"], [ev.socks.note])) delete ev.socks;

  if (p.cake && asked(p.cake.from, p.cake.notes, p.cake.time)) p.cake = null;
  // SCRUM-1099: the cake's time a step gave, the same way.
  if (p.cake?.timeFrom && asked(p.cake.timeFrom, p.cake.time)) {
    p.cake.time = null;
    delete p.cake.timeFrom;
  }
  // SCRUM-1099 (D6): the adults' food the team only asked about ("Shall the adults have the same?") is not chosen.
  if (p.adultsMode && askedOf(p.adultsMode.from, [p.adultsMode.said], [p.adultsMode.said])) delete p.adultsMode;

  const d = p.details;
  d.bookingName = one(d.bookingName) ?? null;
  d.locationText = one(d.locationText) ?? null;
  d.requests = keep(d.requests, (r) => [r.text]);
  d.setup.readyBy = one(d.setup.readyBy) ?? null;
  d.setup.responsible = one(d.setup.responsible) ?? null;
  if (d.setup.notes) d.setup.notes = one(d.setup.notes) ?? null;
  d.setup.tasks = keep(d.setup.tasks, (t) => [t.itemLabel]);
  d.pos.name = one(d.pos.name) ?? null;
  d.pos.notes = one(d.pos.notes) ?? null;
  d.pos.items = keep(d.pos.items, (i) => [i.description]);
  d.timeline = keep(d.timeline, (t) => [t.label, t.time]);
  // SCRUM-1099 (D22, D23): an activity proposed, or words on a moment, from a step nobody agreed.
  if (d.activities) d.activities = keep(d.activities, (a) => [a.name, a.time]);
  if (d.stepWords) d.stepWords = keep(d.stepWords, (w) => [w.words, w.time]);
  if (d.kitchenNotes) d.kitchenNotes = one(d.kitchenNotes) ?? null;
  if (d.hosts) {
    const partyHost = one(d.hosts.partyHost);
    const entertainmentHost = one(d.hosts.entertainmentHost);
    d.hosts = { ...(partyHost ? { partyHost } : {}), ...(entertainmentHost ? { entertainmentHost } : {}) };
    if (!d.hosts.partyHost && !d.hosts.entertainmentHost) delete d.hosts;
  }
  return refused;
}

/**
 * SCRUM-1031: the expected extra guests and the socks arrangement belong to a party the till
 * settles (the editor's Event Info holds them for such a party alone, and the approval writes them
 * there alone): on any other event (a camp, a workshop) neither is proposed.
 */
export function withoutGuestsSocksOffParty(p: BeoAiProposal, eventType: string | null | undefined): void {
  if (isTillPartyEventType(eventType)) return;
  delete p.event.expectedExtraKids;
  delete p.event.expectedExtraAdults;
  delete p.event.socks;
}

// --- SCRUM-827: the rest of the BEO from the form's own read ------------------------------

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const heldText = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
/** The same words, case and spacing aside. */
const sameText = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && fold(a) === fold(b);

/**
 * The rest of the BEO a read gives, against what the BEO already holds (`existingData`, the
 * form as the editor sends it with the read):
 *   - the title is the app's own rule from the child's name and the age the text gave (else
 *     the form's name and the age the event holds), marked as the park's default, the rule's
 *     own value, never the text's words, and only for a birthday (the event's type, else the
 *     form's): a camp or a corporate event is not named after a child's birthday;
 *   - a setup task or a reminder the BEO already holds is not proposed again;
 *   - SCRUM-1099 (D22, D29; SCRUM-1050): the read's moments are placed once more against the
 *     times the BEO holds (its start, end, ready-by, food and drinks times and cake): at the
 *     BEO's own start, "Welcome, photos" is words on Guests arrive. None is a typed timeline row.
 *
 * SCRUM-1170: there is one read now, so nothing of a second, free-text read joins here.
 */
export function detailsFromFill(
  proposal: BeoAiProposal,
  input: {
    existingData: unknown;
    event: { childName?: string | null; kidTurningAge?: number | null; eventType?: string | null } | null;
  },
): BeoAiDetails {
  const existing = asRecord(input.existingData);
  const formEvent = asRecord(existing.event);
  const formSetup = asRecord(existing.setupPlan);
  const formPos = asRecord(existing.partyDetails);
  const details: BeoAiDetails = { ...proposal.details, setup: { ...proposal.details.setup }, pos: { ...proposal.details.pos } };

  const child = proposal.event.childName?.value ?? heldText(formEvent.childName) ?? input.event?.childName ?? null;
  const kind = input.event?.eventType ?? heldText(formEvent.eventType);
  // SCRUM-904: the age the text gives first, as the child's name is, so the title and the Age row
  // the approval writes never disagree; else the age the event holds.
  const age = proposal.event.childAge?.value ?? input.event?.kidTurningAge ?? null;
  const title = kind === "birthday" ? beoEventTitleOf(child, age) : null;
  details.title = title ? { value: title, from: { source: "default", at: null, line: null } } : null;

  const heldTasks = (Array.isArray(formSetup.simplifiedTasks) ? formSetup.simplifiedTasks : []).map((t) => heldText(asRecord(t).itemLabel));
  details.setup.tasks = proposal.details.setup.tasks.filter((t) => !heldTasks.some((h) => sameText(h, t.itemLabel)));
  const heldItems = (Array.isArray(formPos.items) ? formPos.items : []).map((i) => heldText(asRecord(i).description));
  details.pos.items = proposal.details.pos.items.filter((i) => !heldItems.some((h) => sameText(h, i.description)));
  details.requests = [...proposal.details.requests];
  details.timeline = [...proposal.details.timeline];

  const formKitchen = asRecord(existing.kitchenPlan);
  const heldTime = (v: unknown): string | null => {
    const t = heldText(v);
    return t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : null;
  };
  const held: StepHeld = {
    startTime: heldTime(formEvent.startTime),
    endTime: heldTime(formEvent.endTime),
    readyBy: heldTime(formSetup.readyBy),
    // The food and drinks times the form holds (the editor sends them with the read), so a step at
    // one of them is that moment's words.
    kidsFoodTime: heldTime(formEvent.kidsFoodTime),
    adultsFoodTime: heldTime(formEvent.adultsFoodTime),
    barServiceTime: heldTime(formEvent.barServiceTime),
    cakeTime: heldTime(formKitchen.cakeTime),
    cakeMode: heldText(formKitchen.cakeMode),
  };
  // The steps are placed on the proposal as it stands, with these details (a cake a step times is put back on it).
  const view: BeoAiProposal = { ...proposal, details };
  const proposed = details.activities ?? [];
  if (proposed.length > 0) details.activities = [];
  for (const a of proposed) placeStep({ time: a.time, label: a.name }, a.from, view, held);
  proposal.cake = view.cake;
  if (details.activities?.length === 0) delete details.activities;
  sortPlacedSteps(details);
  withoutActivityRepeats(view);
  return details;
}
