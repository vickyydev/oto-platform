// seed: none: no database, no server, no browser, no model. Not a Playwright file.
//
// SCRUM-1099 (BEO redesign story G, its reads: G1 and G2; BUILD_PLAN.md 2.5, D6, D8, D22, D23,
// D28, D29): AI Fill puts times and outside shows in their place.
//
//   SCRUM-1170: the form read (G1) and its instructions went with the one read: its five checks,
//      and the two that held what a second read filled where the first left a field empty, are
//      gone with it. The read's own structure is held by tests/beo-fill-engine.check.ts.
//   The clock: a plain time, the start of a range (its end kept), Thai and Russian ranges, a
//      12-hour time where asked; never a guess.
//   G2, the resolver: a time given bare ("barServiceTime": "15:30") or as a range is read; a show
//      an outside company runs is never matched to the park's list (never on the POS bill), its
//      range's end in its words; every timed step is put in its place — its time into its own
//      empty field (the drinks, a menu, the cake, a show, the setup), its other words on the
//      moment the BEO makes, a moment of its own an activity proposal — and none is a typed
//      timeline row; a step the team only asked about moves nothing (SCRUM-1035 kept); "Same as
//      kids" only when the chat says so.
//
// Every model answer here is scripted: no model key is used, nothing is recorded.
//
// Run from apps/oto-app: npx tsx tests/beo-fill-times.check.ts
import assert from "node:assert/strict";
import {
  joinWords,
  placeStep,
  resolveCatalogueAnswer,
  stepWordsBeside,
  withoutUnansweredQuestions,
  type BeoCatalogue,
  type TranscriptRef,
} from "../server/lib/beoCatalogueFill";
import { chatClockOf } from "../shared/beoClock";
import { momentWordsIn } from "../shared/beoSameMoment";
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

const BUBBLE = "ent-zz-bubble";
const FACE = "ent-zz-face";
const CATALOGUE: BeoCatalogue = {
  packages: [],
  setMenus: [],
  entertainment: [
    { id: BUBBLE, name: "Bubble show", category: "show", durationMinutes: 30, price: 550000, unit: null, priceIsFrom: false },
    { id: FACE, name: "Face painting", category: "activity", durationMinutes: 60, price: 300000, unit: null, priceIsFrom: false },
  ],
  food: [],
};
const AT = "2026-12-02T09:00:00.000Z";
/** A pasted text: one line of the team's. */
const pasted = (text: string): TranscriptRef[] => [{ line: 1, id: "pasted", source: "team", at: AT, ruling: false, text }];
const lines = (...rows: Array<["family" | "team", string]>): TranscriptRef[] =>
  rows.map(([source, text], i) => ({ line: i + 1, id: `l${i + 1}`, source, at: AT, ruling: false, text }));
const team1: BeoAiFrom = { source: "team", at: AT, line: 1 };
const emptyProposal = (): BeoAiProposal => ({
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
});
const steps = (p: BeoAiProposal) => ({
  typed: p.details.timeline.map((t) => `${t.time} ${t.label}`),
  activities: (p.details.activities ?? []).map((a) => `${a.time} ${a.name}`),
  words: (p.details.stepWords ?? []).map((w) => `${w.key}@${w.time}: ${w.words}`),
});

await check("the clock: plain times, the start of a range with its end, Thai and Russian, 12-hour only where asked", () => {
  const read = (v: unknown, twelveHour = false) => chatClockOf(v, { twelveHour });
  assert.deepEqual(read("15:30"), { time: "15:30", until: null });
  assert.deepEqual(read("9.30"), { time: "09:30", until: null });
  assert.deepEqual(read(" 15:30-17:00 "), { time: "15:30", until: "17:00" });
  assert.deepEqual(read("15:00 to 17:00"), { time: "15:00", until: "17:00" });
  assert.deepEqual(read("15.00-16.30 น."), { time: "15:00", until: "16:30" });
  assert.deepEqual(read("14.00 น."), { time: "14:00", until: null });
  assert.deepEqual(read("с 15:30 до 16:15"), { time: "15:30", until: "16:15" });
  assert.deepEqual(read("from 14:00"), { time: "14:00", until: null });
  assert.deepEqual(read("3.30 pm", true), { time: "15:30", until: null });
  assert.deepEqual(read("3 pm", true), { time: "15:00", until: null });
  assert.deepEqual(read("3-5 pm", true), { time: "15:00", until: "17:00" });
  assert.deepEqual(read("12 pm", true), { time: "12:00", until: null });
  assert.deepEqual(read("12 am", true), { time: "00:00", until: null });
  for (const none of ["3 pm", "2pm", "after lunch", "25:00", "15", "15:75", "", null, 1530]) {
    assert.equal(read(none), null, `${JSON.stringify(none)} is no time`);
  }
  assert.equal(read("13 pm", true), null);
});

