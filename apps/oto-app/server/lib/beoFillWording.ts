import { ACTIVITY_NOTE_MAX } from "@shared/beoActivityPeople";
import { BEO_AI_QUOTE_MAX, type BeoAiFrom, type BeoAiMenu, type BeoAiProposal, type BeoAiStepKey } from "@shared/beoAiFill";
import { chatClocksIn } from "@shared/beoClock";

/**
 * AI FILL'S WORDING (SCRUM-1127, the finishing pass of the BEO redesign; PART_ROUTES 19.8).
 *
 * Story G put every value of a chat in its own field (SCRUM-1099). Its staging proof left three
 * points of wording, which these guards settle after the model's answer, whatever the model or a
 * park's saved format did with the instruction that asks for the same. None of them moves a value:
 * a show stays a show (of the park's list or an outside company's), an activity an activity at its
 * time, words stay on their moment; nothing here adds a value, a row or a time, and nothing is sent.
 *
 *   (a) A short name. A show the park's list lacks and an activity of the chat's own are named as a
 *       host would say them ("Magician", "Face painting", "Bubble show"): a name over four words, or
 *       over 24 characters (Thai writes no spaces between words), keeps its leading words up to the
 *       first break (a bracket, a comma or a dash, a time, or a joining word such as "from", "by",
 *       "จาก", "от"), at most four, a leading "A", "An" or "The" aside; the rest of it leads the
 *       note. Nothing is dropped: a show the read named in short itself keeps in its note what the
 *       chat's words for it ("said") say beyond that name and the note. A name made here or by the
 *       read starts with a capital letter (SCRUM-1131, `capitalisedName`); a line kept as the
 *       family typed it does not change.
 *   (b) A note says only what its field does not. A part of a note (the parts are what "; " joins)
 *       that, with case, spacing, punctuation and joining words set aside, says nothing beyond its
 *       field's value is left out: the show's or activity's name and time (and "outside company" on a
 *       show the list lacks, never "outside" alone, which may say where); for words on a moment, its time and what Food & Drinks holds for it (the
 *       dishes of that menu, the cake's type and notes). So is a part that says nothing the note's
 *       earlier parts did not ("с 15:30 до 16:15; until 16:15"). A part that ends on its field's
 *       time said again loses that time and the words that only lead to it ("… performs at 15:00");
 *       a time that ends a range is the range's own and stays.
 *   (c) A quote from the line the value was read from. The "chat says" quote beside a show, an
 *       activity, words on a moment and the food, drinks and cake times story G places must show
 *       the value's telling words:
 *       its name's main word (its longest word, joining words aside) when the chat writes that
 *       word (for a show, else that of the chat's own words for it), else its time in any form the reader accepts ("16.30 น.", "3.30 pm", a range's
 *       start). A quote that does not is replaced by the one sentence of the chat's line that does
 *       (its clause when the sentence is too long to quote; of several holding the word, the one
 *       with the time too), and left out when none or several do: never a quote of another topic.
 *       A quote that holds them across several sentences is narrowed to the one that says it.
 */

/** A name over this many words, or over `SHORT_NAME_CHARS` characters, is shortened. */
export const SHORT_NAME_WORDS = 4;
export const SHORT_NAME_CHARS = 24;

/** Case and accents aside, character by character (no spacing folded), with where each character came from. */
function foldKeep(text: string): { text: string; at: number[] } {
  let out = "";
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const f = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (let k = 0; k < f.length; k += 1) at.push(i);
    out += f;
    i += ch.length;
  }
  return { text: out, at };
}
const fold = (text: string): string => foldKeep(text.normalize("NFC")).text.replace(/\s+/g, " ").trim();

