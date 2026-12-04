import { adultsModeOf } from "@shared/kitchenAdults";
import { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { db } from "./db";
import { branches, coreEvents, beoKitchenPlans } from "../shared/schema";
import { and, eq } from "drizzle-orm";
import { storage, type ActivityLogInput } from "./storage";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { log } from "./lib/logger";
import { aiComplete, aiConfigured, aiStructured, getAnthropic } from "./lib/anthropic";
import {
  AI_TEXT_MAX,
  DEFAULT_PARK_TIME_ZONE,
  EventExtractionSchema,
  beoTodayOf,
  finalMessageEmpty,
  runAiHelper,
  runLogFields,
  type AiDeps,
  type ParkPlace,
} from "./lib/aiFill";
import {
  NO_TEAM_PROPOSALS,
  loadTeamCandidates,
  proposalCounts,
  proposeTeam,
  type TeamCandidates,
  type TeamProposals,
} from "./lib/beoTeamProposals";
import { readInboxConfirmation, type InboxRead } from "./lib/inboxConfirmation";
import {
  detailsFromFill,
  emptyCatalogue,
  loadBeoCatalogue,
  quoteOf,
  renderTranscript,
  resolveCatalogueAnswer,
  unansweredQuestion,
  withoutGuestsSocksOffParty,
  withoutUnansweredQuestions,
  type BeoCatalogue,
  type TranscriptRef,
} from "./lib/beoCatalogueFill";
import { engineFillReader, fillModeOf, proposalOfFill, readLinesOf, renderConfirmation, type FillReader, type FillReaderResult } from "./lib/beoFillEngine";
import { posTakesDepositsAt } from "./beo-pos-deposits-routes";
import { syncApprovedBeoAdditions } from "./lib/beoAdditionalBilling";
import { paidBeoQuantitiesOf } from "./lib/beoPaidLinesRead";
import { beoReviewState } from "./lib/beoReviewState";
import { approveBeoAiFill, depositHeld, parentSelectionOf, programmeHeldOf, sectionsHeld } from "./lib/beoAiApprove";
import { oneDepositOf, type GatewayFloor } from "./lib/depositSaveGuard";
import { gatewayDepositFloor } from "./party-deposit-routes";
import type { DbExecutor } from "./lib/packageSnapshot";
import { readFillTillMenu, withTillMenu, type FillTillMenu } from "./lib/beoFillTillMenu";
import { withProgrammeWording } from "./lib/beoFillWording";
import { BeoAiApproveBodySchema, tillItemOf, type BeoAiFillMode, type BeoAiFrom, type BeoAiProposal, type BeoAiRead, type BeoAiReview, type BeoAiSourced } from "@shared/beoAiFill";

interface ExtractEventRequest {
  notes_text: string;
  existing_form_data?: Record<string, unknown>;
  branch_context?: { branch_id: string; branch_name: string };
  timezone?: string;
}

/** What the form holds now: the baseline the model changes only where the message says so. */
const ExistingDataSchema = z.record(z.unknown()).nullish();

const ParseBeoBodySchema = z.object({
  text: z.unknown(),
  existingData: ExistingDataSchema,
  /** The event whose BEO is open: its park's team is what a fill may propose, and the activity row names it. */
  eventId: z.string().max(64).nullish(),
});

/**
 * Create BEO's AI Fill: only the form's state; the message is read on the
 * platform, never sent here. `purpose` (SCRUM-826) says which press asked —
 * Create BEO's fill, or the open form's "Fetch from chat" — for the activity row.
 */
const InboxFillBodySchema = z.object({ existingData: ExistingDataSchema, purpose: z.enum(["fill", "fetch"]).optional() });
export type BeoFillPurpose = "fill" | "fetch";

/** The event a BEO fill is for, as the BEO editor's own read fences it. */
export interface BeoFillEvent {
  id: string;
  tenantId: string;
  branchId: string | null;
  title: string;
  inboxConversationId: string | null;
  /** SCRUM-827: what the event already holds of the child, for the party's name (the app's own rule). */
  childName?: string | null;
  kidTurningAge?: number | null;
  /** SCRUM-827 review: the party's name is proposed for a birthday only, never a camp or a corporate event. */
  eventType?: string | null;
}

/** What the routes reach outside themselves; a check replaces any of them. */
export interface AiRouteDeps {
  /** The Events form's own helper (the extraction of an event from notes). */
  ai: Pick<AiDeps, "configured" | "complete">;
  /**
   * SCRUM-1170: the one read of a BEO fill: the text against the park's catalogue. The engine's
   * (`engineFillReader` over `aiStructured`: one model call, its answer held to the field map's
   * structure by the API and checked against the lists it was handed). A check scripts it.
   */
  fill: FillReader;
  /** SCRUM-1170: whether "The POS takes deposits here" is on at the party's park (off: a deposit is typed). */
  posTakesDeposits: (event: BeoFillEvent) => Promise<boolean>;
  /** The event, when it is the caller's park group's and at a park they may open; else null. */
  loadEvent: (req: Request, eventId: string) => Promise<BeoFillEvent | null>;
  teamCandidates: (event: BeoFillEvent) => Promise<TeamCandidates>;
  /** An activity row; inside a transaction when one is given (SCRUM-815's approval). */
  recordActivity: (entry: ActivityLogInput, executor?: DbExecutor) => Promise<unknown>;
  /** The inbox conversation's confirmation message, read on the platform as this person. */
  inboxConfirmation: (req: Request, conversationId: string) => Promise<InboxRead>;
  /**
   * SCRUM-814: the park a BEO fill reads its dates at — the event's, else the
   * signed-in person's — for the prompt's "today".
   */
  parkPlace: (req: Request, event: BeoFillEvent | null) => Promise<ParkPlace>;
  /** The clock (a check fixes it). */
  now: () => Date;
  /** SCRUM-815: the park's catalogue for the event's park, which the fill matches the conversation to. */
  catalogue: (event: BeoFillEvent) => Promise<BeoCatalogue>;
  /** SCRUM-815: after an approval is written, the BEO's timeline is generated again, as the BEO's own Save does. */
  afterApprove: (eventId: string) => Promise<void>;
  /**
   * SCRUM-843: what the family paid through the chat for the event, as the
   * platform holds it: asked before an approval may lower a received deposit.
   */
  gatewayFloor: (event: BeoFillEvent, requestId?: string) => Promise<GatewayFloor>;
  /**
   * SCRUM-944 (Phase C): the party's park's till menu (SCRUM-905's door, held a minute), which
   * the fill matches dishes and drinks to as well as the set menus, and the approval checks a
   * till code against; never throws.
   */
  tillMenu: (event: BeoFillEvent, requestId?: string) => Promise<FillTillMenu>;
  /**
   * SCRUM-1002 ruling 3: each BEO line's billed and paid count, as the till holds it
   * (server/lib/beoPaidLinesRead.ts), which an approval may not lower; none when it cannot say.
   */
  paidLines: (event: BeoFillEvent, requestId?: string) => Promise<ReadonlyMap<string, number> | null>;
}

const PARKS_ZONE: ParkPlace = { name: null, timeZone: DEFAULT_PARK_TIME_ZONE };

/**
 * The park a BEO fill is for: the event's park; with no event, the person's
 * one park, else their park group's parks when they share one zone; else the
 * parks' zone with no name. Never refuses a fill: a read that fails is the
 * parks' zone.
 */
async function defaultParkPlace(req: Request, event: BeoFillEvent | null): Promise<ParkPlace> {
  const tenantId = event?.tenantId ?? req.userWithAccess?.tenantId ?? (req.user as { tenantId?: string } | undefined)?.tenantId;
  if (!tenantId) return PARKS_ZONE;
  try {
    const one = async (branchId: string) => {
      const [row] = await db
        .select({ name: branches.name, timeZone: branches.timezone })
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId)));
      return row ? { name: row.name, timeZone: row.timeZone || DEFAULT_PARK_TIME_ZONE } : null;
    };
    if (event?.branchId) return (await one(event.branchId)) ?? PARKS_ZONE;
    const access = req.userWithAccess;
    if (access && !access.hasAllBranchesAccess && access.allowedBranchIds?.length === 1) {
      return (await one(access.allowedBranchIds[0]!)) ?? PARKS_ZONE;
    }
    const rows = await db.select({ timeZone: branches.timezone }).from(branches).where(eq(branches.tenantId, tenantId));
    const zones = new Set(rows.map((r) => r.timeZone || DEFAULT_PARK_TIME_ZONE));
    return zones.size === 1 ? { name: null, timeZone: [...zones][0]! } : PARKS_ZONE;
  } catch (error) {
    log().warn({ err: (error as Error)?.message ?? String(error) }, "the park's zone was not read; the parks' own is used");
    return PARKS_ZONE;
  }
}

