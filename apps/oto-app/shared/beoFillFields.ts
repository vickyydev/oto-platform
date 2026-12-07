import { SOCKS_ARRANGEMENTS } from "./beoGuestsSocks";

/**
 * THE FIELD MAP OF AI FILL (SCRUM-1170) — the one place that says what AI Fill may fill.
 *
 * AI Fill reads a text (a confirmation staff paste, or an Inbox conversation) once, into the
 * BEO's own fields. Everything that read is made of is generated from this file:
 *
 *   - the structure the model must answer in (`beoFillAnswerSchema`), which the model's API
 *     enforces: a key the map does not hold cannot be answered, a value outside a field's
 *     allowed values cannot be written;
 *   - what the model is told of each field (`beoFillFieldsBrief`);
 *   - the list the review walks (`BEO_FILL_FIELDS`, `BEO_FILL_SECTIONS`, `BEO_FILL_NOTE_BOXES`);
 *   - the checks (tests/beo-fill-map.check.ts).
 *
 * A field added to the BEO later is added HERE: a one-value field in `BEO_FILL_FIELDS`, a kind
 * of line in `BEO_FILL_SECTIONS`, a text box in `BEO_FILL_NOTE_BOXES`. `to` says where the
 * proposal keeps it (server/lib/beoFillEngine.ts `rawOfFillAnswer` puts it there by that path).
 *
 * The enforced structure holds no optional key and no "either this or that" type: the API
 * limits both (24 and 16 in one structure), so a value the text does not give is written as
 * the field's own "not said": "" for words, a time, a day and an id, -1 for a number, and
 * `not_said` for a choice. The API also limits how large the whole structure may be ("the
 * compiled grammar is too large"): the one-value fields are therefore written flat, each a
 * bare value (`fields`), and the line each came from is listed apart (`at`). Tried against the
 * API on 4 December 2026: 31 one-value fields pass, 62 required values do not, so a field
 * added here is tried against the API once before it ships.
 */

/** The part of the BEO record a field belongs to (the record's own windows). */
export type BeoFillPart = "event" | "food" | "programme" | "notes" | "money";

/** The park's lists a value may be picked from, each handed to the model with its ids. */
export type BeoFillList = "packages" | "addOns" | "setMenus" | "setMenuSlots" | "posMenu" | "entertainment";

/** What a one-value field holds. */
export type BeoFillKind = "words" | "count" | "time" | "day" | "baht" | "choice";

/** The choice every "choice" field can take when the text does not say. */
export const FILL_NOT_SAID = "not_said";

export interface BeoFillField {
  /** The key in the model's answer and in the review's walk. */
  key: string;
  part: BeoFillPart;
  /** The record's own name for the field. */
  label: string;
  kind: BeoFillKind;
  /** A choice's allowed values (the answer may also say `not_said`). */
  values?: readonly string[];
  /** The longest words kept. */
  max?: number;
  /** Where the checked proposal keeps it: the path `resolveCatalogueAnswer` reads it by. */
  to: string;
  /** What the model is told to put there. */
  ask: string;
}

const words = (key: string, part: BeoFillPart, label: string, to: string, max: number, ask: string): BeoFillField => ({ key, part, label, kind: "words", max, to, ask });
const count = (key: string, part: BeoFillPart, label: string, to: string, ask: string): BeoFillField => ({ key, part, label, kind: "count", to, ask });
const time = (key: string, part: BeoFillPart, label: string, to: string, ask: string): BeoFillField => ({ key, part, label, kind: "time", to, ask });
const day = (key: string, part: BeoFillPart, label: string, to: string, ask: string): BeoFillField => ({ key, part, label, kind: "day", to, ask });
const choice = (key: string, part: BeoFillPart, label: string, to: string, values: readonly string[], ask: string): BeoFillField => ({ key, part, label, kind: "choice", values, to, ask });

