import { foldStepWords } from "./beoTimeline";

/**
 * THE SAME MOMENT (SCRUM-1096, BEO redesign story D3; BUILD_PLAN.md 2.2 points 6 and 8, 4.5; D22).
 *
 * One list for the programme: a moment is entered once. An activity added at the minute of a row
 * the BEO makes itself, and named like that row ("Birthday cake" at the cake's 16:00), is the same
 * moment: the Programme window offers to add its words to that row ("This is already 'Cake moment'
 * at 16:00") instead of making a second row, and the programme route refuses it
 * (`BEO_PROGRAMME_SAME_MOMENT`) unless the window says to keep it as its own activity. The same
 * words mark an older typed row that looks like a repeat of a row the BEO makes (D24).
 *
 * The words, in English, Thai and Russian (the park's three languages), are kept here and only
 * here; the approved board's list (`boards/C-Programme.dc.html`, `sameWords`) is their start. How a
 * word is matched, after case, spacing and punctuation are set aside (`foldStepWords`):
 *   - English and Russian: as a whole word or phrase ("bar" is not "Barbie"); a word ending in "*"
 *     is a stem and matches any word it begins ("arriv*" is "arrival", "торт*" is "торта");
 *   - Thai, written without spaces between words: anywhere in the name, unless a longer word that
 *     names something else begins with it ("บาร์" is not "บาร์บี้", Barbie; `THAI_NOT_FOLLOWED_BY`).
 * Only the minute decides which row: words alone never join an activity to a row at another time.
 */

/** The rows the BEO makes that are moments of their own, by the stored step's key (shared/beoTimeline.ts). */
export const SAME_MOMENT_KEYS = ["setup_ready", "guests_arrive", "bar_service", "kids_food", "adults_food", "cake", "party_end"] as const;
export type SameMomentKey = (typeof SAME_MOMENT_KEYS)[number];

export interface SameMomentWords {
  en: readonly string[];
  th: readonly string[];
  ru: readonly string[];
}

export const SAME_MOMENT_WORDS: Record<SameMomentKey, SameMomentWords> = {
  setup_ready: {
    en: ["setup", "set up", "decorat*"],
    th: ["จัดสถานที่", "ตกแต่ง", "จัดเตรียม"],
    ru: ["подготов*", "оформлен*", "декор*"],
  },
  guests_arrive: {
    en: ["arriv*", "welcome*", "guests come", "check in"],
    th: ["มาถึง", "ต้อนรับ", "แขกมา", "เช็คอิน"],
    ru: ["прибыт*", "встреч*", "приход*", "сбор гостей"],
  },
  bar_service: {
    en: ["drink*", "bar", "juice*", "lemonade*", "beverage*"],
    th: ["เครื่องดื่ม", "น้ำผลไม้", "บาร์"],
    ru: ["напит*", "сок*", "бар", "лимонад*"],
  },
  kids_food: {
    en: ["kids menu", "kids food", "kid s menu", "kids meal*", "children s menu", "children s food", "lunch", "pizza*"],
    th: ["อาหารเด็ก", "เมนูเด็ก", "อาหารกลางวัน", "พิซซ่า"],
    ru: ["детск* меню", "детск* еда", "обед*", "пицц*"],
  },
  adults_food: {
    en: ["adults menu", "adults food", "adult menu", "adult food", "adults meal*"],
    th: ["อาหารผู้ใหญ่", "เมนูผู้ใหญ่"],
    ru: ["взросл* меню", "меню для взрослых", "еда для взрослых", "взросл* еда"],
  },
  cake: {
    en: ["cake*", "candle*", "birthday song", "happy birthday"],
    th: ["เค้ก", "เป่าเทียน", "จุดเทียน", "เพลงวันเกิด", "สุขสันต์วันเกิด"],
    ru: ["торт*", "свеч*", "с днем рождения", "с днём рождения"],
  },
  party_end: {
    en: ["party ends", "party end", "end of the party", "goodbye*", "finish*", "farewell*"],
    th: ["จบงาน", "ปิดงาน", "เลิกงาน", "ลาก่อน"],
    ru: ["конец*", "окончан*", "заверш*", "прощан*", "до свидания"],
  },
};

const THAI = /\p{Script=Thai}/u;
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Thai has no spaces between words, so a Thai entry is found anywhere in a name; where a longer
 * word begins with it and names something else, the letters that follow are listed here and that
 * word is not a match: "บาร์" (bar) is not "บาร์บี้" (Barbie) nor "บาร์บีคิว" (barbecue), as the
 * English "bar" is not "Barbie".
 */
const THAI_NOT_FOLLOWED_BY: Readonly<Record<string, readonly string[]>> = { "บาร์": ["บี"] };