/**
 * Why Create BEO's AI Fill did not run, in the one line the form shows. The
 * form still opens as it always did; nothing is filled.
 */
export const INBOX_FILL_MESSAGES = {
  not_from_inbox: "AI Fill did not run: this birthday was not booked from the inbox, so there is no confirmation message to read.",
  no_platform_session:
    "AI Fill did not run: this session was not opened from the OTO launcher, so the inbox could not be read. Use AI Fill to paste the message.",
  signed_out: "AI Fill did not run: your launcher session has ended. Open the OTO App from the launcher again.",
  inbox_not_visible: "AI Fill did not run: this birthday's conversation is not one you can see in the inbox.",
  not_a_birthday: "AI Fill did not run: the conversation is no longer in Birthdays & Events.",
  inbox_unreachable: "AI Fill did not run: the inbox did not answer. Use AI Fill to paste the message, or press Create BEO again.",
  event_mismatch: "AI Fill did not run: the inbox conversation now names another event.",
  // SCRUM-903: the fill reads the conversation whether or not the team has confirmed; only an empty chat stops it.
  no_conversation: "AI Fill did not run: the conversation has no messages to read yet.",
  too_long: "AI Fill did not run: the confirmation message is too long to read at once. Use AI Fill to paste the part that matters.",
} as const;
export type InboxFillRefusal = keyof typeof INBOX_FILL_MESSAGES;