/** Every field of the BEO that holds ONE value AI Fill may fill. */
export const BEO_FILL_FIELDS: readonly BeoFillField[] = [
  // --- Event ---
  words("childName", "event", "Birthday child", "event.childName", 200, "the birthday child's complete name as written, including every word before a possessive birthday title; never shorten or translate it"),
  count("childAge", "event", "Age the child turns", "event.childAge", "the age the child turns at this party"),
  day("eventDate", "event", "Date", "event.eventDate", "the party's date. With no year it is the next such day on or after today"),
  time("startTime", "event", "Start", "event.startTime", "when the party starts"),
  time("endTime", "event", "End", "event.endTime", "when the party ends, only when the text says"),
  words("room", "event", "Room", "event.locationText", 300, "the room or the area inside the park the party is in. Never the park's own name or address"),
  words("park", "event", "Park", "park", 200, "the park the text names for the party, as written"),
  count("kids", "event", "Kids", "event.numChildren", "how many children are planned in all, a child charged apart counted in (5 children and 1 additional child are 6)"),
  count("adults", "event", "Adults", "event.numAdults", "how many adults are planned in all"),
  count("extraKids", "event", "Extra kids expected", "event.expectedExtraKids", "how many more children than planned may come, only a number the family itself writes (the team's offer of room for more is not one)"),
  count("extraAdults", "event", "Extra adults expected", "event.expectedExtraAdults", "how many more adults than planned may come, only a number the family itself writes"),
  choice("socks", "event", "Socks: who pays", "event.socks", SOCKS_ARRANGEMENTS, "how the socks are paid for: birthday_parent (the birthday family pays for every child's), guests (each guest pays their own), other"),
  words("socksNote", "event", "Socks note", "event.socks.note", 200, "the text's own words for the socks arrangement, only with other"),
  words("bookingName", "event", "Booking name", "event.bookingName", 200, "the name the booking is under (a parent's or a company's), as written"),
  words("whatsapp", "event", "WhatsApp number", "event.whatsapp", 60, "a phone number the text writes out for reaching the family, its digits exactly as written. Never a number of the park's"),
  words("partyHost", "event", "Party host", "team.partyHost", 200, "the person the text names as the party's host, as written. Never one you choose"),
  words("secondHost", "event", "Second host", "team.entertainmentHost", 200, "the person the text names as the second or entertainment host, as written"),
  // --- Food & Drinks ---
  time("kidsFoodTime", "food", "Kids' food time", "event.kidsFoodTime", "when the kids' food is served"),
  choice("adultsFood", "food", "Adults' food", "event.adultsMode", ["own", "same", "none"], "own when the text gives the adults dishes of their own; same only when it says the adults eat what the kids eat; none when it says the adults get no food. Adults who will order on the day, or nothing said: not_said"),
  time("adultsFoodTime", "food", "Adults' food time", "event.adultsFoodTime", "when the adults' food is served"),
  time("drinksTime", "food", "Bar time", "event.barServiceTime", "when the drinks are served"),
  time("setupReadyBy", "food", "Setup: ready by", "setup.readyBy", "when the room must be ready"),
  words("setupBy", "food", "Setup: who sets up", "setup.responsible", 200, "the person or team the text names for the setup, as written"),
  choice("cake", "food", "Cake", "cake.mode", ["park", "family", "none"], "park when the park provides the cake (one that comes with the package too); family when the family brings their own (a cake service or corkage fee says so); none when the text says there is no cake; not_said when the text times or describes a cake without saying who brings it"),
  count("cakeCount", "food", "Cake: how many", "cake.quantity", "how many cakes, only when the text says"),
  time("cakeTime", "food", "Cake: time", "cake.time", "when the cake is brought out"),
  choice("cakeInPackage", "food", "Cake: in the package", "cake.included", ["yes", "no"], "for the park's cake only: yes when the text says it comes with the package, no when it is charged on its own. A family's own cake: not_said"),
  { key: "cakePrice", part: "food", label: "Park cake price", kind: "baht", to: "cake.price", ask: "the price of one cake the park supplies, when the text gives it. A separate cake service or corkage fee is a charge, not the cake's price" },
  // --- Money ---
  { key: "depositAmount", part: "money", label: "Deposit", kind: "baht", to: "deposit.amount", ask: "the deposit the text says was paid or is asked for, in baht. Never a credit toward food, a total or a price" },
  day("depositDate", "money", "Deposit: day", "deposit.date", "the day the deposit was paid. A day already past is the latest such day on or before today"),
  choice("depositState", "money", "Deposit: paid or asked", "deposit.paid", ["paid", "asked"], "paid when the text says the deposit was received or paid; asked when it only asks for one"),
];

/** A kind of line: an item the text lists, which the BEO keeps as a row. */
export interface BeoFillSection {
  key: string;
  part: BeoFillPart;
  label: string;
  /** The list its `id` is picked from; none for a line that is typed. */
  list?: BeoFillList;
  /** Where the checked proposal keeps the lines. */
  to: string;
  ask: string;
}

