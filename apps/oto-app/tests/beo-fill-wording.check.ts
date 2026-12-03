// seed: none: no database, no server, no browser, no model. Not a Playwright file.
//
// SCRUM-1127 (the BEO record's finishing pass, part 3; PART_ROUTES 19.8): AI Fill's wording. The
// staging proof of SCRUM-1099 placed every value in its own field and left three points of wording,
// guarded here after the model's answer (server/lib/beoFillWording.ts), as pure functions:
//
//   (a) a show or activity is named as a host would say it ("Magician"), the rest of the chat's
//       sentence leading its note, nothing dropped;
//   (b) a note (and words on a moment) says only what its field does not;
//   (c) the "chat says" quote is the line the value was read from, or none: never another topic.
//
// SCRUM-1131 (the owner's ruling of 3 December 2026): a name AI Fill makes for a show or an
// activity, the short name the guard produces or the read's own, starts with a capital letter;
// a line kept as the family typed it is not changed.
//
// The examples are the ten invented ZZ TEST chats of AI_FILL_TEN_CHATS.md (English, Thai and
// Russian, as the park's chats are) and what staging gave for them on 2 December 2026
// (docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats/after-summary.json). Nothing about where a value
// goes changes, which the last checks pin. Every model answer here is scripted.
//
// Run from apps/oto-app: npx tsx tests/beo-fill-wording.check.ts
import assert from "node:assert/strict";
import {
  BeoFillSchema,
  BUILT_IN_BEO_PARSING_ADVICE,
  requiredFieldsBlock,
  type BeoFill,
} from "../server/lib/aiFill";
import {
  CONVERSATION_SHAPE,
  beoCatalogueSystemBlock,
  placedFromFill,
  resolveCatalogueAnswer,
  type BeoCatalogue,
  type TranscriptRef,
} from "../server/lib/beoCatalogueFill";
import {
  SHORT_NAME_CHARS,
  SHORT_NAME_WORDS,
  capitalisedName,
  chatSentencesOf,
  mainWordOf,
  momentField,
  namedWording,
  noteBeyond,
  quoteFromItsLine,
  shortNameOf,
  withProgrammeWording,
  withoutRestatedTime,
} from "../server/lib/beoFillWording";
import { chatClocksIn } from "../shared/beoClock";
import { emptyBeoAiDetails, type BeoAiFrom, type BeoAiProposal } from "../shared/beoAiFill";

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
};

// The ten chats' texts, word for word (AI_FILL_TEN_CHATS.md section 1; a new line where the doc writes " / ").
const C01 =
  "Hi! ZZ TEST confirmation for Mila's 6th birthday party on Saturday 12 December, 14:00 to 17:00. 15 kids and 10 adults. Drinks at 14:30. Kids' menu at 14:45. A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00. One child is allergic to peanuts. The family brings their own cake, cake at 16:00. Thank you!";
const C02 =
  "ZZ TEST booking for Noah, turning 7, Saturday 12 December 14:00-17:00, 12 kids and 8 adults. Kids: pizza and fries at 15:00. The adults have their own menu: pad thai and spring rolls, served at 15:30. Bar for the parents 15:00-17:00. Piñata at 16:15. Park cake at 16:30.";
const C03 =
  "ยืนยันงานวันเกิด ZZ TEST น้องมีนา ครบ 5 ขวบ วันเสาร์ที่ 12 ธันวาคม เวลา 14.00-17.00 น. เด็ก 12 คน ผู้ใหญ่ 8 คน\n- เครื่องดื่มเสิร์ฟ 14.30 น.\n- อาหารเด็กเสิร์ฟ 15.00 น.\n- โชว์มายากลจากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง) 15.30 น.\n- เป่าเค้ก 16.30 น. ลูกค้านำเค้กมาเอง\n- มีเด็กแพ้กุ้ง 1 คน";
const C04 =
  "Подтверждение ZZ TEST: день рождения Саши, 7 лет, суббота 12 декабря, с 14:00 до 17:00. 10 детей и 6 взрослых. Напитки в 14:30. Детское меню в 15:00. Аниматор от сторонней компании «ZZ TEST Весёлые Друзья» с 15:30 до 16:15. Торт свой, выносим в 16:30. У одного ребёнка аллергия на орехи.";
const C05 =
  "ZZ TEST plan for Leo's party, Saturday 12 December:\n14:00 guests arrive, photos at the photo zone\n14:30 drinks served\n15:00 kids' food\n15:45 bubble show\n16:15 cake and candles (park cake)\n16:45 goody bags and goodbye\n17:00 party ends";
const C06 =
  "Update for ZZ TEST Ava's party (Saturday 12 December, 14:00-17:00): drinks at 3.30 pm please, the kids' lunch at 15:00 and the adults' food at 15:30. Cake at 16:00 as planned, the family's own cake.";
const C07 =
  "สรุปงาน ZZ TEST น้องภูผา วันที่ 12 ธ.ค. 14:00-17:00 เด็ก 15 คน ผู้ใหญ่ 10 คน อาหารเด็ก 14:30 บาร์เครื่องดื่มผู้ใหญ่ 15:00-16:30 ระบายสีหน้า 15:30 ล่าสมบัติ 16:00 เค้กของทางร้าน 16:30 มีเด็กแพ้นมวัว 1 คน";
const C08 =
  "ZZ TEST: праздник Марка, 12 декабря, 14:00–17:00, 12 детей, 10 взрослых. Детям пицца и картошка фри в 15:00. Взрослым отдельное меню: паста и салат Цезарь, подать в 15:30. Бар 15:00-17:00. Фокусник от внешней компании в 16:00. Пиньята в 16:30. Торт от парка в 16:45.";
const C09 =
  "Team: Would you like the bubble show at 15:00 for Zoe's party?\nFamily: Yes please!\nTeam: Great. Shall we also serve drinks at 14:30?\nTeam: ZZ TEST summary: Saturday 12 December 14:00-17:00, 10 kids, 6 adults, kids' food at 15:30, cake at 16:30 (the family brings it).";