const INBOX_FILL_STATUS: Record<InboxFillRefusal, number> = {
  not_from_inbox: 409,
  no_platform_session: 409,
  signed_out: 401,
  inbox_not_visible: 404,
  not_a_birthday: 409,
  inbox_unreachable: 503,
  event_mismatch: 409,
  no_conversation: 409,
  too_long: 409,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** SCRUM-903: the ruling message's own words, clipped, for the values read from it alone. */
const quoted = (body: string): { quote?: string } => {
  const quote = quoteOf(null, body);
  return quote ? { quote } : {};
};

export const defaultAiRouteDeps: AiRouteDeps = {
  ai: { configured: aiConfigured, complete: aiComplete },
  fill: (input) => engineFillReader(aiConfigured() ? aiStructured : null)(input),
  posTakesDeposits: (event) => posTakesDepositsAt({ tenantId: event.tenantId, branchId: event.branchId }),
  loadEvent: async (req, eventId) => {
    // The park group as `GET /api/events/:eventId/beo` reads it: the signed-in user's own.
    const tenantId = (req.user as { tenantId?: string } | undefined)?.tenantId;
    if (!tenantId || !UUID.test(eventId)) return null;
    const [event] = await db
      .select({
        id: coreEvents.id,
        tenantId: coreEvents.tenantId,
        branchId: coreEvents.branchId,
        title: coreEvents.title,
        inboxConversationId: coreEvents.inboxConversationId,
        childName: coreEvents.childName,
        kidTurningAge: coreEvents.kidTurningAge,
        eventType: coreEvents.eventType,
      })
      .from(coreEvents)
      .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, tenantId)));
    if (!event || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, event.branchId)) return null;
    return event;
  },
  teamCandidates: (event) => loadTeamCandidates(db, event),
  recordActivity: (entry, executor) => storage.createActivityLog(entry, executor),
  inboxConfirmation: readInboxConfirmation,
  parkPlace: defaultParkPlace,
  now: () => new Date(),
  catalogue: (event) => loadBeoCatalogue(db, { tenantId: event.tenantId, branchId: event.branchId }),
  afterApprove: async (eventId) => {
    const { generateTimelineFromBeo } = await import("./beo-routes");
    await generateTimelineFromBeo(eventId);
  },
  // An event whose kind is not known here is not guessed to be unpaid: the amount is not known.
  gatewayFloor: async (event, requestId) =>
    event.eventType
      ? gatewayDepositFloor({ id: event.id, tenantId: event.tenantId, branchId: event.branchId, eventType: event.eventType }, requestId)
      : { known: false },
  tillMenu: (event, requestId) => readFillTillMenu(db, event, requestId),
  // A missing event type cannot establish whether the till has collected.
  paidLines: async (event, requestId) =>
    event.eventType
      ? paidBeoQuantitiesOf({ id: event.id, tenantId: event.tenantId, branchId: event.branchId, eventType: event.eventType }, requestId)
      : null,
};

/** SCRUM-904: a count the activity row names only when there is one. */
const countOf = (key: string, n: number): Record<string, number> => (n > 0 ? { [key]: n } : {});
/** What the activity row says of a proposal: counts and sources, never the text's words. */
const catalogueCounts = (p: BeoAiProposal, c?: BeoCatalogue | null) => ({
  package: p.package !== null,
  addOns: p.addOns.length,
  setMenu: p.setMenu !== null,
  choices: p.setMenu?.choices.length ?? 0,
  menuLines: p.menuLines.filter((l) => !l.notInMenu).length,
  notInMenu: p.menuLines.filter((l) => l.notInMenu).length,
  entertainment: p.entertainment.filter((e) => !e.notInCatalogue).length,
  notInCatalogue: p.entertainment.filter((e) => e.notInCatalogue).length + p.otherLines.length,
  requests: p.details.requests.length,
  timeline: p.details.timeline.length,
  details: [p.details.title, p.details.bookingName, p.details.locationText, p.details.setup.readyBy, p.details.setup.responsible, p.details.setup.notes].filter(Boolean).length
    + p.details.setup.tasks.length + p.details.pos.items.length,
  ...countOf("event", (["eventDate", "childAge", "whatsapp", "kidsFoodTime", "adultsFoodTime", "barServiceTime", "expectedExtraKids", "expectedExtraAdults", "socks"] as const).filter((k) => p.event[k] !== undefined).length),
  ...countOf("allergies", p.details.requests.filter((r) => r.kind === "allergy").length),
  ...countOf("acts", p.entertainment.filter((e) => e.time).length),
  ...countOf("activities", p.details.activities?.length ?? 0),
  ...countOf("stepWords", p.details.stepWords?.length ?? 0),
  ...countOf("outsideCompany", p.entertainment.filter((e) => e.outsideCompany).length),
  ...countOf("tillLines", p.menuLines.filter((l) => !!l.productCode && !l.setMenuItemId && !!c && !!tillItemOf(c, l.productCode)).length),
  // SCRUM-1170: the charges that are not dishes, the text's totals and those that differ from what was filled.
  ...countOf("extras", p.extras?.length ?? 0),
  ...countOf("totals", p.totals?.length ?? 0),
  ...countOf("totalsDiffer", p.totals?.filter((t) => t.differs).length ?? 0),
});

/**
 * SCRUM-970 (the staging proof read the same chat back in two shapes, and could not tell which):
 * the SHAPE of the conversation's read, for the activity row — counts only, never the chat's
 * words: how many set-menu choices, kids', adults' and bar lines and prices the model's answer
 * held (`read`), and what the fill then proposed of them: the choices, the kids', adults' (their
 * SET lines among them) and bar lines, the folds said and the chat's totals named (`proposed`).
 */
export function answerShapeOf(raw: unknown, p: BeoAiProposal): Record<string, Record<string, number>> {
  const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(record) : []);
  const answer = record(raw);
  const lines = list(answer.menuLines);
  const menuOf = (l: Record<string, unknown>) => (typeof l.menu === "string" ? l.menu.trim().toLowerCase() : "kids");
  return {
    read: {
      choices: list(record(answer.setMenu).choices).length,
      kidsLines: lines.filter((l) => menuOf(l) !== "adults" && menuOf(l) !== "bar").length,
      adultsLines: lines.filter((l) => menuOf(l) === "adults").length,
      barLines: lines.filter((l) => menuOf(l) === "bar").length,
      pricedLines: lines.filter((l) => l.chatPrice !== undefined && l.chatPrice !== null && l.chatPrice !== "").length,
    },
    proposed: {
      choices: p.setMenu?.choices.length ?? 0,
      kidsLines: p.menuLines.filter((l) => l.menu === "kids").length,
      adultsLines: p.menuLines.filter((l) => l.menu === "adults").length,
      adultsSetLines: p.menuLines.filter((l) => l.menu === "adults" && !!l.setMenuItemId).length,
      barLines: p.menuLines.filter((l) => l.menu === "bar").length,
      folds: p.adultsFolded?.length ?? 0,
      chatTotals: p.menuLines.filter((l) => !!l.chatTotal).length,
    },
  };
}