/** Every kind of line AI Fill may fill. One line of the answer is one item, in exactly one section. */
export const BEO_FILL_SECTIONS: readonly BeoFillSection[] = [
  { key: "package", part: "event", label: "Package", list: "packages", to: "package", ask: "the party's package: its id when the text names one of the park's packages by name, or by its price for the party's day (weekday or weekend). With no id that fits, keep the name and price as written and leave the id empty: staff are told the park does not offer it. A party with no package has no such line" },
  { key: "add_on", part: "event", label: "Add-ons and extras", list: "addOns", to: "addOns", ask: "an add-on of the chosen package, by its id" },
  { key: "charge", part: "event", label: "Add-ons and extras: other extra", to: "extras", ask: "a charge that is not a dish, a drink or a show: entry tickets, a ticket promotion, an extra guest, a table reservation or table deposit, a cake service or corkage fee, any other fee. Its name as written, how many, the price of one and the line's total when the text writes them" },
  { key: "set_menu", part: "food", label: "Set menu", list: "setMenus", to: "setMenu", ask: "the set menu the kids eat, by its id, when the text names one. A package's own set menu needs no line" },
  { key: "set_choice", part: "food", label: "Kids' set-menu choice", list: "setMenuSlots", to: "setMenu.choices", ask: "a choice made in the set menu: the slot's id, and in option the slot's own option exactly as listed" },
  { key: "kids_food", part: "food", label: "Kids' dish", list: "posMenu", to: "menuLines", ask: "a dish for the kids, and any dish the text gives no table for (the adults eat what the kids eat unless the text says otherwise)" },
  { key: "adults_food", part: "food", label: "Adults' dish", list: "posMenu", to: "menuLines", ask: "a dish the text gives the adults as food of their own. When their food differs from the kids', every dish the adults eat is listed here, a dish they share with the kids too" },
  { key: "kids_drink", part: "food", label: "Bar drink, for the kids", list: "posMenu", to: "menuLines", ask: "a drink for the kids' table" },
  { key: "adults_drink", part: "food", label: "Bar drink, for the adults", list: "posMenu", to: "menuLines", ask: "a drink for the adults' table" },
  { key: "drink", part: "food", label: "Bar drink", list: "posMenu", to: "menuLines", ask: "a drink the text gives no table for" },
  { key: "setup_task", part: "food", label: "Setup task", to: "setup.tasks", ask: "a thing to set up or prepare in the room (a long table for 12, a balloon arch)" },
  { key: "show", part: "programme", label: "Show or paid activity", list: "entertainment", to: "entertainment", ask: "a show, game, workshop or act the park runs: its id when the park's entertainment list has it, in whatever language the text names it (Пиньята and ปิญญาต้า are the list's Pinata), its time when the text gives one, how many and its price when the text prices it. Its name is short, what a host would call it (magician, face painting), in the text's own language; the rest of what the text says of it is its note. One line for one show, even when the text names it twice (in the schedule and in the prices)" },
  { key: "outside_show", part: "programme", label: "Activity, outside company", to: "entertainment", ask: "a show or act the text says an outside company runs or the family books themselves, whatever its name; never the park's own item, so no id. Its short name, its time, and in its note who brings it" },
  { key: "moment", part: "programme", label: "Programme moment", to: "timeline", ask: "any other moment the text gives a clock time for (a group photo at 13:30, goody bags at 16:45), with the text's words for it. A game, a show or an act the park's entertainment list has is never a moment: it is a show, with its id. Words the text adds to a moment the BEO makes itself (guests arrive, the food, the drinks, the cake, the party's end) are a moment at that time too, naming the moment and the words (14:00 guests arrive, photos at the photo zone): the app puts the words on that moment" },
  { key: "reminder", part: "notes", label: "Reminder (not billed)", to: "details.pos.items", ask: "a thing the team must remember that is not charged and is nothing above" },
];

/** A text box of the BEO: each note of the text goes to exactly one, in the text's own words. */
export interface BeoFillNoteBox {
  key: string;
  part: BeoFillPart;
  label: string;
  to: string;
  ask: string;
}

export const BEO_FILL_NOTE_BOXES: readonly BeoFillNoteBox[] = [
  { key: "allergy", part: "food", label: "Allergies", to: "details.requests[allergy]", ask: "an allergy or a food intolerance, one note each, never said again in another box" },
  { key: "kitchen", part: "food", label: "Kitchen notes", to: "details.kitchenNotes", ask: "what the kitchen or the bar must know about the food and drinks: how to make or serve them (no chilli), what is ordered on the day (tea, the adults choosing from the menu), that a menu was already chosen or pre-ordered" },
  { key: "cake", part: "food", label: "Cake notes", to: "cake.notes", ask: "what the text says of the cake itself: its maker, flavour, words on it" },
  { key: "decoration", part: "food", label: "Decoration", to: "details.requests[decoration]", ask: "decoration and balloons: their number, colours, theme" },
  { key: "setup", part: "food", label: "Setup notes", to: "details.setup.notes", ask: "what the text says of the setup that is not a task" },
  { key: "team", part: "notes", label: "Requests and notes for the team", to: "details.requests[special_request]", ask: "everything else the team must know: a wish of the family's, what a package or a price includes, a credit toward food and its arithmetic, what is free, how the bill was worked out" },
];