const C10 =
  "ZZ TEST final confirmation, Ella turns 8, Saturday 12 December 14:00-17:00, 14 kids, 9 adults.\nGuests arrive 14:00, welcome drinks for the kids right away.\nKids' menu at 14:45, please no nuts in anything: one boy has a severe nut allergy.\nFace painting 15:00-16:00 by an outside company (ZZ TEST Paint Studio).\nTreasure hunt at 16:15.\nPark cake at 16:30.\nBar for the adults from 14:00.";

/** Whether the shortened name and its rest hold every word of the name (an article aside): nothing dropped. */
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !["a", "an", "the"].includes(w));
const keepsEveryWord = (before: string, after: { name: string; rest: string | null }) => {
  const kept = new Set(wordsOf(`${after.name} ${after.rest ?? ""}`));
  return wordsOf(before).every((w) => kept.has(w));
};

const AT = "2026-12-02T13:40:00.000Z";
const team1 = (quote?: string): BeoAiFrom => ({ source: "team", at: AT, line: 1, ...(quote ? { quote } : {}) });
const emptyProposal = (): BeoAiProposal => ({
  package: null, addOns: [], setMenu: null, menuLines: [], entertainment: [], otherLines: [], event: {}, cake: null, deposit: null,
  details: emptyBeoAiDetails(),
});
const pasted = (text: string): TranscriptRef[] => [{ line: 1, id: "pasted", source: "team", at: AT, ruling: false, text }];
const lineOf = (text: string) => (from: BeoAiFrom) => (from.line === 1 ? text : null);

// --- The clock the guards read times with --------------------------------------------------------

await check("the clock reads every time a chat writes, in the forms the reader accepts, and no date, amount or count", () => {
  assert.deepEqual(chatClocksIn("Drinks at 14:30, the show 15:00-16:00, cake 16.30 น., bar at 3.30 pm").map((c) => c.time), ["14:30", "15:00", "16:00", "16:30", "15:30"]);
  assert.deepEqual(chatClocksIn("с 15:30 до 16:15").map((c) => c.time), ["15:30", "16:15"]);
  assert.deepEqual(chatClocksIn("Saturday 12.12.2026, 15 kids, a deposit of 3.000 baht").map((c) => c.time), [], "a date, a count and an amount are no time");
  assert.deepEqual(chatClocksIn("2 apples and 6 adults").map((c) => c.time), []);
  const text = "เป่าเค้ก 16.30 น. ลูกค้านำเค้กมาเอง";
  const [one] = chatClocksIn(text);
  assert.equal(text.slice(one!.start, one!.end), "16.30 น.", "where it stands, its Thai unit with it");
});

// --- (a) A short name --------------------------------------------------------------------------------

await check("(a) SCRUM-1131: the capital first letter: the first letter only, by Unicode case rules; no case, a capital already or a mixed word as it was (EN, TH, RU)", () => {
  for (const [name, want] of [
    // English: the first letter only.
    ["magician", "Magician"], ["face painting", "Face painting"], ["bubble show by ZZ TEST", "Bubble show by ZZ TEST"],
    // Russian: by Unicode's case rules.
    ["фокусник", "Фокусник"], ["аниматор", "Аниматор"], ["мыльное шоу", "Мыльное шоу"], ["ёлка", "Ёлка"],
    // Leading digits, quotes and brackets are skipped to the first letter.
    ["2 clowns", "2 Clowns"], ['"bubble magic" show', '"Bubble magic" show'], ["(magic) show", "(Magic) show"], ["«фокусник»", "«Фокусник»"],
    ["éclair tower", "Éclair tower"], ["éclair tower", "Éclair tower"], ["\u{10428}\u{10437}", "\u{10400}\u{10437}"],
    // Thai and other scripts without case are untouched.
    ["มายากล", "มายากล"], ["โชว์มายากล", "โชว์มายากล"], ["ระบายสีหน้า 15.30 น.", "ระบายสีหน้า 15.30 น."], ["マジック", "マジック"],
    // A name already capitalised, all capitals or mixed is left exactly as it is.
    ["Magician", "Magician"], ["Фокусник", "Фокусник"], ["DJ set", "DJ set"], ["BUBBLE SHOW", "BUBBLE SHOW"], ["iPad games", "iPad games"], ["eBike tour", "eBike tour"],
    // No letter: nothing to capitalise; no single capital for the letter: as it was.
    ["", ""], ["15:00", "15:00"], ["ßpiel", "ßpiel"],
  ] as const) assert.equal(capitalisedName(name), want, name);
});

await check("(a) SCRUM-1131: a short name AI Fill makes starts with a capital; a line kept as the family typed it does not change (EN, TH, RU)", () => {
  // The guard's own short name, from words in lower case.
  assert.deepEqual(shortNameOf("a magician from an outside company (ZZ TEST Magic Co) performs at 15:00"), { name: "Magician", rest: "from an outside company (ZZ TEST Magic Co) performs at 15:00" });
  assert.deepEqual(shortNameOf("фокусник от внешней компании"), { name: "Фокусник", rest: "от внешней компании" });
  assert.deepEqual(shortNameOf("กิจกรรมระบายสีหน้าสำหรับเด็กทุกคน"), { name: "กิจกรรมระบายสีหน้า", rest: "สำหรับเด็กทุกคน" }, "Thai has no capital");
  assert.deepEqual(namedWording({ name: "fun run for every child at the end of the party", time: "16:00", note: null }), { name: "Fun run", note: "for every child at the end of the party" });
  // The conversation's read: its short name starts with a capital; the chat's words for a show it
  // gave no name are the family's line as typed (SCRUM-903), and so is a name that only repeats them.
  const catalogue: BeoCatalogue = { packages: [], setMenus: [], entertainment: [], food: [] };
  const text = "And could we book a magic show? A magician from ZZ TEST Magic Co at 15:00. Фокусник в 16:00. iPad games at 16:30.";
  const p = resolveCatalogueAnswer(
    {
      entertainment: [
        { templateId: null, said: "a magic show", line: 1 },
        { templateId: null, name: "magician", said: "A magician from ZZ TEST Magic Co", outsideCompany: true, time: "15:00", line: 1 },
        { templateId: null, name: "фокусник", said: "Фокусник", outsideCompany: true, time: "16:00", line: 1 },
        { templateId: null, name: "iPad games", said: "iPad games at 16:30", time: "16:30", line: 1 },
        { templateId: null, name: "bubble show", said: "bubble show", line: 1 },
      ],
    },
    catalogue,
    pasted(text),
  );
  withProgrammeWording(p, lineOf(text));
  assert.deepEqual(p.entertainment.map((e) => [e.name, e.said]), [
    ["a magic show", "a magic show"],
    ["Magician", "A magician from ZZ TEST Magic Co"],
    ["Фокусник", "Фокусник"],
    ["iPad games", "iPad games at 16:30"],
    ["bubble show", "bubble show"],
  ]);
  // The form read's short names (Load into Editor): the model's own, so they start with a capital.
  const fill: BeoFill = { shows: [
    { name: "magician", time: "15:00", outsideCompany: true },
    { name: "โชว์มายากล", time: "15:30", outsideCompany: true },
    { name: "аниматор", time: "16:00" },
    { name: "DJ set", time: "16:30" },
  ] };
  const placed = placedFromFill(fill, {});
  assert.deepEqual(placed.shows.map((s) => s.name), ["Magician", "โชว์มายากล", "Аниматор", "DJ set"]);
  // An activity of the chat's own keeps the chat's words as typed when they are short already.
  assert.deepEqual(namedWording({ name: "goody bags and goodbye", time: "16:45", note: null }), { name: "goody bags and goodbye", note: null });
});

