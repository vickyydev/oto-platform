import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, CircleAlert, Minus, MoreHorizontal, Plus, TriangleAlert, X } from "lucide-react";
import { beoQuantityOf } from "@shared/beoQuantity";
import { lineServingOf, withLineServing } from "@shared/beoServingTimes";
import { sameNameCategories, tillMenuSearch, type TillMenuItem } from "@shared/tillMenu";
import { bahtOfSatang, tillFiguresOf } from "@shared/tillBilling";
import { NO_CONVERSATION_WORDS } from "@shared/partyDeposit";
import { useTillMenu } from "../../till-menu-picker";
import { refusalWords } from "../../beo-till-billing";
import { queryClient } from "@/lib/queryClient";
import { beoRecordReadKey, useRecord } from "../RecordContext";
import { linkForSavedSetMenu, menuLinkAnswered, menuLinkSendAsk, resetFamilyChoices } from "../familyLinks";
import { openFamilySend } from "../FamilySendHost";
import { AttentionDot } from "../panes/parts";
import { dayWordsOf, setMenuBannerToneOf } from "../paneModel";
import { toneClass } from "../recordTones";
import { PartWindow } from "./PartWindow";
import { usePartWindow, type PartWindowController, type SaveQuestion } from "./usePartWindow";
import { typedClockOf } from "./eventWindowModel";
import { TimeField } from "./TimeField";
import {
  BILL_AT_SAVE_QUESTION,
  FOOD_FIELD_WORDS,
  adultsLineOf,
  adultsModeRefusal,
  adultsPreorderOf,
  allergyBodyOf,
  alwaysIncludedOf,
  bahtOfTyped,
  bodyBillsAtSave,
  choiceLineOf,
  codeOf,
  countOfTyped,
  dishSubOf,
  foodBodyOf,
  foodDraftOf,
  foodRefusalOf,
  foodSavedWordsOf,
  freshId,
  groupOfLine,
  inTheSet,
  isAlwaysIncluded,
  isUnpriced,
  lineFromMenu,
  lineWithItsPrice,
  linesOfOtherSetMenus,
  mayBillOf,
  nameOf,
  openChoicesOf,
  optionsOf,
  paidChangeRefusal,
  paidLinesHeldOf,
  priceOf,
  setMenuChangeWordsOf,
  setMenuItemsOf,
  unpricedWords,
  withoutLines,
  type CakeMode,
  type FoodDraft,
  type FoodLine,
  type FoodList,
  type FoodRead,
  type SetMenuItemRead,
  type SetMenuTemplateRead,
  type SetMenusAround,
} from "./foodWindowModel";
import type { AdultsMode } from "@shared/kitchenAdults";
import type { FoodSub } from "@shared/beoSteps";
import { useStepHost } from "../steps/StepHost";

/**
 * SCRUM-1095 (BEO redesign story C, C2; BUILD_PLAN.md 4.4, D6, D8, D10, D12, D16, R1; boards/
 * C-Food "Edit Food & Drinks", C-Tablet, C-TabletUpright, C-Phone): THE FOOD & DRINKS WINDOW.
 *
 * Two columns that stack on an upright tablet (the frame's `.br-win-cols`), the Save in the
 * window's footer, above a tablet's on-screen keyboard (the frame follows the visible screen,
 * risk C2). Left: the Allergy box (the one Allergies value, D8), the kitchen notes, the kids'
 * (set) menu with its serving time, one row per dish with a typed count and − and +, the set
 * menu's open choices in red, "Always included", and + Add a dish. Right: the adults' food (Own
 * menu · Same as kids · No adults' food, D6; Own starts with the adults' own dishes only), the
 * bar with + Add a drink, setup and table, the cake (no price, D12). In ⋯: no food for this
 * party, the set menu, the slips time.
 *
 * A dish's details are one tap deeper: when it is served, a note for the kitchen (or the bar), in
 * the set or an extra, and a price only for a dish the POS menu does not have (D16: a dish picked
 * from the POS menu takes the POS's name, code and price). + Add a dish searches the POS menu;
 * every match is a tap to choose, and Enter never picks.
 *
 * One Save (usePartWindow.ts): only the Food & Drinks part, with its version and what changed
 * (foodWindowModel.ts `foodBodyOf`). A line the POS has taken money for is never lowered, removed
 * or put in the set, and the window says why in today's words (SCRUM-1002); on a settled party the
 * Save first asks today's additional-bill question (SCRUM-1001). On a phone (D3) only the allergy
 * and the kitchen notes are changed, each in a sheet of its own (boards/C-Phone).
 */

export type FoodWindowFocus = "allergy" | "kitchenNotes";

const SAVED_ALLERGY = "Saved. The kitchen print and the Day-of view use it now.";

function Field({ label, attention, children, fit, htmlFor, sub }: { label: string; attention?: boolean; children: ReactNode; fit?: boolean; htmlFor?: string; sub?: string | null }) {
  return (
    <div className={`br-fld${fit ? " br-fit" : ""}`}>
      <label className="br-lb" htmlFor={htmlFor}>
        <span>{label}</span>
        {attention ? <AttentionDot /> : null}
      </label>
      {children}
      {sub ? <span className="br-mu">{sub}</span> : null}
    </div>
  );
}

function Picker({ id, value, onChange, label, children, testId }: { id?: string; value: string; onChange: (value: string) => void; label: string; children: ReactNode; testId: string }) {
  return (
    <span className="br-pick">
      <select id={id} className="br-in" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} data-testid={testId}>
        {children}
      </select>
      <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-pick-icon" />
    </span>
  );
}

/**
 * A time typed as the window reads it ("1445", "14.45" → 14:45 on leaving the box), or picked (SCRUM-1136:
 * the record's one time field, TimeField.tsx; a choice is typing that time and leaving the box). "Clear"
 * only where the time may stay empty: the slips time may not (`foodRefusalOf`).
 */
function TimeBox({ id, value, onChange, label, testId, clearable = true }: { id?: string; value: string; onChange: (value: string) => void; label: string; testId: string; clearable?: boolean }) {
  return (
    <TimeField
      id={id}
      value={value}
      onChange={onChange}
      label={label}
      name={label}
      placeholder="–"
      wrong={!!value.trim() && !typedClockOf(value)}
      clearable={clearable}
      testId={testId}
    />
  );
}

/**
 * Today's additional-bill question (SCRUM-1001), word for word, before a Save that writes the kitchen
 * or the bar and may bill: the route bills the party's new priced lines after any such Save, so the
 * window and the phone's kitchen-notes sheet both ask it (the allergy alone writes neither).
 */
function billQuestionOf(draft: FoodDraft, body: Record<string, unknown>, till: Parameters<typeof mayBillOf>[1]): SaveQuestion | null {
  return bodyBillsAtSave(body) && mayBillOf(draft, till)
    ? { words: BILL_AT_SAVE_QUESTION, yes: "Save and bill", no: "Cancel", cancelled: "Save cancelled before billing." }
    : null;
}