/** The totals a confirmation may write, each compared with the lines filled. */
export const BEO_FILL_TOTALS = ["kids_table", "adults_table", "menu", "charges", "final"] as const;
export type BeoFillTotalOf = (typeof BEO_FILL_TOTALS)[number];

/** What a line that fills nothing of its own is: said so by the read, checked by the code. */
export const BEO_FILL_REST_KINDS = ["heading", "greeting", "repeat"] as const;

/**
 * The fields of the record AI Fill does NOT fill, and why: the map accounts for all 70 fields a
 * manager can fill by hand, so a field missing here and above is a field somebody forgot.
 */
export const BEO_FILL_NOT_FILLED: ReadonlyArray<{ label: string; part: BeoFillPart; why: string }> = [
  { label: "Party name", part: "event", why: "made by the app's own rule from the child and the age, never read" },
  { label: "Calendar colour", part: "event", why: "a choice of the team's, never in a message" },
  { label: "Add-on: billed or not", part: "event", why: "a switch of the team's; an add-on read is billed as the package says" },
  { label: "No food for this party", part: "food", why: "a switch of the team's; a party with no dishes read keeps its own" },
  { label: "A dish's own serving time and group", part: "food", why: "the kitchen's own planning, not a family's wish" },
  { label: "Slips time", part: "food", why: "the package's own, changed by the team" },
  { label: "Activity: people", part: "programme", why: "assigned by the team from the staff list" },
  { label: "Hide or show a row", part: "programme", why: "a switch of the team's" },
  { label: "Final message to the family", part: "notes", why: "the confirmation itself, put there by the app from the Inbox; never the model's words" },
  { label: "Payment by link: the amount asked", part: "money", why: "sent from the Money part's own window" },
];

// --- The answer, as the model gives it ------------------------------------------------------

export interface BeoFillAnswerValue {
  /** Words, a time (HH:MM), a day (YYYY-MM-DD), a choice: "" or `not_said` when the text does not say. A count or baht: -1. */
  v: string | number;
  line: number;
}

export interface BeoFillAnswerLine {
  section: string;
  /** The list's id for the item, "" when no item of the list is it. */
  id: string;
  /** The text's own words for the item. */
  name: string;
  qty: number;
  /** The price of one, in baht, as the text writes it; -1 when it writes none. */
  price: number;
  /** The line's own total, in baht, as the text writes it; -1 when it writes none. */
  total: number;
  /** HH:MM, "" when the text gives the item no time. */
  time: string;
  /** A set-menu slot's option, or the option of a dish the list gives several; "" otherwise. */
  option: string;
  /** The text's other words about the item; "" when none. */
  note: string;
  /** Explicit food or drink billing treatment, independent of its catalogue match. */
  billing?: "usual" | "included" | "pending_price";
  line: number;
}

export interface BeoFillAnswer {
  fields: Record<string, BeoFillAnswerValue>;
  lines: BeoFillAnswerLine[];
  notes: Array<{ box: string; text: string; line: number }>;
  totals: Array<{ of: string; amount: number; line: number }>;
  rest: Array<{ line: number; kind: string; of: number }>;
}

type JsonSchema = Record<string, unknown>;
const object = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const LINE = { type: "integer", description: "the number of the text's line it comes from; 0 when none" };

/** The schema of one field's value: its own type, and its "not said". */
function valueSchemaOf(field: BeoFillField): JsonSchema {
  switch (field.kind) {
    case "count":
      return { type: "integer", description: `${field.ask}. -1 when the text does not say` };
    case "baht":
      return { type: "number", description: `${field.ask}. -1 when the text does not say` };
    case "time":
      return { type: "string", description: `${field.ask}. HH:MM on the 24-hour clock ("5:00 PM" is 17:00; a range is its start). "" when the text does not say` };
    case "day":
      return { type: "string", description: `${field.ask}. YYYY-MM-DD. "" when the text does not say` };
    case "choice":
      return { type: "string", enum: [...(field.values ?? []), FILL_NOT_SAID], description: field.ask };
    default:
      return { type: "string", description: `${field.ask}. "" when the text does not say` };
  }
}