await check("(a) SCRUM-1131: a read's name that only repeats the chat's words, spacing and punctuation aside, is the family's line as typed; a capital the family typed is theirs (EN, TH, RU)", () => {
  const catalogue: BeoCatalogue = { packages: [], setMenus: [], entertainment: [], food: [] };
  const text = "And could we book a magic show? A bubble show, please! фокусник! «мыльное шоу» Magician at 15:00. โชว์มายากล";
  const p = resolveCatalogueAnswer(
    {
      entertainment: [
        // The chat's words with the question mark, the comma or the quotes the read left off its name.
        { templateId: null, name: "a magic show", said: "a magic show?", line: 1 },
        { templateId: null, name: "a bubble show", said: "A bubble show,", line: 1 },
        { templateId: null, name: "фокусник", said: "фокусник!", line: 1 },
        { templateId: null, name: "мыльное шоу", said: "«мыльное шоу»", line: 1 },
        // The family typed the capital: the read's lower case takes it.
        { templateId: null, name: "magician", said: "Magician", time: "15:00", line: 1 },
        { templateId: null, name: "โชว์มายากล", said: "โชว์มายากล", line: 1 },
      ],
    },
    catalogue,
    pasted(text),
  );
  withProgrammeWording(p, lineOf(text));
  assert.deepEqual(p.entertainment.map((e) => e.name), ["a magic show", "A bubble show", "фокусник", "мыльное шоу", "Magician", "โชว์มายากล"]);
});

await check("(a) the staging proof's magician: the chat's whole sentence becomes \"Magician\", the rest its note's lead (EN)", () => {
  // The model's name on staging (README step 03b) and in the ten chats' run (C01).
  for (const [name, rest] of [
    ["A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00", "from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00"],
    ["A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)", "from an outside company (ZZ TEST Magic Co, the family booked him themselves)"],
  ] as const) {
    const short = shortNameOf(name);
    assert.deepEqual(short, { name: "Magician", rest });
    assert.ok(keepsEveryWord(name, short), "nothing is dropped");
  }
});

await check("(a) Thai and Russian names are cut at their joining word: โชว์มายากล, Аниматор, Фокусник (TH, RU)", () => {
  assert.deepEqual(shortNameOf("โชว์มายากลจากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง)"), { name: "โชว์มายากล", rest: "จากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง)" });
  assert.deepEqual(shortNameOf("Аниматор от сторонней компании «ZZ TEST Весёлые Друзья»"), { name: "Аниматор", rest: "от сторонней компании «ZZ TEST Весёлые Друзья»" });
  // Four words, but over 24 characters: "Magician from an outside company".
  assert.deepEqual(shortNameOf("Фокусник от внешней компании"), { name: "Фокусник", rest: "от внешней компании" });
});

await check("(a) a name over the limit keeps its leading words up to a break, at most four; a short one is as it was", () => {
  assert.deepEqual(shortNameOf("Face painting 15:00-16:00 by an outside company"), { name: "Face painting", rest: "15:00-16:00 by an outside company" }, "a time is a break");
  assert.deepEqual(shortNameOf("Goody bags and goodbye for every child at the door"), { name: "Goody bags and goodbye", rest: "for every child at the door" });
  assert.deepEqual(shortNameOf("Drinks and a toast for the parents"), { name: "Drinks and a toast", rest: "for the parents" });
  assert.deepEqual(shortNameOf("Big bubble and foam party extravaganza"), { name: "Big bubble and foam", rest: "party extravaganza" }, "no break: the first four words");
  assert.deepEqual(shortNameOf("กิจกรรมระบายสีหน้าสำหรับเด็กทุกคน"), { name: "กิจกรรมระบายสีหน้า", rest: "สำหรับเด็กทุกคน" }, "a Thai run over the limit, at สำหรับ");
  assert.deepEqual(shortNameOf("From 15:00 face painting by ZZ TEST Paint Studio"), { name: "From 15:00 face painting", rest: "by ZZ TEST Paint Studio" }, "a break counts after the name's first word of its own");
  for (const name of ["Magician", "Face painting", "Bubble show", "Pinata", "goody bags and goodbye", "Treasure hunt", "ล่าสมบัติ", "ระบายสีหน้า", "Пиньята", "Фокусник"]) {
    assert.deepEqual(shortNameOf(name), { name, rest: null }, `${name} stays`);
  }
  assert.equal(SHORT_NAME_WORDS, 4);
  assert.equal(SHORT_NAME_CHARS, 24);
});

