import { createContext, useContext, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { AlertCircle, CalendarDays, CheckCircle2, Gift, ListTodo, Loader2, MessageSquare, Music, Settings, Sparkles, Trash2, Users, Utensils, Wallet } from "lucide-react";
import { BEO_AI_ADULTS_MODES, BEO_AI_MENUS, adultsSetMenuLineWords, beoAiMatchLabel, beoAiSourceLabel, chatTotalWords, type BeoAiAdultsMode, type BeoAiApproveBody, type BeoAiCakeMode, type BeoAiFrom, type BeoAiMenu, type BeoAiReview } from "@shared/beoAiFill";
import { EXPECTED_EXTRA_MAX, SOCKS_ARRANGEMENTS, SOCKS_ARRANGEMENT_LABELS, SOCKS_NOTE_MAX, isSocksArrangement } from "@shared/beoGuestsSocks";
import { dayLabel } from "@/lib/beo-ai-date";
import { aiReviewCakeNotSaidNote } from "@/lib/beo-ai-preview";
import {
  ADULTS_MODE_LABELS,
  APPROVAL_WRITES,
  OUTSIDE_SHOW_KEEP,
  OUTSIDE_SHOW_WORDS,
  REVIEW_TEAM_FIELDS,
  adultsModeOfferWords,
  momentLabelOf,
  timeOfferWords,
  addOnLinesOf,
  approvalResultWords,
  approveBodyOf,
  approvedMarksOf,
  catalogueIsEmpty,
  adultsFoldNoticeOf,
  adultsSetLineGroupOf,
  foldedBeforeReviewOf,
  setMenuPortionsOf,
  withKidsChoice,
  chatOffered,
  chatOfferWords,
  chatSaysOf,
  chatSaysWords,
  choiceGroupsOf,
  edited,
  editedText,
  initialReviewState,
  menuLinePriceWords,
  packageOf,
  tillMatchOf,
  tillMenuUnreadWords,
  readHeadlineOf, notPlacedLinesOf, withLineInNotes, reviewTotalsOf, reviewTotalWords,
  packagePrices,
  priceBeside,
  requestFromsOf,
  reviewTeamUnmatchedText,
  sourceOf,
  thb,
  undecidedLines,
  undecidedOptions,
  withWhatsappRow,
  useChatText,
  writtenSourcesOf,
  type ApproveAnswer,
  type ApprovedMarks,
  type BeoAiDecision,
  type BeoAiReviewState,
  type ReviewActivity,
  type ReviewDetails,
  type ReviewStepWords,
  type ReviewHeld,
  type ReviewLine,
  type ReviewText,
  type Reviewed,
} from "@/lib/beo-ai-review";

/**
 * THE AI FILL'S REVIEW IN EDIT MODE (SCRUM-815).
 *
 * Create BEO's AI Fill read the whole conversation and matched it to the
 * park's catalogue; this is the BEO it proposes, as the BEO's own sections,
 * every field editable and marked with where it came from ("from the team",
 * "from the family", "changed here"). The chat's price is shown beside the
 * catalogue's where they differ; the catalogue's is the one kept. A line the
 * catalogue lacks is highlighted until the reviewer keeps it as a free line
 * or leaves it out. Nothing is written until "Approve and create"; "Load into
 * Editor" (the free-text fill of before) stays as the fallback.
 *
 * SCRUM-827 — ONE PASS: the rest of the BEO (the title, the booking name and
 * location, the special requests, decoration and activities, the setup plan,
 * the POS box, the timeline's steps and the team) is in this review too, each
 * value with its mark — the team's line, the family's line, the park's
 * default (the title, as the app names a party) — and Approve and create
 * writes it all at once; nothing opens after it. A text field the BEO
 * already holds keeps its value, with the chat's offered beside it to take
 * with one press (nothing typed is overwritten, SCRUM-826's rule).
 *
 * SCRUM-903 — every value the chat gave shows the chat's own words under it,
 * as the inbox's Book Date does: The chat says “…”, whose line it was and
 * when (`ChatSays`). With no message of the team's confirming the party yet
 * the review says so, and Load into Editor (the ruling message's free-text
 * fill) has nothing to load; with an empty catalogue every item is a line to
 * keep or leave out.
 */

/** What Create BEO's AI Fill answered when the park has a catalogue. */
export interface BeoAiPending {
  review: BeoAiReview;
  /** The free-text fill, for the fallback. */
  fill: unknown;
  source: { conversationId: string; messageId: string; authorName: string | null; sentAt: string | null; createdAt: string; body: string; fillsFinalMessage?: boolean } | null;
}

const MENU_LABEL: Record<BeoAiMenu, string> = { kids: "Kids", adults: "Adults", bar: "Bar" };
const CAKE_LABEL: Record<BeoAiCakeMode, string> = { INTERNAL: "The park's cake", EXTERNAL: "The family's own cake", NONE: "No cake" };
const SELECT = "h-8 rounded-md border border-input bg-background px-2 text-sm";

/** SCRUM-903: the park's time zone the conversation was read at, for when each line was written. */
const ReviewZone = createContext<string | undefined>(undefined);

/**
 * SCRUM-903: the chat's own words under a value, whose line they are and
 * when it was written — the reason line of the inbox's Book Date. Nothing
 * when the value carries no words of the chat's.
 */
export function ChatSays({ from, timeZone, indent = true, className }: { from: BeoAiFrom | null | undefined; timeZone?: string; indent?: boolean; className?: string }) {
  const zone = useContext(ReviewZone);
  const says = chatSaysOf(from, timeZone ?? zone);
  if (!says) return null;
  return (
    <div className={cn("flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground", indent && "pl-[7.5rem]", className)} data-testid="text-ai-review-chat-says">
      <span className="min-w-0 break-words">{chatSaysWords(says)}</span>
      <SourceMark field={{ from: { source: says.source }, changed: false }} />
      {says.when && <span data-testid="text-ai-review-chat-says-when">{`· ${says.when}`}</span>}
    </div>
  );
}

/** The small mark beside a filled field. */
export function SourceMark({ field }: { field: { from: Pick<BeoAiFrom, "source"> & Partial<BeoAiFrom> | null; changed: boolean } | null }) {
  const source = sourceOf(field as Parameters<typeof sourceOf>[0]);
  if (!source) return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-1.5 text-[10px] font-medium",
        source === "team" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        source === "family" && "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400",
        // SCRUM-827: a value the chat did not give — the park's own rule, or a template of the park's.
        source === "default" && "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-400",
        source === "template" && "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-400",
        source === "staff" && "border-border bg-muted text-muted-foreground",
      )}
      data-source={source}
      data-testid="ai-review-source"
    >
      {beoAiSourceLabel(source)}
    </span>
  );
}

/** SCRUM-827: the marks a text field of the rest wears: every line it came from, or "changed here". */
function TextMarks({ field }: { field: ReviewText }) {
  if (field.changed) return <SourceMark field={{ from: null, changed: true }} />;
  if (!field.from) return null;
  const froms = field.froms.length > 0 ? field.froms : [field.from];
  return (
    <>
      {froms.map((f) => (
        <SourceMark key={f.source} field={{ from: f, changed: false }} />
      ))}
    </>
  );
}

/**
 * SCRUM-827: a text field of the rest of the BEO. What the BEO holds stays
 * in the field; the chat's text, where it differs, is offered under it with
 * its marks and taken with one press.
 */
function TextRow({
  label,
  field,
  onChange,
  multiline,
  type,
  testId,
  says,
  merged,
}: {
  label: string;
  field: ReviewText;
  onChange: (next: ReviewText) => void;
  multiline?: boolean;
  type?: "text" | "time";
  testId: string;
  /** SCRUM-903: the lines the chat's text came from, each with its words (the field's own line when not given). */
  says?: BeoAiFrom[];
  /**
   * SCRUM-1099 (D8): a field the chat's lines are added to (the Allergies box): the value already
   * holds them under what is held, so nothing is offered "in place of" it.
   */
  merged?: boolean;
}) {
  const offered = !merged && chatOffered(field);
  const offer = chatOfferWords(field);
  return (
    <div className="space-y-0.5" data-testid={`ai-review-detail-${testId}`}>
      <div className="flex items-start gap-2 text-sm flex-wrap">
        <span className="text-muted-foreground w-28 shrink-0 pt-1.5">{label}:</span>
        {multiline ? (
          <textarea
            className="flex-1 min-w-[10rem] rounded-md border border-input bg-background px-2 py-1 text-sm"
            rows={2}
            value={field.value}
            onChange={(e) => onChange(editedText(field, e.target.value))}
            data-testid={`input-ai-review-${testId}`}
          />
        ) : (
          <Input
            type={type ?? "text"}
            className={cn("h-8", type === "time" ? "w-28" : "flex-1 min-w-[10rem]")}
            value={field.value}
            onChange={(e) => onChange(editedText(field, e.target.value))}
            data-testid={`input-ai-review-${testId}`}
          />
        )}
        <span className="inline-flex items-center gap-1 pt-1.5">
          <TextMarks field={field} />
        </span>
      </div>
      {offered && (
        <div className="pl-[7.5rem] flex items-center gap-2 text-xs text-muted-foreground flex-wrap" data-testid={`text-ai-review-chat-says-${testId}`}>
          {/* SCRUM-827: the park's default and a template are named as such, never called the chat's words. */}
          <span className="whitespace-pre-wrap">{offer.line}</span>
          {field.froms.map((f) => (
            <SourceMark key={f.source} field={{ from: f, changed: false }} />
          ))}
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => onChange(useChatText(field))} data-testid={`button-ai-review-use-chat-${testId}`}>
            {offer.button}
          </Button>
        </div>
      )}
      {field.chat !== null && (says ?? (field.chatFrom ? [field.chatFrom] : [])).map((from, i) => <ChatSays key={i} from={from} />)}
    </div>
  );
}