// --- G2: the resolver -----------------------------------------------------------------------------

await check("G2: a time given bare or as a range is read; the adults' food only as the chat says it", () => {
  const refs = pasted("ZZ TEST: kids' food 15:00-16:00, drinks 15:30, the adults eat the same as the kids.");
  const p = resolveCatalogueAnswer(
    {
      event: {
        barServiceTime: "15:30",
        kidsFoodTime: { value: "15:00-16:00", said: "kids' food 15:00-16:00", line: 1 },
        startTime: "14:00",
        adultsMode: { value: "Same", said: "the adults eat the same as the kids", line: 1 },
      },
    },
    CATALOGUE,
    refs,
  );
  assert.deepEqual([p.event.barServiceTime?.value, p.event.kidsFoodTime?.value, p.event.startTime?.value], ["15:30", "15:00", "14:00"]);
  assert.equal(p.event.barServiceTime?.from.source, "team", "a bare value is the line's author's, as a value with no line is");
  assert.deepEqual([p.adultsMode?.value, p.adultsMode?.said], ["same", "the adults eat the same as the kids"]);
  // Nothing said of the adults' food: not chosen, never "same" by default.
  assert.equal(resolveCatalogueAnswer({ event: { startTime: { value: "14:00", line: 1 } } }, CATALOGUE, refs).adultsMode, undefined);
  // "No food for the adults" beside a dish of their own: no choice the chat made.
  const mixed = resolveCatalogueAnswer(
    { event: { adultsMode: { value: "none", line: 1 } }, menuLines: [{ productCode: null, notInMenu: true, itemName: "Pad thai", menu: "adults", quantity: 4, line: 1 }] },
    CATALOGUE,
    pasted("ZZ TEST: no food for the adults, pad thai for the adults x4."),
  );
  assert.equal(mixed.adultsMode, undefined);
});

await check("G2: a show an outside company runs is never the park's line, its range's end kept in its words", () => {
  const refs = pasted("ZZ TEST: face painting 15:00-16:00 by an outside company (ZZ TEST Paint Studio); the park's bubble show at 16:15.");
  const p = resolveCatalogueAnswer(
    {
      entertainment: [
        { templateId: FACE, said: "face painting 15:00-16:00 by an outside company (ZZ TEST Paint Studio)", time: "15:00-16:00", outsideCompany: true, note: "ZZ TEST Paint Studio", line: 1 },
        { templateId: BUBBLE, said: "the park's bubble show", time: "16:15", line: 1 },
      ],
    },
    CATALOGUE,
    refs,
  );
  const [face, bubble] = p.entertainment;
  assert.deepEqual(
    [face?.templateId, face?.notInCatalogue, face?.outsideCompany, face?.time, face?.note],
    [null, true, true, "15:00", "ZZ TEST Paint Studio; until 16:00"],
    "never matched to the park's Face painting, so never on the POS bill",
  );
  assert.deepEqual([bubble?.templateId, bubble?.notInCatalogue, bubble?.outsideCompany, bubble?.time], [BUBBLE, false, undefined, "16:15"], "the park's own show stays the park's");
});