await check("(a) a break is a word of its own: a Thai เวลา only before a time, \"run\" a name's word, a closing quote the name's (TH, EN, RU)", () => {
  assert.deepEqual(shortNameOf("ช่วงเวลาถ่ายรูปกับมาสคอตสำหรับเด็กทุกคน"), { name: "ช่วงเวลาถ่ายรูปกับมาสคอต", rest: "สำหรับเด็กทุกคน" }, "เวลา inside ช่วงเวลา is no break");
  assert.deepEqual(shortNameOf("โชว์มายากล เวลา 15.30 น. จากบริษัทภายนอก"), { name: "โชว์มายากล", rest: "เวลา 15.30 น. จากบริษัทภายนอก" }, "เวลา before a time is");
  assert.deepEqual(shortNameOf("Fun run for every child at the end of the party"), { name: "Fun run", rest: "for every child at the end of the party" });
  assert.deepEqual(shortNameOf("Fun run around the play zone"), { name: "Fun run around", rest: "the play zone" }, "four words at most, never ending on a joining word");
  assert.deepEqual(shortNameOf("Face painting runs from 15:00 to 16:00 by ZZ TEST Paint Studio"), { name: "Face painting", rest: "runs from 15:00 to 16:00 by ZZ TEST Paint Studio" }, "\"runs\" is a break");
  assert.deepEqual(shortNameOf('"Bubble Magic" show by ZZ TEST Co for the kids'), { name: '"Bubble Magic" show', rest: "by ZZ TEST Co for the kids" });
  assert.deepEqual(shortNameOf("Аниматор «ZZ TEST Весёлые Друзья» от сторонней компании"), { name: "Аниматор", rest: "«ZZ TEST Весёлые Друзья» от сторонней компании" }, "a quote that opens after a word is a break");
  for (const name of ["Fun run for every child at the end of the party", "Fun run around the play zone", '"Bubble Magic" show by ZZ TEST Co for the kids']) {
    assert.ok(keepsEveryWord(name, shortNameOf(name)), `nothing is dropped: ${name}`);
  }
});

await check("(a) a show the read named in short keeps the chat's other words for it in its note (EN, RU)", () => {
  const catalogue: BeoCatalogue = { packages: [], setMenus: [], entertainment: [], food: [] };
  const text = "Kids' pizza at 15:00. A magician from ZZ TEST Magic Co performs at 15:00. Фокусник ZZ TEST в 16:00. Мыльное шоу в 16:30.";
  const p = resolveCatalogueAnswer(
    {
      entertainment: [
        { templateId: null, name: "Magician", said: "A magician from ZZ TEST Magic Co performs at 15:00", outsideCompany: true, time: "15:00", line: 1 },
        { templateId: null, name: "Фокусник", said: "Фокусник ZZ TEST", outsideCompany: true, time: "16:00", line: 1 },
        { templateId: null, name: "Мыльное шоу", said: "мыльное шоу", outsideCompany: true, time: "16:30", line: 1 },
      ],
    },
    catalogue,
    pasted(text),
  );
  withProgrammeWording(p, lineOf(text));
  assert.deepEqual(p.entertainment.map((e) => [e.name, e.note ?? null]), [
    ["Magician", "from ZZ TEST Magic Co"],
    ["Фокусник", "ZZ TEST"],
    ["Мыльное шоу", null],
  ], "the company the chat names is in the note: never only in the quote");
});

await check("(a, b) the staging run of 3 December: a note that ends on its show's time said again loses it; a range's end stays; the read's short name starts with a capital (EN, TH, RU)", () => {
  const catalogue: BeoCatalogue = { packages: [], setMenus: [], entertainment: [], food: [] };
  const text = [
    "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00.",
    "Аниматор от сторонней компании «ZZ TEST Весёлые Друзья» с 15:30 до 16:15.",
    "Фокусник от внешней компании в 16:00.",
    "โชว์มายากล (ZZ TEST เมจิกโชว์) 16.30 น.",
  ].join(" ");
  const p = resolveCatalogueAnswer(
    {
      entertainment: [
        { templateId: null, name: "magician", said: "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00", outsideCompany: true, time: "15:00", line: 1 },
        { templateId: null, name: "аниматор", said: "Аниматор от сторонней компании «ZZ TEST Весёлые Друзья» с 15:30 до 16:15", outsideCompany: true, time: "15:30", line: 1 },
        { templateId: null, name: "фокусник", said: "Фокусник от внешней компании в 16:00", outsideCompany: true, time: "16:00", line: 1 },
        { templateId: null, name: "มายากล", said: "โชว์มายากล (ZZ TEST เมจิกโชว์) 16.30 น.", outsideCompany: true, time: "16:30", line: 1 },
      ],
    },
    catalogue,
    pasted(text),
  );
  withProgrammeWording(p, lineOf(text));
  // SCRUM-1131: the read's "magician" is "Magician" (it kept the model's lower case before); Thai has no capital.
  assert.deepEqual(p.entertainment.map((e) => [e.name, e.time ?? null, e.note ?? null]), [
    ["Magician", "15:00", "from an outside company (ZZ TEST Magic Co, the family booked him themselves)"],
    ["Аниматор", "15:30", "от сторонней компании «ZZ TEST Весёлые Друзья» с 15:30 до 16:15"],
    ["Фокусник", "16:00", null],
    ["มายากล", "16:30", "โชว์มายากล (ZZ TEST เมจิกโชว์)"],
  ]);
  assert.ok(p.entertainment.every((e) => e.notInCatalogue && e.outsideCompany), "each stays an outside company's show");
  // The guard alone: the field's own time at the end goes with the words that only lead to it.
  for (const [note, times, want] of [
    ["from ZZ TEST Magic Co performs at 15:00", ["15:00"], "from ZZ TEST Magic Co"],
    ["Bubble show at 3 pm.", ["15:00"], "Bubble show"],
    ["Magician (15:00)", ["15:00"], "Magician"],
    ["Фокусник ZZ TEST в 16:00", ["16:00"], "Фокусник ZZ TEST"],
    ["ZZ TEST เมจิกโชว์ เวลา 15.30 น.", ["15:30"], "ZZ TEST เมจิกโชว์"],
    ["ZZ TEST เมจิกโชว์เวลา15.30น.", ["15:30"], "ZZ TEST เมจิกโชว์"],
    ["Starts at 15:00!", ["15:00"], ""],
    // A range's end, a time inside the words and another time are the note's own.
    ["с 15:30 до 16:15", ["15:30"], "с 15:30 до 16:15"],
    ["Face painting 15:00 - 16:00", ["16:00"], "Face painting 15:00 - 16:00"],
    ["14:00 ถึง 16:00", ["16:00"], "14:00 ถึง 16:00"],
    ["Bring a table near the stage at 15:00 (ZZ TEST)", ["15:00"], "Bring a table near the stage at 15:00 (ZZ TEST)"],
    ["until 17:00", ["15:00"], "until 17:00"],
  ] as const) assert.equal(withoutRestatedTime(note, times), want, note);
  // A short line of the chat's own is its words as typed: its case is not changed (a free line keeps
  // the family's words, SCRUM-903); only a name AI Fill makes starts with a capital (SCRUM-1131).
  assert.deepEqual(namedWording({ name: "goody bags and goodbye", time: "16:45", note: null }), { name: "goody bags and goodbye", note: null });
});