/** Words that only join the words that matter ("at", "from", "the", "в", "с"), case and accents aside. */
const JOINING = new Set(
  [
    "a", "an", "the", "at", "in", "on", "of", "for", "from", "by", "with", "and", "to", "is", "are", "be", "will", "it", "its", "their",
    "his", "her", "him", "them", "then", "also", "please", "served", "serve", "serving", "starts", "start", "begins", "begin",
    "until", "till", "runs", "run", "time",
    "в", "во", "с", "со", "от", "до", "и", "на", "для", "к", "у", "по", "из",
    "เวลา", "และ",
  ].map(fold),
);
/** Thai joining words inside a run of Thai (it writes no spaces between words): taken out wherever they stand. */
const THAI_JOINING = ["เวลา", "นาฬิกา", "และ", "จาก", "โดย", "ของ"].map(fold);

/**
 * What the "Outside company" mark already says: the company's words, never "outside" on its own
 * ("outside", "ภายนอก" may say where a show is, which the mark does not).
 */
export const OUTSIDE_COMPANY_WORDS = [
  "an outside company", "outside company", "outside companies", "external company",
  "บริษัทภายนอก",
  "сторонней компании", "сторонняя компания", "внешней компании", "внешняя компания",
];
/** The cake moment's own words, and what each type of cake says of who brings it. */
const CAKE_WORDS = ["cake", "cakes", "เค้ก", "торт", "торта", "торты"];
const CAKE_SAID: Record<"INTERNAL" | "EXTERNAL", string[]> = {
  EXTERNAL: [
    "family", "families", "own", "guest", "guests", "parent", "parents", "client", "customer", "brings", "bring", "brought", "bringing",
    "ลูกค้า", "ครอบครัว", "นำมาเอง", "มาเอง", "นำมา", "นำ", "เอง",
    "свой", "своя", "своё", "свою", "семья", "семьи", "родители", "родителей", "гости", "гостей", "принесут", "приносят", "принесёт",
  ],
  INTERNAL: ["park", "venue", "house", "our", "ours", "ทางร้าน", "ร้าน", "สวนสนุก", "парк", "парка", "парком", "наш", "наша"],
};

const THAI = /\p{Script=Thai}/u;
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A field's value as a note is measured against: the words it holds and its times. */
export interface NoteField {
  names?: ReadonlyArray<string | null | undefined>;
  /** Words a mark says, taken out only whole ("outside company"): a word of them alone ("outside") is no part of them. */
  phrases?: ReadonlyArray<string>;
  times?: ReadonlyArray<string | null | undefined>;
}

const POSSESSIVE = /['’]s(?![\p{L}])/gu;
const wordsIn = (folded: string) => folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * What a part of a note says beyond its field: its own words and its other times ("16:15"),
 * joining words aside. The field's phrases are taken out whole ("pad thai", "outside company"),
 * then any word the field's value holds too ("ZZ TEST Magic Co" beside a name that holds it), and
 * a run of Thai the field's value holds (Thai writes no spaces between words).
 */
function contentOf(part: string, field: NoteField): string[] {
  const times = new Set((field.times ?? []).filter((t): t is string => !!t));
  let text = part.normalize("NFC");
  const other: string[] = [];
  for (const c of chatClocksIn(text).reverse()) {
    if (!times.has(c.time)) other.push(c.time);
    text = `${text.slice(0, c.start)} ${text.slice(c.end)}`;
  }
  let folded = ` ${fold(text).replace(POSSESSIVE, "")} `;
  const names = [...new Set((field.names ?? []).filter((n): n is string => !!n?.trim()).map((n) => fold(n).replace(POSSESSIVE, "")))];
  const phrases = (field.phrases ?? []).map(fold).filter(Boolean);
  for (const name of [...names, ...phrases].sort((a, b) => b.length - a.length)) {
    folded = THAI.test(name)
      ? folded.split(name).join(" ")
      : folded.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, "gu"), " ");
  }
  for (const j of THAI_JOINING) folded = folded.split(j).join(" ");
  const held = new Set(names.flatMap(wordsIn));
  const heldText = names.join(" | ");
  const words = wordsIn(folded).filter((w) => !JOINING.has(w) && !held.has(w) && !(THAI.test(w) && heldText.includes(w)));
  return [...words, ...other.reverse()];
}