await check("G2: every timed step is put in its place, and none is a typed timeline row (D22, D23, D29)", () => {
  const text =
    "ZZ TEST plan: 13:30 piñata in the garden, 14:00 guests arrive, photos at the photo zone, 14:30 drinks served, 15:00 Kids' food served: pizza and fries, " +
    "15:45 bubble show, 16:15 cake and candles, 16:45 goody bags and goodbye, 17:00 Party ends / bar closes.";
  const p = resolveCatalogueAnswer(
    {
      event: { startTime: { value: "14:00", line: 1 }, endTime: { value: "17:00", line: 1 } },
      cake: { mode: "INTERNAL", notes: "the park's cake", line: 1 },
      entertainment: [{ templateId: BUBBLE, said: "bubble show", line: 1 }],
      timeline: [
        { time: "13:30", label: "Piñata in the garden", line: 1 },
        { time: "14:00", label: "guests arrive, photos at the photo zone", line: 1 },
        { time: "14:30", label: "drinks served", line: 1 },
        { time: "15:00", label: "Kids' food served: pizza and fries", line: 1 },
        { time: "15:45", label: "bubble show", line: 1 },
        { time: "16:15", label: "cake and candles", line: 1 },
        { time: "16:45", label: "goody bags and goodbye", line: 1 },
        { time: "17:00", label: "Party ends / bar closes", line: 1 },
      ],
    },
    CATALOGUE,
    pasted(text),
  );
  assert.deepEqual(steps(p), {
    typed: [],
    activities: ["13:30 Piñata in the garden", "16:45 goody bags and goodbye"],
    words: ["guests_arrive@14:00: photos at the photo zone", "kids_food@15:00: pizza and fries", "cake@16:15: candles", "party_end@17:00: bar closes"],
  });
  assert.deepEqual([p.event.barServiceTime?.value, p.event.kidsFoodTime?.value, p.cake?.time, p.cake?.mode], ["14:30", "15:00", "16:15", "INTERNAL"], "each time in its own empty field");
  assert.equal(p.event.barServiceTime?.from.line, 1, "a moved time carries the step's line");
  assert.deepEqual([p.entertainment[0]?.time, p.entertainment[0]?.timeFrom?.line], ["15:45", 1], "the show with no time takes the step's");
  assert.equal(p.cake?.timeFrom?.line, 1);
});

await check("G2: a field that holds the step's time takes its words; one holding another time keeps it", () => {
  const refs = pasted("ZZ TEST: drinks 14:15, the bubble show 15:00.");
  const answer = (timeline: Array<{ time: string; label: string }>) =>
    resolveCatalogueAnswer(
      {
        event: { startTime: { value: "14:00", line: 1 }, barServiceTime: { value: "14:15", line: 1 }, kidsFoodTime: { value: "15:30", line: 1 } },
        entertainment: [{ templateId: BUBBLE, said: "the bubble show", time: "15:00", line: 1 }],
        timeline: timeline.map((t) => ({ ...t, line: 1 })),
      },
      CATALOGUE,
      refs,
    );
  // The same moment: nothing more, or its words.
  const same = answer([
    { time: "14:15", label: "Drinks" },
    { time: "14:15", label: "เครื่องดื่ม" },
    { time: "15:00", label: "Bubble show" },
    { time: "15:30", label: "Lunch" },
    { time: "15:30", label: "Детское меню" },
    { time: "14:00", label: "Party starts" },
    { time: "14:00", label: "Event starts" },
    { time: "15:30", label: "Lunch and games" },
  ]);
  assert.deepEqual(steps(same), { typed: [], activities: [], words: ["kids_food@15:30: games"] });
  // The show's own step at another time, naming nothing but the show: the show's own time stands.
  const show = answer([{ time: "15:30", label: "Bubble show" }]);
  assert.deepEqual([steps(show).activities, show.entertainment[0]?.time], [[], "15:00"]);
  // A moment of its own at another time: an activity of its own. A step naming nothing but the drinks
  // at another time is the drinks', never a second row (the review's finding): the field's time kept.
  const other = answer([
    { time: "16:00", label: "Drinks" },
    { time: "15:30", label: "Bubble show photo session" },
    { time: "15:00", label: "Photo session" },
    { time: "14:00", label: "Treasure hunt" },
  ]);
  assert.deepEqual(steps(other), { typed: [], activities: ["14:00 Treasure hunt", "15:00 Photo session", "15:30 Bubble show photo session"], words: [] });
  assert.equal(other.event.barServiceTime?.value, "14:15");
});