// --- (b) A note says only what its field does not ------------------------------------------------

await check("(b) \"outside\" on its own may say where: only the company's words are what the Outside company mark says (EN, TH, RU)", () => {
  assert.deepEqual(namedWording({ name: "Bubble show", time: "15:45", note: "outside", outsideCompany: true }), { name: "Bubble show", note: "outside" });
  assert.deepEqual(namedWording({ name: "โชว์ฟองสบู่", time: "15:45", note: "ภายนอก", outsideCompany: true }), { name: "โชว์ฟองสบู่", note: "ภายนอก" });
  assert.deepEqual(namedWording({ name: "Bubble show", time: "15:45", note: "by an outside company", outsideCompany: true }), { name: "Bubble show", note: null });
  assert.deepEqual(namedWording({ name: "โชว์ฟองสบู่", time: "15:45", note: "จากบริษัทภายนอก", outsideCompany: true }), { name: "โชว์ฟองสบู่", note: null });
  assert.deepEqual(namedWording({ name: "Шоу мыльных пузырей", time: "15:45", note: "от сторонней компании", outsideCompany: true }), { name: "Шоу мыльных пузырей", note: null });
});

await check("(b) a show's note that says its name or its time again is left out (EN, TH, RU)", () => {
  // C01: the note is a piece of the name the model gave.
  assert.equal(noteBeyond("ZZ TEST Magic Co, the family booked him themselves", { names: ["A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)"], times: ["15:00"] }), null);
  // C08: "Magician from an outside company at 16:00" beside that name at 16:00.
  assert.equal(noteBeyond("Фокусник от внешней компании в 16:00", { names: ["Фокусник от внешней компании"], times: ["16:00"] }), null);
  // C03: the customer hired it, which the name says.
  assert.equal(noteBeyond("ลูกค้าจ้างเอง", { names: ["โชว์มายากลจากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง)"], times: ["15:30"] }), null);
  assert.equal(noteBeyond("โชว์มายากล เวลา 15.30 น.", { names: ["โชว์มายากล"], times: ["15:30"] }), null, "the Thai time as written");
  for (const note of ["at 15:00", "15:00", "3 pm", "Starts at 15:00!"]) assert.equal(noteBeyond(note, { names: ["Magician"], times: ["15:00"] }), null, note);
});

await check("(b) a part that says nothing beyond the note's earlier parts is left out; one that says more stays (RU, EN)", () => {
  // C04: the model's "с 15:30 до 16:15" and the reader's "until 16:15" say the same end.
  assert.equal(noteBeyond("с 15:30 до 16:15; until 16:15", { names: ["Аниматор от сторонней компании «ZZ TEST Весёлые Друзья»"], times: ["15:30"] }), "с 15:30 до 16:15");
  // C10: the end, and who runs it, beyond the name and the start.
  assert.equal(
    noteBeyond("15:00-16:00 by an outside company (ZZ TEST Paint Studio)", { names: ["Face painting", "outside company"], times: ["15:00"] }),
    "15:00-16:00 by an outside company (ZZ TEST Paint Studio)",
  );
  assert.equal(noteBeyond("by an outside company", { names: ["Face painting", "an outside company"], times: ["15:00"] }), null, "the Outside company mark says it");
  assert.equal(noteBeyond("Bring a table near the stage", { names: ["Magician"], times: ["15:00"] }), "Bring a table near the stage");
});

await check("(b) words on a moment that only say what Food & Drinks holds for it are left out (EN, TH, RU)", () => {
  const p = emptyProposal();
  p.menuLines = [
    { menu: "kids", itemName: "pizza", quantity: 1, productCode: null, matchedName: null, notInMenu: true, chatPrice: null, from: team1() },
    { menu: "kids", itemName: "fries", quantity: 1, productCode: null, matchedName: null, notInMenu: true, chatPrice: null, from: team1() },
    { menu: "adults", itemName: "pad thai", quantity: 1, productCode: null, matchedName: null, notInMenu: true, chatPrice: null, from: team1() },
    { menu: "adults", itemName: "spring rolls", quantity: 1, productCode: null, matchedName: null, notInMenu: true, chatPrice: null, from: team1() },
  ];
  p.event.kidsFoodTime = { value: "15:00", from: team1() };
  // C02: the dishes on the food moments.
  assert.equal(noteBeyond("pizza and fries", momentField("kids_food", "15:00", p)), null);
  assert.equal(noteBeyond("pad thai and spring rolls", momentField("adults_food", "15:30", p)), null);
  // C02's drinks keep what is left of the model's step: it says more than the bar's time.
  assert.equal(noteBeyond("parents starts (until 17:00)", momentField("bar_service", "15:00", p)), "parents starts (until 17:00)");
  // The family's cake: C06, C09 (EN), Thai and Russian.
  p.cake = { mode: "EXTERNAL", notes: null, time: "16:30", from: team1() };
  for (const words of ["family's own cake", "brought by the family", "ลูกค้านำมาเอง", "торт свой"]) assert.equal(noteBeyond(words, momentField("cake", "16:30", p)), null, words);
  // C04's "brought out" (carried out) and C03's "candle blowing" say more.
  assert.equal(noteBeyond("brought out", momentField("cake", "16:30", p)), "brought out");
  assert.equal(noteBeyond("candle blowing", momentField("cake", "16:30", p)), "candle blowing");
  assert.equal(noteBeyond("со свечами", momentField("cake", "16:30", p)), "со свечами");
  // The park's cake: C08's "from the park".
  p.cake = { mode: "INTERNAL", notes: null, time: "16:45", from: team1() };
  assert.equal(noteBeyond("from the park", momentField("cake", "16:45", p)), null);
  assert.equal(noteBeyond("ของทางร้าน", momentField("cake", "16:45", p)), null, "the shop's (Thai)");
  // Words of their own stay: C05, C10.
  assert.equal(noteBeyond("photos at the photo zone", momentField("guests_arrive", "14:00", p)), "photos at the photo zone");
  assert.equal(noteBeyond("welcome drinks for the kids right away", momentField("guests_arrive", "14:00", p)), "welcome drinks for the kids right away");
});