/** The phone's sheets (boards/C-Phone): the allergy, or the kitchen notes, each with its own Save. */
function FoodPhoneSheet({ onClose, focus }: { onClose: () => void; focus: FoodWindowFocus }) {
  const { eventId, reads } = useRecord();
  const readsRef = useRef(reads);
  readsRef.current = reads;
  const c = usePartWindow<FoodDraft>({
    part: "food",
    seedOf: (b) => foodDraftOf(b as unknown as FoodRead),
    path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/food`,
    // The allergy and the kitchen notes only: nothing else is written from a phone (D3, PART_ROUTES.md 5).
    bodyOf: ({ draft, seed, versions }) => {
      const allergy = allergyBodyOf({ draft, seed, versions });
      const full = foodBodyOf({ draft, seed, versions });
      const body: Record<string, unknown> = { version: versions.food ?? "" };
      if (allergy) body.allergies = allergy.allergies;
      if (full && "kitchenNotes" in full) body.kitchenNotes = full.kitchenNotes;
      return Object.keys(body).length > 1 ? body : null;
    },
    // The kitchen notes write the kitchen plan, after which the route bills (SCRUM-1001): asked as the window asks.
    askBeforeSave: ({ draft, body }) => billQuestionOf(draft, body, readsRef.current.till),
    savedWords: focus === "allergy" ? SAVED_ALLERGY : "Saved.",
    // The kitchen notes' Save says what the route answered of the bill, as the window does.
    savedWordsOf: (answer) => (focus === "allergy" ? SAVED_ALLERGY : foodSavedWordsOf(answer)),
    fieldWords: (key) => FOOD_FIELD_WORDS[key as keyof FoodDraft] ?? key,
    onClose,
  });
  // A draft kept from before (a reload) shows every box it changed.
  const showAllergy = focus === "allergy" || c.draft.allergy !== c.seed.allergy;
  const showKitchen = focus === "kitchenNotes" || c.draft.kitchenNotes !== c.seed.kitchenNotes;
  return (
    <PartWindow controller={c} title={focus === "allergy" ? "Edit the allergy" : "Edit the kitchen notes"} hint={null} width={640} size="small">
      <div className="br-win-col" style={{ maxWidth: "none" }} data-testid="beo-window-food-phone">
        {showAllergy ? <AllergyField c={c} /> : null}
        {showKitchen ? <KitchenNotesField c={c} /> : null}
      </div>
    </PartWindow>
  );
}

function AllergyField({ c }: { c: PartWindowController<FoodDraft> }) {
  const { beo, layout } = useRecord();
  const read = beo as unknown as FoodRead;
  // The older places the one value still reads (until story K moves them): shown, never copied into the box.
  const elsewhere = (read.allergy?.sources ?? []).filter((s) => s.source !== "allergies");
  return (
    <div className="br-fld">
      <label className="br-lb br-fw-allergy-label" htmlFor="fw-allergy">
        <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>Allergy</span>
      </label>
      <textarea
        id="fw-allergy"
        className="br-ta br-fw-allergy"
        value={c.draft.allergy}
        placeholder="Ask the family. Write who and what, for example: one child, peanuts."
        onChange={(e) => c.update({ allergy: e.target.value })}
        data-testid="fw-allergy"
      />
      {/* The boards' words: C-Food's in the window, C-Phone's on the phone's sheet, its last sentence
          said without the words the record never shows (D8: nothing on the record names an allergy-free state). */}
      <span className="br-mu">
        {layout === "phone"
          ? "The one place for allergies: the top of the BEO, the top of the kitchen block and the Day-of view all read it. An empty box never means there is none."
          : "The one home for allergies: shown at the top of the BEO, printed at the top of the kitchen sheet and in the Day-of view"}
      </span>
      {elsewhere.length > 0 ? (
        <div className="br-fw-elsewhere" data-testid="fw-allergy-elsewhere">
          {elsewhere.map((s) => (
            <p key={s.source} className="br-mu" style={{ margin: 0 }}>
              {`Also read from ${s.source === "day_of_dietary_notes" ? "the Day-of view's Dietary Notes" : "Requests and notes for the team"}: `}
              <span className="br-pre" style={{ color: "var(--br-allergy-text)" }}>{s.text}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function KitchenNotesField({ c }: { c: PartWindowController<FoodDraft> }) {
  const { layout } = useRecord();
  return (
    <Field label="Kitchen notes" htmlFor="fw-kitchen-notes" sub="Printed at the top of the kitchen block">
      <textarea
        id="fw-kitchen-notes"
        className="br-ta"
        value={c.draft.kitchenNotes}
        placeholder={layout === "phone" ? "Food wishes, how to cut the fruit" : "Anything the kitchen should know"}
        onChange={(e) => c.update({ kitchenNotes: e.target.value })}
        data-testid="fw-kitchen-notes"
      />
    </Field>
  );
}

/** The Food & Drinks window: the phone's sheets on a phone (D3), the whole part elsewhere. */
export function FoodWindow({ onClose, focus }: { onClose: () => void; focus?: FoodWindowFocus | null }) {
  const { layout } = useRecord();
  if (layout === "phone") return <FoodPhoneSheet onClose={onClose} focus={focus ?? "allergy"} />;
  return <FoodPlanWindow onClose={onClose} />;
}

interface HostList {
  source?: "employee" | "user";
  items?: Array<{ id: string; fullName?: string | null; nickname?: string | null }>;
}

function FoodPlanWindow({ onClose }: { onClose: () => void }) {
  const { eventId, beo, reads, ask, beforeOutside, toast } = useRecord();
  const read = beo as unknown as FoodRead & { branchId?: string | null; eventDate?: string | null; branch?: { timezone?: string | null } | null; kitchenPlan?: FoodRead["kitchenPlan"] };
  const readsRef = useRef(reads);
  readsRef.current = reads;

  // Boxes holding what is no value yet (a count of "abc", a price of "x"): the Save is refused while any does.
  const invalid = useRef(new Map<string, string>());
  const setInvalid = useCallback((key: string, words: string | null) => {
    if (words) invalid.current.set(key, words);
    else invalid.current.delete(key);
  }, []);
  const seedRef = useRef<FoodDraft | null>(null);
  // SCRUM-1138 (fault 2): the draft as its Save sends it, without the lines of a set menu left (set each render).
  const leftRef = useRef<(draft: FoodDraft, seed: FoodDraft) => FoodDraft>((draft) => draft);

  const c = usePartWindow<FoodDraft>({
    part: "food",
    seedOf: (b) => foodDraftOf(b as unknown as FoodRead),
    path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/food`,
    refusalOf: (draft) => invalid.current.values().next().value ?? foodRefusalOf(draft, seedRef.current ?? draft),
    bodyOf: (input) => foodBodyOf({ ...input, draft: leftRef.current(input.draft, input.seed) }),
    // SCRUM-1001: asked only when this Save may put something new on the party's bills at the POS.
    askBeforeSave: ({ draft, body }) => billQuestionOf(draft, body, readsRef.current.till),
    savedWords: "Saved. The POS uses this plan now.",
    savedWordsOf: foodSavedWordsOf,
    fieldWords: (key) => FOOD_FIELD_WORDS[key as keyof FoodDraft] ?? key,
    onClose,
  });
  const { draft, seed, update } = c;
  seedRef.current = seed;

  // ─── What the window chooses from ───
  const branchId = typeof read.branchId === "string" ? read.branchId : null;
  const tillMenu = useTillMenu(branchId, { enabled: true, editable: true });
  const templates = useQuery<SetMenuTemplateRead[]>({ queryKey: ["/api/beo/set-menu-templates"], staleTime: 60_000 });
  const hosts = useQuery<HostList>({ queryKey: ["/api/beo/party-hosts"], staleTime: 60_000 });
  const departments = useQuery<Array<{ id: string; name: string }>>({ queryKey: ["/api/departments"], staleTime: 60_000 });
  const partyDate = typeof read.eventDate === "string" ? read.eventDate : null;
  const charge = useMemo(() => ({ till: { known: tillMenu.index.known, byCode: tillMenu.index.byCode }, partyDate }), [tillMenu.index, partyDate]);
  const items = useMemo(() => setMenuItemsOf(draft, read, templates.data), [draft, read, templates.data]);

  // ─── Lines the POS has taken money for (SCRUM-1002), as the plan was read ───
  const held = useMemo(() => paidLinesHeldOf(seed, reads.till), [seed, reads.till]);

  // ─── A set menu changed or switched off (SCRUM-1138): the lines of the one left go with Save, said first ───
  const setsAround = (d: FoodDraft, s: FoodDraft): SetMenusAround => {
    const currentId = d.setMenuOn ? d.setMenuId : "";
    return {
      seed: setMenuItemsOf(s, read, templates.data),
      current: setMenuItemsOf(d, read, templates.data),
      others: (templates.data ?? []).filter((t) => t.id !== currentId).map((t) => (Array.isArray(t.items) ? (t.items as SetMenuItemRead[]) : [])),
    };
  };
  leftRef.current = (d, s) => withoutLines(d, linesOfOtherSetMenus(d, s, setsAround(d, s), paidLinesHeldOf(s, readsRef.current.till)));
  const visible = leftRef.current(draft, seed);
  const seedSetName = (read.kitchenPlan?.setMenuTemplate?.id === seed.setMenuId && read.kitchenPlan?.setMenuTemplate?.name) || templates.data?.find((t) => t.id === seed.setMenuId)?.name || null;
  const setChangeWords = setMenuChangeWordsOf(draft, seed, setsAround(draft, seed).seed, seedSetName);
  const [paidSaid, setPaidSaid] = useState<{ key: string; words: string } | null>(null);
  const settled = tillFiguresOf(reads.till)?.kind === "sale";

  const changeLine = (list: FoodList, id: string, next: FoodLine | null): boolean => {
    const was = draft[list].find((l) => l.id === id);
    if (!was) return false;
    const refused = paidChangeRefusal(was, next, held);
    if (refused) {
      setPaidSaid({ key: `${list}:${id}`, words: refused });
      return false;
    }
    setPaidSaid(null);
    update((d) => ({ ...d, [list]: next ? d[list].map((l) => (l.id === id ? next : l)) : d[list].filter((l) => l.id !== id) }));
    return true;
  };
  const addLine = (list: FoodList, line: FoodLine) => {
    setPaidSaid(null);
    // A dish added to the adults' food is their own menu (the 18 November ruling of SCRUM-998).
    update((d) => ({ ...d, [list]: [...d[list], line], ...(list === "adults" ? { adultsMode: "own" as AdultsMode } : {}) }));
  };
  /** A dish's own serving time (SCRUM-1033), set on the draft's whole list: a group's dishes share one time. */
  const serveAt = (list: FoodList, id: string, clock: string) =>
    update((d) => {
      const index = d[list].findIndex((l) => l.id === id);
      if (index < 0) return d;
      const own = lineServingOf(d[list][index]);
      return { ...d, [list]: withLineServing(d[list], index, { time: clock, group: own?.group ?? "" }) };
    });

  // ─── The adults' food (D6) ───
  const [adultsSaid, setAdultsSaid] = useState<string | null>(null);
  const chooseAdults = (to: AdultsMode) => {
    const refused = adultsModeRefusal(draft, to, held);
    if (refused) {
      setAdultsSaid(refused);
      return;
    }
    setAdultsSaid(null);
    update({ adultsMode: to });
  };

  // ─── ⋯ options ───
  const [optionsOpen, setOptionsOpen] = useState(false);

  // ─── C4: the family's menu link beside the set menu, and "Reset the family's choices" in ⋯ ───
  // Both write at once to the family's link, outside this window's Save, and work from the saved BEO:
  // with changes in the window, the record asks "Save first?" and saves it (the window then closes and
  // the record says the result); with none, the window stays and says it here (familyLinks.ts).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const linkBusy = useRef(false);
  const [linkSaid, setLinkSaid] = useState<{ words: string; refused: boolean } | null>(null);
  /** The words in the window while it stays open; at the record's foot once it saved and closed. */
  const say = (words: string, refused: boolean, closed: boolean) => {
    if (closed || !mounted.current) toast(words);
    else setLinkSaid({ words, refused });
  };
  const noChat = reads.deposit?.status === "ok" ? !reads.deposit.answer.hasConversation : !(read as { inboxConversationId?: string | null }).inboxConversationId;
  const familyLinked = !!(read.kitchenPlan as { setMenuSelectionStatus?: unknown } | null | undefined)?.setMenuSelectionStatus;
  /** A link made again or reset clears the set-menu dishes: an open window with nothing typed takes the part as it now is. */
  const followTheSaved = async (closed: boolean) => {
    if (closed || !mounted.current) return;
    await queryClient.refetchQueries({ queryKey: beoRecordReadKey(eventId), exact: true });
    const fresh = queryClient.getQueryData<{ partVersions?: { food?: string } }>(beoRecordReadKey(eventId));
    if (!mounted.current || !fresh?.partVersions?.food || fresh.partVersions.food === c.versions.food) return;
    await c.loadNewest();
    c.setBanner(null);
  };
  const sendTheLink = async () => {
    setOptionsOpen(false);
    // A party with no inbox chat: the assistant has nowhere to post, said at once (nothing saved, nothing asked).
    if (noChat) {
      setLinkSaid({ words: NO_CONVERSATION_WORDS, refused: true });
      return;
    }
    setLinkSaid(null);
    // With changes, going on means the window was saved (and closes): the rest is said by the record.
    const closed = c.dirty;
    // SCRUM-1116: the button stays as it is while the link is got ready (a second press meanwhile does
    // nothing), so it keeps the focus the send window gives back when it closes.
    if (linkBusy.current) return;
    linkBusy.current = true;
    try {
      if (!(await beforeOutside({ kind: "send", what: "The menu link" }))) return;
      if (!(await linkForSavedSetMenu(eventId, ask))) return;
      await followTheSaved(closed);
    } catch (err) {
      say(refusalWords(err, "The menu link was not sent."), true, closed);
      return;
    } finally {
      linkBusy.current = false;
    }
    // SCRUM-1116: the record's send window shows who receives it and the exact words; only its Send
    // posts the link (FamilySendHost, which stays when this window has saved and closed).
    openFamilySend(menuLinkSendAsk(eventId), (outcome) => {
      menuLinkAnswered(eventId);
      if (outcome.ok) say("The menu link is in the family's chat.", false, closed);
      else say(outcome.words, true, closed);
    });
  };
  const resetTheChoices = async () => {
    setOptionsOpen(false);
    setLinkSaid(null);
    const closed = c.dirty;
    if (!(await beforeOutside({ kind: "send", what: "Resetting the family's choices" }))) return;
    try {
      const done = await resetFamilyChoices(eventId, ask);
      if (!done) return;
      await followTheSaved(closed);
      say(done, false, closed);
    } catch (err) {
      say(refusalWords(err, "The family's choices were not reset."), true, closed);
    }
  };
  const hasPackage = !!seed.slipsTime || !!(read as { packageSnapshot?: unknown }).packageSnapshot;
  const activeTemplates = (templates.data ?? []).filter((t) => t.isActive !== false || t.id === draft.setMenuId);

  // ─── Setup ───
  const staff = hosts.data?.items ?? [];
  const staffType = hosts.data?.source === "user" ? "user" : "employee";
  const whoKey = draft.whoId ? `${draft.whoType || "employee"}:${draft.whoId}` : draft.who.trim() ? "held" : "";
  const whoListed = (staff.some((p) => `${staffType}:${p.id}` === whoKey) || (departments.data ?? []).some((d) => `department:${d.id}` === whoKey));
  const [taskOn, setTaskOn] = useState(false);
  const [taskWords, setTaskWords] = useState("");
  const addTask = () => {
    const words = taskWords.trim();
    if (words) update((d) => ({ ...d, tasks: [...d.tasks, { id: freshId("task"), itemLabel: words, notes: "" }] }));
    setTaskWords("");
    setTaskOn(false);
  };

  const tz = typeof read.branch?.timezone === "string" && read.branch.timezone ? read.branch.timezone : "Asia/Bangkok";
  const kp = read.kitchenPlan ?? null;
  const setName = draft.setMenuOn ? (kp?.setMenuTemplate?.id === draft.setMenuId && kp?.setMenuTemplate?.name) || templates.data?.find((t) => t.id === draft.setMenuId)?.name || null : null;
  const status = kp?.setMenuSelectionStatus ?? null;
  const setMenuWords = draft.setMenuOn
    ? draft.setMenuId
      ? [`Set menu: ${setName ?? "the party's set menu"}`, draft.setMenuId === seed.setMenuId && status?.isSubmitted ? `the family's choices are in${dayWordsOf(status.submittedAt, reads.now, tz) ? `, ${dayWordsOf(status.submittedAt, reads.now, tz)}` : ""}` : "waiting for the family's choices"].join(" · ")
      : "Set menu: none chosen yet. Choose it in ⋯."
    : null;
  const setMenuTone = setMenuBannerToneOf({ chosen: !!draft.setMenuId, choicesIn: draft.setMenuId === seed.setMenuId && !!status?.isSubmitted });

  const kidsRows = visible.kids.filter((l) => !isAlwaysIncluded(l, items));
  // SCRUM-1138: every dish the set always includes, stored or not (listed only, never sent).
  const included = alwaysIncludedOf(visible.kids, items, visible.adults);
  const open = draft.food ? openChoicesOf(items, visible.kids) : [];
  const unpricedOf = (lines: readonly FoodLine[]) => unpricedWords(lines.filter(isUnpriced).length);
  const rowsProps = { items, charge, held, paidSaid, changeLine, serveAt, setInvalid };

  // SCRUM-1101 (story I): in a new party's steps the window shows one of Food & Drinks' five parts per
  // step (boards/B-NewParty: Allergy and kitchen notes, Kids' set menu, Adults' food, Bar and cake,
  // Setup & table); in the record, all of them.
  const step = useStepHost();
  const inSteps = step !== null;
  const only: FoodSub | null = step?.foodSub ?? null;
  const shown = (sub: FoodSub) => only === null || only === sub;
  const foodOff = (
    <div className="br-fld" data-testid="fw-food-off">
      <p className="br-body" style={{ margin: 0 }}>Off: no food for this party. The kitchen gets no slip for it. The dishes are kept if you switch it back.</p>
      <div>
        <button type="button" className="br-tb" style={{ marginLeft: -8 }} onClick={() => update({ food: true })} data-testid="fw-food-on">Switch food back on</button>
      </div>
    </div>
  );

  return (
    <PartWindow
      controller={c}
      title="Edit Food & Drinks"
      hint={setChangeWords ?? "Saving updates the kitchen plan the POS uses."}
      width={1088}
      size="tall"
      headerActions={
        <span className="br-fw-opts-wrap">
          <button type="button" className="br-ib" aria-label="Food and Drinks options" aria-expanded={optionsOpen} onClick={() => setOptionsOpen((o) => !o)} data-testid="fw-options">
            <MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {optionsOpen ? (
            <div className="br-fw-opts" role="group" aria-label="Food and Drinks options" data-testid="fw-options-menu">
              <label className="br-fw-opt">
                <input type="checkbox" checked={!draft.food} onChange={(e) => update({ food: !e.target.checked })} data-testid="fw-no-food" />
                <span>No food for this party</span>
              </label>
              <label className="br-fw-opt">
                <input
                  type="checkbox"
                  checked={draft.setMenuOn}
                  onChange={(e) => update({ setMenuOn: e.target.checked, ...(e.target.checked ? {} : { setMenuId: "" }) })}
                  data-testid="fw-set-menu-on"
                />
                <span>Set menu</span>
              </label>
              {draft.setMenuOn ? (
                <Picker value={draft.setMenuId} onChange={(value) => update({ setMenuId: value })} label="Set menu" testId="fw-set-menu">
                  <option value="">Choose a set menu</option>
                  {activeTemplates.map((t) => <option key={t.id} value={t.id}>{t.name ?? "Set menu"}</option>)}
                </Picker>
              ) : null}
              {setChangeWords ? <span className="br-mu" data-testid="fw-set-menu-change">{setChangeWords}</span> : null}
              {familyLinked ? (
                <button type="button" className="br-tb br-fw-opt-act" onClick={() => void resetTheChoices()} data-testid="fw-reset-choices">
                  Reset the family&apos;s choices
                </button>
              ) : null}
              {hasPackage ? (
                <div className="br-fw-opt">
                  <label htmlFor="fw-slips">Kitchen slips print at</label>
                  <TimeBox id="fw-slips" value={draft.slipsTime} onChange={(value) => update({ slipsTime: value })} label="Kitchen slips print at" testId="fw-slips" clearable={false} />
                </div>
              ) : null}
            </div>
          ) : null}
        </span>
      }
    >
      <div className="br-win-cols" data-testid="beo-window-food-fields">
        <div className="br-win-col">
          {shown("allergy") ? (
            <>
              <AllergyField c={c} />
              <KitchenNotesField c={c} />
            </>
          ) : null}
          {!shown("kids") ? null : draft.food ? (
            <section className="br-fld" data-testid="fw-kids">
              <div className="br-fw-head">
                {/* In a new party's steps the step's own title names it (boards/B-NewParty). */}
                {inSteps ? <span className="br-h3" /> : <h3 className="br-h3">{draft.setMenuOn ? "Kids' set menu" : "Kids' menu"}</h3>}
                <label className="br-fw-served">
                  <span className="br-lb">Served</span>
                  <TimeBox value={draft.kidsTime} onChange={(value) => update({ kidsTime: value })} label="Kids' menu served at" testId="fw-kids-time" />
                </label>
              </div>
              {setMenuWords ? (
                // SCRUM-1127: the banner in the family's choices' tone, the tint across the row with its button inside.
                <div className={`br-fw-setrow ${toneClass(setMenuTone)}`} data-tone={setMenuTone} data-testid="fw-set-menu-banner">
                  <p className="br-mu" data-testid="fw-set-menu-words">{setMenuWords}</p>
                  {draft.setMenuOn && draft.setMenuId ? (
                    <button type="button" className="br-tb" onClick={() => void sendTheLink()} data-testid="fw-menu-link">
                      Send the menu link
                    </button>
                  ) : null}
                </div>
              ) : null}
              {linkSaid ? (
                <p role={linkSaid.refused ? "alert" : "status"} className={linkSaid.refused ? "br-refused" : "br-said"} style={{ margin: 0 }} data-testid="fw-link-said">
                  {linkSaid.words}
                </p>
              ) : null}
              <DishRows list="kids" lines={kidsRows} menuTime={draft.kidsTime} {...rowsProps} />
              {open.map((group) => (
                <OpenChoice key={String(group.id)} group={group} onChoose={(option) => addLine("kids", choiceLineOf(group, option))} />
              ))}
              {unpricedOf(kidsRows) ? <p className="br-fw-unpriced" data-testid="fw-kids-unpriced"><span className="br-dot" aria-hidden="true" />{unpricedOf(kidsRows)}</p> : null}
              {included.length > 0 ? (
                <>
                  <div className="br-included-label">Always included</div>
                  <div role="list" data-testid="fw-included">
                    {included.map((line) => (
                      <div key={line.id} role="listitem" className="br-fw-included">
                        <span className="br-dn">{nameOf(line)}</span>
                        <span className="br-mu">Included</span>
                        <span className="br-dc">{`× ${beoQuantityOf(line.quantity)}`}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
              <AddDish list="kids" word="dish" where="the kids' menu" menu={tillMenu} onAdd={(line) => addLine("kids", line)} />
            </section>
          ) : (
            foodOff
          )}
        </div>

        <div className="br-win-col">
          {!shown("adults") ? null : draft.food ? (
            <section className="br-fld" data-testid="fw-adults" data-mode={draft.adultsMode}>
              <div className="br-fw-head">
                {inSteps ? (
                  // The step's title names it, and its stepper and the line under the choice say it is not chosen.
                  <span className="br-h3" />
                ) : (
                  <h3 className="br-h3">
                    Adults&apos; food
                    {draft.adultsMode === "unset" ? <AttentionDot /> : null}
                  </h3>
                )}
                {draft.adultsMode !== "none" ? (
                  <label className="br-fw-served">
                    <span className="br-lb">Served</span>
                    <TimeBox value={draft.adultsTime} onChange={(value) => update({ adultsTime: value })} label="Adults' menu served at" testId="fw-adults-time" />
                  </label>
                ) : null}
              </div>
              <div role="group" aria-label="Adults' food" className="br-seg" data-testid="fw-adults-mode">
                {([["own", "Own menu"], ["same", "Same as kids"], ["none", "No adults' food"]] as const).map(([mode, words]) => (
                  <button key={mode} type="button" aria-pressed={draft.adultsMode === mode} onClick={() => chooseAdults(mode)} data-testid={`fw-adults-${mode}`}>
                    {words}
                  </button>
                ))}
              </div>
              {adultsSaid ? <PaidLine words={adultsSaid} testId="fw-adults-said" /> : null}
              {draft.adultsMode === "own" ? (
                <>
                  <DishRows list="adults" lines={visible.adults} menuTime={draft.adultsTime} empty="No dishes yet. The adults' menu starts empty: nothing is copied from the kids'." {...rowsProps} />
                  {adultsPreorderOf(visible.adults) ? <p className="br-foot" style={{ textAlign: "right" }} data-testid="fw-adults-preorder">{adultsPreorderOf(visible.adults)}</p> : null}
                  {unpricedOf(visible.adults) ? <p className="br-fw-unpriced"><span className="br-dot" aria-hidden="true" />{unpricedOf(visible.adults)}</p> : null}
                  <AddDish list="adults" word="dish" where="the adults' food" menu={tillMenu} onAdd={(line) => addLine("adults", line)} />
                </>
              ) : (
                <p className={`br-val${draft.adultsMode === "unset" ? "" : " br-empty"}`} style={{ margin: 0 }} data-testid="fw-adults-line">{adultsLineOf(draft.adultsMode)}</p>
              )}
            </section>
          ) : only === "adults" ? (
            foodOff
          ) : null}

          {shown("barcake") ? (
          <section className="br-fld" data-testid="fw-bar">
            <div className="br-fw-head">
              <h3 className="br-h3">Bar</h3>
              <label className="br-fw-served">
                <span className="br-lb">Served</span>
                <TimeBox value={draft.barTime} onChange={(value) => update({ barTime: value })} label="Bar drinks served at" testId="fw-bar-time" />
              </label>
            </div>
            <DishRows list="bar" lines={draft.bar} menuTime={draft.barTime} empty="No drinks yet." {...rowsProps} />
            {draft.bar.length > 0 ? <p className="br-foot" style={{ textAlign: "right" }}>{`${draft.bar.reduce((sum, l) => sum + beoQuantityOf(l.quantity), 0)} drinks`}</p> : null}
            {unpricedOf(draft.bar) ? <p className="br-fw-unpriced"><span className="br-dot" aria-hidden="true" />{unpricedOf(draft.bar)}</p> : null}
            <AddDish list="bar" word="drink" where="the bar" menu={tillMenu} onAdd={(line) => addLine("bar", line)} />
          </section>
          ) : null}

          {shown("setup") ? (
          <section className="br-fld" data-testid="fw-setup">
            {inSteps ? null : <h3 className="br-h3">Setup &amp; table</h3>}
            <div className="br-fld-row">
              <Field label="Ready by" fit htmlFor="fw-ready-by">
                <TimeBox id="fw-ready-by" value={draft.readyBy} onChange={(value) => update({ readyBy: value })} label="Setup ready by" testId="fw-ready-by" />
              </Field>
              <Field label="Who sets up" attention={!draft.who.trim()} htmlFor="fw-who">
                <Picker
                  id="fw-who"
                  label="Who sets up"
                  value={whoKey}
                  onChange={(value) => {
                    if (value === "held") return;
                    if (!value) return update({ who: "", whoId: "", whoType: "" });
                    const [type, ...rest] = value.split(":");
                    const id = rest.join(":");
                    const person = staff.find((p) => p.id === id);
                    const dept = (departments.data ?? []).find((d) => d.id === id);
                    const words = type === "department" ? `${dept?.name ?? "Department"} (Dept)` : person ? (person.nickname ? `${person.nickname} (${person.fullName ?? ""})` : person.fullName ?? "Staff") : "";
                    update({ who: words, whoId: id, whoType: type ?? "" });
                  }}
                  testId="fw-who"
                >
                  <option value="">Not set</option>
                  {whoKey && !whoListed ? <option value={whoKey === "held" ? "held" : whoKey}>{draft.who || "The party's setup person"}</option> : null}
                  {staff.length > 0 ? (
                    <optgroup label="Staff">
                      {staff.map((p) => <option key={p.id} value={`${staffType}:${p.id}`}>{p.nickname ? `${p.nickname} (${p.fullName ?? ""})` : p.fullName ?? "Staff"}</option>)}
                    </optgroup>
                  ) : null}
                  {(departments.data ?? []).length > 0 ? (
                    <optgroup label="A department">
                      {(departments.data ?? []).map((d) => <option key={d.id} value={`department:${d.id}`}>{d.name}</option>)}
                    </optgroup>
                  ) : null}
                </Picker>
              </Field>
            </div>
            <Field label="Decoration" htmlFor="fw-decoration">
              <input id="fw-decoration" className="br-in" value={draft.decoration} placeholder="Balloons, colours, theme" onChange={(e) => update({ decoration: e.target.value })} data-testid="fw-decoration" />
            </Field>
            <div className="br-fld">
              <span className="br-lb">Tasks</span>
              {draft.tasks.length > 0 ? (
                <div role="list" data-testid="fw-tasks">
                  {draft.tasks.map((task) => (
                    <div key={task.id} role="listitem" className="br-fw-task">
                      <span className="br-dn">{task.itemLabel}</span>
                      <button type="button" className="br-ib" aria-label={`Remove ${task.itemLabel}`} onClick={() => update((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== task.id) }))}>
                        <X size={16} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              {taskOn ? (
                <div className="br-fld-row" style={{ alignItems: "center" }}>
                  <input
                    className="br-in"
                    aria-label="New task"
                    placeholder="Type a task"
                    value={taskWords}
                    onChange={(e) => setTaskWords(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addTask();
                      }
                    }}
                    data-testid="fw-task-words"
                  />
                  <button type="button" className="br-qb" onClick={addTask} data-testid="fw-task-add">Add</button>
                  <button type="button" className="br-qb" onClick={() => { setTaskOn(false); setTaskWords(""); }}>Cancel</button>
                </div>
              ) : (
                <div>
                  <button type="button" className="br-tb" style={{ marginLeft: -8 }} onClick={() => setTaskOn(true)} data-testid="fw-task-on">+ Add a task</button>
                </div>
              )}
            </div>
            <Field label="Setup notes" htmlFor="fw-setup-notes" sub="Printed for setup">
              <textarea id="fw-setup-notes" className="br-ta" value={draft.setupNotes} placeholder="Anything the setup team should know" onChange={(e) => update({ setupNotes: e.target.value })} data-testid="fw-setup-notes" />
            </Field>
          </section>
          ) : null}

          {draft.food && shown("barcake") ? (
            <section className="br-fld" data-testid="fw-cake">
              <div className="br-fw-head">
                <h3 className="br-h3">Cake</h3>
                {draft.cake !== "NONE" ? (
                  <label className="br-fw-served">
                    <span className="br-lb">At</span>
                    <TimeBox value={draft.cakeTime} onChange={(value) => update({ cakeTime: value })} label="Cake time" testId="fw-cake-time" />
                  </label>
                ) : null}
              </div>
              <div role="group" aria-label="Cake" className="br-seg" data-testid="fw-cake-mode">
                {([["NONE", "No cake"], ["INTERNAL", "Our cake"], ["EXTERNAL", "Own cake"]] as const).map(([mode, words]) => (
                  <button key={mode} type="button" aria-pressed={draft.cake === mode} onClick={() => update({ cake: mode as CakeMode })}>
                    {words}
                  </button>
                ))}
              </div>
              {draft.cake === "INTERNAL" ? (
                <Field label="How many cakes" fit htmlFor="fw-cake-qty">
                  <input id="fw-cake-qty" className="br-in br-ct" inputMode="numeric" value={draft.cakeQty} onChange={(e) => update({ cakeQty: e.target.value })} data-testid="fw-cake-qty" />
                </Field>
              ) : null}
              {draft.cake !== "NONE" ? (
                <>
                  <span className="br-mu" data-testid="fw-cake-no-price">Not charged from here. A cake to charge is added as a dish with its price.</span>
                  <Field label="Cake note" htmlFor="fw-cake-note">
                    <input id="fw-cake-note" className="br-in" value={draft.cakeNote} placeholder="Candles, writing, flavour" onChange={(e) => update({ cakeNote: e.target.value })} data-testid="fw-cake-note" />
                  </Field>
                </>
              ) : null}
            </section>
          ) : null}
          {settled ? <p className="br-mu" style={{ margin: 0 }} data-testid="fw-settled">The party is settled at the POS: a dish added or raised here is billed to the party on an additional bill when you save; a line already paid stays as billed.</p> : null}
        </div>
      </div>
    </PartWindow>
  );
}

/** One line of today's paid-line refusal, under the row or the switch it answers (role alert: it is said at once). */
function PaidLine({ words, testId }: { words: string; testId: string }) {
  return (
    <div role="alert" className="br-alert-line" data-testid={testId}>
      <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
      <span>{words}</span>
    </div>
  );
}

/** A set-menu choice the family has not made: red, as the record marks it; a tap to choose it here. */
function OpenChoice({ group, onChoose }: { group: SetMenuItemRead; onChoose: (option: string) => void }) {
  const label = typeof group.label === "string" && group.label.trim() ? group.label.trim() : "A choice";
  const options = optionsOf(group);
  return (
    <div className="br-fw-open" data-testid="fw-open-choice">
      <span className="br-choice-open">
        <span>{`${label}: not chosen yet`}</span>
        <AttentionDot />
      </span>
      {options.length > 0 ? (
        <Picker value="" onChange={(value) => value && onChoose(value)} label={`Choose ${label}`} testId="fw-open-choice-pick">
          <option value="">Choose…</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </Picker>
      ) : null}
    </div>
  );
}

interface RowsProps {
  list: FoodList;
  lines: readonly FoodLine[];
  menuTime: string;
  empty?: string;
  items: readonly SetMenuItemRead[];
  charge: { till: { known: boolean; byCode: ReadonlyMap<string, { priceSatang: number; priceWeekendSatang: number }> }; partyDate: string | null };
  held: ReadonlyMap<string, number>;
  paidSaid: { key: string; words: string } | null;
  changeLine: (list: FoodList, id: string, next: FoodLine | null) => boolean;
  serveAt: (list: FoodList, id: string, clock: string) => void;
  setInvalid: (key: string, words: string | null) => void;
}

function DishRows(props: RowsProps) {
  const { list, lines, empty } = props;
  const [openRow, setOpenRow] = useState<string | null>(null);
  if (lines.length === 0) return empty ? <p className="br-val br-empty" style={{ margin: 0 }} data-testid={`fw-${list}-empty`}>{empty}</p> : null;
  return (
    <div role="list" className="br-fw-rows" data-testid={`fw-${list}-dishes`}>
      {lines.map((line) => (
        <DishRow key={line.id} line={line} open={openRow === line.id} onToggle={() => setOpenRow((o) => (o === line.id ? null : line.id))} {...props} />
      ))}
    </div>
  );
}

/** A count typed in a box, with − and +: only a whole number from 1 reaches the draft; anything else is marked and holds the Save. */
function CountBox({ value, name, onCount, invalidKey, setInvalid }: { value: number; name: string; onCount: (n: number) => boolean; invalidKey: string; setInvalid: (key: string, words: string | null) => void }) {
  const [typed, setTyped] = useState(String(value));
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    setTyped(String(value));
    setWrong(false);
    setInvalid(invalidKey, null);
  }, [value, invalidKey, setInvalid]);
  useEffect(() => () => setInvalid(invalidKey, null), [invalidKey, setInvalid]);
  return (
    <span className="br-fw-count">
      <button type="button" className="br-ib br-fw-step" aria-label={`One fewer ${name}`} onClick={() => onCount(Math.max(1, value - 1))} disabled={value <= 1} data-testid="fw-dish-less">
        <Minus size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <input
        className={`br-in br-ct${wrong ? " br-wrong" : ""}`}
        inputMode="numeric"
        aria-label={`${name} count`}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          const n = countOfTyped(e.target.value);
          if (n === null) {
            setWrong(true);
            setInvalid(invalidKey, `The count of ${name} is a whole number from 1 to 999,999.`);
            return;
          }
          setWrong(false);
          setInvalid(invalidKey, null);
          // A count the window refuses (a paid line lowered) goes back to the line's own.
          if (n !== value && !onCount(n)) setTyped(String(value));
        }}
        data-testid="fw-dish-count"
      />
      <button type="button" className="br-ib br-fw-step" aria-label={`One more ${name}`} onClick={() => onCount(Math.min(999_999, value + 1))} data-testid="fw-dish-more">
        <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </span>
  );
}

function DishRow({ list, line, open, onToggle, menuTime, items, charge, held, paidSaid, changeLine, serveAt, setInvalid }: RowsProps & { line: FoodLine; open: boolean; onToggle: () => void }) {
  const name = nameOf(line) || "Unnamed";
  const count = beoQuantityOf(line.quantity);
  const paid = held.get(line.id);
  const sub = dishSubOf(line, list, { items, menuTime, charge, paid });
  const group = groupOfLine(line, items);
  const choices = group?.type === "choice_group" ? optionsOf(group) : [];
  const flag = isUnpriced(line);
  const set = (patch: Record<string, unknown>) => changeLine(list, line.id, { ...line, ...patch });
  const said = paidSaid?.key === `${list}:${line.id}` ? paidSaid.words : null;

  // The dish's own serving time ("Serve at"), held as typed until it is a time.
  const ownTime = lineServingOf(line)?.time ?? "";
  const [at, setAt] = useState(ownTime);
  useEffect(() => setAt(ownTime), [ownTime]);
  const atKey = `at:${list}:${line.id}`;
  const commitAt = (typed: string) => {
    const clock = typedClockOf(typed);
    if (typed.trim() && !clock) {
      setInvalid(atKey, `${name}: its serving time is a time such as 16:15, or empty.`);
      return;
    }
    setInvalid(atKey, null);
    if ((clock ?? "") !== ownTime) serveAt(list, line.id, clock ?? "");
  };
  // A price typed only for a dish the POS menu does not have (D16).
  const priced = !inTheSet(line) && !codeOf(line);
  const [price, setPrice] = useState(priceOf(line) === null ? "" : String(priceOf(line)));
  const priceKey = `price:${list}:${line.id}`;

  return (
    <div role="listitem" className={`br-fw-row${open ? " br-open" : ""}`} data-testid="fw-dish" data-list={list} data-id={line.id}>
      <div className="br-fw-line">
        <button type="button" className="br-fw-name" aria-expanded={open} onClick={onToggle} data-testid="fw-dish-open">
          <span className="br-fw-name-words">
            <span className="br-dn">{name}</span>
            <span className={`br-fw-sub${flag ? " br-fw-flag" : ""}`} data-testid="fw-dish-sub">{sub}</span>
          </span>
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="br-fw-chev" />
        </button>
        <CountBox value={count} name={name} onCount={(n) => set({ quantity: n })} invalidKey={`count:${list}:${line.id}`} setInvalid={setInvalid} />
      </div>
      {said ? <PaidLine words={said} testId="fw-paid-said" /> : null}
      {open ? (
        <div className="br-fw-details" data-testid="fw-dish-details">
          {choices.length > 0 ? (
            <Field label={`Choice for ${typeof group?.label === "string" ? group.label : "the set"}`}>
              <Picker value={String(line.itemName ?? "")} onChange={(value) => set({ itemName: value })} label={`Choice for ${typeof group?.label === "string" ? group.label : "the set"}`} testId="fw-dish-choice">
                {!choices.includes(String(line.itemName ?? "")) ? <option value={String(line.itemName ?? "")}>{name}</option> : null}
                {choices.map((o) => <option key={o} value={o}>{o}</option>)}
              </Picker>
            </Field>
          ) : null}
          <div className="br-fld-row">
            <Field label="Serve at" fit>
              {/* SCRUM-1136: typed as before, or picked (a choice is typing it and leaving the box); empty, it opens at its menu's time. */}
              <TimeField
                value={at}
                onChange={(typed) => {
                  setAt(typed);
                  setInvalid(atKey, typed.trim() && !typedClockOf(typed) ? `${name}: its serving time is a time such as 16:15, or empty.` : null);
                }}
                onLeave={commitAt}
                label={`Serve ${name} at`}
                name={`Serve ${name} at`}
                placeholder={typedClockOf(menuTime) ?? "–"}
                wrong={!!at.trim() && !typedClockOf(at)}
                clearable
                opensAt={typedClockOf(menuTime)}
                testId="fw-dish-at"
              />
            </Field>
            <Field label={list === "bar" ? "Note for the bar" : "Note for the kitchen"}>
              <input
                className="br-in"
                aria-label={`${list === "bar" ? "Note for the bar" : "Note for the kitchen"}: ${name}`}
                placeholder={list === "bar" ? "For example: no ice" : "For example: no chilli"}
                value={typeof line.notes === "string" && !/^\(.+\)$/.test(line.notes.trim()) ? line.notes : ""}
                onChange={(e) => set({ notes: e.target.value })}
                data-testid="fw-dish-note"
              />
            </Field>
          </div>
          <div className="br-fld-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
            {group?.type === "choice_group" || group?.type === "always_included" ? null : (
              <div role="group" aria-label={`${name}: in the set or extra`} className="br-seg" data-testid="fw-dish-set">
                <button type="button" aria-pressed={inTheSet(line)} onClick={() => set({ source: "set_menu" })}>{list === "bar" ? "In the package" : "In the set"}</button>
                <button type="button" aria-pressed={!inTheSet(line)} onClick={() => set(list === "bar" ? { source: undefined } : { source: "additional" })}>Extra</button>
              </div>
            )}
            {priced ? (
              <Field label="Price ฿" fit>
                <input
                  className={`br-in br-money-in${price.trim() && bahtOfTyped(price) === null ? " br-wrong" : ""}`}
                  style={{ width: 120 }}
                  inputMode="decimal"
                  aria-label={`Price of ${name} in baht`}
                  value={price}
                  onChange={(e) => {
                    setPrice(e.target.value);
                    const baht = e.target.value.trim() ? bahtOfTyped(e.target.value) : 0;
                    if (baht === null) return setInvalid(priceKey, `The price of ${name} is an amount in baht, such as 120.`);
                    setInvalid(priceKey, null);
                    set({
                      price: baht,
                      ...(baht > 0 && line.pricePending === true ? {
                        pricePending: false,
                        chargeApproved: true,
                        notes: String(line.notes ?? "").replace(/^Price pending(?: · )?/, ""),
                      } : {}),
                    });
                  }}
                  data-testid="fw-dish-price"
                />
              </Field>
            ) : null}
          </div>
          {priced ? (
            <span className="br-mu">{priceOf(line) === null ? "No price yet. The POS does not charge it until it has one." : "Not on the POS menu: the POS charges this price."}</span>
          ) : !inTheSet(line) ? (
            <span className="br-mu" data-testid="fw-dish-pos-price">From the POS menu: the POS charges its own price.</span>
          ) : null}
          {list === "bar" ? (
            <div className="br-fld">
              <span className="br-lb">Who drinks it</span>
              <div role="group" aria-label={`Who drinks ${name}`} className="br-seg" data-testid="fw-dish-audience">
                {([["", "Everyone"], ["kids", "Kids"], ["adults", "Adults"]] as const).map(([value, words]) => (
                  <button key={words} type="button" aria-pressed={(line.audience ?? "") === value} onClick={() => set({ audience: value || undefined })}>{words}</button>
                ))}
              </div>
              <span className="br-mu">If the owner agrees, this prints on the bar line. Waiting for the owner&apos;s decision.</span>
            </div>
          ) : null}
          <div>
            <button type="button" className="br-tb" style={{ marginLeft: -8 }} onClick={() => changeLine(list, line.id, null)} data-testid="fw-dish-remove">{`Remove ${name}`}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * + Add a dish (or a drink): a search of the POS menu, every match a tap to choose (Enter never
 * picks); "Not on the menu? Add it with its price" for a dish the POS menu does not have.
 */
function AddDish({ list, word, where, menu, onAdd }: { list: FoodList; word: string; where: string; menu: ReturnType<typeof useTillMenu>; onAdd: (line: FoodLine) => void }) {
  const [on, setOn] = useState(false);
  const [search, setSearch] = useState("");
  const [typedOn, setTypedOn] = useState(false);
  const [price, setPrice] = useState("");
  const [wrong, setWrong] = useState<"name" | "price" | null>(null);
  const station = list === "bar" ? "bar" : "kitchen";
  const pool = useMemo(() => menu.index.items.filter((i) => i.station === station), [menu.index.items, station]);
  const found = useMemo(() => (search.trim() ? tillMenuSearch(pool, search).slice(0, 8) : []), [pool, search]);
  const sameName = useMemo(() => sameNameCategories(found), [found]);
  const reset = () => {
    setOn(false);
    setSearch("");
    setTypedOn(false);
    setPrice("");
    setWrong(null);
  };
  const pick = (item: TillMenuItem) => {
    onAdd(lineFromMenu(item, list));
    reset();
  };
  const addTyped = () => {
    const name = search.trim();
    if (!name) return setWrong("name");
    const baht = bahtOfTyped(price);
    if (baht === null || !price.trim()) return setWrong("price");
    onAdd(lineWithItsPrice(name, baht, list));
    reset();
  };
  if (!on) {
    return (
      <div>
        <button type="button" className="br-tb" style={{ marginLeft: -8 }} onClick={() => setOn(true)} data-testid={`fw-add-${list}`}>{`+ Add a ${word}`}</button>
      </div>
    );
  }
  return (
    <div className="br-fw-add" data-testid={`fw-add-${list}-box`}>
      <input
        className={`br-in${wrong === "name" ? " br-wrong" : ""}`}
        aria-label={`Add a ${word} to ${where}`}
        placeholder={`Type a ${word} from the POS menu`}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setWrong(null);
        }}
        // Enter never picks a dish: only a tap on a match does (BUILD_PLAN 4.4).
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        data-testid={`fw-add-${list}-search`}
      />
      {!typedOn && search.trim() ? (
        found.length > 0 ? (
          <div role="list" className="br-fw-found" data-testid={`fw-add-${list}-found`}>
            {found.map((item) => (
              <button key={item.code} type="button" role="listitem" className="br-fw-pick" onClick={() => pick(item)} data-testid="fw-add-match" data-code={item.code}>
                <span className="br-dn">
                  {item.name}
                  {sameName.has(item.code) ? <span className="br-mu">{` · ${sameName.get(item.code)}`}</span> : null}
                </span>
                <span className="br-mu">{item.priceSatang === 0 ? "Free / included" : bahtOfSatang(item.priceSatang)}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="br-mu" style={{ margin: 0 }}>{menu.index.known ? "Not on the POS menu." : menu.loading ? "Reading the POS menu…" : "The POS menu could not be read. Add it with its price."}</p>
        )
      ) : null}
      {typedOn ? (
        <div className="br-fld-row" style={{ alignItems: "center" }}>
          <Field label="Price ฿" fit>
            <input className={`br-in br-money-in${wrong === "price" ? " br-wrong" : ""}`} style={{ width: 120 }} inputMode="decimal" aria-label={`Price of the ${word} in baht`} value={price} onChange={(e) => { setPrice(e.target.value); setWrong(null); }} data-testid={`fw-add-${list}-price`} />
          </Field>
          <span className="br-mu">Not on the POS menu: the POS charges this price</span>
        </div>
      ) : null}
      {wrong ? (
        <div role="alert" className="br-alert-line">
          <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{wrong === "name" ? `Type the ${word}'s name.` : "Type its price in baht."}</span>
        </div>
      ) : null}
      <div className="br-actions">
        {typedOn ? <button type="button" className="br-qb" onClick={addTyped} data-testid={`fw-add-${list}-typed`}>Add</button> : null}
        <button type="button" className="br-qb" onClick={reset}>Cancel</button>
        {!typedOn ? <button type="button" className="br-tb" onClick={() => setTypedOn(true)} data-testid={`fw-add-${list}-with-price`}>Not on the menu? Add it with its price</button> : null}
      </div>
    </div>
  );
}