await check("review: a step naming nothing but a moment with a field, at another time, is never a second row (P12)", () => {
  // The sales team's report: a time that has a field of its own landed as a row beside the BEO's own.
  const refs = lines(
    ["family", "ZZ TEST: 14:00 to 17:00, drinks 14:30, kids' food 15:00, the park's cake 16:30."],
    ["team", "ZZ TEST plan: kids' food served 15:15, drinks 14:45, cake 16:45, party ends 17:30, treasure hunt 16:00."],
  );
  const p = resolveCatalogueAnswer(
    {
      event: {
        startTime: { value: "14:00", line: 1 },
        endTime: { value: "17:00", line: 1 },
        kidsFoodTime: { value: "15:00", line: 1 },
        barServiceTime: { value: "14:30", line: 1 },
      },
      cake: { mode: "INTERNAL", time: "16:30", line: 1 },
      timeline: [
        { time: "15:15", label: "Kids' food served", line: 2 },
        { time: "14:45", label: "Drinks", line: 2 },
        { time: "16:45", label: "Cake", line: 2 },
        { time: "17:30", label: "Party ends", line: 2 },
        { time: "16:00", label: "Treasure hunt", line: 2 },
      ],
    },
    CATALOGUE,
    refs,
  );
  assert.deepEqual(steps(p), { typed: [], activities: ["16:00 Treasure hunt"], words: [] }, "only the moment of its own is an activity");
  assert.deepEqual(
    [p.event.kidsFoodTime?.value, p.event.barServiceTime?.value, p.cake?.time, p.event.endTime?.value],
    ["15:00", "14:30", "16:30", "17:00"],
    "each field the chat timed keeps its time; the party's end is the Event's",
  );
  // Words of its own at another time: a moment of its own, as before.
  const own = resolveCatalogueAnswer(
    {
      event: { startTime: { value: "14:00", line: 1 }, barServiceTime: { value: "14:30", line: 1 } },
      timeline: [{ time: "16:00", label: "Drinks and a toast for the parents", line: 2 }],
    },
    CATALOGUE,
    refs,
  );
  assert.deepEqual(steps(own).activities, ["16:00 Drinks and a toast for the parents"]);
});

await check("G2: a show's step in other words or another language is that show's; its end goes in its words", () => {
  // The ten check chats' "before" (C01, C04): the model gave the show and, beside it, a step for it
  // in other words — the show's words in the chat's language, the step's in English.
  const p = resolveCatalogueAnswer(
    {
      event: { startTime: { value: "14:00", line: 1 } },
      entertainment: [
        { templateId: null, said: "A magician from an outside company (the family booked him)", time: "15:00", outsideCompany: true, line: 1 },
        { templateId: null, said: "Аниматор от сторонней компании", time: "15:30", outsideCompany: true, line: 1 },
      ],
      timeline: [
        { time: "15:00", label: "Magician performance (booked by the family)", line: 1 },
        { time: "15:30", label: "Animator program starts", line: 1 },
        { time: "16:15", label: "Animator program ends", line: 1 },
        { time: "15:00", label: "Photo session", line: 1 },
      ],
    },
    CATALOGUE,
    pasted("ZZ TEST: a magician from an outside company at 15:00, an animator 15:30 to 16:15, a photo session at 15:00."),
  );
  assert.deepEqual(steps(p), { typed: [], activities: ["15:00 Photo session"], words: [] }, "the shows once each; a moment of its own at a show's minute stays");
  assert.deepEqual(p.entertainment.map((e) => [e.time, e.note ?? null, e.outsideCompany ?? null]), [["15:00", null, true], ["15:30", "until 16:15", true]]);
});