/** SCRUM-827: one line the chat gave (a task, a POS line item, a timeline step), with its mark, removable. */
function LineRow({ line, onChange, onRemove, extraLabel, testId }: {
  line: ReviewLine;
  onChange: (next: ReviewLine) => void;
  onRemove: () => void;
  /** What `extra` is, for its control: a task's notes, an item's kind, a step's time. */
  extraLabel: "notes" | "kind" | "time";
  testId: string;
}) {
  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-2 text-sm flex-wrap" data-testid={testId}>
        {extraLabel === "time" && (
          <Input type="time" className="h-8 w-28" value={line.extra} onChange={(e) => onChange({ ...line, extra: e.target.value, changed: true })} />
        )}
        {extraLabel === "kind" && (
          <select className={cn(SELECT, "w-24")} value={line.extra} onChange={(e) => onChange({ ...line, extra: e.target.value, changed: true })}>
            <option value="included">Included</option>
            <option value="extra">Extra</option>
          </select>
        )}
        <Input className="h-8 flex-1 min-w-[8rem]" value={line.label} onChange={(e) => onChange({ ...line, label: e.target.value, changed: true })} />
        {extraLabel === "notes" && (
          <Input className="h-8 w-40" placeholder="Notes" value={line.extra} onChange={(e) => onChange({ ...line, extra: e.target.value, changed: true })} />
        )}
        {/* SCRUM-904: a POS line item's price, only as the chat names it (empty: none). */}
        {extraLabel === "kind" && (
          <Input
            type="number"
            min={0}
            className="h-8 w-24"
            placeholder="Price"
            value={typeof line.price === "number" ? line.price : ""}
            onChange={(e) => onChange({ ...line, price: e.target.value === "" ? null : Math.max(0, parseInt(e.target.value, 10) || 0), changed: true })}
            data-testid="input-ai-review-pos-item-price"
          />
        )}
        <SourceMark field={line} />
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onRemove} aria-label="Remove the line">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <ChatSays from={line.from} indent={false} />
    </div>
  );
}

/**
 * SCRUM-1099 (D27, D29): a chat time for an activity the BEO already holds at another time, offered
 * ("AI suggests 16:00, now 15:00"): the held time stays unless the person ticks to take the chat's.
 */
function TimeOffer({ chat, held, taken, onTake }: { chat: string; held: string; taken: boolean; onTake: (take: boolean) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-200 cursor-pointer" data-testid="ai-review-time-offer">
      <input type="checkbox" checked={taken} onChange={(e) => onTake(e.target.checked)} data-testid="checkbox-ai-review-time-offer" />
      <span>{`${timeOfferWords(chat, held)}. Tick to move it to ${chat}; unticked, it stays at ${held}.`}</span>
    </label>
  );
}

/** SCRUM-1099 (D22): one of the chat's own moments, an activity of the programme at its time; removable. */
function ActivityRow({ activity, onChange, onRemove }: { activity: ReviewActivity; onChange: (next: ReviewActivity) => void; onRemove: () => void }) {
  return (
    <div className="space-y-0.5" data-testid="ai-review-activity">
      <div className="flex items-center gap-2 text-sm flex-wrap">
        <span className="text-muted-foreground w-28 shrink-0">Activity:</span>
        <Input type="time" className="h-8 w-28" value={activity.time} onChange={(e) => onChange({ ...activity, time: e.target.value, changed: true })} data-testid="input-ai-review-activity-time" />
        <Input className="h-8 flex-1 min-w-[8rem]" maxLength={200} value={activity.name} onChange={(e) => onChange({ ...activity, name: e.target.value, changed: true })} data-testid="input-ai-review-activity-name" />
        <SourceMark field={activity} />
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onRemove} aria-label="Leave the activity out">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      {/* SCRUM-1127: the rest of a long name the chat gave, its activity's note (the outside show's Note row). */}
      {activity.note !== undefined && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Note:</span>
          <Input
            className="h-8 flex-1 min-w-[8rem]"
            maxLength={500}
            value={activity.note}
            onChange={(e) => onChange({ ...activity, note: e.target.value, changed: true })}
            data-testid="input-ai-review-activity-note"
          />
        </div>
      )}
      {activity.heldTime && activity.time && (
        <TimeOffer chat={activity.time} held={activity.heldTime} taken={activity.moveTime === true} onTake={(moveTime) => onChange({ ...activity, moveTime })} />
      )}
      <ChatSays from={activity.from} indent={false} />
    </div>
  );
}

/** SCRUM-1099 (D23): the chat's words on a moment the BEO makes; kept off a moment that has a manager's words. */
function StepWordsRow({ words, onChange, onRemove }: { words: ReviewStepWords; onChange: (next: ReviewStepWords) => void; onRemove: () => void }) {
  const label = momentLabelOf(words.moment);
  return (
    <div className="space-y-0.5" data-testid="ai-review-step-words">
      <div className="flex items-center gap-2 text-sm flex-wrap">
        <span className="text-muted-foreground w-28 shrink-0">{`${label}:`}</span>
        <Input
          className="h-8 flex-1 min-w-[8rem]"
          maxLength={500}
          value={words.words}
          disabled={!!words.held}
          onChange={(e) => onChange({ ...words, words: e.target.value, changed: true })}
          data-testid="input-ai-review-step-words"
        />
        <SourceMark field={words} />
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onRemove} aria-label="Leave the words out">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="text-ai-review-step-words">
        {words.held
          ? `${label} already has words of the team's ("${words.held}"): they stay, and these are not added.`
          : `Words on ${label} at ${words.time}, not a row of their own.`}
      </p>
      <ChatSays from={words.from} indent={false} />
    </div>
  );
}

