import { adultsModeOf } from "@shared/kitchenAdults";
import { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { legacyDepositFieldsOf } from "@shared/beoLegacyDeposit";
import { db } from "./db";
import { branches, coreEvents, beoKitchenPlans } from "../shared/schema";
import { and, eq } from "drizzle-orm";
import { storage, type ActivityLogInput } from "./storage";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { log } from "./lib/logger";
import { aiComplete, aiConfigured, getAnthropic } from "./lib/anthropic";
import {
  AI_TEXT_MAX,
  BEO_QUESTION_NOT_AGREED,
  BeoFillSchema,
  DEFAULT_PARK_TIME_ZONE,
  EventExtractionSchema,
  beoParseUserMessage,
  beoTodayLine,
  inboxFillAnswer,
  runAiHelper,
  runLogFields,
  type AiDeps,
  type AiRun,
  type BeoFill,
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
  BEO_FILL_WITH_CATALOGUE_SHAPE,
  CONVERSATION_SHAPE,
  beoCatalogueSystemBlock,
  detailsFromFill,
  emptyCatalogue,
  familyAnsweredAfter,
  fillWithoutUnansweredQuestions,
  loadBeoCatalogue,
  placedKeyOf,
  quoteOf,
  renderTranscript,
  resolveCatalogueAnswer,
  unansweredQuestion,
  withoutGuestsSocksOffParty,
  withoutUnansweredQuestions,
  type BeoCatalogue,
  type TranscriptRef,
} from "./lib/beoCatalogueFill";
import { syncApprovedBeoAdditions } from "./lib/beoAdditionalBilling";
import { paidBeoQuantitiesOf } from "./lib/beoPaidLinesRead";
import { beoReviewState } from "./lib/beoReviewState";
import { approveBeoAiFill, depositHeld, parentSelectionOf, programmeHeldOf, sectionsHeld } from "./lib/beoAiApprove";
import { oneDepositOf, type GatewayFloor } from "./lib/depositSaveGuard";
import { gatewayDepositFloor } from "./party-deposit-routes";
import type { DbExecutor } from "./lib/packageSnapshot";
import { readFillTillMenu, withTillMenu, type FillTillMenu } from "./lib/beoFillTillMenu";
import { withProgrammeWording } from "./lib/beoFillWording";
import { BeoAiApproveBodySchema, tillItemOf, type BeoAiFrom, type BeoAiProposal, type BeoAiReview, type BeoAiSourced } from "@shared/beoAiFill";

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
  ai: Pick<AiDeps, "configured" | "complete">;
  /** The caller's park group's setting value (S2-17b round 4a), the default park group's where it has none. */
  readSetting: (req: Request, key: string) => Promise<string | null>;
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
  readSetting: async (req, key) => (await storage.getSetting(key, req.userWithAccess?.tenantId ?? null))?.value ?? null,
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

/** The run's schema with the catalogue section the model adds when it is handed the catalogue (read apart, leniently). */
const BeoFillWithCatalogueSchema = BeoFillSchema.extend({ catalogue: z.unknown().optional() }) as unknown as z.ZodType<
  BeoFill & { catalogue?: unknown },
  z.ZodTypeDef,
  unknown
>;

/** The conversation's read: only its `catalogue` key is taken (anything else it answers is left). */
const CatalogueOnlySchema = z.object({ catalogue: z.unknown().optional() }).passthrough() as unknown as z.ZodType<
  { catalogue?: unknown },
  z.ZodTypeDef,
  unknown
>;

/** SCRUM-904: a count the activity row names only when there is one. */
const countOf = (key: string, n: number): Record<string, number> => (n > 0 ? { [key]: n } : {});
/** What the activity row says of a catalogue proposal: counts and sources, never the chat's words. */
const catalogueCounts = (p: BeoAiProposal, c?: BeoCatalogue | null) => ({
  package: p.package !== null,
  addOns: p.addOns.length,
  setMenu: p.setMenu !== null,
  choices: p.setMenu?.choices.length ?? 0,
  menuLines: p.menuLines.filter((l) => !l.notInMenu).length,
  notInMenu: p.menuLines.filter((l) => l.notInMenu).length,
  entertainment: p.entertainment.filter((e) => !e.notInCatalogue).length,
  notInCatalogue: p.entertainment.filter((e) => e.notInCatalogue).length + p.otherLines.length,
  // SCRUM-827: the rest of the BEO proposed in the same pass, as counts.
  requests: p.details.requests.length,
  timeline: p.details.timeline.length,
  details: [p.details.title, p.details.bookingName, p.details.locationText, p.details.setup.readyBy, p.details.setup.responsible, p.details.setup.notes, p.details.pos.name, p.details.pos.notes].filter(Boolean).length
    + p.details.setup.tasks.length + p.details.pos.items.length,
  // SCRUM-904: the rest of the event the conversation gave, the allergies and the timed shows, as counts
  // (never their values), each only when there is one.
  // SCRUM-1031: the expected extra guests and the socks arrangement among them.
  ...countOf("event", (["eventDate", "childAge", "whatsapp", "kidsFoodTime", "adultsFoodTime", "barServiceTime", "expectedExtraKids", "expectedExtraAdults", "socks"] as const).filter((k) => p.event[k] !== undefined).length),
  ...countOf("allergies", p.details.requests.filter((r) => r.kind === "allergy").length),
  ...countOf("acts", p.entertainment.filter((e) => e.time).length),
  // SCRUM-1099: the steps put in their place, as counts: activities proposed, moments given words,
  // and the shows the chat says an outside company runs.
  ...countOf("activities", p.details.activities?.length ?? 0),
  ...countOf("stepWords", p.details.stepWords?.length ?? 0),
  ...countOf("outsideCompany", p.entertainment.filter((e) => e.outsideCompany).length),
  // SCRUM-944: the dishes and drinks matched to the till's menu, as a count. SCRUM-958 (the proof read
  // 3 for 4 coded lines): every one, a code a set menu names too among them; an adults' SET line of a
  // set-menu dish is the set menu's, not a till line.
  ...countOf("tillLines", p.menuLines.filter((l) => !!l.productCode && !l.setMenuItemId && !!c && !!tillItemOf(c, l.productCode)).length),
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

/** The sections a fill gave, for the activity row: names of sections, never their contents. */
const filledSections = (fill: BeoFill): string[] =>
  (["event", "setupPlan", "kitchenPlan", "partyDetails", "timeline", "team"] as const).filter((k) => {
    const v = fill[k];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && Object.keys(v).length > 0;
  });

/**
 * One BEO AI Fill: the parse, the team it may propose at the event's park, and
 * its activity row. The row says who ran it, on which event, from where and how
 * it ended; never the text that was read or what the model answered.
 */
export async function runBeoFill(
  deps: AiRouteDeps,
  req: Request,
  input: {
    /**
     * The message the form's own fields are read from: the pasted text, or the
     * inbox's ruling message. SCRUM-903: null when no message of the team's
     * confirms the party yet: the conversation's read is then the only one,
     * and nothing of the form's own fields is read (Phase B reads them from
     * the conversation).
     */
    text: string | null;
    existingData?: unknown;
    event: BeoFillEvent | null;
    source: { kind: "pasted" } | { kind: "inbox"; conversationId: string; messageId: string | null };
    /**
     * SCRUM-815: the whole conversation, numbered (`renderTranscript`): what
     * each line number stands for, and whether older lines were left out. Read
     * (with a catalogue) only for the catalogue section, beside the form's read
     * of `text`, so every value it gives names its line.
     */
    conversation?: { text: string; refs: TranscriptRef[]; cut: boolean } | null;
    /** SCRUM-815: the park's catalogue to match to; the answer then carries a checked proposal. */
    catalogue?: BeoCatalogue | null;
    /** Where a catalogue value is from when the model names no line (the ruling message, read alone). */
    fallbackFrom?: BeoAiFrom;
    /** SCRUM-903: that ruling message's text, for the chat's words a value carries. */
    fallbackText?: string;
    /** SCRUM-814: the park, when the caller has already read it. */
    place?: ParkPlace;
    /** SCRUM-826: "fetch" when the open form's Fetch from chat asked; the activity row says so. */
    purpose?: BeoFillPurpose;
  },
): Promise<{ run: AiRun<BeoFill>; proposals: TeamProposals; proposal: BeoAiProposal | null }> {
  // SCRUM-814: the park's today ends the prompt, so a year-less or relative date reads against it.
  const place = input.place ?? (await deps.parkPlace(req, input.event));
  const today = beoTodayLine(place, deps.now());
  const ai = { ...deps.ai, readSetting: (key: string) => deps.readSetting(req, key) };
  // SCRUM-815: the catalogue, with how to match it; today stays last. SCRUM-903: an empty
  // catalogue is handed over too, so the conversation is read and every item it names is a
  // line the catalogue lacks, for staff to keep or leave out.
  const catalogue = input.catalogue ?? null;
  const conversation = catalogue ? (input.conversation ?? null) : null;
  const ruling = input.text;
  if (ruling === null && !conversation) throw new Error("a BEO fill reads a message or a conversation");
  // The form's own fields: `text` alone, as SCRUM-660 read it. With a catalogue and no
  // conversation, the same read also answers the catalogue section, from `text`.
  // SCRUM-816: each read's prompt names the keys its answer is read by, whatever a saved format says.
  const formRead =
    ruling !== null
      ? runAiHelper(ai, {
          helper: "beo_parsing",
          schema: (catalogue && !conversation ? BeoFillWithCatalogueSchema : BeoFillSchema) as typeof BeoFillWithCatalogueSchema,
          requiredShape: catalogue && !conversation ? BEO_FILL_WITH_CATALOGUE_SHAPE : BeoFillSchema,
          // SCRUM-1035: a question nobody answered is never agreed, whatever a saved advice says.
          systemExtra: (catalogue && !conversation ? beoCatalogueSystemBlock(catalogue, { conversation: false }) : "") + BEO_QUESTION_NOT_AGREED + today,
          user: beoParseUserMessage(ruling, input.existingData),
          inputChars: ruling.length,
        })
      : null;
  // With a conversation, its read answers only the catalogue section, each entry naming its line.
  // SCRUM-903: asked once more when its answer cannot be read or the model does not answer.
  // SCRUM-904 (Phase B): it reads the whole form into that section too, every value with its
  // line and the chat's words for it; the ruling message's read only fills what it leaves out.
  const conversationRead =
    catalogue && conversation
      ? runAiHelper(ai, {
          helper: "beo_parsing",
          schema: CatalogueOnlySchema,
          requiredShape: CONVERSATION_SHAPE,
          systemExtra: beoCatalogueSystemBlock(catalogue, { conversation: true }) + BEO_QUESTION_NOT_AGREED + today,
          user: beoParseUserMessage(conversation.text, undefined),
          inputChars: conversation.text.length,
          retryOnce: true,
        })
      : null;
  const [formRun, catalogueRun] = await Promise.all([formRead, conversationRead]);
  // SCRUM-903: with no ruling message the conversation's read is the run, and its fill holds
  // nothing of the form's own fields (no message was read for them): the review holds the rest.
  const run: AiRun<BeoFill & { catalogue?: unknown }> =
    formRun ?? (catalogueRun!.ok ? { ok: true, value: {}, facts: catalogueRun!.facts } : catalogueRun!);
  if (run.ok && run.value.partyDetails) {
    run.value.partyDetails = { ...run.value.partyDetails, ...legacyDepositFieldsOf(run.value.partyDetails, ruling ?? "") };
  }
  let proposal: BeoAiProposal | null = null;
  /** SCRUM-970: the catalogue section as the model answered it, for the activity row's shape (counts only). */
  let readAnswer: unknown = undefined;
  // SCRUM-904: the people the conversation names for the team, before the form's read joins them.
  let chatNamed: { partyHost?: BeoAiSourced<string>; entertainmentHost?: BeoAiSourced<string>; setupResponsible?: BeoAiSourced<string> } = {};
  // SCRUM-1035: what was read (the conversation's lines, or the ruling message alone), for a value
  // that is a question the team asked and the family never answered; how many were left out.
  const readRefs = conversation?.refs ?? [];
  const readAlone = conversation ? undefined : input.fallbackText;
  let unanswered = 0;
  if (run.ok && catalogue) {
    const { catalogue: fromForm, ...fill } = run.value;
    run.value = fill;
    if (!conversation) proposal = resolveCatalogueAnswer((readAnswer = fromForm), catalogue, [], input.fallbackFrom, input.fallbackText);
    else if (catalogueRun?.ok) proposal = resolveCatalogueAnswer((readAnswer = catalogueRun.value.catalogue), catalogue, conversation.refs);
    // SCRUM-1035: no value a question nobody answered, before anything reads the proposal.
    if (proposal) unanswered += withoutUnansweredQuestions(proposal, readRefs, readAlone);
    // SCRUM-827: the rest of the BEO rides on the same proposal — the ruling's fields from the
    // form's read, the title from the app's own rule — so the review opens with everything at once.
    if (proposal) {
      chatNamed = {
        ...proposal.details.hosts,
        ...(proposal.details.setup.responsible ? { setupResponsible: proposal.details.setup.responsible } : {}),
      };
      proposal.details = detailsFromFill(proposal, fill, {
        existingData: input.existingData,
        from: input.fallbackFrom ?? { source: "team", at: null, line: null },
        event: input.event,
        // SCRUM-904: each value read from the ruling message quotes its own words there.
        rulingText: ruling,
      });
      // SCRUM-1035: and none of what the ruling message's own read adds.
      unanswered += withoutUnansweredQuestions(proposal, readRefs, readAlone);
      // SCRUM-1031: the expected extra guests and the socks, on a party the till settles only.
      withoutGuestsSocksOffParty(proposal, input.event?.eventType);
      // SCRUM-1127: short names, notes beyond their field, each quote from its own line; nothing moves.
      const lineOf = (from: BeoAiFrom): string | null =>
        (from.line !== null ? readRefs.find((r) => r.line === from.line)?.text : undefined) ?? (readRefs.length === 0 ? ruling ?? input.fallbackText ?? null : null);
      withProgrammeWording(proposal, lineOf);
    }
  }
  // SCRUM-1035: the form's own read is the ruling message's (or the pasted one's): a question it
  // asks, with no line of the family's after it, is not in it either, so Load into Editor and
  // Fetch from chat (which offers this read where the conversation's gives nothing) never bring it.
  const rulingLine = input.fallbackFrom?.line ?? null;
  // The review: the family's first turn after it is the answer, never a later line (familyAnsweredAfter).
  const answeredAfter = rulingLine !== null && familyAnsweredAfter(readRefs, rulingLine);
  if (formRun && run.ok && ruling !== null && !answeredAfter) {
    unanswered += fillWithoutUnansweredQuestions(run.value, ruling, { pasted: input.source.kind === "pasted" });
  }
  if (catalogueRun && !catalogueRun.ok) {
    // The form's read stands: the review is the free-text preview of before (with no ruling, nothing filled).
    log().warn({ ...runLogFields(catalogueRun.facts), eventId: input.event?.id ?? null }, "the conversation's catalogue read did not fill");
  }
  // The team a fill may propose is who the chat names. SCRUM-904: the conversation's names first,
  // each with its line and words; the ruling message's read only where the conversation names nobody.
  const formFill: BeoFill = formRun && run.ok ? run.value : {};
  const named: Pick<BeoFill, "team" | "setupPlan"> = {
    team: {
      partyHost: chatNamed.partyHost?.value ?? formFill.team?.partyHost,
      entertainmentHost: chatNamed.entertainmentHost?.value ?? formFill.team?.entertainmentHost,
    },
    setupPlan: { responsible: chatNamed.setupResponsible?.value ?? formFill.setupPlan?.responsible },
  };
  const anyNamed = !!(named.team?.partyHost || named.team?.entertainmentHost || named.setupPlan?.responsible);
  const proposals: TeamProposals =
    run.ok && input.event && anyNamed ? proposeTeam(named, await deps.teamCandidates(input.event)) : NO_TEAM_PROPOSALS;
  // A name the conversation gave carries its line (the review's reason line); one the ruling's read
  // gave is the ruling message's, quoting the name's own words there.
  for (const field of ["partyHost", "entertainmentHost", "setupResponsible"] as const) {
    const p = proposals[field];
    if (!p) continue;
    const fromRuling = (): BeoAiFrom | undefined => {
      if (ruling === null || !input.fallbackFrom) return undefined;
      const quote = quoteOf(p.asked, ruling, [p.asked]);
      return { source: input.fallbackFrom.source, at: input.fallbackFrom.at, line: input.fallbackFrom.line, ...(quote ? { quote } : {}) };
    };
    const from = chatNamed[field]?.value === p.asked ? chatNamed[field]?.from : fromRuling();
    // SCRUM-1035: a person the team only asked about ("Shall Nok host?"), nobody answering, is not proposed.
    if (from && unansweredQuestion(from, readRefs, readAlone ?? (conversation ? undefined : ruling), [p.asked])) {
      proposals[field] = null;
      unanswered += 1;
      continue;
    }
    if (from) proposals[field] = { ...p, from };
  }
  const purpose: BeoFillPurpose = input.purpose ?? "fill";
  log().info(
    { ...runLogFields(run.facts), source: input.source.kind, purpose, eventId: input.event?.id ?? null, team: proposalCounts(proposals) },
    "ai fill run",
  );
  try {
    const from =
      input.source.kind === "inbox"
        ? conversation
          ? "the inbox conversation"
          : "the inbox confirmation message"
        : "a pasted message";
    const on = input.event ? ` for the BEO of "${input.event.title}"` : "";
    // SCRUM-826: the row names the press — Create BEO's fill, or Fetch from chat on the open form.
    const who = purpose === "fetch" ? "Fetch from chat" : "AI Fill";
    await deps.recordActivity({
      tenantId: input.event?.tenantId ?? req.userWithAccess?.tenantId ?? null,
      branchId: input.event?.branchId ?? null,
      activityType: "beo_ai_fill",
      createdBy: req.user?.id ?? null,
      summaryText: run.ok
        ? `${who} read ${from}${on}`
        : `${who} could not fill${on} from ${from} (${run.reason.replace(/_/g, " ")})`,
      metadataJson: JSON.stringify({
        eventId: input.event?.id ?? null,
        source: input.source.kind,
        purpose,
        ...(input.source.kind === "inbox"
          ? { inboxConversationId: input.source.conversationId, inboxMessageId: input.source.messageId }
          : {}),
        outcome: run.facts.outcome,
        model: run.facts.model,
        promptFrom: run.facts.from,
        inputChars: run.facts.inputChars,
        sections: run.ok ? filledSections(run.value) : [],
        team: proposalCounts(proposals),
        ...(conversation ? { transcriptLines: conversation.refs.length, transcriptCut: conversation.cut } : {}),
        ...(catalogueRun
          ? {
              catalogueRead: {
                outcome: catalogueRun.facts.outcome,
                inputChars: catalogueRun.facts.inputChars,
                model: catalogueRun.facts.model,
                // SCRUM-903: a read asked twice says so.
                ...(catalogueRun.facts.attempts ? { attempts: catalogueRun.facts.attempts } : {}),
              },
            }
          : {}),
        // SCRUM-903: no message of the team's confirmed the party: the conversation alone was read.
        ...(formRun ? {} : { ruling: false }),
        ...(proposal ? { catalogue: catalogueCounts(proposal, catalogue) } : {}),
        // SCRUM-1035: how many values were questions the team asked that nobody answered, left out (a count).
        ...(unanswered > 0 ? { unanswered } : {}),
        // SCRUM-970: the shape the conversation's read came back in, as counts.
        ...(proposal ? { answerShape: answerShapeOf(readAnswer, proposal) } : {}),
      }),
    });
  } catch (error) {
    // The fill stands; a lost row is said in the log, without the text.
    log().warn({ err: (error as Error)?.message ?? String(error) }, "the AI fill's activity row was not written");
  }
  // SCRUM-904: the conversation gives no date and the ruling message's read does: the review's Date
  // row is that one, with its own words in the ruling message (the reason line every row has),
  // applied only when ticked as before. Put on after the activity row, whose counts stay the
  // conversation's own.
  const ruled = run.ok && formRun ? run.value.event : undefined;
  if (proposal && !proposal.event.eventDate && ruling !== null && typeof ruled?.eventDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ruled.eventDate)) {
    const said = typeof ruled.eventDateText === "string" && ruled.eventDateText.trim() ? ruled.eventDateText.trim() : null;
    const base = input.fallbackFrom ?? { source: "team" as const, at: null, line: null };
    const quote = quoteOf(said, ruling, [said]);
    const from: BeoAiFrom = { source: base.source, at: base.at, line: base.line, ...(quote ? { quote } : {}) };
    // SCRUM-1035: a date the team only asked about ("Would Saturday 21 March suit you?") is not proposed.
    if (!unansweredQuestion(from, readRefs, readAlone ?? (conversation ? undefined : ruling), [said, ruled.eventDate])) {
      proposal.event.eventDate = { value: ruled.eventDate, said, from };
    }
  }
  return { run, proposals, proposal };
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

      const run = await runAiHelper(
        { ...deps.ai, readSetting: (key) => deps.readSetting(req, key) },
        {
          helper: "event_extraction",
          schema: EventExtractionSchema,
          systemExtra: branchSection,
          user: userMessage,
          inputChars: notes_text.length,
        },
      );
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
      let event: BeoFillEvent | null = null;
      if (eventId) {
        event = await deps.loadEvent(req, eventId);
        if (!event) return res.status(404).json({ message: "Event not found" });
      }

      // SCRUM-818: a pasted message is matched to the park's catalogue as the inbox's
      // conversation is: the pasted text is a one-line conversation, the team's ruling
      // line, so every value it gives is the team's. An event with no park reads the text
      // alone and opens the free-text review of before. SCRUM-903: a park whose catalogue
      // is empty (or could not be read) opens the review too, every item it names a line
      // the catalogue lacks, for staff to keep or leave out.
      // SCRUM-904: a catalogue that could not be read is said so in the review, not called empty.
      let catalogueUnread = false;
      const catalogue =
        event?.branchId
          ? await deps.catalogue(event).catch((error: unknown) => {
              log().warn({ err: (error as Error)?.message ?? String(error), eventId: event!.id }, "the park's catalogue was not read for the pasted AI fill");
              catalogueUnread = true;
              return emptyCatalogue();
            })
          : null;
      // SCRUM-944: the till's food and drink at the party's park, matched to as well.
      const till = event && catalogue ? await deps.tillMenu(event, req.requestId) : null;
      const matched = event && catalogue ? (till ? withTillMenu(catalogue, till) : catalogue) : null;
      const place = await deps.parkPlace(req, event);
      const pastedAt = deps.now().toISOString();
      const rendered = matched ? renderTranscript([], { id: "pasted", body: text, at: pastedAt }, place.timeZone) : null;
      const conversation = rendered ? { text: rendered.text, refs: rendered.refs, cut: rendered.cut } : null;
      const rulingFrom: BeoAiFrom = { source: "team", at: pastedAt, line: conversation ? 1 : null, ...quoted(text) };
      const { run, proposals, proposal } = await runBeoFill(deps, req, {
        text,
        existingData,
        event,
        source: { kind: "pasted" },
        conversation,
        catalogue: matched,
        fallbackFrom: rulingFrom,
        place,
      });
      if (!run.ok) return res.status(run.status).json({ message: run.message, reason: run.reason });
      // The same review the inbox's conversation opens; Final Message to Parent is the
      // person's own to fill from a pasted text, as it always was.
      const review: BeoAiReview | null =
        proposal && event && matched
          ? {
              origin: "pasted",
              proposal,
              catalogue: matched,
              finalMessage: null,
              ruling: rulingFrom,
              timeZone: place.timeZone,
              ...(catalogueUnread ? { catalogueUnread: true } : {}),
              ...(till ? { tillMenu: { status: till.status, message: till.message } } : {}),
              transcript: { lines: 1, cut: false },
              replaces: await sectionsHeld(db, event.id),
              currentState: await beoReviewState(db, event.id),
              parentSelection: await parentSelectionOf(db, event.id),
              adultsDiffer: await savedAdultsDifferOf(event.id),
              // SCRUM-843: the deposit this review was read with; the approval sends it back.
              oneDeposit: oneDepositOf(await depositHeld(db, event.id)),
              // SCRUM-1099: the programme's activities, the moments' words and the Allergies box as held.
              held: await programmeHeldOf(db, event.id),
            }
          : null;
      res.setHeader("Cache-Control", "no-store");
      // SCRUM-1099 (G4): the form read's own steps and shows put in their place, for Load into Editor.
      res.json({ ...run.value, ...placedKeyOf(run.value, existingData), proposals, ...(review ? { review } : {}) });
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

      // SCRUM-815: the form's own fields are read from the ruling message alone,
      // as SCRUM-660 read them. The whole conversation (the platform's
      // transcript, the ruling message marked in it) is read beside it into the
      // catalogue section, every value naming its line. A platform that sends
      // no transcript never has the conversation read: the ruling message
      // alone, as before. SCRUM-903: with no ruling message the conversation is
      // read alone, and an empty catalogue no longer stops its read.
      const ruling = message ? { id: message.id, body: message.body, at: message.sentAt ?? message.createdAt } : null;
      // SCRUM-904: a catalogue that could not be read is said so in the review, not called empty.
      let catalogueUnread = false;
      // SCRUM-944: the till's food and drink at the party's park, read beside the catalogue.
      const [setMenusCatalogue, till] = await Promise.all([
        deps.catalogue(event).catch((error: unknown) => {
          // The fill still runs. SCRUM-903: as with an empty catalogue, every item the chat names is a line to keep or leave out.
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
      const rendered = transcript.length > 0 ? renderTranscript(transcript, ruling, place.timeZone) : null;
      const conversation = rendered ? { text: rendered.text, refs: rendered.refs, cut: rendered.cut || transcriptCut } : null;
      const rulingFrom: BeoAiFrom | null = ruling
        ? { source: "team", at: ruling.at, line: conversation?.refs.find((r) => r.ruling)?.line ?? null, ...quoted(ruling.body) }
        : null;
      const { run, proposals, proposal } = await runBeoFill(deps, req, {
        text: message?.body ?? null,
        existingData,
        event,
        source: { kind: "inbox", conversationId: confirmation.conversationId, messageId: message?.id ?? null },
        conversation,
        catalogue,
        fallbackFrom: rulingFrom ?? undefined,
        fallbackText: ruling?.body,
        place,
        purpose,
      });
      if (!run.ok) return res.status(run.status).json({ message: run.message, reason: run.reason });
      // Final Message to Parent: this very message while the form's is empty;
      // a person's own one is kept, and the model's text for it never reaches the screen.
      // SCRUM-903: with no ruling message there is no message to put there; it stays empty.
      const { fill, fillsFinalMessage } = message
        ? inboxFillAnswer(run.value, message.body, existingData)
        : { fill: run.value, fillsFinalMessage: false };
      // SCRUM-815: the proposed BEO for the review in edit mode; nothing is written until it is approved.
      const review: BeoAiReview | null = proposal
        ? {
            origin: "inbox",
            proposal,
            catalogue,
            finalMessage: message && fillsFinalMessage ? message.body : null,
            ruling: rulingFrom,
            conversationId: confirmation.conversationId,
            timeZone: place.timeZone,
            ...(catalogueUnread ? { catalogueUnread: true } : {}),
            tillMenu: { status: till.status, message: till.message },
            transcript: { lines: conversation?.refs.length ?? 1, cut: conversation?.cut ?? false },
            replaces: await sectionsHeld(db, event.id),
              currentState: await beoReviewState(db, event.id),
            parentSelection: await parentSelectionOf(db, event.id),
            adultsDiffer: await savedAdultsDifferOf(event.id),
            // SCRUM-843: the deposit this review was read with; the approval sends it back.
            oneDeposit: oneDepositOf(await depositHeld(db, event.id)),
            // SCRUM-1099: the programme's activities, the moments' words and the Allergies box as held.
            held: await programmeHeldOf(db, event.id),
          }
        : null;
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
        // SCRUM-1099 (G4): the form read's own steps and shows put in their place, for Load into Editor.
        fill: { ...fill, ...placedKeyOf(fill, existingData), proposals },
        ...(review ? { review } : {}),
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