await check("G2: the setup, the adults' food, a cake there is none of, and a setup task", () => {
  const p = resolveCatalogueAnswer(
    {
      event: { startTime: { value: "14:00", line: 1 } },
      cake: { mode: "NONE", line: 1 },
      setup: { tasks: [{ label: "Balloon arch", line: 1 }] },
      timeline: [
        { time: "13:15", label: "Balloon arch", line: 1 },
        { time: "13:30", label: "Setup ready, balloons on the tables", line: 1 },
        { time: "15:30", label: "Lunch for the adults", line: 1 },
        { time: "15:40", label: "Adults' menu served", line: 1 },
        { time: "16:00", label: "Cake", line: 1 },
      ],
    },
    CATALOGUE,
    pasted("ZZ TEST: balloon arch, setup ready 13:30 with balloons on the tables, lunch for the adults 15:30, no cake (a candle on a donut at 16:00)."),
  );
  assert.equal(p.details.setup.readyBy?.value, "13:30", "the setup's ready-by from the step");
  assert.equal(p.event.adultsFoodTime?.value, "15:30", "the food named for the adults is the adults'");
  assert.deepEqual(steps(p), {
    typed: [],
    activities: ["16:00 Cake"],
    words: ["setup_ready@13:30: balloons on the tables"],
  }, "a cake the party has none of is a moment of its own; a second adults' time is the adults' food's, never a row (the review's finding); the setup task is the setup plan's");
  assert.equal(p.event.adultsFoodTime?.value, "15:30", "the adults' food keeps the time it was given");
});

await check("G2: Thai and Russian steps find their moments", () => {
  const p = resolveCatalogueAnswer(
    {
      event: { startTime: { value: "14:00", line: 1 } },
      timeline: [
        { time: "14.30", label: "เครื่องดื่มเสิร์ฟ", line: 1 },
        { time: "15:00", label: "อาหารเด็ก", line: 1 },
        { time: "16:30", label: "Торт, свечи", line: 1 },
        { time: "16:45", label: "ล่าสมบัติ", line: 1 },
      ],
    },
    CATALOGUE,
    pasted("ZZ TEST: เครื่องดื่มเสิร์ฟ 14.30 น. อาหารเด็ก 15.00 น. Торт в 16:30. ล่าสมบัติ 16:45"),
  );
  assert.deepEqual([p.event.barServiceTime?.value, p.event.kidsFoodTime?.value, p.cake?.time, p.cake?.mode], ["14:30", "15:00", "16:30", null]);
  assert.deepEqual(steps(p), { typed: [], activities: ["16:45 ล่าสมบัติ"], words: ["cake@16:30: свечи"] });
});

await check("G2: SCRUM-1035 kept: a step the team only asked about moves no time and proposes nothing", () => {
  const refs = lines(
    ["family", "The bubble show please, and a piñata. (ZZ TEST)"],
    ["team", "Shall we do the bubble show at 15:10? Shall we serve drinks at 14:30? Shall we do the piñata at 15:45? (ZZ TEST)"],
  );
  const p = resolveCatalogueAnswer(
    {
      entertainment: [{ templateId: BUBBLE, said: "The bubble show", line: 1 }],
      timeline: [
        { time: "15:10", label: "Bubble show", line: 2 },
        { time: "14:30", label: "Drinks", line: 2 },
        { time: "15:45", label: "Piñata", line: 2 },
      ],
    },
    CATALOGUE,
    refs,
  );
  assert.deepEqual([p.entertainment[0]?.time, p.event.barServiceTime?.value, steps(p).activities], ["15:10", "14:30", ["15:45 Piñata"]], "placed before the rule runs");
  const left = withoutUnansweredQuestions(p, refs);
  assert.ok(left >= 3, `three values left out (${left})`);
  assert.equal(p.entertainment.length, 1, "the show the family asked for stays");
  assert.deepEqual([p.entertainment[0]?.time, p.entertainment[0]?.timeFrom, p.event.barServiceTime, p.details.activities], [undefined, undefined, undefined, []]);
  // Answered, everything stands.
  const answered = lines(
    ["family", "The bubble show please, and a piñata. (ZZ TEST)"],
    ["team", "Shall we do the bubble show at 15:10? Shall we serve drinks at 14:30? Shall we do the piñata at 15:45? (ZZ TEST)"],
    ["family", "Yes please, all of it. (ZZ TEST)"],
  );
  const q = resolveCatalogueAnswer(
    { entertainment: [{ templateId: BUBBLE, said: "The bubble show", line: 1 }], timeline: [{ time: "15:10", label: "Bubble show", line: 2 }, { time: "15:45", label: "Piñata", line: 2 }] },
    CATALOGUE,
    answered,
  );
  assert.equal(withoutUnansweredQuestions(q, answered), 0);
  assert.deepEqual([q.entertainment[0]?.time, steps(q).activities], ["15:10", ["15:45 Piñata"]]);
});