await check("(b) then (a): the note is measured against the chat's name, then the rest of the name leads it (EN, TH, RU)", () => {
  assert.deepEqual(
    namedWording({ name: "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)", time: "15:00", note: "ZZ TEST Magic Co, the family booked him themselves", outsideCompany: true }),
    { name: "Magician", note: "from an outside company (ZZ TEST Magic Co, the family booked him themselves)" },
  );
  assert.deepEqual(
    namedWording({ name: "โชว์มายากลจากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง)", time: "15:30", note: "ลูกค้าจ้างเอง", outsideCompany: true }),
    { name: "โชว์มายากล", note: "จากบริษัทภายนอก (ZZ TEST เมจิกโชว์ ลูกค้าจ้างเอง)" },
  );
  assert.deepEqual(
    namedWording({ name: "Аниматор от сторонней компании «ZZ TEST Весёлые Друзья»", time: "15:30", note: "с 15:30 до 16:15; until 16:15", outsideCompany: true }),
    { name: "Аниматор", note: "от сторонней компании «ZZ TEST Весёлые Друзья»; с 15:30 до 16:15" },
  );
  // C08: the note said the name and the time again; the rest of the name says "from an outside company".
  assert.deepEqual(
    namedWording({ name: "Фокусник от внешней компании", time: "16:00", note: "Фокусник от внешней компании в 16:00", outsideCompany: true }),
    { name: "Фокусник", note: null },
    "the rest only says what the Outside company mark says",
  );
  assert.deepEqual(namedWording({ name: "Фокусник от внешней компании", time: "16:00", note: null }), { name: "Фокусник", note: "от внешней компании" }, "an activity with no mark keeps it");
  assert.deepEqual(namedWording({ name: "Face painting", time: "15:00", note: "15:00-16:00 by an outside company (ZZ TEST Paint Studio)", outsideCompany: true }), {
    name: "Face painting",
    note: "15:00-16:00 by an outside company (ZZ TEST Paint Studio)",
  }, "C10 as it was");
});

// --- (c) The quote is the line the value was read from -------------------------------------------

await check("(c) C09: the cake's words quoted \"Family: Yes please!\": the summary's clause with 16:30 instead (EN)", () => {
  assert.equal(quoteFromItsLine("Family: Yes please!", { time: "16:30", words: "brought by the family" }, C09), "cake at 16:30 (the family brings it).");
});

await check("(c) C10: Guests arrive's words quoted the message's first line: the line that says them instead (EN)", () => {
  assert.equal(
    quoteFromItsLine("ZZ TEST final confirmation, Ella turns 8, Saturday 12 December 14:00-17:00, 14 kids, 9 adults.", { time: "14:00", words: "welcome drinks for the kids right away" }, C10),
    "Guests arrive 14:00, welcome drinks for the kids right away.",
  );
  assert.equal(
    quoteFromItsLine("ZZ TEST booking for Noah, turning 7, Saturday 12 December 14:00-17:00, 12 kids and 8 adults.", { time: "15:30", words: "pad thai and spring rolls" }, C02),
    "The adults have their own menu: pad thai and spring rolls, served at 15:30.",
    "C02's adults' dishes",
  );
});

await check("(c) the model's English words beside a Thai or Russian chat: the line with the time instead (TH, RU)", () => {
  assert.equal(
    quoteFromItsLine("ยืนยันงานวันเกิด ZZ TEST น้องมีนา ครบ 5 ขวบ วันเสาร์ที่ 12 ธันวาคม เวลา 14.00-17.00 น. เด็ก 12 คน ผู้ใหญ่ 8 คน - เครื่อ…", { time: "16:30", words: "candle blowing" }, C03),
    "เป่าเค้ก 16.30 น. ลูกค้านำเค้กมาเอง",
  );
  assert.equal(
    quoteFromItsLine("Подтверждение ZZ TEST: день рождения Саши, 7 лет, суббота 12 декабря, с 14:00 до 17:00. 10 детей и 6 взрослых. Напитки…", { time: "16:30", words: "brought out" }, C04),
    "Торт свой, выносим в 16:30.",
  );
  const head = "ZZ TEST: праздник Марка, 12 декабря, 14:00–17:00, 12 детей, 10 взрослых. Детям пицца и картошка фри в 15:00. Взрослым о…";
  assert.equal(quoteFromItsLine(head, { time: "15:30", words: "pasta and Caesar salad" }, C08), "Взрослым отдельное меню: паста и салат Цезарь, подать в 15:30.");
  assert.equal(quoteFromItsLine(head, { time: "15:00", words: "pizza and french fries" }, C08), "Детям пицца и картошка фри в 15:00.", "a quote holding it among other sentences is narrowed to its own");
});