/** What a BEO fill reads: the text with its lines numbered, and what each number stands for. */
export interface BeoFillText {
  mode: BeoAiFillMode;
  text: string;
  refs: TranscriptRef[];
  /** A conversation whose oldest lines were left out. */
  cut: boolean;
  /** How long the text itself is, for the activity row. */
  chars: number;
}

/**
 * A pasted text as the fill reads it (SCRUM-1170). A confirmation is read line by line, each
 * line the team's; a pasted chat (turns with speakers) is one line of a conversation, the
 * team's, as a pasted message was read before.
 */
export function pastedFillText(text: string, at: string, timeZone: string): BeoFillText {
  const mode = fillModeOf(text);
  if (mode === "confirmation") return { mode, ...renderConfirmation(text, at), cut: false, chars: text.length };
  const rendered = renderTranscript([], { id: "pasted", body: text, at }, timeZone);
  return { mode, text: rendered.text, refs: rendered.refs, cut: rendered.cut, chars: text.length };
}

export type BeoFillRun = FillReaderResult;

/**
 * One BEO AI Fill (SCRUM-1170): the one read of the text against the park's lists, the
 * proposal it gives, the team it may propose at the event's park, and its activity row. The
 * row says who ran it, on which event, from where and how it ended; never the text that was
 * read or what the model answered.
 */
export async function runBeoFill(
  deps: AiRouteDeps,
  req: Request,
  input: {
    read: BeoFillText;
    /** What the form holds now: a value it already holds is not proposed again, a step is placed against its times. */
    existingData?: unknown;
    event: BeoFillEvent;
    source: { kind: "pasted" } | { kind: "inbox"; conversationId: string; messageId: string | null };
    /** The park's catalogue, the till's menu in it when it was read. */
    catalogue: BeoCatalogue;
    /** The ruling message's place in what was read (the pasted text's, or the team's confirmation in the chat). */
    rulingFrom?: BeoAiFrom;
    /** SCRUM-814: the park, when the caller has already read it. */
    place?: ParkPlace;
    /** SCRUM-826: "fetch" when the open form's Fetch from chat asked; the activity row says so. */
    purpose?: BeoFillPurpose;
  },
): Promise<{ run: BeoFillRun; proposals: TeamProposals; proposal: BeoAiProposal | null; read: BeoAiRead | null }> {
  const place = input.place ?? (await deps.parkPlace(req, input.event));
  const { read: text, catalogue } = input;
  const run = await deps.fill({
    mode: text.mode,
    text: text.text,
    inputChars: text.chars,
    // SCRUM-814: the park's today, so a year-less or relative date reads against it.
    today: beoTodayOf(place, deps.now()),
    park: place.name,
    catalogue,
  });
  let proposal: BeoAiProposal | null = null;
  let read: BeoAiRead | null = null;
  let unanswered = 0;
  let proposals: TeamProposals = NO_TEAM_PROPOSALS;
  if (run.ok) {
    const conversation = text.mode === "conversation";
    proposal = proposalOfFill({
      reading: run,
      catalogue,
      refs: text.refs,
      posTakesDeposits: await deps.posTakesDeposits(input.event),
      resolve: (raw, c, refs) => resolveCatalogueAnswer(raw, c, refs),
    });
    // SCRUM-1035, for the Inbox's face only: no value from a question nobody answered. A pasted
    // confirmation is what the team already agreed with the family: all of it is filled.
    if (conversation) {
      unanswered += withoutUnansweredQuestions(proposal, text.refs, undefined);
      if (proposal.extras) proposal.extras = proposal.extras.filter((e) => !unansweredQuestion(e.from, text.refs, undefined, [e.name, e.total, e.unitPrice]));
      if (proposal.depositRead && unansweredQuestion(proposal.depositRead.from, text.refs, undefined, [proposal.depositRead.amount])) delete proposal.depositRead;
    }
    // SCRUM-827: the title from the app's own rule, and the steps placed against what the BEO holds.
    proposal.details = detailsFromFill(proposal, {
      existingData: input.existingData,
      event: input.event,
    });
    // SCRUM-1031: the expected extra guests and the socks, on a party the till settles only.
    withoutGuestsSocksOffParty(proposal, input.event.eventType);
    // SCRUM-1127: short names, notes beyond their field, each quote from its own line; nothing moves.
    const lineOf = (from: BeoAiFrom): string | null => (from.line !== null ? text.refs.find((r) => r.line === from.line)?.text : undefined) ?? null;
    withProgrammeWording(proposal, lineOf);
    read = {
      mode: text.mode,
      seconds: Math.round(run.facts.ms / 100) / 10,
      // Every line of a confirmation is accounted for; a chat's talk is not all placed, so it lists none.
      lines: conversation ? [] : readLinesOf(text.refs, run.beyond),
    };
    // The team a fill may propose is who the text names, each with its line.
    const chatNamed: { partyHost?: BeoAiSourced<string>; entertainmentHost?: BeoAiSourced<string>; setupResponsible?: BeoAiSourced<string> } = {
      ...proposal.details.hosts,
      ...(proposal.details.setup.responsible ? { setupResponsible: proposal.details.setup.responsible } : {}),
    };
    if (chatNamed.partyHost || chatNamed.entertainmentHost || chatNamed.setupResponsible) {
      proposals = proposeTeam(
        { partyHost: chatNamed.partyHost?.value, entertainmentHost: chatNamed.entertainmentHost?.value, setupResponsible: chatNamed.setupResponsible?.value },
        await deps.teamCandidates(input.event),
      );
      for (const field of ["partyHost", "entertainmentHost", "setupResponsible"] as const) {
        const p = proposals[field];
        const from = chatNamed[field]?.from;
        if (!p || !from) continue;
        // SCRUM-1035: a person the team only asked about ("Shall Nok host?"), nobody answering, is not proposed.
        if (conversation && unansweredQuestion(from, text.refs, undefined, [p.asked])) {
          proposals[field] = null;
          unanswered += 1;
          continue;
        }
        proposals[field] = { ...p, from };
      }
    }
  }
  const purpose: BeoFillPurpose = input.purpose ?? "fill";
  log().info(
    { ...run.facts, source: input.source.kind, purpose, eventId: input.event.id, team: proposalCounts(proposals) },
    "ai fill run",
  );
  try {
    const from = input.source.kind === "inbox" ? "the inbox conversation" : text.mode === "confirmation" ? "a pasted confirmation" : "a pasted conversation";
    const on = ` for the BEO of "${input.event.title}"`;
    // SCRUM-826: the row names the press — Create BEO's fill, or Fetch from chat on the open form.
    const who = purpose === "fetch" ? "Fetch from chat" : "AI Fill";
    await deps.recordActivity({
      tenantId: input.event.tenantId,
      branchId: input.event.branchId,
      activityType: "beo_ai_fill",
      createdBy: req.user?.id ?? null,
      summaryText: run.ok ? `${who} read ${from}${on}` : `${who} could not fill${on} from ${from} (${run.reason.replace(/_/g, " ")})`,
      metadataJson: JSON.stringify({
        eventId: input.event.id,
        source: input.source.kind,
        purpose,
        ...(input.source.kind === "inbox" ? { inboxConversationId: input.source.conversationId, inboxMessageId: input.source.messageId } : {}),
        // SCRUM-1170: the one read: which face, how it ended, how long it took, how often it was asked.
        mode: text.mode,
        outcome: run.facts.outcome,
        model: run.facts.model,
        attempts: run.facts.attempts,
        ms: run.facts.ms,
        inputChars: run.facts.inputChars,
        lines: text.refs.length,
        ...(text.cut ? { transcriptCut: true } : {}),
        team: proposalCounts(proposals),
        ...(proposal ? { catalogue: catalogueCounts(proposal, catalogue) } : {}),
        // SCRUM-1035: how many values were questions the team asked that nobody answered, left out (a count).
        ...(unanswered > 0 ? { unanswered } : {}),
        // SCRUM-970: what the read held and what the fill proposed of it, as counts.
        ...(proposal && run.ok ? { answerShape: answerShapeOf(run.raw, proposal) } : {}),
        // SCRUM-1170: how many lines of a confirmation no value came from (a count, never a line).
        ...(read && read.lines.length > 0 ? { notPlaced: read.lines.filter((l) => !l.placed && !l.rest).length } : {}),
      }),
    });
  } catch (error) {
    // The fill stands; a lost row is said in the log, without the text.
    log().warn({ err: (error as Error)?.message ?? String(error) }, "the AI fill's activity row was not written");
  }
  return { run, proposals, proposal, read };
}