await check("G2: an Activities wish that only names an activity proposed is that activity", () => {
  const p = resolveCatalogueAnswer(
    {
      requests: [
        { kind: "activity", text: "Treasure hunt at 16:15", line: 1 },
        { kind: "activity", text: "Treasure hunt and a dance party", line: 1 },
      ],
      timeline: [{ time: "16:15", label: "Treasure hunt", line: 1 }],
    },
    CATALOGUE,
    pasted("ZZ TEST: treasure hunt at 16:15, then a dance party."),
  );
  assert.deepEqual(p.details.requests.map((r) => r.text), ["Treasure hunt and a dance party"]);
  assert.deepEqual(steps(p).activities, ["16:15 Treasure hunt"]);
});

await check("G2: placeStep against what the BEO holds, and the words beside a moment", () => {
  // "Welcome drinks" at the start: the drinks' empty field takes the time; "welcome" is the arrival's word, not the drinks'.
  const welcome = emptyProposal();
  assert.deepEqual(placeStep({ time: "14:00", label: "Welcome drinks for the kids" }, team1, welcome, { startTime: "14:00" }), {
    to: "moment",
    key: "bar_service",
    moved: true,
    words: null,
  });
  assert.equal(welcome.event.barServiceTime?.value, "14:00");
  // With the drinks timed already, the same step's words go on Guests arrive.
  const timed = emptyProposal();
  timed.event.barServiceTime = { value: "14:30", from: team1 };
  assert.deepEqual(placeStep({ time: "14:00", label: "Welcome drinks for the kids" }, team1, timed, { startTime: "14:00" }), {
    to: "moment",
    key: "guests_arrive",
    moved: false,
    words: "drinks for the kids",
  });
  const p = emptyProposal();
  assert.deepEqual(placeStep({ time: "17:00", label: "the end" }, team1, p, { endTime: "17:00" }), { to: "moment", key: "party_end", moved: false, words: null });
  // At the party's end, what closes is the end's words, never the drinks' time.
  assert.deepEqual(placeStep({ time: "17:00", label: "Party ends / bar closes" }, team1, p, { endTime: "17:00" }), { to: "moment", key: "party_end", moved: false, words: "bar closes" });
  assert.equal(p.event.barServiceTime, undefined);
  assert.deepEqual(placeStep({ time: "16:30", label: "Cake (family's own cake)" }, team1, p, { cakeTime: "16:30", cakeMode: "EXTERNAL" }), {
    to: "moment",
    key: "cake",
    moved: false,
    words: "family's own cake",
  });
  assert.deepEqual(placeStep({ time: "15:00", label: "Adult drinks bar opens (until 16:30)" }, team1, p), { to: "moment", key: "bar_service", moved: true, words: "bar opens (until 16:30)" });
  assert.equal(p.event.barServiceTime?.value, "15:00");
  assert.equal(p.details.timeline.length, 0);
  // The words left beside the moment a step names.
  const words = (label: string) => stepWordsBeside(label, momentWordsIn(label).slice(0, 1));
  assert.equal(words("Drinks served"), null);
  assert.equal(words("Kids' lunch"), null);
  assert.equal(words("16:30 Park cake"), null);
  assert.equal(words("Birthday cake"), null);
  assert.equal(words("Kids' menu served (nut-free)"), "nut-free");
  assert.equal(words("Guests arrive, welcome drinks for the kids; bar opens for adults"), "welcome drinks for the kids; bar opens for adults");
  assert.equal(joinWords(["Photo after the show", "until 16:00", "photo after the show", null]), "Photo after the show; until 16:00");
  assert.equal(joinWords([null, " "]), null);
  assert.equal(joinWords(["x".repeat(600)])?.length, 500);
});

if (failed.length > 0) {
  console.log(`\nbeo-fill-times.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-fill-times.check: ${checks} checks passed`);