await check("(c) a quote that shows its value stands; none or several lines that could: no quote, never another topic", () => {
  assert.equal(quoteFromItsLine("guests arrive, photos at the photo zone", { time: "14:00", words: "photos at the photo zone" }, C05), "guests arrive, photos at the photo zone");
  assert.equal(quoteFromItsLine("ล่าสมบัติ", { time: "16:00", words: "ล่าสมบัติ" }, C07), "ล่าสมบัติ");
  assert.equal(quoteFromItsLine("Kids: pizza and fries at 15:00.", { time: "15:00", words: "pizza and fries" }, C02), "Kids: pizza and fries at 15:00.");
  assert.equal(quoteFromItsLine("Bar for the parents 15:00-17:00.", { time: "15:00", words: "parents starts (until 17:00)" }, C02), "Bar for the parents 15:00-17:00.", "a range's start is the time");
  assert.equal(quoteFromItsLine("the adults' food at 15:30", { time: "15:30" }, C06), "the adults' food at 15:30");
  // C08 writes 15:00 in two sentences (the kids' food and the bar): which one cannot be told.
  assert.equal(quoteFromItsLine("Family: Yes please!", { time: "15:00", words: "ZZ words the chat never writes" }, C08), null);
  assert.equal(quoteFromItsLine("Family: Yes please!", { time: "18:00" }, C09), null, "no line holds it");
  // The bar's 12-hour time: the clause that writes it.
  assert.equal(quoteFromItsLine("Cake at 16:00 as planned, the family's own cake.", { time: "15:30", words: "drinks" }, C06), "drinks at 3.30 pm please");
  assert.equal(quoteFromItsLine("anything", { time: "15:00" }, null), "anything", "no line to read: as it was");
  assert.equal(quoteFromItsLine("anything", {}, C02), "anything", "nothing to tell the value by: as it was");
});

await check("(c) a show named in short in another language: the chat's own words for it tell its quote (RU)", () => {
  const ru = "Детям пицца в 15:00. Бар 15:00-17:00. Фокусник от внешней компании в 15:00.";
  const said = "Фокусник от внешней компании";
  assert.equal(quoteFromItsLine(said, { time: "15:00", words: "Magician", said }, ru), said, "the chat's words for the show stand, though three sentences hold 15:00");
  assert.equal(quoteFromItsLine("Бар 15:00-17:00.", { time: "15:00", words: "Magician", said }, ru), "Фокусник от внешней компании в 15:00.", "another topic's quote: the show's own sentence");
  const p = emptyProposal();
  p.entertainment = [{ templateId: null, name: "Magician", said, quantity: 1, chatPrice: null, notInCatalogue: true, time: "15:00", outsideCompany: true, from: team1(said) }];
  withProgrammeWording(p, lineOf(ru));
  assert.equal(p.entertainment[0]!.from.quote, said);
  assert.equal(p.entertainment[0]!.note, said, "the chat's words in its own language stay with the show");
});

await check("(c) the main word is the longest word that is no joining word or time; the sentences are the line's own", () => {
  assert.equal(mainWordOf("A magician from an outside company"), "magician");
  assert.equal(mainWordOf("welcome drinks for the kids right away"), "welcome");
  assert.equal(mainWordOf("at 15:00"), null);
  assert.equal(mainWordOf("Piñata"), "pinata", "accents aside");
  assert.deepEqual(chatSentencesOf(C09).slice(1, 4), ["Family: Yes please!", "Team: Great.", "Shall we also serve drinks at 14:30?"]);
  assert.deepEqual(chatSentencesOf(C03).slice(-2), ["เป่าเค้ก 16.30 น. ลูกค้านำเค้กมาเอง", "มีเด็กแพ้กุ้ง 1 คน"], "a list's mark aside");
});

// --- On a proposal: the three in order, nothing placed elsewhere ----------------------------------

/** Where each value is: its kind, its key, its time and whether it is listed or outside (never its words). */
const placesOf = (p: BeoAiProposal) => ({
  shows: p.entertainment.map((e) => [e.templateId, e.notInCatalogue, e.outsideCompany ?? false, e.time ?? null, e.said]),
  activities: (p.details.activities ?? []).map((a) => a.time),
  stepWordKeys: (p.details.stepWords ?? []).map((w) => [w.key, w.time]),
  times: [p.event.kidsFoodTime?.value, p.event.adultsFoodTime?.value, p.event.barServiceTime?.value, p.cake?.time, p.cake?.mode],
  timeline: p.details.timeline.length,
});

await check("C01 on a proposal: the outside magician named \"Magician\" with the rest as its note; its place unchanged", () => {
  const p = emptyProposal();
  const said = "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)";
  p.entertainment = [{
    templateId: null, name: said, said, quantity: 1, chatPrice: null, notInCatalogue: true, time: "15:00", outsideCompany: true,
    note: "ZZ TEST Magic Co, the family booked him themselves", from: team1(said),
  }];
  p.event.barServiceTime = { value: "14:30", from: team1("Drinks at 14:30.") };
  const before = placesOf(p);
  withProgrammeWording(p, lineOf(C01));
  assert.deepEqual(placesOf(p), before, "the same show, outside, at 15:00; nothing else moved");
  assert.equal(p.entertainment[0]!.name, "Magician");
  assert.equal(p.entertainment[0]!.note, "from an outside company (ZZ TEST Magic Co, the family booked him themselves)");
  assert.equal(p.entertainment[0]!.from.quote, said, "the quote shows the magician: it stands");
  assert.equal(p.event.barServiceTime.from.quote, "Drinks at 14:30.");
});