/**
 * The structure the model must answer in, generated from the map. Every key is required and
 * nothing else may be answered (`additionalProperties: false`), which is what the API enforces.
 */
export function beoFillAnswerSchema(): JsonSchema {
  const fields: Record<string, JsonSchema> = {};
  for (const f of BEO_FILL_FIELDS) fields[f.key] = valueSchemaOf(f);
  return object({
    fields: object(fields),
    at: {
      type: "array",
      description: "for each field of \"fields\" the text speaks to: the line its value comes from",
      items: object({ key: { type: "string", enum: BEO_FILL_FIELDS.map((f) => f.key) }, line: LINE }),
    },
    lines: {
      type: "array",
      items: object({
        section: { type: "string", enum: BEO_FILL_SECTIONS.map((s) => s.key) },
        id: { type: "string", description: 'the id of the park\'s own item for this section; "" when the park\'s list has no such item' },
        name: { type: "string", description: "the text's own words for the item, never translated" },
        qty: { type: "integer", description: "how many; 1 when the text gives no number" },
        price: { type: "number", description: "the price of ONE, in baht, as the text writes it; -1 when it writes none" },
        total: { type: "number", description: "the line's own total, in baht, as the text writes it; -1 when it writes none" },
        time: { type: "string", description: 'HH:MM when the text gives the item a time; "" otherwise' },
        option: { type: "string", description: 'the option chosen, exactly as the park\'s list writes it; "" otherwise' },
        note: { type: "string", description: 'the text\'s other words about this item, as written; "" when none' },
        billing: { type: "string", enum: ["usual", "included", "pending_price"], description: "For a dish or drink, included when the confirmation supplies it as part of the package, pending_price when the price still needs confirmation, usual otherwise. Use usual for other sections." },
        line: LINE,
      }),
    },
    notes: {
      type: "array",
      items: object({
        box: { type: "string", enum: BEO_FILL_NOTE_BOXES.map((b) => b.key) },
        text: { type: "string", description: "the text's own words, never translated or summed up" },
        line: LINE,
      }),
    },
    totals: {
      type: "array",
      items: object({
        of: { type: "string", enum: [...BEO_FILL_TOTALS] },
        amount: { type: "number", description: "the total in baht, as the text writes it" },
        line: LINE,
      }),
    },
    rest: {
      type: "array",
      items: object({
        line: { type: "integer", description: "the number of a line that fills nothing of its own" },
        kind: { type: "string", enum: [...BEO_FILL_REST_KINDS] },
        of: { type: "integer", description: "for a repeat: the number of the line it says again; 0 otherwise" },
      }),
    },
  });
}

/** What the model is told of each field, section and box: generated, so it never differs from the structure. */
export function beoFillFieldsBrief(): string {
  const field = (f: BeoFillField) => `- ${f.key} (${f.label}): ${f.ask}`;
  const partOf = (part: BeoFillPart) => BEO_FILL_FIELDS.filter((f) => f.part === part).map(field).join("\n");
  return [
    'THE FIELDS ("fields": one value each; "at": for each field the text speaks to, the line its value comes from)',
    "Event:",
    partOf("event"),
    "Food & Drinks:",
    partOf("food"),
    "Money:",
    partOf("money"),
    "",
    'THE LINES ("lines": one entry for each item, in the one section it belongs to)',
    ...BEO_FILL_SECTIONS.map((s) => `- ${s.key} (${s.label}${s.list ? `; id from ${LIST_NAMES[s.list]}` : "; no id"}): ${s.ask}`),
    "",
    'THE NOTES ("notes": the text\'s own words, each in the one box it belongs to)',
    ...BEO_FILL_NOTE_BOXES.map((b) => `- ${b.key} (${b.label}): ${b.ask}`),
  ].join("\n");
}

/** How the prompt names each list. */
export const LIST_NAMES: Record<BeoFillList, string> = {
  packages: "PACKAGES",
  addOns: "a package's ADD-ONS",
  setMenus: "SET MENUS",
  setMenuSlots: "a set menu's SLOTS",
  posMenu: "POS MENU",
  entertainment: "ENTERTAINMENT",
};

export const fillFieldOf = (key: string): BeoFillField | undefined => BEO_FILL_FIELDS.find((f) => f.key === key);
export const fillSectionOf = (key: string): BeoFillSection | undefined => BEO_FILL_SECTIONS.find((s) => s.key === key);