/** One entry of the word list as a matcher of a folded name. */
function matcherOf(entry: string): (folded: string) => boolean {
  if (THAI.test(entry)) {
    const thai = foldStepWords(entry).replace(/\s+/g, "");
    if (thai === "") return () => false;
    const not = THAI_NOT_FOLLOWED_BY[thai] ?? [];
    const pattern = new RegExp(`${escape(thai)}${not.length ? `(?!${not.map(escape).join("|")})` : ""}`, "u");
    return (folded) => pattern.test(folded.replace(/\s+/g, ""));
  }
  const words = entry
    .split(/\s+/)
    .map((word) => (word.endsWith("*") ? `${escape(foldStepWords(word.slice(0, -1)))}[\\p{L}\\p{M}\\p{N}]*` : escape(foldStepWords(word))))
    .filter(Boolean);
  const pattern = new RegExp(`(?:^| )${words.join(" ")}(?: |$)`, "u");
  return (folded) => pattern.test(folded);
}

const MATCHERS = Object.fromEntries(
  SAME_MOMENT_KEYS.map((key) => {
    const words = SAME_MOMENT_WORDS[key];
    return [key, [...words.en, ...words.th, ...words.ru].map(matcherOf)];
  }),
) as Record<SameMomentKey, Array<(folded: string) => boolean>>;

/**
 * The moment a stored step's key stands for: the key itself, or the list's moment for a dish's or
 * a drink's own serving time ("kids_food::grp:dessert" is the kids' menu). Null for a row that is
 * no moment of its own (a setup task, an old service block, an activity, a typed row).
 */
export function momentOfKey(key: string): SameMomentKey | null {
  const head = key.split("::")[0] ?? "";
  if (head !== key && !["kids_food", "adults_food", "bar_service"].includes(head)) return null;
  return (SAME_MOMENT_KEYS as readonly string[]).includes(head) ? (head as SameMomentKey) : null;
}

/** Whether these words name that moment ("Birthday cake", "เค้กวันเกิด", "Торт" name the cake). */
export function namesMoment(words: unknown, moment: SameMomentKey): boolean {
  const folded = foldStepWords(words);
  if (!folded) return false;
  return MATCHERS[moment].some((matches) => matches(folded));
}

/** One entry of the word list as a finder in the words as written (NFC), case aside. */
function finderOf(entry: string): RegExp | null {
  if (THAI.test(entry)) {
    const thai = entry.normalize("NFC").replace(/\s+/g, "");
    if (thai === "") return null;
    const not = THAI_NOT_FOLLOWED_BY[thai] ?? [];
    return new RegExp(`${escape(thai)}${not.length ? `(?!${not.map(escape).join("|")})` : ""}`, "u");
  }
  const words = entry
    .split(/\s+/)
    .map((word) => (word.endsWith("*") ? `${escape(foldStepWords(word.slice(0, -1)))}[\\p{L}\\p{M}\\p{N}]*` : escape(foldStepWords(word))))
    .filter(Boolean);
  if (words.length === 0) return null;
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${words.join("[^\\p{L}\\p{M}\\p{N}]+")}(?![\\p{L}\\p{M}\\p{N}])`, "iu");
}

const FINDERS = Object.fromEntries(
  SAME_MOMENT_KEYS.map((key) => {
    const words = SAME_MOMENT_WORDS[key];
    return [key, [...words.en, ...words.th, ...words.ru].map(finderOf).filter((f): f is RegExp => f !== null)];
  }),
) as Record<SameMomentKey, RegExp[]>;

/**
 * SCRUM-1099 (BEO redesign story G; D29): the moments these words name, each with where its
 * earliest word of the list stands in `text.normalize("NFC")`, first named first. AI Fill reads a
 * chat's timed step by it ("14:00 guests arrive, photos at the photo zone" names Guests arrive at
 * 0 to 13): the time goes to that moment's field, and the words around it onto that moment.
 */
export function momentWordsIn(text: unknown): Array<{ key: SameMomentKey; start: number; end: number }> {
  if (typeof text !== "string") return [];
  const words = text.normalize("NFC");
  const out: Array<{ key: SameMomentKey; start: number; end: number }> = [];
  for (const key of SAME_MOMENT_KEYS) {
    let best: { start: number; end: number } | null = null;
    for (const finder of FINDERS[key]) {
      const m = finder.exec(words);
      if (m && (best === null || m.index < best.start)) best = { start: m.index, end: m.index + m[0].length };
    }
    if (best) out.push({ key, ...best });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** A row the BEO makes, as the guard compares a name with it. */
export interface MomentRow {
  /** The row's stored keys: one, or each food and drink row joined at the minute. */
  keys: readonly string[];
  minuteOfDay: number | null;
  label: string;
  time: string | null;
}

/**
 * The row the BEO makes that these words at this minute are the same moment as, and the key of
 * it they name (in a joined food row: the one of its rows they name); null when none is. The rows
 * are taken in the order given (the list's), so the first one named wins.
 */
export function sameMomentOf<R extends MomentRow>(name: unknown, minuteOfDay: number | null, rows: readonly R[]): { row: R; key: string } | null {
  if (minuteOfDay === null) return null;
  for (const row of rows) {
    if (row.minuteOfDay !== minuteOfDay) continue;
    for (const key of row.keys) {
      const moment = momentOfKey(key);
      if (moment && namesMoment(name, moment)) return { row, key };
    }
  }
  return null;
}