/** Words that only lead to a time at the end of what comes before it ("performs at", "в", "from"). */
const LEADS_TO_TIME = /(?:^|[\s,;:]+)(?:at|from|в|во|с|со|performs?|performing|starts?|starting|begins?|beginning|runs|is|are|will|be|comes?|arrives?|served|serving)[\s,;:]*$/iu;
/** What may follow a time that ends a part: the Thai "น.", a closing bracket, a full stop. */
const AFTER_TIME = /^\s*(?:น\.?)?\s*(\))?\s*[.!]*\s*$/u;
/** A time that ends a range is the range's own ("с 15:30 до 16:15", "15:00-16:00", "14:00 ถึง 16:00"). */
const RANGE_BEFORE = /(?:[-–—]|(?<![\p{L}])(?:to|until|till|до)|ถึง)\s*$/iu;

/**
 * (b) A part of a note that ends on its field's own time said again ("… performs at 15:00", "… в
 * 16:00", "… เวลา 15.30 น.") without that time and the words that only lead to it; what comes
 * before stays as written. A part that ends on another time, or on a time that ends a range, is
 * as it was ("с 15:30 до 16:15" beside 15:30, "15:00-16:00 by …").
 */
export function withoutRestatedTime(part: string, times: ReadonlyArray<string | null | undefined>): string {
  const text = part.normalize("NFC");
  const clocks = chatClocksIn(text);
  const last = clocks[clocks.length - 1];
  if (!last || !times.includes(last.time)) return part;
  const after = AFTER_TIME.exec(text.slice(last.end));
  if (!after) return part;
  let head = text.slice(0, last.start);
  if (RANGE_BEFORE.test(head)) return part;
  for (;;) {
    const next = head.replace(LEADS_TO_TIME, "").replace(/เวลา\s*$/u, "");
    if (next === head) break;
    head = next;
  }
  head = head.replace(/[\s,;:\-–—]+$/u, "");
  if (after[1]) {
    // "Magician (15:00)": the bracket that held the time goes with it.
    if (!/\($/u.test(head)) return part;
    head = head.slice(0, -1).replace(/[\s,;:\-–—]+$/u, "");
  }
  return head.trim();
}

/**
 * (b) The note with each part that says nothing beyond its field's value (or beyond the note's
 * earlier parts) left out, and a part that ends on its field's time said again without that time
 * (`withoutRestatedTime`); null when nothing is left. A part is what "; " or a new line joins.
 */
export function noteBeyond(note: string | null | undefined, field: NoteField): string | null {
  const text = note?.trim();
  if (!text) return null;
  const said = new Set<string>();
  const kept: string[] = [];
  for (const whole of text.split(/\s*(?:;|\r?\n)\s*/u).map((p) => p.trim()).filter(Boolean)) {
    const part = withoutRestatedTime(whole, field.times ?? []);
    if (!part) continue;
    const content = contentOf(part, field);
    if (content.length === 0) continue;
    if (kept.length > 0 && content.every((w) => said.has(w))) continue;
    kept.push(part);
    for (const w of content) said.add(w);
  }
  return kept.length > 0 ? kept.join("; ") : null;
}

const ARTICLE = /^(?:a|an|the)\s+/iu;
/**
 * Where a name's description starts: a bracket, a quote that opens after a word (a closing one is
 * the name's own: "\"Bubble Magic\" show"), a comma or a dash, a time, a joining word (EN, RU), a
 * Thai one inside a run ("เวลา" only before a time: "ช่วงเวลา" is a word of its own). "runs" is a
 * break, "run" a name's word ("Fun run").
 */
const BREAKS = [
  /\s*[([]|\s+[«“"]|[,;:](?=\s|$)|\s[-–—/]\s|[–—]/gu,
  /(?<![\p{N}])\d{1,2}[:.]\d{2}(?![\p{N}])/gu,
  /(?<![\p{L}\p{M}\p{N}])(?:from|by|with|for|at|who|which|that|until|till|performs?|performing|performed|booked|hired|runs|organi[sz]ed|provided|starting|starts|begins|от|из|для|во?|со?|до)(?![\p{L}\p{M}\p{N}])/giu,
  /จาก|โดย|สำหรับ|เวลา(?=\s*\p{N})/gu,
];

/**
 * SCRUM-1131: a name AI Fill makes for a show or an activity (the short name the guard produces, or
 * the read's own short name) starts with a capital letter. The first letter only, by Unicode's case
 * rules ("фокусник" is "Фокусник"), leading digits, quotes and brackets skipped to it ("«фокусник»"
 * is "«Фокусник»"); a script without case (Thai) is untouched, and so is a name whose first word
 * holds a capital already ("Magician", "DJ set", "iPad games") or a letter with no single capital
 * ("ß"). A line kept as the family typed it never comes here.
 */
export function capitalisedName(name: string): string {
  const first = /\p{L}/u.exec(name);
  if (!first) return name;
  const at = first.index;
  const word = /^[\p{L}\p{M}]+/u.exec(name.slice(at))?.[0] ?? "";
  if (/[\p{Lu}\p{Lt}]/u.test(word)) return name;
  const letter = String.fromCodePoint(name.codePointAt(at)!);
  if (!/^\p{Ll}$/u.test(letter)) return name;
  const capital = letter.toUpperCase();
  if ([...capital].length !== 1) return name;
  return `${name.slice(0, at)}${capital}${name.slice(at + letter.length)}`;
}

/**
 * (a) The name a host would say, and the rest of it for the note: a name within four words and
 * 24 characters is as it was (`rest` null); a longer one keeps its leading words up to the first
 * break, at most four, a leading article aside, its first letter a capital (SCRUM-1131).
 */
export function shortNameOf(name: string): { name: string; rest: string | null } {
  const said = name.replace(/\s+/g, " ").trim();
  if (said.split(" ").length <= SHORT_NAME_WORDS && [...said].length <= SHORT_NAME_CHARS) return { name, rest: null };
  const body = said.replace(ARTICLE, "");
  // A break counts only after the name's first word of its own ("From 15:00 face painting by …" is
  // not "From"); in a run of Thai, after its first letter (Thai writes no spaces between words).
  const first = [...body.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].find((m) => /\p{L}/u.test(m[0]) && !JOINING.has(fold(m[0])));
  const start = first?.index ?? 0;
  const after = !first ? 1 : THAI.test(first[0]) ? start + 1 : start + first[0].length;
  let at = -1;
  for (const re of BREAKS) {
    for (const m of body.matchAll(re)) {
      const i = m.index ?? 0;
      if (i >= after) {
        if (at < 0 || i < at) at = i;
        break;
      }
    }
  }
  let head = (at > 0 ? body.slice(0, at) : body).replace(/[\s,;:\-–—/]+$/u, "").trim();
  let rest = at > 0 ? body.slice(at).trim() : "";
  const words = head.split(" ");
  if (words.length > SHORT_NAME_WORDS) {
    // At most four words, never ending on a joining word ("Fun run around", not "Fun run around the").
    let keep = SHORT_NAME_WORDS;
    while (keep > 1 && JOINING.has(fold(words[keep - 1]!).replace(/[^\p{L}\p{N}]+/gu, ""))) keep -= 1;
    head = words.slice(0, keep).join(" ");
    rest = [words.slice(keep).join(" "), rest].filter(Boolean).join(" ");
  }
  rest = rest.replace(/^[\s,;:\-–—/]+/u, "").trim();
  if (!/\p{L}/u.test(head) || head === said) return { name, rest: null };
  return { name: capitalisedName(head), rest: rest || null };
}

const clipNote = (text: string): string => (text.length <= ACTIVITY_NOTE_MAX ? text : `${text.slice(0, ACTIVITY_NOTE_MAX - 1).trimEnd()}…`);

/** The rest of a long name leading the note; once, when one already holds the other. */
function joinNote(rest: string | null, note: string | null): string | null {
  if (!rest) return note;
  if (!note) return clipNote(rest);
  if (fold(note).includes(fold(rest))) return note;
  if (fold(rest).includes(fold(note))) return clipNote(rest);
  return clipNote(`${rest}; ${note}`);
}

/**
 * (b) then (a) then (b) for a show the park's list lacks or an activity of the chat's own: the note
 * measured against the name as the chat gave it, the short name, the rest of the name leading the
 * note, measured again against the short name.
 */
export function namedWording(item: { name: string; time?: string | null; note?: string | null; outsideCompany?: boolean }): { name: string; note: string | null } {
  const phrases = item.outsideCompany ? OUTSIDE_COMPANY_WORDS : [];
  const times = item.time ? [item.time] : [];
  let note = noteBeyond(item.note, { names: [item.name], phrases, times });
  const short = shortNameOf(item.name);
  if (short.rest) note = noteBeyond(joinNote(short.rest, note), { names: [short.name], phrases, times });
  return { name: short.name, note };
}

/**
 * (a) What the chat's own words for a show (`said`, its quote) say beyond the short name the read
 * gave it, its note and its time, for the note to keep: the rest after that name when the words
 * start with it ("Magician ZZ TEST" is "ZZ TEST"), else the rest of their own short name when that
 * name says nothing more ("A magician from ZZ TEST Magic Co" is "from ZZ TEST Magic Co"), else the
 * words whole (another language's name: nothing is dropped); null when they say nothing more.
 */
export function saidBeyondName(said: string | null | undefined, name: string, note: string | null | undefined, time: string | null | undefined): string | null {
  const words = said?.replace(/\s+/g, " ").trim();
  if (!words || fold(words) === fold(name)) return null;
  if (noteBeyond(words, { names: [name, note], phrases: OUTSIDE_COMPANY_WORDS, times: time ? [time] : [] }) === null) return null;
  const saidWords = words.replace(ARTICLE, "").split(" ");
  const nameWords = name.replace(/\s+/g, " ").trim().replace(ARTICLE, "").split(" ");
  if (nameWords.length < saidWords.length && nameWords.every((w, i) => fold(w) === fold(saidWords[i]!))) {
    return saidWords.slice(nameWords.length).join(" ").replace(/^[\s,;:\-–—/]+/u, "") || null;
  }
  const cut = shortNameOf(words);
  if (cut.rest && noteBeyond(cut.name, { names: [name] }) === null) return cut.rest;
  return words;
}

/** The dishes of a menu, as the review names them. */
type Dishes = Partial<Record<BeoAiMenu, ReadonlyArray<string | null | undefined>>>;

/** What Food & Drinks holds for a moment the BEO makes, which words on that moment need not say again. */
export function momentField(key: BeoAiStepKey, time: string, p: Pick<BeoAiProposal, "menuLines" | "setMenu" | "cake" | "event">, dishes: Dishes = {}): NoteField {
  const of = (menu: BeoAiMenu) => [...p.menuLines.filter((l) => l.menu === menu).flatMap((l) => [l.itemName, l.matchedName]), ...(dishes[menu] ?? [])];
  switch (key) {
    case "kids_food":
      return { names: [...of("kids"), ...(p.setMenu?.choices ?? []).flatMap((c) => [c.option, c.said])], times: [time, p.event.kidsFoodTime?.value] };
    case "adults_food":
      return { names: of("adults"), times: [time, p.event.adultsFoodTime?.value] };
    case "bar_service":
      return { names: of("bar"), times: [time, p.event.barServiceTime?.value] };
    case "cake": {
      const mode = p.cake?.mode;
      return { names: [...CAKE_WORDS, ...(mode === "INTERNAL" || mode === "EXTERNAL" ? CAKE_SAID[mode] : []), p.cake?.notes], times: [time, p.cake?.time] };
    }
    default:
      return { times: [time] };
  }
}

/** The longest word of a name or words that is no joining word and no time: what its quote must show (folded). */
export function mainWordOf(text: string | null | undefined): string | null {
  if (!text?.trim()) return null;
  let rest = text.normalize("NFC");
  for (const c of chatClocksIn(rest).reverse()) rest = `${rest.slice(0, c.start)} ${rest.slice(c.end)}`;
  let best: string | null = null;
  for (const w of wordsIn(fold(rest).replace(POSSESSIVE, ""))) {
    if (!/\p{L}/u.test(w) || JOINING.has(w) || [...w].length < 3) continue;
    if (!best || [...w].length > [...best].length) best = w;
  }
  return best;
}

/**
 * The sentences of a chat's line, each on its own (a list's mark aside). Thai ends a sentence with
 * a space, never a full stop: a full stop after Thai is an abbreviation ("16.30 น.", "12 ธ.ค.").
 */
export function chatSentencesOf(text: string): string[] {
  return text
    .normalize("NFC")
    .split(/\r?\n+/u)
    .flatMap((l) => l.split(/(?<=[!?…]|(?<!\p{Script=Thai})\.)\s+(?=\S)/u))
    .map((s) => s.replace(/^[\s\-–—•*·]+/u, "").replace(/\s+/g, " ").trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

const timeIn = (text: string, time: string) => chatClocksIn(text).find((c) => c.time === time) ?? null;
/** Where a folded word stands in a text, as the text's own positions. */
function wordIn(text: string, word: string): { start: number; end: number } | null {
  const f = foldKeep(text);
  const i = f.text.indexOf(word);
  if (i < 0) return null;
  const start = f.at[i]!;
  const last = f.at[i + word.length - 1]!;
  return { start, end: last + (text.codePointAt(last)! > 0xffff ? 2 : 1) };
}

/** A sentence as a quote: whole when it fits, else the clause that holds the place, else the words around it. */
function quoteOfSentence(sentence: string, place: { start: number; end: number } | null): string {
  const one = sentence.replace(/\s+/g, " ").trim();
  if (one.length <= BEO_AI_QUOTE_MAX) return one;
  const at = place ?? { start: 0, end: 0 };
  let from = 0;
  for (const m of one.slice(0, at.start).matchAll(/[,;]\s*|:\s+/g)) from = (m.index ?? 0) + m[0].length;
  const stop = /[,;]|:\s/.exec(one.slice(at.end));
  const clause = one.slice(from, stop ? at.end + stop.index : one.length).trim();
  if (clause.length >= 12 && clause.length <= BEO_AI_QUOTE_MAX) return clause;
  const room = BEO_AI_QUOTE_MAX - 2;
  let start = Math.max(0, at.start - Math.floor((room - (at.end - at.start)) / 2));
  const end = Math.min(one.length, start + room);
  start = Math.max(0, end - room);
  return `${start > 0 ? "…" : ""}${one.slice(start, end).trim()}${end < one.length ? "…" : ""}`;
}

/**
 * (c) The quote to show beside a value: the given one when it shows the value's telling words
 * (narrowed to its one sentence that does), else the one sentence of the chat's line that does,
 * else none (null). With no line to read, or nothing to tell the value by, the quote as given.
 */
export function quoteFromItsLine(
  quote: string | null | undefined,
  value: { time?: string | null; words?: string | null; said?: string | null },
  lineText: string | null | undefined,
): string | null {
  const given = quote?.trim() || null;
  if (!lineText?.trim()) return given;
  const line = lineText.normalize("NFC");
  // The main word only when the chat writes it (the model's English for a Thai or Russian chat is
  // no word of the chat's): the value's own, else that of the chat's words for it (`said`, a show's);
  // else the time, in whichever form the chat writes it.
  const inLine = (main: string | null) => (main && foldKeep(line).text.includes(main) ? main : null);
  const word = inLine(mainWordOf(value.words)) ?? inLine(mainWordOf(value.said));
  const time = value.time?.trim() || null;
  if (!word && !time) return given;
  const tells = (s: string) => (word ? foldKeep(s).text.includes(word) : !!timeIn(s, time!));
  /** Of several sentences, the one that tells; when the word tells several, the one with the time too. */
  const oneOf = (sentences: string[]): string | null => {
    const telling = sentences.filter(tells);
    if (telling.length === 1) return telling[0]!;
    if (telling.length > 1 && word && time) {
      const both = telling.filter((s) => !!timeIn(s, time));
      if (both.length === 1) return both[0]!;
    }
    return null;
  };
  const placeIn = (s: string) => (word ? wordIn(s, word) : null) ?? (time ? timeIn(s, time) : null);
  if (given && tells(given)) {
    const parts = chatSentencesOf(given.replace(/^…|…$/gu, ""));
    if (parts.length <= 1) return given;
    const one = oneOf(parts);
    return one ? quoteOfSentence(one, placeIn(one)) : given;
  }
  const one = oneOf(chatSentencesOf(line));
  return one ? quoteOfSentence(one, placeIn(one)) : null;
}

/** `from` with the quote (c) gives it: a new object, never the one another value shares. */
function requoted(from: BeoAiFrom, value: { time?: string | null; words?: string | null; said?: string | null }, lineOf: (from: BeoAiFrom) => string | null | undefined): BeoAiFrom {
  if (!from.quote) return from;
  const quote = quoteFromItsLine(from.quote, value, lineOf(from));
  if (quote === from.quote) return from;
  const next: BeoAiFrom = { ...from };
  if (quote) next.quote = quote;
  else delete next.quote;
  return next;
}

/**
 * The three guards on a proposal, after the question rule (SCRUM-1035) and every rule of placing:
 * (b) and (a) on the shows the park's list lacks and on the activities (a show of the list keeps
 * the list's name; only its note is measured), (b) on the words on each moment (a moment's words
 * that say nothing beyond its field are left out), then (c) on the quotes of what story G places:
 * the shows (and the step that gave one its time), the activities, the words, the kids', adults'
 * and bar times and the step that gave the cake its time. `lineOf` gives the text of the line a value
 * names (null when unknown: the quote stays as it is). `dishes`: a menu's dishes the proposal's
 * lines do not hold (Load into Editor's read).
 */
export function withProgrammeWording(p: BeoAiProposal, lineOf: (from: BeoAiFrom) => string | null | undefined, opts: { dishes?: Dishes } = {}): void {
  for (const e of p.entertainment) {
    const listed = !!e.templateId && !e.notInCatalogue;
    // A show the list lacks named in short by the read: what the chat's words for it say beyond that
    // name and its note leads the note, so nothing of them is dropped.
    const note = listed ? e.note : joinNote(saidBeyondName(e.said, e.name, e.note, e.time), e.note?.trim() || null);
    const named = listed ? { name: e.name, note: noteBeyond(e.note, { names: [e.name, e.said], times: [e.time] }) } : namedWording({ name: e.name, time: e.time, note, outsideCompany: true });
    e.name = named.name;
    if (named.note) e.note = named.note;
    else delete e.note;
  }
  const d = p.details;
  for (const a of d.activities ?? []) {
    const named = namedWording({ name: a.name, time: a.time, note: a.note });
    a.name = named.name;
    if (named.note) a.note = named.note;
    else delete a.note;
  }
  if (d.stepWords) {
    d.stepWords = d.stepWords.flatMap((w) => {
      const words = noteBeyond(w.words, momentField(w.key, w.time, p, opts.dishes));
      return words ? [{ ...w, words }] : [];
    });
    if (d.stepWords.length === 0) delete d.stepWords;
  }

  // (c) on the values story G places: a time a step gave (`timeFrom`) is that step's line's to show,
  // never the show's own line's.
  for (const e of p.entertainment) {
    e.from = requoted(e.from, { time: e.timeFrom ? null : e.time, words: e.name, said: e.said }, lineOf);
    if (e.timeFrom) e.timeFrom = requoted(e.timeFrom, { time: e.time }, lineOf);
  }
  for (const a of d.activities ?? []) a.from = requoted(a.from, { time: a.time, words: a.name }, lineOf);
  for (const w of d.stepWords ?? []) w.from = requoted(w.from, { time: w.time, words: w.words }, lineOf);
  for (const key of ["kidsFoodTime", "adultsFoodTime", "barServiceTime"] as const) {
    const v = p.event[key];
    if (v) p.event[key] = { ...v, from: requoted(v.from, { time: v.value }, lineOf) };
  }
  if (p.cake?.timeFrom) p.cake.timeFrom = requoted(p.cake.timeFrom, { time: p.cake.time }, lineOf);
}