/** The approval preserves this saved switch; the review must describe that same state. SCRUM-1097 (D6): on exactly when the adults' food is Own. */
async function savedAdultsDifferOf(eventId: string): Promise<boolean> {
  const [plan] = await db.select({ menus: beoKitchenPlans.menus }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  return adultsModeOf(plan?.menus) === "own";
}

export function registerAIRoutes(app: Express, requireAuth: any, overrides: Partial<AiRouteDeps> = {}) {
  const deps: AiRouteDeps = { ...defaultAiRouteDeps, ...overrides };

  app.get("/api/ai/available-models", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!aiConfigured()) {
        return res.status(503).json({
          message: "AI is not available on this server. Ask the system administrator.",
        });
      }
      const modelsList = await getAnthropic().models.list();

      const claudeModels = modelsList.data
        .filter(m => m.id.startsWith("claude"))
        .map(m => ({
          id: m.id,
          label: m.display_name || m.id,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));

      res.json({ models: claudeModels });
    } catch (error: any) {
      log().warn({ status: error?.status ?? null }, "the AI model list could not be read");
      if (error.status === 401 || error.message?.includes("API key")) {
        return res.status(503).json({
          message: "AI is not available on this server. Ask the system administrator."
        });
      }
      next(error);
    }
  });

  app.post("/api/ai/extract-event", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { notes_text, existing_form_data, branch_context } = (req.body ?? {}) as ExtractEventRequest;

      if (typeof notes_text !== "string" || !notes_text.trim()) {
        return res.status(400).json({ message: "notes_text is required" });
      }
      if (notes_text.length > AI_TEXT_MAX) {
        return res.status(400).json({ message: `The notes are too long to read at once (${AI_TEXT_MAX} characters at most).` });
      }

      const now = new Date();

      let contextInfo = "";
      if (branch_context?.branch_name) {
        contextInfo = `\nCurrently selected branch: ${branch_context.branch_name}`;
      }

      // Fetch tenant branches and build branch list for the model
      const tenantBranches = await db.select({
        id: branches.id,
        name: branches.name,
        timezone: branches.timezone,
      }).from(branches).where(eq(branches.tenantId, req.user!.tenantId));

      const branchLines = tenantBranches.map((b) => {
        const localTime = new Intl.DateTimeFormat("en-CA", {
          timeZone: b.timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(now);
        const localWeekday = new Intl.DateTimeFormat("en-US", {
          timeZone: b.timezone,
          weekday: "long",
        }).format(now);
        return `- id: ${b.id} | name: ${b.name} | timezone: ${b.timezone} | current local time: ${localTime} (${localWeekday})`;
      }).join("\n");

      const branchSection = tenantBranches.length > 0
        ? `\n\nAvailable branches:\n${branchLines}`
        : "";

      const userMessage = `Extract event details from these notes:
${contextInfo}

Notes:
${notes_text}

${existing_form_data ? `\nExisting form data (use these as the baseline — carry all values forward into extracted, only updating fields that are explicitly mentioned or corrected in the notes above):\n${JSON.stringify(existing_form_data, null, 2)}` : ""}`;

      const run = await runAiHelper(deps.ai, {
        schema: EventExtractionSchema,
        systemExtra: branchSection,
        user: userMessage,
        inputChars: notes_text.length,
      });
      log().info(runLogFields(run.facts), "ai event extraction run");
      if (!run.ok) return res.status(run.status).json({ message: run.message, reason: run.reason });

      // A branch suggestion is only ever one of this park group's branches.
      const { suggested_branch_id, ...rest } = run.value;
      const suggested = suggested_branch_id && tenantBranches.some((b) => b.id === suggested_branch_id) ? suggested_branch_id : undefined;
      res.json({ ...rest, ...(suggested ? { suggested_branch_id: suggested } : {}) });
    } catch (error: any) {
      log().warn({ err: error?.message ?? String(error) }, "the AI event extraction failed");
      next(error);
    }
  });

  app.post("/api/ai/parse-beo", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = ParseBeoBodySchema.safeParse(req.body ?? {});
      if (!body.success) return res.status(400).json({ message: "Send the text to read, the form's data as an object, and the event's id." });
      const { text, existingData, eventId } = body.data;

      if (typeof text !== "string" || !text.trim()) {
        return res.status(400).json({ message: "text is required" });
      }
      if (text.length > AI_TEXT_MAX) {
        return res.status(400).json({ message: `The text is too long to read at once (${AI_TEXT_MAX} characters at most).` });
      }
      // SCRUM-1170: AI Fill fills a party's BEO: the party names the park whose lists are read.
      const event = eventId ? await deps.loadEvent(req, eventId) : null;
      if (!event) return res.status(404).json({ message: "Event not found" });

      // The park's lists: its packages, the set menus, the entertainment and the till's menu.
      // SCRUM-904: a catalogue that could not be read is said so in the review, not called empty.
      let catalogueUnread = false;
      const [setMenusCatalogue, till] = await Promise.all([
        deps.catalogue(event).catch((error: unknown) => {
          log().warn({ err: (error as Error)?.message ?? String(error), eventId: event.id }, "the park's catalogue was not read for the pasted AI fill");
          catalogueUnread = true;
          return emptyCatalogue();
        }),
        deps.tillMenu(event, req.requestId),
      ]);
      const catalogue = withTillMenu(setMenusCatalogue, till);
      const place = await deps.parkPlace(req, event);
      const pastedAt = deps.now().toISOString();
      // SCRUM-1170: a confirmation (everything in it a fact) or a pasted chat (only what was agreed),
      // told from the text itself.
      const read = pastedFillText(text, pastedAt, place.timeZone);
      const rulingFrom: BeoAiFrom = { source: "team", at: pastedAt, line: 1, ...quoted(text) };
      const filled = await runBeoFill(deps, req, { read, existingData, event, source: { kind: "pasted" }, catalogue, rulingFrom, place });
      if (!filled.run.ok) return res.status(filled.run.status).json({ message: filled.run.message, reason: filled.run.reason });
      // The same review the inbox's conversation opens; Final Message to Parent is the
      // person's own to fill from a pasted text, as it always was.
      const review: BeoAiReview = {
        origin: "pasted",
        proposal: filled.proposal!,
        catalogue,
        finalMessage: null,
        ruling: rulingFrom,
        timeZone: place.timeZone,
        ...(catalogueUnread ? { catalogueUnread: true } : {}),
        tillMenu: { status: till.status, message: till.message },
        transcript: { lines: read.refs.length, cut: false },
        read: filled.read!,
        park: place.name,
        replaces: await sectionsHeld(db, event.id),
        currentState: await beoReviewState(db, event.id),
        parentSelection: await parentSelectionOf(db, event.id),
        adultsDiffer: await savedAdultsDifferOf(event.id),
        // SCRUM-843: the deposit this review was read with; the approval sends it back.
        oneDeposit: oneDepositOf(await depositHeld(db, event.id)),
        // SCRUM-1099: the programme's activities, the moments' words and the Allergies box as held.
        held: await programmeHeldOf(db, event.id),
      };
      res.setHeader("Cache-Control", "no-store");
      // SCRUM-1170: there is one read and one way out. The answer is the review; nothing loads
      // into the form beside it (the free-text fill that "Load into Editor" took is gone).
      res.json({ proposals: filled.proposals, review });
    } catch (error: any) {
      log().warn({ err: error?.message ?? String(error) }, "the AI BEO parse failed");
      next(error);
    }
  });

  /**
   * SCRUM-660 — Create BEO's AI Fill: the inbox's Create BEO lands on this
   * event's BEO form (`?beo=<id>&fill=inbox`) and the form asks here. The
   * event must be the caller's to open, as the form's own read decides, and
   * booked from the inbox; the message is the platform's choice, read as this
   * person; the answer is the SAME preview AI Fill shows for a pasted message,
   * with the message it read beside it. Nothing is saved here: the person
   * reviews it and presses Load into Editor, which fills the form and, as AI
   * Fill always has, writes the answer's timeline lines at once; every other
   * field waits for the form's own Save.
   *
   * SCRUM-826 — the open form's "Fetch from chat" asks here too, with
   * `purpose: "fetch"`: the same read of the conversation as it is now, the
   * answer diffed against the form by the client and nothing applied but what
   * the person accepts. The activity row names the press; `chat` in the answer
   * marks the chat's newest line.
   *
   * SCRUM-827 — with a catalogue, the review's proposal carries the REST of
   * the BEO too (`proposal.details`: the title from the app's own rule, the
   * ruling's booking name, location, setup plan and POS box, the chat's
   * requests and timed steps with their lines), so the review opens with
   * everything in one pass and "Approve and create" writes it all at once;
   * nothing opens after it.
   *
   * SCRUM-903 — the fill reads the conversation whenever it has lines: with no
   * message of the team's confirming the party yet, the conversation's read
   * is the only one (the review's `ruling` is null, Final Message to Parent
   * stays empty, and the review says nothing is confirmed by the team yet);
   * with an empty catalogue, every item the chat names is a line to keep or
   * leave out. Only a chat with no lines is refused. Every value carries the
   * chat's words for it (`from.quote`), never written to the activity row.
   */
  app.post("/api/events/:eventId/beo/ai-fill/inbox", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    const refuse = (reason: InboxFillRefusal, eventId: string | null) => {
      log().info({ reason, eventId }, "ai fill from the inbox did not run");
      return res.status(INBOX_FILL_STATUS[reason]).json({ reason, message: INBOX_FILL_MESSAGES[reason] });
    };
    try {
      const body = InboxFillBodySchema.safeParse(req.body ?? {});
      if (!body.success) return res.status(400).json({ message: "Send the form's data as an object." });
      const existingData = body.data.existingData ?? undefined;
      const purpose: BeoFillPurpose = body.data.purpose ?? "fill";
      const event = await deps.loadEvent(req, req.params.eventId!);
      if (!event) return res.status(404).json({ message: "Event not found" });
      if (!event.inboxConversationId) return refuse("not_from_inbox", event.id);

      const read = await deps.inboxConfirmation(req, event.inboxConversationId);
      if (!read.ok) return refuse(read.reason, event.id);
      const { confirmation } = read;
      if (confirmation.eventId !== event.id) return refuse("event_mismatch", event.id);
      const message = confirmation.message;
      const transcript = confirmation.transcript ?? [];
      // SCRUM-903: no team confirmation is no reason to stop; a chat with no lines is.
      if (!message && transcript.length === 0) return refuse("no_conversation", event.id);
      if (message && message.body.length > AI_TEXT_MAX) return refuse("too_long", event.id);

      // SCRUM-1170: the conversation is read once, whole, with the park's lists: the platform's
      // transcript with the team's confirmation (the ruling message) marked in it. SCRUM-903: with
      // no ruling message the conversation is read as it stands; a platform that sends no
      // transcript has the ruling message read as the conversation's one line.
      const ruling = message ? { id: message.id, body: message.body, at: message.sentAt ?? message.createdAt } : null;
      // SCRUM-904: a catalogue that could not be read is said so in the review, not called empty.
      let catalogueUnread = false;
      // SCRUM-944: the till's food and drink at the party's park, read beside the catalogue.
      const [setMenusCatalogue, till] = await Promise.all([
        deps.catalogue(event).catch((error: unknown) => {
          // The fill still runs. SCRUM-903: as with an empty catalogue, every item the chat names is a line of its own words.
          log().warn({ err: (error as Error)?.message ?? String(error), eventId: event.id }, "the park's catalogue was not read for the AI fill");
          catalogueUnread = true;
          return emptyCatalogue();
        }),
        deps.tillMenu(event, req.requestId),
      ]);
      const catalogue = withTillMenu(setMenusCatalogue, till);
      // SCRUM-814's park, read once: the prompt's today and the transcript's clock.
      const place = await deps.parkPlace(req, event);
      const transcriptCut = confirmation.transcriptCut ?? false;
      const rendered = renderTranscript(transcript, ruling, place.timeZone);
      const chat: BeoFillText = {
        mode: "conversation",
        text: rendered.text,
        refs: rendered.refs,
        cut: rendered.cut || transcriptCut,
        chars: rendered.text.length,
      };
      const rulingFrom: BeoAiFrom | null = ruling
        ? { source: "team", at: ruling.at, line: chat.refs.find((r) => r.ruling)?.line ?? null, ...quoted(ruling.body) }
        : null;
      const filled = await runBeoFill(deps, req, {
        read: chat,
        existingData,
        event,
        source: { kind: "inbox", conversationId: confirmation.conversationId, messageId: message?.id ?? null },
        catalogue,
        rulingFrom: rulingFrom ?? undefined,
        place,
        purpose,
      });
      if (!filled.run.ok) return res.status(filled.run.status).json({ message: filled.run.message, reason: filled.run.reason });
      // Final Message to Parent: the team's confirmation while the form's is empty; a person's own
      // one is kept. SCRUM-903: with no ruling message there is no message to put there.
      const fillsFinalMessage = !!message && finalMessageEmpty(existingData);
      // SCRUM-815: the proposed BEO for the review in edit mode; nothing is written until it is approved.
      const review: BeoAiReview = {
        origin: "inbox",
        proposal: filled.proposal!,
        catalogue,
        finalMessage: message && fillsFinalMessage ? message.body : null,
        ruling: rulingFrom,
        conversationId: confirmation.conversationId,
        timeZone: place.timeZone,
        ...(catalogueUnread ? { catalogueUnread: true } : {}),
        tillMenu: { status: till.status, message: till.message },
        transcript: { lines: chat.refs.length, cut: chat.cut },
        read: filled.read!,
        park: place.name,
        replaces: await sectionsHeld(db, event.id),
        currentState: await beoReviewState(db, event.id),
        parentSelection: await parentSelectionOf(db, event.id),
        adultsDiffer: await savedAdultsDifferOf(event.id),
        // SCRUM-843: the deposit this review was read with; the approval sends it back.
        oneDeposit: oneDepositOf(await depositHeld(db, event.id)),
        // SCRUM-1099: the programme's activities, the moments' words and the Allergies box as held.
        held: await programmeHeldOf(db, event.id),
      };
      res.setHeader("Cache-Control", "no-store");
      res.json({
        // SCRUM-903: null when no message of the team's confirms the party yet.
        source: message
          ? {
              conversationId: confirmation.conversationId,
              messageId: message.id,
              body: message.body,
              authorName: message.authorName,
              sentAt: message.sentAt,
              createdAt: message.createdAt,
              fillsFinalMessage,
            }
          : null,
        // SCRUM-826: where the chat stood when it was read — its newest line — so a Fetch from
        // chat knows whether the chat has changed since the last one (declined changes are
        // remembered until it does); a platform answering no transcript marks the ruling message.
        chat: { newestMessageId: transcript.at(-1)?.id ?? message!.id, lines: transcript.length || 1 },
        // SCRUM-1170: one read, one way out: the review. `fill` carries the team it may propose and,
        // while the form's is empty, the Final Message to Parent (the confirmation itself), as before.
        fill: { ...(message && fillsFinalMessage ? { event: { internalStaffNotes: message.body } } : {}), proposals: filled.proposals },
        review,
      });
    } catch (error: any) {
      log().warn({ err: error?.message ?? String(error) }, "the AI fill from the inbox failed");
      next(error);
    }
  });

  /**
   * SCRUM-815 — "Approve and create": the BEO the AI Fill proposed from the
   * conversation, as the reviewer left it in the review's edit mode, written
   * at once in one transaction (server/lib/beoAiApprove.ts): the package with
   * its add-ons, the kitchen plan's set menu, choices and extra dishes, the
   * bar plan's lines, the entertainment, the event's counts and times, the
   * deposit, and one activity row with the sources and the catalogue items
   * matched. A manager's write, on an event the caller may open, as the BEO's
   * own Save is; every id is checked again against the park's catalogue.
   * SCRUM-827: the rest of the BEO (`body.details`) is written in the same
   * transaction — the event's title and text fields, the setup plan, the POS
   * box, the timeline's own lines, the team ticked — so one press is the one
   * Save, and the ticked people are checked against the park group's roster.
   * SCRUM-843: a received deposit follows the Save's rule: one that moved since
   * the review was read (`expectedDeposit`), or that the approval would lower
   * below what the family paid through the chat, stays as stored; the rest is
   * written and the answer names the deposit under `notWritten`.
   */
  app.post("/api/events/:eventId/beo/ai-fill/approve", requireAuth, requireManager, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = BeoAiApproveBodySchema.safeParse(req.body ?? {});
      if (!body.success) return res.status(400).json({ message: "The reviewed BEO is not in the shape the approval takes. Open the review again." });
      const event = await deps.loadEvent(req, req.params.eventId!);
      if (!event) return res.status(404).json({ message: "Event not found" });
      const outcome = await approveBeoAiFill(db, {
        event,
        userId: req.user?.id ?? null,
        body: body.data,
        now: new Date(),
        recordActivity: (entry, executor) => deps.recordActivity(entry, executor),
        gatewayFloor: () => deps.gatewayFloor(event, req.requestId),
        // SCRUM-1170: a typed deposit is written only where the park types its deposits.
        posTakesDeposits: () => deps.posTakesDeposits(event),
        // SCRUM-944: a till code is checked against the till's menu again (held a minute).
        tillMenu: async () => {
          const till = await deps.tillMenu(event, req.requestId);
          return till.status === "ok" ? till.items : null;
        },
        // SCRUM-1002 ruling 3: a billed and paid line is kept as stored, never the approval refused.
        paidLines: () => deps.paidLines(event, req.requestId),
      });
      if (!outcome.ok) return res.status(outcome.status).json({ message: outcome.message });
      try {
        await deps.afterApprove(event.id);
      } catch (error) {
        // The BEO stands; the timeline catches up at the next Save.
        log().warn({ err: (error as Error)?.message ?? String(error), eventId: event.id }, "the BEO timeline was not generated after an AI fill approval");
      }
      // SCRUM-827 review: what could not be written rides in the answer, so the review can say so.
      const notWritten = Object.keys(outcome.notWritten).length > 0 ? outcome.notWritten : undefined;
      log().info(
        { eventId: event.id, written: outcome.written, notWrittenSteps: notWritten?.timeline?.steps.length ?? 0, depositKept: notWritten?.deposit?.reason ?? null },
        "ai fill approved",
      );
      const additionalBilling = await syncApprovedBeoAdditions(event.id, req.user!.id);
      res.json({
        written: outcome.written,
        additionalBilling,
        ...(notWritten ? { notWritten } : {}),
        // SCRUM-1002 ruling 3: the paid lines kept as stored, named as the BEO's Save names them.
        ...(outcome.paidLinesKept.length > 0 ? { paidLinesKept: outcome.paidLinesKept } : {}),
      });
    } catch (error: any) {
      log().warn({ err: error?.message ?? String(error) }, "the AI fill approval failed");
      next(error);
    }
  });
}