await check("C09 and C10 on a proposal: the family's cake words left out, Guests arrive's quote its own line; a show of the list keeps its name", () => {
  const c09 = emptyProposal();
  c09.cake = { mode: "EXTERNAL", notes: null, time: "16:30", from: team1() };
  c09.entertainment = [{ templateId: "ent-zz-bubble", name: "Bubble show from the park's list, a long one", said: "the bubble show", quantity: 1, chatPrice: null, notInCatalogue: false, time: "15:00", from: team1("Team: Would you like the bubble show at 15:00 for Zoe's party?") }];
  c09.details.stepWords = [{ key: "cake", time: "16:30", words: "brought by the family", from: team1("Family: Yes please!") }];
  withProgrammeWording(c09, lineOf(C09));
  assert.equal(c09.details.stepWords, undefined, "only what the cake's type says: no words");
  assert.equal(c09.entertainment[0]!.name, "Bubble show from the park's list, a long one", "the park's list names its own show");

  const c10 = emptyProposal();
  c10.details.stepWords = [{ key: "guests_arrive", time: "14:00", words: "welcome drinks for the kids right away", from: team1("ZZ TEST final confirmation, Ella turns 8, Saturday 12 December 14:00-17:00, 14 kids, 9 adults.") }];
  c10.details.activities = [{ name: "Treasure hunt", time: "16:15", from: team1("Treasure hunt") }];
  const shared = team1("Treasure hunt at 16:15.");
  c10.event.kidsFoodTime = { value: "14:45", from: shared };
  const before = placesOf(c10);
  withProgrammeWording(c10, lineOf(C10));
  assert.deepEqual(placesOf(c10), before);
  assert.equal(c10.details.stepWords?.[0]?.from.quote, "Guests arrive 14:00, welcome drinks for the kids right away.");
  assert.equal(c10.details.activities?.[0]?.from.quote, "Treasure hunt", "its own words: it stands");
  assert.equal(c10.event.kidsFoodTime.from.quote, "Kids' menu at 14:45, please no nuts in anything: one boy has a severe nut allergy.");
  assert.equal(shared.quote, "Treasure hunt at 16:15.", "a from another value shares is never changed in place");
});

await check("an activity of the chat's own gets a short name and the rest as its note; one with no line keeps its quote", () => {
  const p = emptyProposal();
  p.details.activities = [
    { name: "Goody bags and goodbye for every child at the door", time: "16:45", from: team1("16:45 Goody bags and goodbye for every child at the door") },
    { name: "Piñata", time: "16:30", from: { source: "team", at: AT, line: null, quote: "ZZ quote of an unknown line" } },
  ];
  withProgrammeWording(p, () => null);
  assert.deepEqual(p.details.activities?.map((a) => [a.name, a.time, a.note ?? null, a.from.quote]), [
    ["Goody bags and goodbye", "16:45", "for every child at the door", "16:45 Goody bags and goodbye for every child at the door"],
    ["Piñata", "16:30", null, "ZZ quote of an unknown line"],
  ]);
});

await check("the conversation's read: a show's short name is asked for (\"name\") and read, its chat words stay its quote", () => {
  const catalogue: BeoCatalogue = { packages: [], setMenus: [], entertainment: [], food: [] };
  const p = resolveCatalogueAnswer(
    {
      entertainment: [
        { templateId: null, name: "Magician", said: "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)", outsideCompany: true, time: "15:00", note: "ZZ TEST Magic Co, the family booked him themselves", line: 1 },
        { templateId: null, said: "Аниматор от сторонней компании «ZZ TEST Весёлые Друзья»", outsideCompany: true, time: "15:30-16:15", note: "с 15:30 до 16:15", line: 1 },
      ],
    },
    catalogue,
    pasted(C01),
  );
  assert.deepEqual(p.entertainment.map((e) => [e.name, e.said]), [
    ["Magician", "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)"],
    ["Аниматор от сторонней компании «ZZ TEST Весёлые Друзья»", "Аниматор от сторонней компании «ZZ TEST Весёлые Друзья»"],
  ], "the model's short name when it gives one; else the chat's words, which the guard shortens");
  withProgrammeWording(p, lineOf(C01));
  assert.deepEqual(p.entertainment.map((e) => [e.name, e.note ?? null]), [
    ["Magician", "ZZ TEST Magic Co, the family booked him themselves"],
    ["Аниматор", "от сторонней компании «ZZ TEST Весёлые Друзья»; с 15:30 до 16:15"],
  ]);
  // The ask, in the conversation's rules and in the keys the app requires.
  const block = beoCatalogueSystemBlock(catalogue, { conversation: true });
  assert.match(block, /"name" is the show's short name, what a host would call it/);
  assert.ok(requiredFieldsBlock(CONVERSATION_SHAPE).includes("\n- catalogue.entertainment[].name: the show's short name"), "named in the required fields");
});

await check("the form read asks for a short name and a note beyond it; Load into Editor's placed shows and activities read the same", () => {
  assert.match(BUILT_IN_BEO_PARSING_ADVICE, /its name is the short name a host would call it \("Magician", "Face painting", "Bubble show"\), at most four words/);
  assert.ok(requiredFieldsBlock(BeoFillSchema).includes("\n- shows[].name: the show's or act's short name, what a host would call it"), "named in the required fields");
  assert.ok(requiredFieldsBlock(BeoFillSchema).includes("never its name or its time again"));
  const fill: BeoFill = {
    event: { startTime: "14:00", endTime: "17:00" },
    kitchenPlan: { kidsMenu: [{ itemName: "pizza", quantity: 1 }, { itemName: "fries", quantity: 1 }], cakeMode: "EXTERNAL", cakeTime: "16:00" },
    shows: [{ name: "A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves)", time: "15:00", outsideCompany: true, note: "ZZ TEST Magic Co, the family booked him themselves" }],
    timeline: [
      { time: "15:00", label: "Kids' food: pizza and fries" },
      { time: "16:00", label: "Cake (family's own cake)" },
      { time: "16:45", label: "Goody bags and goodbye for every child at the door" },
    ],
  };
  const placed = placedFromFill(fill, {});
  assert.deepEqual(placed.shows, [{ name: "Magician", time: "15:00", outsideCompany: true, note: "from an outside company (ZZ TEST Magic Co, the family booked him themselves)" }]);
  assert.deepEqual(placed.activities, [{ name: "Goody bags and goodbye", time: "16:45", note: "for every child at the door" }]);
  assert.deepEqual(placed.stepWords, [], "the dishes and the family's cake say nothing beyond Food & Drinks");
  assert.deepEqual(placed.times, { kidsFoodTime: "15:00", cakeTime: "16:00" }, "the times in their fields, as before");
});

if (failed.length > 0) {
  console.log(`\nbeo-fill-wording: ${checks} passed, ${failed.length} FAILED: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-fill-wording: ${checks} checks passed`);