/** The catalogue's price, and the chat's beside it where it names one. */
function PriceBeside({ chat, catalogue }: { chat: number | null; catalogue: Array<number | null> }) {
  const p = priceBeside(chat, catalogue);
  if (p.catalogue.length === 0 && p.chat === null) return null;
  return (
    <span className={cn("text-xs", p.differs ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")} data-testid="ai-review-price">
      {p.catalogue.length > 0 && <span data-testid="ai-review-price-catalogue">{`Catalogue ${p.catalogue.map(thb).join(" / ")}`}</span>}
      {p.chat !== null && (
        <span data-testid="ai-review-price-chat">{`${p.catalogue.length > 0 ? " · " : ""}Chat ${thb(p.chat)}`}</span>
      )}
      {p.differs && <span className="font-medium">{" · not the same: the catalogue's is kept"}</span>}
    </span>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="border rounded-lg p-3 space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        {icon}
        {title}
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function Row({
  label,
  children,
  field,
  says,
}: {
  label: string;
  children: React.ReactNode;
  field?: Parameters<typeof SourceMark>[0]["field"];
  /** SCRUM-903: the line the value came from, for the chat's words under it. */
  says?: BeoAiFrom | null;
}) {
  const row = (
    <div className="flex items-center gap-2 text-sm flex-wrap">
      <span className="text-muted-foreground w-28 shrink-0">{label}:</span>
      {children}
      {field !== undefined && <SourceMark field={field} />}
    </div>
  );
  if (!chatSaysOf(says)) return row;
  return (
    <div className="space-y-0.5">
      {row}
      <ChatSays from={says} />
    </div>
  );
}

/** Keep a line the catalogue lacks as a free line, or leave it out. */
function Decide({ decision, onDecide, keepLabel }: { decision: BeoAiDecision; onDecide: (d: BeoAiDecision) => void; keepLabel: string }) {
  return (
    <span className="inline-flex gap-1">
      <Button
        type="button"
        size="sm"
        variant={decision === "keep" ? "default" : "outline"}
        className="h-7 px-2 text-xs"
        onClick={() => onDecide("keep")}
        data-testid="button-ai-review-keep"
      >
        {keepLabel}
      </Button>
      <Button
        type="button"
        size="sm"
        variant={decision === "drop" ? "default" : "outline"}
        className="h-7 px-2 text-xs"
        onClick={() => onDecide("drop")}
        data-testid="button-ai-review-drop"
      >
        Leave out
      </Button>
    </span>
  );
}

const freeLine = (decision: BeoAiDecision) =>
  cn("rounded-md p-1.5 -mx-1.5", decision === null ? "bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800" : decision === "drop" ? "opacity-50" : "bg-muted/40");

/**
 * The proposed BEO as the editor's own sections, editable. SCRUM-903: on the
 * park's clock, for when each of the chat's lines was written.
 */
export function BeoAiReviewBody(props: Parameters<typeof ReviewSections>[0]) {
  return (
    <ReviewZone.Provider value={props.review.timeZone}>
      <ReviewSections {...props} />
    </ReviewZone.Provider>
  );
}

function ReviewSections({
  review,
  state,
  onChange,
  bookedCakeMode,
}: {
  review: BeoAiReview;
  state: BeoAiReviewState;
  onChange: (next: BeoAiReviewState) => void;
  /** SCRUM-787: the BEO's own cake type, which a cake whose type the chat does not say keeps. */
  bookedCakeMode?: string | null;
}) {
  const set = (patch: Partial<BeoAiReviewState>) => onChange({ ...state, ...patch });
  // SCRUM-827: the rest of the BEO, in the same review.
  const d = state.details;
  const setDetails = (patch: Partial<ReviewDetails>) => set({ details: { ...d, ...patch } });
  // SCRUM-903: a request field's reasons are each request's own line, not only the latest's.
  const REQUEST_KIND = { specialRequests: "special_request", activities: "activity", decoration: "decoration" } as const;
  const textRow = (field: Exclude<keyof ReviewHeld, "allergies">, label: string, opts: { multiline?: boolean; type?: "text" | "time" } = {}) => (
    <TextRow
      label={label}
      field={d[field]}
      // SCRUM-946: the WhatsApp row taken or given back moves a chat line naming its number in or out of Special requests.
      onChange={(next) => setDetails(field === "whatsapp" ? withWhatsappRow(review, d, next) : ({ [field]: next } as Partial<ReviewDetails>))}
      testId={field}
      says={field in REQUEST_KIND ? requestFromsOf(review, REQUEST_KIND[field as keyof typeof REQUEST_KIND], [d.whatsapp.held, d.whatsapp.value]) : undefined}
      {...opts}
    />
  );
  const lines = (field: "setupTasks" | "posItems" | "timeline", extraLabel: "notes" | "kind" | "time", testId: string) =>
    d[field].map((line, i) => (
      <LineRow
        key={line.key}
        line={line}
        extraLabel={extraLabel}
        testId={testId}
        onChange={(next) => {
          const list = [...d[field]];
          list[i] = next;
          setDetails({ [field]: list } as Partial<ReviewDetails>);
        }}
        onRemove={() => setDetails({ [field]: d[field].filter((_, j) => j !== i) } as Partial<ReviewDetails>)}
      />
    ));
  const pkg = packageOf(review, state.packageId.value);
  const proposedPkg = review.proposal.package;
  const groups = choiceGroupsOf(review, state.setMenuId.value);
  const count = (field: Reviewed<number> | null, key: "numChildren" | "numAdults", label: string) => (
    <Row label={label} field={field} says={field?.from}>
      <Input
        type="number"
        min={0}
        className="h-8 w-24"
        value={field?.value ?? ""}
        onChange={(e) => set({ [key]: e.target.value === "" ? null : edited(field, Math.max(0, parseInt(e.target.value, 10) || 0)) })}
        data-testid={`input-ai-review-${key}`}
      />
    </Row>
  );
  // SCRUM-1031: one expected extra count as the editor's Event Info writes it ("+ 2 children"), at most its 999.
  const extra = (field: Reviewed<number> | null, key: "expectedExtraKids" | "expectedExtraAdults", words: string) => (
    <span className="inline-flex items-center gap-1.5 mr-3">
      <span className="text-muted-foreground" aria-hidden="true">+</span>
      <Input
        type="number"
        min={0}
        max={EXPECTED_EXTRA_MAX}
        className="h-8 w-20 tabular-nums"
        value={field?.value ?? ""}
        onChange={(e) => set({ [key]: e.target.value === "" ? null : edited(field, Math.min(EXPECTED_EXTRA_MAX, Math.max(0, parseInt(e.target.value, 10) || 0))) })}
        aria-label={`Expected extra ${words}`}
        data-testid={`input-ai-review-${key}`}
      />
      <span>{words}</span>
      <SourceMark field={field} />
    </span>
  );
  const kidsExtra = state.expectedExtraKids ?? null;
  const adultsExtra = state.expectedExtraAdults ?? null;
  const socks = state.socks ?? null;
  const time = (field: Reviewed<string> | null, key: "startTime" | "endTime" | "kidsFoodTime" | "adultsFoodTime" | "barServiceTime", label: string) => (
    <Row label={label} field={field} says={field?.from}>
      <Input
        type="time"
        className="h-8 w-28"
        value={field?.value ?? ""}
        onChange={(e) => set({ [key]: e.target.value ? edited(field, e.target.value) : null })}
        data-testid={`input-ai-review-${key}`}
      />
    </Row>
  );

  return (
    <div className="space-y-3">
      <Section title="Event Info" icon={<CalendarDays className="h-4 w-4" />}>
        {/* SCRUM-827: the party's name, as the app names one from the child and the age — the park's default. */}
        {textRow("title", "Title")}
        <Row label="Child" field={state.childName} says={state.childName?.from}>
          <Input
            className="h-8 flex-1 min-w-[10rem]"
            value={state.childName?.value ?? ""}
            onChange={(e) => set({ childName: edited(state.childName, e.target.value) })}
            data-testid="input-ai-review-childName"
          />
        </Row>
        {/* SCRUM-904: the age the child turns, as the chat gives it. */}
        {(state.childAge || review.proposal.event.childAge) && (
          <Row label="Age" field={state.childAge} says={state.childAge?.from}>
            <Input
              type="number"
              min={0}
              className="h-8 w-24"
              value={state.childAge?.value ?? ""}
              onChange={(e) => set({ childAge: e.target.value === "" ? null : edited(state.childAge, Math.max(0, parseInt(e.target.value, 10) || 0)) })}
              data-testid="input-ai-review-childAge"
            />
          </Row>
        )}
        {/* SCRUM-814: the confirmation's date beside the booked one; marked when they differ, applied only when ticked. */}
        {state.date && (
          <div
            className={cn(
              "flex gap-2 text-sm rounded-md",
              state.date.differs && "bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-1.5 -mx-1.5",
            )}
            data-testid="ai-review-event-date"
          >
            <span className="text-muted-foreground w-28 shrink-0">Date:</span>
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium">{dayLabel(state.date.read)}</span>
                {/* SCRUM-904: the older wording only where the chat's own reason line cannot show (no words of the chat's). */}
                {state.date.readText && !(state.date.from !== undefined ? state.date.from : review.ruling)?.quote && (
                  <span className="text-xs text-muted-foreground">{`— the message says "${state.date.readText}"`}</span>
                )}
                <SourceMark field={{ from: state.date.from !== undefined ? state.date.from : review.ruling, changed: false }} />
              </div>
              {/* SCRUM-904: the chat's words for the date, whose line and when, as every other row has them. */}
              <ChatSays from={state.date.from !== undefined ? state.date.from : review.ruling} indent={false} />
              {state.date.differs ? (
                <>
                  <div className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300" data-testid="text-ai-review-date-differs">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    {state.date.booked
                      ? `The event is booked for ${dayLabel(state.date.booked)}: not the same day.`
                      : "The event has no date yet."}
                  </div>
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={state.useDate}
                      onChange={(e) => set({ useDate: e.target.checked })}
                      data-testid="checkbox-ai-review-event-date"
                    />
                    {`Tick to make ${dayLabel(state.date.read)} the event's date.`}
                  </label>
                </>
              ) : (
                <div className="text-xs text-muted-foreground" data-testid="text-ai-review-date-same">
                  The same day the event is booked for.
                </div>
              )}
            </div>
          </div>
        )}
        {count(state.numChildren, "numChildren", "Children")}
        {count(state.numAdults, "numAdults", "Adults")}
        {time(state.startTime, "startTime", "Start")}
        {time(state.endTime, "endTime", "End")}
        {/* SCRUM-827: the rest of Event Info: the ruling's fields, and the chat's requests with their lines. */}
        {textRow("bookingName", "Booking name")}
        {/* SCRUM-904: the family's WhatsApp number the chat gives, beside the form's, never over it. */}
        {(d.whatsapp.value || d.whatsapp.chat) && textRow("whatsapp", "WhatsApp")}
        {textRow("locationText", "Location")}
        {textRow("activities", "Activities", { multiline: true })}
        {textRow("decoration", "Decoration", { multiline: true })}
        {textRow("specialRequests", "Special requests", { multiline: true })}
      </Section>

      {/* SCRUM-827: whom the message names, matched to this park's people; assigned only when ticked. */}
      <Section title="Team" icon={<Users className="h-4 w-4" />}>
        {REVIEW_TEAM_FIELDS.every(({ field }) => !d.team.proposals[field]) && (
          <p className="text-xs text-muted-foreground" data-testid="text-ai-review-no-team">
            The chat names nobody for the team. Choose the hosts in the form.
          </p>
        )}
        {REVIEW_TEAM_FIELDS.map(({ field, label }) => {
          const proposal = d.team.proposals[field];
          if (!proposal) return null;
          if (proposal.match) {
            const ticked = d.team.accepted.includes(field);
            return (
              <div key={field} className="space-y-0.5">
                <label className="flex items-start gap-2 text-sm cursor-pointer" data-testid={`ai-review-team-${field}`}>
                  <span className="text-muted-foreground w-28 shrink-0">{label}:</span>
                  <input
                    type="checkbox"
                    className="mt-1 shrink-0"
                    checked={ticked}
                    onChange={(e) =>
                      setDetails({
                        team: { ...d.team, accepted: e.target.checked ? [...d.team.accepted, field] : d.team.accepted.filter((f) => f !== field) },
                      })
                    }
                    data-testid={`checkbox-ai-review-team-${field}`}
                  />
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium">{proposal.match.label}</span>
                    <span className="text-xs text-muted-foreground">{` — the message says "${proposal.asked}". Tick to assign.`}</span>
                    <SourceMark field={{ from: proposal.from ?? { source: "team", at: null, line: null }, changed: false }} />
                  </span>
                </label>
                {/* SCRUM-904: the chat's line that names them (the ruling message when the conversation did not). */}
                <ChatSays from={proposal.from ?? review.ruling} />
              </div>
            );
          }
          return (
            <div key={field} className="space-y-0.5" data-testid={`ai-review-team-${field}`}>
              <div className="flex items-start gap-2 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">{label}:</span>
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
                <span>
                  <span className="font-medium">{`"${proposal.asked}"`}</span>
                  <span className="text-xs text-amber-700 dark:text-amber-300">{` ${reviewTeamUnmatchedText(field, proposal.why)}`}</span>
                </span>
              </div>
              <ChatSays from={proposal.from ?? review.ruling} />
            </div>
          );
        })}
      </Section>

      <Section title="Package" icon={<Gift className="h-4 w-4" />}>
        {review.proposal.parkNamed && <p>Park in message: {review.proposal.parkNamed.value}. This party: {review.park}.</p>}
        {review.proposal.packageNotOffered && <p role="status">{review.proposal.packageNotOffered.words}</p>}
        <Row
          label="Package"
          field={state.packageId.value ? state.packageId : null}
          says={proposedPkg && state.packageId.value === proposedPkg.templateId ? proposedPkg.from : null}
        >
          <select
            className={SELECT}
            value={state.packageId.value ?? ""}
            onChange={(e) => {
              const id = e.target.value || null;
              const next = review.catalogue.packages.find((p) => p.id === id);
              // A new package starts its own set menu, unless the reviewer chose one.
              const setMenuId = !state.setMenuId.changed && next?.setMenuTemplateId ? edited(state.setMenuId, next.setMenuTemplateId) : state.setMenuId;
              set({ packageId: edited(state.packageId, id), setMenuId });
            }}
            data-testid="select-ai-review-package"
          >
            <option value="">No package</option>
            {review.catalogue.packages.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </Row>
        {pkg && (
          <div className="pl-[7.5rem] space-y-0.5">
            <PriceBeside chat={proposedPkg?.templateId === pkg.id ? proposedPkg.chatPrice : null} catalogue={packagePrices(pkg)} />
            {proposedPkg?.said && proposedPkg.templateId === pkg.id && (
              <div className="text-xs text-muted-foreground" data-testid="text-ai-review-package-said">
                {beoAiMatchLabel(proposedPkg.said, pkg.name, null)}
              </div>
            )}
          </div>
        )}
        {addOnLinesOf(pkg).map((line) => {
          const q = state.addOns[line.id] ?? null;
          const proposed = review.proposal.addOns.find((a) => a.lineId === line.id);
          return (
            <div key={line.id} className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm flex-wrap" data-testid={`ai-review-addon-${line.id}`}>
                <span className="w-28 shrink-0 text-muted-foreground">Add-on:</span>
                <span className="flex-1 min-w-[8rem]">{line.label}</span>
                <Input
                  type="number"
                  min={0}
                  className="h-8 w-20"
                  value={q?.value ?? 0}
                  onChange={(e) => set({ addOns: { ...state.addOns, [line.id]: edited(q, Math.max(0, parseInt(e.target.value, 10) || 0)) } })}
                  data-testid={`input-ai-review-addon-${line.id}`}
                />
                <PriceBeside chat={proposed?.chatPrice ?? null} catalogue={[line.unitPrice]} />
                <SourceMark field={q && q.value > 0 ? q : null} />
              </div>
              {q && q.value > 0 && <ChatSays from={proposed?.from} />}
            </div>
          );
        })}
        {/* SCRUM-1031: the expected extra guests and the socks arrangement, after the package as the editor's
            Event Info has them; each only where the chat gives it. Information for reception, never the till's. */}
        {(kidsExtra || adultsExtra || review.proposal.event.expectedExtraKids || review.proposal.event.expectedExtraAdults) && (
          <div className="space-y-0.5" data-testid="ai-review-expected-extra">
            <div className="flex items-center gap-2 text-sm flex-wrap">
              <span className="text-muted-foreground w-28 shrink-0">Expected extra:</span>
              {extra(kidsExtra, "expectedExtraKids", "children")}
              {extra(adultsExtra, "expectedExtraAdults", "adults")}
            </div>
            <ChatSays from={kidsExtra?.from} />
            <ChatSays from={adultsExtra?.from} />
          </div>
        )}
        {(socks || review.proposal.event.socks) && (
          <Row label="Socks" field={socks?.value.arrangement ? socks : null} says={socks?.from}>
            <select
              className={cn(SELECT, "w-56 max-w-full")}
              value={socks?.value.arrangement ?? ""}
              onChange={(e) => {
                const arrangement = isSocksArrangement(e.target.value) ? e.target.value : null;
                set({ socks: edited(socks, { note: socks?.value.note ?? "", arrangement }) });
              }}
              aria-label="Socks (payment)"
              data-testid="select-ai-review-socks"
            >
              <option value="">Not set</option>
              {SOCKS_ARRANGEMENTS.map((a) => (
                <option key={a} value={a}>{SOCKS_ARRANGEMENT_LABELS[a]}</option>
              ))}
            </select>
            {socks?.value.arrangement === "other" && (
              <Input
                className="h-8 flex-1 min-w-[10rem]"
                maxLength={SOCKS_NOTE_MAX}
                placeholder="The arrangement, in a few words"
                value={socks.value.note}
                onChange={(e) => set({ socks: edited(socks, { ...socks.value, note: e.target.value }) })}
                aria-label="The socks arrangement"
                data-testid="input-ai-review-socks-note"
              />
            )}
          </Row>
        )}
      </Section>

      {/* SCRUM-827: the POS box (Party Details) and the setup plan, from the team's confirmation. */}
      {Boolean(state.extras?.length) && <Section title="Add-ons and extras" icon={<Gift className="h-4 w-4" />}>
        {state.extras?.map((line, index) => {
          const update = (patch: Partial<typeof line>) => set({
            extras: state.extras?.map((row, i) => i === index ? { ...row, ...patch, changed: true } : row),
          });
          return <div key={line.key} className="space-y-1">
            <div className="flex flex-wrap items-end gap-2">
              <label>Extra<Input value={line.name} maxLength={200} onChange={e => update({ name: e.target.value })} /></label>
              <label>Count<Input className="w-20" type="number" min={1} max={9999} value={line.quantity}
                onChange={e => update({ quantity: Math.max(1, Math.min(9999, Number.parseInt(e.target.value, 10) || 1)) })} /></label>
              <label>Total (฿)<Input className="w-28" type="number" min={0} step="0.01" value={line.total ?? ""}
                onChange={e => update({ total: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })} /></label>
              <Button type="button" variant="ghost" size="icon" aria-label="Remove extra"
                onClick={() => set({ extras: state.extras?.filter((_, i) => i !== index) })}><Trash2 className="h-4 w-4" /></Button>
            </div>
            {line.unitPrice !== null && <p>{thb(line.unitPrice)} each in the message</p>}
            {line.total === null && <p>Price unstated · kept in team notes</p>}
            {line.note && <p>{line.note}</p>}
            <ChatSays from={line.from} />
          </div>;
        })}
      </Section>}
      <Section title="POS" icon={<Gift className="h-4 w-4" />}>
        {textRow("posName", "POS name")}
        {d.posItems.length === 0 && !d.posName.value && !d.posNotes.value && (
          <p className="text-xs text-muted-foreground" data-testid="text-ai-review-no-pos">The chat names nothing for the POS box.</p>
        )}
        {lines("posItems", "kind", "ai-review-pos-item")}
        {textRow("posNotes", "POS notes", { multiline: true })}
      </Section>

      <Section title="Setup Plan" icon={<Settings className="h-4 w-4" />}>
        {textRow("setupReadyBy", "Ready by", { type: "time" })}
        {textRow("setupResponsible", "Who")}
        {d.setupTasks.length === 0 && !d.setupReadyBy.value && !d.setupResponsible.value && !d.setupNotes.value && (
          <p className="text-xs text-muted-foreground" data-testid="text-ai-review-no-setup">The chat names no setup.</p>
        )}
        {lines("setupTasks", "notes", "ai-review-setup-task")}
        {/* SCRUM-904: the setup plan's notes, held text never overwritten. */}
        {(d.setupNotes.value || d.setupNotes.chat) && textRow("setupNotes", "Setup notes", { multiline: true })}
      </Section>

      <Section title="Kitchen Plan" icon={<Utensils className="h-4 w-4" />}>
        {/* SCRUM-1099 (D8): the party's one Allergies box: the chat's allergies added under what it holds, never Special requests. */}
        {d.allergies && (d.allergies.value || d.allergies.chat) && (
          <div className="space-y-0.5" data-testid="ai-review-allergies">
            <TextRow
              label="Allergies"
              field={d.allergies}
              onChange={(next) => setDetails({ allergies: next })}
              testId="allergies"
              says={review.proposal.details.requests.filter((r) => r.kind === "allergy").map((r) => r.from)}
              multiline
              merged
            />
            <p className="pl-[7.5rem] text-xs text-muted-foreground" data-testid="text-ai-review-allergies-merged">
              Added to the party&apos;s Allergies box. Nothing already there is taken away.
            </p>
          </div>
        )}
        {/* SCRUM-1030: the Kitchen Notes, first as the Staff BEO prints them; held text never overwritten. */}
        {(d.kitchenNotes.value || d.kitchenNotes.chat) && textRow("kitchenNotes", "Kitchen notes", { multiline: true })}
        {/* SCRUM-1099 (D6): the adults' food as the chat says it; nothing said is not chosen, never "Same as kids". */}
        <Row label="Adults' menu" field={state.adultsMode?.value ? state.adultsMode : null} says={state.adultsMode?.value ? state.adultsMode.from : null}>
          <select
            className={cn(SELECT, "w-48 max-w-full")}
            value={state.adultsMode?.value ?? ""}
            onChange={(e) => {
              const value = (BEO_AI_ADULTS_MODES as readonly string[]).includes(e.target.value) ? (e.target.value as BeoAiAdultsMode) : null;
              set({ adultsMode: edited(state.adultsMode ?? null, value) });
            }}
            aria-label="Adults' menu"
            data-testid="select-ai-review-adults-mode"
          >
            <option value="">Not chosen</option>
            {BEO_AI_ADULTS_MODES.map((m) => (
              <option key={m} value={m}>{ADULTS_MODE_LABELS[m]}</option>
            ))}
          </select>
          {!state.adultsMode?.value && !state.adultsModeOffer && (
            <span className="text-xs text-muted-foreground" data-testid="text-ai-review-adults-mode-not-chosen">
              The chat does not say: the BEO keeps its own.
            </span>
          )}
          {/* SCRUM-1099 (D6, D27): the chat's adults' food beside another the BEO holds: offered, never applied silently. */}
          {state.adultsModeOffer && (
            <label className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-200 cursor-pointer" data-testid="ai-review-adults-mode-offer">
              <input
                type="checkbox"
                checked={state.adultsMode?.value === state.adultsModeOffer.chat}
                onChange={(e) =>
                  set({
                    adultsMode: e.target.checked
                      ? { value: state.adultsModeOffer!.chat, from: state.adultsModeOffer!.from, changed: false }
                      : { value: null, from: null, changed: false },
                  })
                }
                data-testid="checkbox-ai-review-adults-mode-offer"
              />
              <span>
                {`${adultsModeOfferWords(state.adultsModeOffer.chat, state.adultsModeOffer.held)}. Tick to change it to ${ADULTS_MODE_LABELS[state.adultsModeOffer.chat]}; unticked, it stays ${ADULTS_MODE_LABELS[state.adultsModeOffer.held]}.`}
              </span>
            </label>
          )}
        </Row>
        <Row
          label="Set menu"
          field={state.setMenuId.value ? state.setMenuId : null}
          says={review.proposal.setMenu && state.setMenuId.value === review.proposal.setMenu.templateId ? review.proposal.setMenu.from : null}
        >
          <select
            className={SELECT}
            value={state.setMenuId.value ?? ""}
            onChange={(e) => set({ setMenuId: edited(state.setMenuId, e.target.value || null) })}
            data-testid="select-ai-review-set-menu"
          >
            <option value="">No set menu</option>
            {review.catalogue.setMenus.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </Row>
        {groups.map((g) => {
          const c = state.choices[g.id] ?? null;
          const chosen = c?.value ?? [];
          // SCRUM-958: an adults' line folded into the kids' choice comes back when the choice leaves it.
          const choose = (options: string[]) => set(withKidsChoice(review, state, g.id, options));
          // The choice already recorded (the parent link, or an earlier approval), kept when this group is left unchosen on that set menu.
          const parent =
            review.parentSelection?.templateId === state.setMenuId.value
              ? review.parentSelection.choices.find((x) => x.itemId === g.id)?.options ?? []
              : [];
          return (
            <div key={g.id} className="space-y-0.5" data-testid={`ai-review-choice-${g.id}`}>
              <Row label={g.label} field={chosen.length > 0 ? c : null}>
                {g.allowMultiple ? (
                  <span className="inline-flex flex-wrap gap-x-3 gap-y-1" data-testid={`checkboxes-ai-review-choice-${g.id}`}>
                    {g.options.map((o) => (
                      <label key={o} className="flex items-center gap-1 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={chosen.includes(o)}
                          onChange={(e) => choose(e.target.checked ? g.options.filter((x) => x === o || chosen.includes(x)) : chosen.filter((x) => x !== o))}
                          data-testid={`checkbox-ai-review-choice-${g.id}`}
                        />
                        {o}
                      </label>
                    ))}
                  </span>
                ) : (
                  <select
                    className={SELECT}
                    value={chosen[0] ?? ""}
                    onChange={(e) => choose(e.target.value ? [e.target.value] : [])}
                    data-testid={`select-ai-review-choice-${g.id}`}
                  >
                    <option value="">Not chosen yet</option>
                    {g.options.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                )}
              </Row>
              {c && !c.changed &&
                chosen.map((option) => {
                  const proposed = review.proposal.setMenu?.choices.find((x) => x.itemId === g.id && x.option === option);
                  if (!proposed) return null;
                  return (
                    <div key={option} className="space-y-0.5">
                      {proposed.said && (
                        <div className="pl-[7.5rem] text-xs text-muted-foreground" data-testid="text-ai-review-match">
                          {beoAiMatchLabel(proposed.said, option, g.optionProductCodes[option] ?? g.productCode)}
                        </div>
                      )}
                      {/* SCRUM-904: the chat's note on the dish, written on its line of the set menu. */}
                      {proposed.notes && (
                        <div className="pl-[7.5rem] text-xs text-muted-foreground" data-testid="text-ai-review-choice-notes">
                          {`Note: ${proposed.notes} — written on the dish's line.`}
                        </div>
                      )}
                      <ChatSays from={proposed.from} />
                    </div>
                  );
                })}
              {chosen.length === 0 && parent.length > 0 && (
                <div className="pl-[7.5rem] text-xs text-muted-foreground" data-testid="text-ai-review-parent-choice">
                  {`Already recorded for this set menu: ${parent.join(", ")}. It stays unless you choose here.`}
                </div>
              )}
            </div>
          );
        })}
        {review.catalogue.setMenus.find((menu) => menu.id === state.setMenuId.value)?.items.flatMap((item) => {
          if (item.type !== "always_included" || state.menuLines.some((line) => line.fixedSetItem?.itemId === item.id)) return [];
          return [(
            <p key={item.id} className="text-xs text-muted-foreground" data-testid="ai-review-package-default">
              {item.label} × {setMenuPortionsOf(item)} · package default
            </p>
          )];
        })}
        {state.menuLines.map((l, i) => {
          const update = (patch: Partial<typeof l>) => {
            const menuLines = [...state.menuLines];
            menuLines[i] = { ...l, ...patch, changed: patch.decision !== undefined && Object.keys(patch).length === 1 ? l.changed : true };
            set({ menuLines });
          };
          if (l.fixedSetItem) {
            if (state.setMenuId.value !== review.proposal.setMenu?.templateId) return null;
            const useDefault = l.decision === "drop";
            const defaultQuantity = l.fixedSetItem.defaultQuantity;
            return (
              <div key={l.key} className="space-y-1 text-sm" data-testid="ai-review-fixed-package-portion">
                <div className="flex items-center gap-2 flex-wrap">
                  <span>{l.matchedName ?? l.itemName}</span>
                  <span>× {useDefault ? defaultQuantity : l.quantity}</span>
                  <span className="text-xs text-muted-foreground">Included in the kids’ set</span>
                  <SourceMark field={l} />
                </div>
                {l.quantity !== defaultQuantity && (
                  <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
                    <span>Package default × {defaultQuantity}. Confirmation × {l.quantity}.</span>
                    <Button type="button" variant="outline" size="sm" onClick={() => update({ decision: useDefault ? "keep" : "drop" })}>
                      {useDefault ? "Use confirmation quantity" : "Keep saved or package quantity"}
                    </Button>
                  </div>
                )}
                <ChatSays from={l.from} indent={false} />
              </div>
            );
          }
          // SCRUM-926: options sharing the line's till code; one nobody chose waits for staff.
          const optionOpen = !l.notInMenu && l.billing !== "pending_price" && !!l.options && !(l.matchedName && l.options.includes(l.matchedName));
          // SCRUM-958: the adults' SET line of a set-menu dish: on the adults' own menu, not charged.
          const setGroup = adultsSetLineGroupOf(review, state, l);
          return (
            <div
              key={l.key}
              className={cn("space-y-1", l.notInMenu && freeLine(l.decision), optionOpen && freeLine(null))}
              data-testid={l.notInMenu ? "ai-review-not-in-menu" : "ai-review-menu-line"}
            >
              <div className="flex items-center gap-2 text-sm flex-wrap">
                {setGroup ? (
                  <span className="w-20 text-sm" data-testid="text-ai-review-menu-adults-set">{MENU_LABEL.adults}</span>
                ) : (
                  <select className={cn(SELECT, "w-20")} value={l.menu} onChange={(e) => update({ menu: e.target.value as BeoAiMenu })} data-testid="select-ai-review-menu">
                    {BEO_AI_MENUS.map((m) => (
                      <option key={m} value={m}>{MENU_LABEL[m]}</option>
                    ))}
                  </select>
                )}
                {setGroup ? (
                  // SCRUM-958: the set menu's own portions, as Approve and create writes the SET line.
                  <span className="w-16 text-sm text-center" data-testid="text-ai-review-menu-set-qty">{setMenuPortionsOf(setGroup)}</span>
                ) : (
                  <Input
                    type="number"
                    min={1}
                    className="h-8 w-16"
                    value={l.quantity}
                    onChange={(e) => update({ quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                  />
                )}
                {l.audience && <span>{l.audience} table</span>}
                {l.notInMenu ? (
                  <Input className="h-8 flex-1 min-w-[8rem]" value={l.itemName} onChange={(e) => update({ itemName: e.target.value })} />
                ) : (
                  <span className="flex-1 min-w-[8rem]" data-testid="text-ai-review-match">{beoAiMatchLabel(l.itemName, l.matchedName, l.productCode)}</span>
                )}
                {/* SCRUM-944: the till's own item the line is matched to, with the till's price. */}
                {!l.notInMenu && !setGroup && !l.billing && tillMatchOf(review, l.productCode) && (
                  <span className="text-xs text-muted-foreground shrink-0" data-testid="text-ai-review-till-price">
                    {`Till ${thb(tillMatchOf(review, l.productCode)!.price)}`}
                  </span>
                )}
                <SourceMark field={l} />
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => set({ menuLines: state.menuLines.filter((_, j) => j !== i) })} aria-label="Remove the line">
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <ChatSays from={l.from} indent={false} />
              {l.billing && (
                <p className="text-xs text-muted-foreground" data-testid="ai-review-menu-billing">
                  {l.billing === "included" ? "Included · no extra charge" : "Price pending · confirm before charging"}
                </p>
              )}
              {/* SCRUM-958: a total the chat gives for several is named, never written as a price each. */}
              {l.chatTotal && (
                <div className="text-xs text-muted-foreground" data-testid="text-ai-review-chat-total">
                  {chatTotalWords(l.chatTotal, tillMatchOf(review, l.productCode)?.price ?? null)}
                </div>
              )}
              {setGroup && (
                <div className="text-xs text-muted-foreground" data-testid="text-ai-review-adults-set">
                  {adultsSetMenuLineWords(setGroup.label)}
                </div>
              )}
              {/* SCRUM-904: the chat's note on the dish, written on its line. */}
              {l.notes !== undefined && (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-xs text-muted-foreground">Note:</span>
                  <Input className="h-8 flex-1 min-w-[8rem]" value={l.notes} onChange={(e) => update({ notes: e.target.value })} data-testid="input-ai-review-menu-notes" />
                </div>
              )}
              {/* SCRUM-926: the option of a dish whose till code several options share, as the kitchen gets it. */}
              {!l.notInMenu && l.billing !== "pending_price" && l.options && (
                <div className={cn("flex items-center gap-2 text-xs flex-wrap", optionOpen && "text-amber-800 dark:text-amber-200")}>
                  {optionOpen && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                  <span className={cn(!optionOpen && "text-muted-foreground")}>
                    {optionOpen ? "Which option? The chat does not say: choose it before approving." : "Option:"}
                  </span>
                  <select
                    className={SELECT}
                    value={l.matchedName && l.options.includes(l.matchedName) ? l.matchedName : ""}
                    onChange={(e) => update({ matchedName: e.target.value || null })}
                    data-testid="select-ai-review-menu-option"
                  >
                    <option value="">Not chosen yet</option>
                    {l.options.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </div>
              )}
              {/* SCRUM-946: the price written on the line, for each item, as Approve and create writes it.
                  SCRUM-958: never on an adults' SET line; shown beside a chat's total, to type one. */}
              {!setGroup && !l.billing && (l.chatPrice !== null || l.price !== null || !!l.chatTotal) && (
                <div className="flex items-center gap-2 text-xs flex-wrap" data-testid="ai-review-menu-price">
                  <span className="text-muted-foreground">Price:</span>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 w-24"
                    placeholder="Price"
                    value={l.price ?? ""}
                    onChange={(e) => update({ price: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0), priceFrom: "staff" })}
                    data-testid="input-ai-review-menu-price"
                  />
                  <span className="text-muted-foreground" data-testid="text-ai-review-menu-price">{menuLinePriceWords(l)}</span>
                </div>
              )}
              {l.notInMenu && (
                <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 flex-wrap">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="flex-1">Not in the menu: keep it as a free line in the conversation's words, or leave it out.</span>
                  <Decide decision={l.decision} onDecide={(decision) => update({ decision })} keepLabel="Keep as a free line" />
                </div>
              )}
            </div>
          );
        })}
        {/* SCRUM-946: adults' lines that only repeat the kids' menu are folded by Approve and create: said before it.
            SCRUM-958: and those the read folded before the review, with the chat's words as the reason. */}
        {adultsFoldNoticeOf(review, state) && (
          <div className="space-y-0.5">
            <p className="text-xs text-muted-foreground" data-testid="text-ai-review-adults-folded">
              {adultsFoldNoticeOf(review, state)}
            </p>
            {foldedBeforeReviewOf(review, state).map((f, i) => (
              <ChatSays key={`${f.dish}-${i}`} from={f.from} indent={false} />
            ))}
          </div>
        )}
        <Row label="Cake" field={state.cake} says={state.cake?.from}>
          <select
            className={SELECT}
            value={state.cake?.value.mode ?? ""}
            onChange={(e) => {
              const mode = (e.target.value || null) as BeoAiCakeMode | null;
              // SCRUM-787: "Not said" keeps the cake's time and notes, with the BEO's own type.
              const keep = state.cake && (state.cake.value.time || state.cake.value.notes);
              set({ cake: mode || keep ? edited(state.cake, { notes: "", time: "", ...state.cake?.value, mode }) : null });
            }}
            data-testid="select-ai-review-cake"
          >
            <option value="">Not said</option>
            {(Object.keys(CAKE_LABEL) as BeoAiCakeMode[]).map((m) => (
              <option key={m} value={m}>{CAKE_LABEL[m]}</option>
            ))}
          </select>
          {state.cake && !state.cake.value.mode && (
            <span className="text-xs text-amber-700 dark:text-amber-300" data-testid="text-ai-review-cake-not-said">
              {aiReviewCakeNotSaidNote(state.cake.value, bookedCakeMode)}
            </span>
          )}
          {state.cake && (
            <>
              <Input
                className="h-8 flex-1 min-w-[8rem]"
                placeholder="Cake notes"
                value={state.cake.value.notes}
                onChange={(e) => set({ cake: edited(state.cake, { ...state.cake!.value, notes: e.target.value }) })}
              />
              <Input
                type="time"
                className="h-8 w-28"
                value={state.cake.value.time}
                onChange={(e) => set({ cake: edited(state.cake, { ...state.cake!.value, time: e.target.value }) })}
              />
            </>
          )}
        </Row>
        {/* SCRUM-904: how many cakes, whether it comes with the package and its price — only as the chat says them. */}
        {state.cake && (state.cake.value.quantity !== undefined || state.cake.value.included !== undefined || state.cake.value.price !== undefined) && (
          <div className="pl-[7.5rem] flex items-center gap-2 text-sm flex-wrap" data-testid="ai-review-cake-more">
            <span className="text-xs text-muted-foreground">Cakes:</span>
            <Input
              type="number"
              min={1}
              className="h-8 w-16"
              value={state.cake.value.quantity ?? ""}
              onChange={(e) => {
                const { quantity: _q, ...rest } = state.cake!.value;
                set({ cake: edited(state.cake, e.target.value === "" ? rest : { ...rest, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) }) });
              }}
              data-testid="input-ai-review-cake-quantity"
            />
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={state.cake.value.included === true}
                onChange={(e) => set({ cake: edited(state.cake, { ...state.cake!.value, included: e.target.checked }) })}
                data-testid="checkbox-ai-review-cake-included"
              />
              In the package
            </label>
            <Input
              type="number"
              min={0}
              className="h-8 w-24"
              placeholder="Price"
              value={state.cake.value.price ?? ""}
              onChange={(e) => {
                const { price: _p, ...rest } = state.cake!.value;
                set({ cake: edited(state.cake, e.target.value === "" ? rest : { ...rest, price: Math.max(0, parseInt(e.target.value, 10) || 0) }) });
              }}
              data-testid="input-ai-review-cake-price"
            />
            <span className="text-xs text-muted-foreground">THB</span>
          </div>
        )}
        {/* SCRUM-904: when the kids' and the adults' food is served, and when the bar serves the drinks.
            SCRUM-1099 (D29): the three rows always, empty where the chat gives no time, so a time can be typed in its field. */}
        {time(state.kidsFoodTime, "kidsFoodTime", "Kids' food")}
        {time(state.adultsFoodTime, "adultsFoodTime", "Adults' food")}
        {time(state.barServiceTime, "barServiceTime", "Bar service")}
      </Section>

      <Section title="Entertainment" icon={<Music className="h-4 w-4" />}>
        {state.entertainment.length === 0 && <p className="text-xs text-muted-foreground">The conversation names no entertainment.</p>}
        {state.entertainment.map((e, i) => {
          const t = e.templateId ? review.catalogue.entertainment.find((x) => x.id === e.templateId) : undefined;
          const update = (patch: Partial<typeof e>) => {
            const entertainment = [...state.entertainment];
            entertainment[i] = { ...e, ...patch, changed: patch.decision !== undefined && Object.keys(patch).length === 1 ? e.changed : true };
            set({ entertainment });
          };
          return (
            <div key={e.key} className={cn("space-y-1", e.notInCatalogue && freeLine(e.decision))} data-testid={e.notInCatalogue ? "ai-review-not-in-catalogue" : "ai-review-entertainment"}>
              <div className="flex items-center gap-2 text-sm flex-wrap">
                {e.notInCatalogue ? (
                  <Input className="h-8 flex-1 min-w-[8rem]" value={e.name} onChange={(ev) => update({ name: ev.target.value })} />
                ) : (
                  <select
                    className={cn(SELECT, "flex-1 min-w-[8rem]")}
                    value={e.templateId ?? ""}
                    onChange={(ev) => update({ templateId: ev.target.value || null })}
                    data-testid="select-ai-review-entertainment"
                  >
                    {review.catalogue.entertainment.map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                  </select>
                )}
                <Input
                  type="number"
                  min={1}
                  className="h-8 w-16"
                  value={e.quantity}
                  onChange={(ev) => update({ quantity: Math.max(1, parseInt(ev.target.value, 10) || 1) })}
                />
                <SourceMark field={e} />
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => set({ entertainment: state.entertainment.filter((_, j) => j !== i) })} aria-label="Remove the line">
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              {e.total != null && <p>Total for {e.quantity}: {thb(e.total)}</p>}
              <ChatSays from={e.from} indent={false} />
              {/* Matched shows become Entertainment Acts. SCRUM-1099 (D28): an unlisted show keeps the provider stated in the review. */}
              {!e.notInCatalogue && <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap" data-testid="ai-review-entertainment-act">
                <span>Act at</span>
                <Input type="time" className="h-8 w-28" value={e.time ?? ""} onChange={(ev) => update({ time: ev.target.value })} data-testid="input-ai-review-entertainment-time" />
                <span>
                  {e.time
                    ? "— added to Entertainment Acts, which puts it on the Timeline."
                    : "— added to Entertainment Acts with no time: the chat gives none."}
                </span>
              </div>}
              {t && (
                <label className="flex items-center gap-2 text-xs" data-testid="ai-review-show-billable">
                  <input type="checkbox" checked={e.billable ?? t.billableByDefault ?? true} onChange={(event) => update({ billable: event.target.checked })} />
                  Include on the party bill
                </label>
              )}
              {t && e.note !== undefined && (
                <Input aria-label="Programme instructions" className="h-8 text-xs" maxLength={500} value={e.note} onChange={(ev) => update({ note: ev.target.value })} />
              )}
              {e.notInCatalogue && (
                <div className="space-y-1" data-testid="ai-review-outside-activity">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                    <span className="inline-flex items-center rounded-full border px-1.5 text-[10px] font-medium" data-testid="text-ai-review-outside-company">{e.outsideCompany ? "Outside company" : "Park activity"}</span>
                    <span>Activity at</span>
                    <Input type="time" className="h-8 w-28" value={e.time ?? ""} onChange={(ev) => update({ time: ev.target.value })} data-testid="input-ai-review-outside-time" />
                    <span>{e.time ? "— on the programme at this time." : "— on the programme with no time: the chat gives none."}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Note:</span>
                    <Input
                      className="h-8 flex-1 min-w-[8rem]"
                      maxLength={500}
                      placeholder={e.outsideCompany ? "Who brings it, until when" : "Activity details"}
                      value={e.note ?? ""}
                      onChange={(ev) => update({ note: ev.target.value })}
                      data-testid="input-ai-review-outside-note"
                    />
                  </div>
                </div>
              )}
              {/* SCRUM-1099 (D27, D29): a chat time for an activity held at another time is offered, never applied silently. */}
              {e.heldTime && e.time && <TimeOffer chat={e.time} held={e.heldTime} taken={e.moveTime === true} onTake={(moveTime) => update({ moveTime })} />}
              {!e.notInCatalogue && e.total == null && <PriceBeside chat={e.chatPrice} catalogue={t ? [t.price] : []} />}
              {e.notInCatalogue && (
                <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 flex-wrap">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="flex-1" data-testid="text-ai-review-outside-words">{e.outsideCompany ? OUTSIDE_SHOW_WORDS : "Saves a park activity in Programme with this name, time and note."}</span>
                  <Decide decision={e.decision} onDecide={(decision) => update({ decision })} keepLabel={e.outsideCompany ? OUTSIDE_SHOW_KEEP : "Add to Programme"} />
                </div>
              )}
            </div>
          );
        })}
      </Section>

      {state.otherLines.length > 0 && (
        <Section title="Not in the catalogue" icon={<AlertCircle className="h-4 w-4 text-amber-500" />}>
          {state.otherLines.map((o, i) => (
            <div key={o.key} className="space-y-0.5">
              <div className={cn("flex items-center gap-2 text-sm flex-wrap", freeLine(o.decision))} data-testid="ai-review-other-line">
                <span className="flex-1 min-w-[8rem]">{o.text}</span>
                {o.chatPrice !== null && <PriceBeside chat={o.chatPrice} catalogue={[]} />}
                <SourceMark field={{ from: o.from, changed: false }} />
                <Decide
                  decision={o.decision}
                  onDecide={(decision) => {
                    const otherLines = [...state.otherLines];
                    otherLines[i] = { ...o, decision };
                    set({ otherLines });
                  }}
                  keepLabel="Keep in Special Requests"
                />
              </div>
              <ChatSays from={o.from} indent={false} />
            </div>
          ))}
        </Section>
      )}

      {/* SCRUM-1099 (D22, D23): the programme. The chat's own moments are activities at their time and its words go on
          the moments the BEO makes; no typed timeline row is written. The BEO's own moments come from its fields. */}
      <Section title="Programme" icon={<ListTodo className="h-4 w-4" />}>
        {(d.programmeActivities ?? []).length === 0 && (d.stepWords ?? []).length === 0 && (
          <p className="text-xs text-muted-foreground" data-testid="text-ai-review-no-timeline">The chat gives no other moments.</p>
        )}
        {(d.programmeActivities ?? []).map((a, i) => (
          <ActivityRow
            key={a.key}
            activity={a}
            onChange={(next) => {
              const list = [...(d.programmeActivities ?? [])];
              list[i] = next;
              setDetails({ programmeActivities: list });
            }}
            onRemove={() => setDetails({ programmeActivities: (d.programmeActivities ?? []).filter((_, j) => j !== i) })}
          />
        ))}
        {(d.stepWords ?? []).map((w, i) => (
          <StepWordsRow
            key={w.key}
            words={w}
            onChange={(next) => {
              const list = [...(d.stepWords ?? [])];
              list[i] = next;
              setDetails({ stepWords: list });
            }}
            onRemove={() => setDetails({ stepWords: (d.stepWords ?? []).filter((_, j) => j !== i) })}
          />
        ))}
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground flex-wrap" data-testid="text-ai-review-timeline-auto">
          The park's own moments (the setup, guests arrive, the food and drinks, the cake, the party's end) come from their fields above: each once, never a second row.
          <SourceMark field={{ from: { source: "template", at: null, line: null }, changed: false }} />
        </p>
      </Section>

      {review.proposal.depositRead?.paid && <Section title="Deposit" icon={<Wallet className="h-4 w-4" />}>
        {state.typedDeposit ? <p>Typed deposit: {thb(state.typedDeposit.value.amount)} {state.typedDeposit.value.date}</p> : <p>{review.proposal.depositRead.notice}</p>}
      </Section>}
      {review.proposal.totals?.length ? <Section title="Message totals" icon={<Wallet className="h-4 w-4" />}>
        {reviewTotalsOf(review, state).map(t => <p className={t.differs ? "text-amber-700" : ""} key={t.of}>{t.label}: {thb(t.amount)} · {reviewTotalWords(t)}</p>)}
      </Section> : null}
      {state.deposit && !review.proposal.depositRead?.paid && (
        <Section title="Deposit" icon={<Wallet className="h-4 w-4" />}>
          <Row label={review.proposal.deposit?.paid ? "Payment claimed in chat" : "Deposit asked"} field={state.deposit} says={state.deposit.from}>
            <Input
              type="number"
              min={0}
              className="h-8 w-28"
              value={state.deposit.value.amount}
              readOnly={review.proposal.deposit?.paid === true}
              onChange={review.proposal.deposit?.paid ? undefined : (e) => set({ deposit: edited(state.deposit, { ...state.deposit!.value, amount: Math.max(0, parseInt(e.target.value, 10) || 0) }) })}
              data-testid="input-ai-review-deposit"
            />
            <span className="text-xs text-muted-foreground">THB</span>
            <span className="text-xs text-muted-foreground" data-testid="text-ai-review-deposit-claim">
              Chat payment claims do not record received money. Confirm payment through the gateway.
            </span>
            <Input
              type="date"
              className="h-8 w-36"
              value={state.deposit.value.date}
              readOnly={review.proposal.deposit?.paid === true}
              onChange={review.proposal.deposit?.paid ? undefined : (e) => set({ deposit: edited(state.deposit, { ...state.deposit!.value, date: e.target.value }) })}
            />
          </Row>
        </Section>
      )}
    </div>
  );
}

/**
 * The review dialog: the proposed BEO in edit mode, "Approve and create"
 * (one write of everything, server/lib/beoAiApprove.ts), and "Load into
 * Editor" as the fallback for the free-text fill.
 */
export function BeoAiReviewDialog({
  eventId,
  pending,
  bookedDate,
  bookedCakeMode,
  held,
  saved,
  input,
  onBack,
  onApplyingChange,
  onClose,
  onApproved,
}: {
  eventId: string;
  pending: BeoAiPending | null;
  /** SCRUM-814: the date the form holds, beside the one the confirmation names. */
  bookedDate: string | null;
  /** SCRUM-787: the cake type the form holds, which a cake whose type is not said keeps. */
  bookedCakeMode?: string | null;
  /** SCRUM-827: what the form holds of the rest, so nothing typed is overwritten. */
  held?: ReviewHeld;
  /** What the saved BEO holds of it: the approval writes what differs from this, unsaved typed text included. */
  saved?: ReviewHeld;
  input?: ReactNode;
  onApplyingChange?: (busy: boolean) => void;
  onBack?: () => void;
  onClose: () => void;
  /**
   * SCRUM-827: after Approve and create is saved and the BEO read again — the
   * sources the approval recorded, by field, for the marks the form wears.
   * Nothing opens after this: the one pass wrote everything.
   */
  onApproved: (marks: ApprovedMarks, pending: BeoAiPending) => void;
}) {
  const { toast } = useToast();
  const [state, setState] = useState<BeoAiReviewState | null>(null);
  const [opened, setOpened] = useState<BeoAiPending | null>(null);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (pending !== opened) {
    // A new proposal: the review starts from it.
    setOpened(pending);
    setState(pending ? initialReviewState(pending.review, { fill: pending.fill, bookedDate, held, saved }) : null);
    setError(null);
  }
  if (!pending || !state) {
    if (!input) return null;
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>AI Fill</DialogTitle>
            <DialogDescription>Paste the party confirmation to review its details.</DialogDescription>
          </DialogHeader>
          {input}
        </DialogContent>
      </Dialog>
    );
  }
  const action = onBack ? "Apply to this BEO" : "Approve and create";
  const { review, source } = pending;
  const headline = readHeadlineOf(review, state);
  const undecided = undecidedLines(state);
  // SCRUM-926: dishes whose option nobody chose (their till code several options share).
  const optionsOpen = undecidedOptions(state);
  // SCRUM-818: a message pasted into AI Fill, read as one line of the team's.
  const pasted = review.origin === "pasted";
  // SCRUM-903: no message of the team's confirms the party yet: the conversation was read alone.
  const unconfirmed = !pasted && review.ruling === null;

  const approve = async () => {
    setApproving(true);
    onApplyingChange?.(true);
    setError(null);
    let body: BeoAiApproveBody;
    let answer: ApproveAnswer = {};
    try {
      body = approveBodyOf(review, state, { conversationId: source?.conversationId ?? review.conversationId ?? null, messageId: source?.messageId ?? null });
      const res = await apiRequest("POST", `/api/events/${eventId}/beo/ai-fill/approve`, body);
      answer = ((await res.json().catch(() => ({}))) ?? {}) as ApproveAnswer;
    } catch (err) {
      setError(err instanceof Error ? err.message : "The BEO was not saved: the server could not be reached just now.");
      onApplyingChange?.(false);
      setApproving(false);
      return;
    }
    try {
      // The form reads the BEO again, so what it shows is what was approved.
      await Promise.all(
        [
          ["/api/events", eventId, "beo"],
          ["/api/events", eventId, "beo", "timeline"],
          ["/api/beo/events", eventId, "package-snapshot"],
          ["/api/beo/events", eventId, "entertainment-selections"],
          // SCRUM-904: the shows approved are Entertainment Acts as well.
          ["/api/events", eventId, "beo", "entertainment-items"],
          // SCRUM-1099: the programme the approval wrote (activities, words on its moments).
          ["/api/events", eventId, "beo", "programme"],
          ["/api/events", eventId, "beo", "timeline", "built"],
          ["/api/beo/set-menu-selections", eventId],
          ["/api/admin/events"],
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    } catch {
      // The BEO is saved; a read that failed catches up on the next one.
    }
    // SCRUM-827 review: the chat's timed steps have no place on a party with no start time yet
    // (the timeline holds a step as minutes from the start); the answer says so, and so does this.
    // SCRUM-843: and a deposit that changed while the review was open stays as stored, and is said.
    toast({ title: onBack ? "BEO updated" : `BEO created from the ${pasted ? "pasted message" : "conversation"}`, description: approvalResultWords(answer) });
    setApproving(false);
    onApplyingChange?.(false);
    // SCRUM-827: one pass — nothing opens after this; the form wears the sources' marks (not a step's, nor the deposit's, that was not written).
    onApproved(approvedMarksOf(writtenSourcesOf(body.sources, answer)), pending);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !approving && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {onBack ? "Review fill" : "AI Fill — Review, edit and approve"}
          </DialogTitle>
          {/* SCRUM-978: the description the console asked for, for screen readers; nothing visible changes. */}
          <DialogDescription className="sr-only">What the chat says for the party's BEO, to check, change and approve.</DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {headline && <section aria-live="polite" data-testid="ai-review-placement">
            <h3 className="font-medium">{headline.words}</h3>
            <p className="text-sm">{headline.detail}</p>
            {notPlacedLinesOf(review, state).map(line => <div key={line.n} className="flex items-center gap-2">
              <span>{line.text}</span><Button variant="outline" size="sm" onClick={() => setState(withLineInNotes(review, state, line.n))}>Put in notes</Button>
            </div>)}
          </section>}
          <div className="border rounded-lg p-3 space-y-1 text-xs text-muted-foreground" data-testid="ai-review-conversation">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <MessageSquare className="h-4 w-4" />
              {pasted ? "Read from the pasted message" : "Read from the whole conversation"}
            </div>
            {pasted ? (
              <p data-testid="text-ai-review-pasted">
                {review.read?.mode === "conversation" ? "Pasted conversation matched to this park's catalogue." : "Pasted confirmation matched to this park's catalogue."}
              </p>
            ) : (
              <p>
                {`${review.transcript.lines} message${review.transcript.lines === 1 ? "" : "s"} read${review.transcript.cut ? " (older ones were left out)" : ""}${
                  source ? `; the team's confirmation${source.authorName ? ` from ${source.authorName}` : ""} wins where the family and the team both speak.` : "."
                }`}
              </p>
            )}
            {unconfirmed && (
              <p className="text-amber-700 dark:text-amber-300" data-testid="text-ai-review-no-ruling">
                Nothing is confirmed by the team yet: no message of the team's names the date, the time and the party details. Every value is what the chat says so far — check each one before approving.
              </p>
            )}
            {/* SCRUM-944: the till's menu was not read: matched to the set menus only, as before. */}
            {tillMenuUnreadWords(review) && (
              <p className="text-amber-700 dark:text-amber-300" data-testid="text-ai-review-no-till-menu">
                {tillMenuUnreadWords(review)}
              </p>
            )}
            {catalogueIsEmpty(review) && (
              <p data-testid="text-ai-review-no-catalogue">
                {/* SCRUM-904: a catalogue that could not be read is not called empty. */}
                {review.catalogueUnread
                  ? "This park's catalogue could not be read just now: every package, dish and show the chat names is a line to keep or leave out. Try again in a moment to match them to the catalogue."
                  : "This park's catalogue is empty: every package, dish and show the chat names is a line to keep or leave out."}
              </p>
            )}
            <p className="flex items-center gap-1.5 flex-wrap">
              {pasted ? "Every field it fills is the team's, or the park's own:" : "Every field is the family's, the team's, or the park's own:"}
              <SourceMark field={{ from: { source: "team" }, changed: false }} />
              {!pasted && <SourceMark field={{ from: { source: "family" }, changed: false }} />}
              <SourceMark field={{ from: { source: "default" }, changed: false }} />
              <SourceMark field={{ from: null, changed: true }} />
              {pasted ? "— a field you change is marked as changed here." : "— the family's are defaults for you to check."}
            </p>
            <p data-testid="text-ai-review-reasons">Under each value, the chat's own words for it, whose line they are and when it was written.</p>
          </div>
          {review.currentState && (
            <div className="border rounded-lg p-3 text-xs space-y-1" data-testid="ai-review-current-plan">
              <p className="font-medium">Current saved plan</p>
              {review.currentState.lines.length === 0 ? <p>No saved kitchen, bar or entertainment lines.</p> : review.currentState.lines.map((line, index) => (
                <p key={index}>{line.section}: {line.name} x {line.quantity}{line.included ? " - Included" : line.price !== undefined ? ` - THB ${line.price} each - THB ${line.price * line.quantity} total` : " - Price unresolved"}</p>
              ))}
              <p>Proposed changes and their chat sources are below. Approving saves a staff draft; it does not record the parent agreeing to charges.</p>
            </div>
          )}
          <BeoAiReviewBody review={review} state={state} onChange={setState} bookedCakeMode={bookedCakeMode} />
          {review.finalMessage && (
            <p className="text-xs text-muted-foreground" data-testid="text-ai-review-final-message">
              {action} also puts the team's confirmation, word for word, in Final Message to Parent.
            </p>
          )}
          <p className="text-xs text-muted-foreground" data-testid="text-ai-review-writes">
            {`${action} writes ${APPROVAL_WRITES} — everything above, in one go. Nothing opens after it; a field the BEO already holds keeps its value unless you take the chat's.`}
          </p>
        </div>
        {review.replaces.length > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-2 text-xs text-amber-800 dark:text-amber-200" data-testid="text-ai-review-replaces">
            {`This BEO already has its ${review.replaces.join(", ")}: approving replaces what the review fills.`}
          </div>
        )}
        {undecided > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="text-ai-review-undecided">
            {`Decide the ${undecided} line${undecided === 1 ? "" : "s"} the catalogue does not have before approving.`}
          </p>
        )}
        {optionsOpen > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="text-ai-review-options-open">
            {`Choose the option of the ${optionsOpen === 1 ? "dish" : `${optionsOpen} dishes`} the chat does not say before approving.`}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          {onBack && <Button variant="outline" onClick={onBack} disabled={approving}>Back</Button>}
          <Button onClick={approve} disabled={approving || undecided > 0 || optionsOpen > 0} data-testid="button-ai-review-approve">
            {approving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
