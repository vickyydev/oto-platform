import { useCallback, useEffect, useRef, useState } from 'react';
import {
  STATION_LEASE_TTL_S, IdentifyProgressSchema, type IdentifyProgress,
  DisplayCartSchema, DisplayMemberSchema, DisplayTotalsSchema, DisplayPaymentSchema,
  ChildReviewPromptSchema, ChildReviewDocumentPromptSchema, ChildReviewAnswerSchema,
  ConsentPromptSchema, ConsentDocumentPromptSchema, ConsentAnswerSchema,
  DisplayPhotoDocumentPromptSchema, type DisplayPhotoAnswer,
  BirthdayFormDocumentPromptSchema, type BirthdayFormAnswer,
  type DisplayCart, type DisplayTotals, type DisplayPayment, type DisplayLineBreakdown,
  type ChildReviewPrompt, type ChildReviewAnswer,
  type ConsentPrompt, type ConsentAnswer,
  type StationSessionDocument, type StationSessionStage,
} from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { bridgeApi, hasBridgeOrigin, watchBridgeSnapshots } from '@/api/bridge';
import { currentLane, isBoxLaneTrigger, noteLaneFailure } from './lane';
import { customerDisplayTheme } from './displayTheme';
import { signedInAccount } from './displayAccount';
import { registerDisplayLockFarewell } from './displayLockFarewell';
import type { ContactChannel, Member, Sale } from '@/types';
import { computeLineBreakdown, isAdultRulePriced, isTierPriced, unpricedCartLines } from './pricing';
import { DICTIONARY } from '@/i18n/dictionary';
import type { RateMode } from './pricingMode';
import type { OrderTotals } from '@/api/sales';
import { membersApi, type ApiChild } from '@/api/platform';
import type { SavedChild } from '@/types';

interface ContactDisplayAnswer {
  type: 'identify' | 'skip_identify' | 'contact_done';
  actionId: string;
  phone?: string;
  nickname?: string;
  contactChannel?: ContactChannel;
  /**
   * SCRUM-1077 — on the first screen's answer, the station's language as the
   * same document holds it: a display shows that screen only after the guest
   * chose their language in this sale, and tells the station that language
   * (`lib/guestLanguage.ts`). Read here, never sent by the display.
   */
  language?: string;
}
export type DisplayAnswer = ContactDisplayAnswer | ChildReviewAnswer | ConsentAnswer | DisplayPhotoAnswer | BirthdayFormAnswer;
export interface TicketDisplayState {
  stage: StationSessionStage;
  step: number;
  sessionKey: string;
  /**
   * SCRUM-763 — an opaque name for this sale, new with every sale and with
   * every load of the till (never the epoch, which starts at 0 again on a
   * reload). It rides on the first screen's prompt so a paired display can
   * tell the next guest from this one coming back to the first screen.
   */
  saleKey?: string;
  tier: string;
  phone: string;
  nickname: string;
  contactChannel: ContactChannel;
  member: Member | null;
  sale?: Sale;
  totals?: OrderTotals;
  rateMode?: RateMode;
  online?: boolean;
  /** Keep typed answers while an online price refresh temporarily hides their presentation. */
  quoteRefreshing?: boolean;
  payment?: DisplayPayment;
  voucherPrize?: { nameEn: string; nameTh: string | null } | null;
  nothingToPay?: boolean;
  /**
   * SCRUM-847 — the voucher on this sale has no platform price yet, so the
   * figure this till holds is its own estimate and not what the family owes.
   * While it holds at the payment stage nothing of the sale is published: the
   * display shows its own "Please follow the staff screen" until the price is in.
   */
  pricePending?: boolean;
  childReview?: Omit<ChildReviewPrompt, 'kind' | 'requestId'>;
  reviewRevision?: number;
  consent?: Omit<ConsentPrompt, 'kind' | 'requestId'>;
  consentRevision?: string;
  /**
   * SCRUM-764 — moves on with every answer the till takes that may leave the
   * screen as it was. The station keeps an answer on the screen until the till
   * publishes under a new request, and the screen waits while it does, so an
   * answer that changed nothing would otherwise leave the family waiting.
   */
  answerRevision?: number;
}

const roundMoney = (value: number) => Math.round(value * 100) / 100;
const earlyStages = ['identify', 'welcome', 'input'];

/** Shares captured ticket rows and finite child review, never private profiles or issue records. */
export function ticketDisplayPresentation(state: TicketDisplayState, requestId: string) {
  const childReview = state.step === 8 && state.stage === 'input' && state.online === true && state.childReview
    ? ChildReviewPromptSchema.safeParse({ ...state.childReview, kind: 'child_review', requestId: requestId || 'pending' }) : null;
  const consent = state.step === 7 && state.stage === 'input' && state.online === true && state.consent
    ? ConsentPromptSchema.safeParse({ ...state.consent, kind: 'consent', requestId: requestId || 'pending' }) : null;
  const allowed = (state.step !== 7 || consent?.success === true) && (state.step !== 8 || childReview?.success === true);
  /**
   * SCRUM-847 — THE PAYMENT SCREEN ASKS FOR NO MONEY THE PLATFORM HAS NOT
   * PRICED. While the voucher price is pending the staff step shows a dash for
   * the amount (SCRUM-807); the family's screen was still sent this till's own
   * estimate and read "Please pay ฿1315" for a sale that came to ฿0. So for
   * that wait the sale, its totals and the payment are all left out — no
   * figure leaves the till — and the cart goes as the tier-only shape marked
   * unsupported, which every display already answers with its own waiting
   * screen ("Please follow the staff screen"). The box takes that shape at
   * this stage only when it is marked unsupported.
   *
   * Only the payment stage is held: Back leaves it, and the price arriving
   * clears `pricePending`; either way the next presentation is the full one.
   */
  const awaitingPrice = state.pricePending === true && state.stage === 'payment';
  const supported = !awaitingPrice && allowed && (earlyStages.includes(state.stage)
    || state.online === true && !!state.sale && !!state.totals && (state.stage !== 'payment' || !!state.payment));
  const sale = awaitingPrice ? undefined : state.sale;
  const cart: DisplayCart | { supported: boolean; sale: { tier: string } } = sale ? {
    supported, nickname: state.nickname,
    sale: {
      id: sale.id, tier: sale.tier, total: roundMoney(sale.total),
      lines: sale.lines.map(line => {
        // SCRUM-1048 — an extra food credit line reaches a separate display
        // under the drop-off form's words, in every language, with no rows.
        if (line.extraCredit) {
          const words = DICTIONARY['superviseConsent.extraFoodCredit']!;
          return {
            id: line.id, name: words.en,
            translations: { th: words.th, zh: words.zh, ru: words.ru, fr: words.fr },
            lineTotal: roundMoney(line.lineTotal), promoItem: undefined,
            breakdown: { priced: true, lengthChosen: true, rows: [] },
          };
        }
        const lengthChosen = line.dropOff?.lengthChosen !== false;
        return {
          id: line.id, name: line.ticketType.name,
          translations: line.ticketType.translations ? Object.fromEntries(Object.entries(line.ticketType.translations)
            .filter((entry): entry is [string, { name: string }] => !!entry[1])
            .map(([language, value]) => [language, value.name])) : undefined,
          lineTotal: roundMoney(line.lineTotal), promoItem: line.promoItem ? { name: line.promoItem.name } : undefined,
          breakdown: {
            priced: unpricedCartLines([line]).length === 0, lengthChosen,
            rows: computeLineBreakdown(line, state.rateMode).map(row => ({ ...row,
              unitPrice: roundMoney(row.unitPrice), subtotal: roundMoney(row.subtotal),
              unpriced: line.recordedBreakdown ? false : row.kind === 'kids' ? !lengthChosen || !isTierPriced(line.ticketType, line.tier)
                : row.key === 'adults' ? !isAdultRulePriced(line.ticketType, line.tier, line.adults) : false,
            })),
          },
        };
      }),
      manualDiscounts: sale.manualDiscounts.map(discount => ({
        id: discount.id, scope: discount.scope, targetLineId: discount.targetLineId,
        targetComponent: discount.targetComponent, targetLabel: discount.targetLabel,
        type: discount.type, value: roundMoney(discount.value),
      })),
      creditGrants: state.stage === 'thankyou' ? sale.creditGrants
        .filter(grant => grant.type === 'fnb_credit' || grant.type === 'item')
        .map(grant => ({ type: grant.type as 'fnb_credit' | 'item', label: grant.label,
          valueTHB: grant.valueTHB === undefined ? undefined : roundMoney(grant.valueTHB), quantity: grant.quantity })) : [],
      bracelets: { adults: sale.bracelets.adults, children: sale.bracelets.children },
    },
    voucherPrize: state.voucherPrize ?? null, nothingToPay: state.nothingToPay ?? false,
  } : { supported, sale: { tier: state.tier } };
  const totals = state.totals && !awaitingPrice ? {
    manualAmounts: Object.fromEntries(Object.entries(state.totals.manualAmounts).map(([key, amount]) => [key, roundMoney(amount)])),
    discountAmount: roundMoney(state.totals.discountAmount), total: roundMoney(state.totals.total),
    taxBreakdown: { serviceChargeTotal: roundMoney(state.totals.taxBreakdown.serviceChargeTotal),
      categories: state.totals.taxBreakdown.categories.map(category => ({
        taxMode: category.taxMode, taxName: category.taxName, tax: roundMoney(category.tax),
        secondaryTaxMode: category.secondaryTaxMode, secondaryTaxName: category.secondaryTaxName,
        secondaryTax: roundMoney(category.secondaryTax),
      })) },
  } : null;
  return {
    stage: state.stage,
    step: state.step,
    cart,
    member: state.member ? { id: state.member.id, nickname: state.member.nickname, tier: state.tier } : null,
    totals,
    payment: state.payment && !awaitingPrice ? {
      saleId: state.payment.saleId, amountSatang: state.payment.amountSatang,
      qrPayload: state.payment.qrPayload, qrImageUrl: state.payment.qrImageUrl, expiresAt: state.payment.expiresAt,
      status: state.payment.status, offline: state.payment.offline, online: state.payment.online,
    } : null,
    prompt: consent?.success && supported ? consent.data : childReview?.success && supported ? childReview.data : supported && (state.stage === 'identify' || state.stage === 'input') ? {
      kind: state.stage === 'identify' ? 'identify' : 'contact', requestId,
      phone: state.phone, nickname: state.nickname, contactChannel: state.contactChannel,
      ...(state.stage === 'identify' && state.saleKey ? { saleKey: state.saleKey } : {}),
    } : null,
  };
}

/** SCRUM-763 — the till's name for the sale on a first screen's prompt, as the box bounds it. */
const SALE_KEY_MAX = 64;

export interface TicketDisplayView {
  stage: 'identify' | 'welcome' | 'order' | 'input' | 'payment' | 'thankyou';
  sale: Sale;
  nickname: string;
  member: Member | null;
  totals?: Pick<OrderTotals, 'manualAmounts' | 'discountAmount' | 'total' | 'taxBreakdown'>;
  payment?: DisplayPayment;
  lineBreakdowns?: Record<string, DisplayLineBreakdown>;
  voucherPrize?: DisplayCart['voucherPrize'];
  nothingToPay?: boolean;
  childReview?: ChildReviewPrompt;
  consent?: ConsentPrompt;
  /** SCRUM-763 — the sale the first screen belongs to, where the till names it; absent on every later screen. */
  saleKey?: string;
}

/** Reject malformed public data before it reaches the customer renderer. */
export function readTicketDisplayView(document: StationSessionDocument): TicketDisplayView | null {
  if (!['identify', 'welcome', 'order', 'input', 'payment', 'thankyou'].includes(document.stage)
    || document.cart?.supported !== true) return null;
  const stage = document.stage as TicketDisplayView['stage'];
  const childReview = stage === 'input' && document.prompt?.kind === 'child_review'
    ? ChildReviewDocumentPromptSchema.safeParse(document.prompt) : null;
  const consent = stage === 'input' && document.prompt?.kind === 'consent'
    ? ConsentDocumentPromptSchema.safeParse(document.prompt) : null;
  if (childReview && !childReview.success || document.step === 8 && !childReview?.success
    || consent && !consent.success || document.step === 7 && !consent?.success) return null;
  const member = document.member == null ? null : DisplayMemberSchema.safeParse(document.member);
  const totals = document.totals == null ? null : DisplayTotalsSchema.safeParse(document.totals);
  const payment = document.payment == null ? null : DisplayPaymentSchema.safeParse(document.payment);
  if (member && !member.success || totals && !totals.success || payment && !payment.success) return null;
  if ((stage === 'identify' || stage === 'input') && !childReview?.success && !consent?.success) {
    const prompt = document.prompt;
    if (!prompt || prompt.kind !== (stage === 'identify' ? 'identify' : 'contact')
      || typeof prompt.requestId !== 'string' || !prompt.requestId || prompt.requestId.length > 200
      || typeof prompt.phone !== 'string' || prompt.phone.length > 32
      || typeof prompt.nickname !== 'string' || prompt.nickname.length > 100
      || !['whatsapp', 'telegram', 'line'].includes(String(prompt.contactChannel))) return null;
  }
  const full = DisplayCartSchema.safeParse(document.cart);
  // A rolling first-slice publisher has only a tier, and is safe at early steps.
  const rawSale = document.cart.sale;
  const legacy = rawSale !== null && typeof rawSale === 'object' && !Array.isArray(rawSale)
    && !('id' in rawSale) && earlyStages.includes(stage)
    && typeof (rawSale as { tier?: unknown }).tier === 'string'
    && ((rawSale as { tier: string }).tier.length > 0)
    && ((rawSale as { tier: string }).tier.length <= 200);
  if (!full.success && !legacy) return null;
  if (!earlyStages.includes(stage) && (!totals?.success || stage === 'payment' && !payment?.success)) return null;
  const cart = full.success ? full.data : null;
  const publicSale = cart?.sale;
  // An unreadable name is no name: the stage rule stands for that screen.
  const namedSale = stage === 'identify' && document.prompt?.kind === 'identify' ? document.prompt.saleKey : undefined;
  const saleKey = typeof namedSale === 'string' && namedSale.trim().length > 0 && namedSale.length <= SALE_KEY_MAX
    ? namedSale : undefined;
  const sale: Sale = {
    id: publicSale?.id ?? 'DISPLAY', operatorId: '', operatorName: '',
    tier: publicSale?.tier ?? (document.cart.sale as { tier: string }).tier,
    lines: publicSale?.lines.map(line => ({
      id: line.id, ticketType: { id: line.id, name: line.name, durationLabel: '', hours: 0, prices: {},
        translations: line.translations ? Object.fromEntries(Object.entries(line.translations).map(([language, name]) => [language, { name }])) : undefined },
      tier: publicSale.tier, kids: 0, adults: 0, socks: 0, addOns: [], lineTotal: line.lineTotal,
      promoItem: line.promoItem ? { itemId: '', itemKind: 'menu', name: line.promoItem.name, priceTHB: 0 } : undefined,
    })) ?? [],
    manualDiscounts: publicSale?.manualDiscounts.map(discount => ({ ...discount,
      reason: '', amountTHB: totals?.success ? totals.data.manualAmounts[discount.id] ?? 0 : 0,
      appliedBy: '', appliedById: '', appliedAt: '',
    })) ?? [],
    total: publicSale?.total ?? 0,
    // These identifiers are React keys only; showGrantQr is disabled by Display.
    creditGrants: publicSale?.creditGrants.map((grant, index) => ({ ...grant, id: `summary-${index}` })) ?? [],
    bracelets: publicSale?.bracelets ?? { adults: 0, children: 0 }, createdAt: '', status: 'paid', refunds: [],
  };
  return {
    stage, sale, nickname: cart?.nickname ?? '', member: member?.success ? { ...member.data, phone: '' } : null,
    totals: totals?.success ? displayTotals(totals.data) : undefined,
    payment: payment?.success ? payment.data : undefined,
    lineBreakdowns: publicSale ? Object.fromEntries(publicSale.lines.map(line => [line.id, line.breakdown])) : undefined,
    voucherPrize: cart?.voucherPrize, nothingToPay: cart?.nothingToPay,
    childReview: childReview?.success ? childReview.data : undefined,
    consent: consent?.success ? consent.data : undefined,
    ...(saleKey ? { saleKey } : {}),
  };
}

function displayTotals(totals: DisplayTotals): TicketDisplayView['totals'] {
  return { ...totals, taxBreakdown: { ...totals.taxBreakdown,
    netSubtotal: 0, discountTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, grandTotal: totals.total,
    categories: totals.taxBreakdown.categories.map(category => ({ ...category,
      category: 'tickets', base: 0, taxPercent: 0, serviceCharge: 0, secondaryTaxPercent: 0, gross: 0,
    })),
  } };
}

/** A display correction never includes the private fields held by the till. */
export function childReviewPatch(draft: Pick<ChildReviewPrompt['slots'][number], 'name' | 'dateOfBirth' | 'ageYears'>, saved: SavedChild) {
  const patch: Record<string, unknown> = {};
  const name = draft.name.trim();
  if (name !== saved.childName.trim()) patch.name = name;
  if ((draft.dateOfBirth ?? '') !== (saved.dateOfBirth ?? '')) {
    patch.dateOfBirth = draft.dateOfBirth;
    patch.ageYears = draft.ageYears;
  } else if (draft.ageYears !== saved.childAge) patch.ageYears = draft.ageYears;
  return patch;
}

interface ChildReviewSaveOperation {
  scope: string;
  slotId: string;
  childId: string;
  actionId: string;
  key: string;
  patch: Record<string, unknown>;
  result?: ApiChild;
  inFlight?: Promise<boolean>;
  controller?: AbortController;
  timer?: ReturnType<typeof setTimeout>;
}
const CHILD_REVIEW_IDLE: ChildReviewPrompt['save'] = { status: 'idle', slotId: null, actionId: null };

/** Retains one profile correction until its reply is known or its visitor leaves. */
export function useChildReviewSave(options: {
  scope: string;
  paused: boolean;
  isCurrent: (scope: string, slotId: string, childId: string) => boolean;
  onSaved: (slotId: string, child?: ApiChild) => void;
}) {
  const current = useRef(options);
  current.current = options;
  const operation = useRef<ChildReviewSaveOperation | null>(null);
  const mounted = useRef(true);
  const [save, setSave] = useState<ChildReviewPrompt['save']>(CHILD_REVIEW_IDLE);
  const live = useCallback((op: ChildReviewSaveOperation, allowPaused = false) => mounted.current
    && operation.current === op && current.current.scope === op.scope
    && current.current.isCurrent(op.scope, op.slotId, op.childId) && (allowPaused || !current.current.paused), []);
  const adopt = useCallback((op: ChildReviewSaveOperation) => {
    if (!live(op) || !op.result) return false;
    operation.current = null;
    setSave(CHILD_REVIEW_IDLE);
    current.current.onSaved(op.slotId, op.result);
    return true;
  }, [live]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const op = operation.current;
      operation.current = null;
      clearTimeout(op?.timer);
      op?.controller?.abort();
    };
  }, []);
  const { scope, paused, isCurrent } = options;
  useEffect(() => {
    const op = operation.current;
    if (op && (op.scope !== scope || !isCurrent(op.scope, op.slotId, op.childId))) {
      operation.current = null;
      clearTimeout(op.timer);
      op.controller?.abort();
      setSave(CHILD_REVIEW_IDLE);
    } else if (op && !paused) adopt(op);
    // An unlock adopts an already received reply; it never starts another save.
  }, [scope, paused, isCurrent, adopt]);
  const run = async (op: ChildReviewSaveOperation): Promise<boolean> => {
    if (!live(op)) return false;
    if (op.result) return adopt(op);
    if (op.inFlight) return op.inFlight;
    setSave({ status: 'saving', slotId: op.slotId, actionId: op.actionId });
    if (!live(op)) {
      if (live(op, true)) setSave({ status: 'failed', slotId: op.slotId, actionId: op.actionId });
      return false;
    }
    const pending = (async () => {
      const controller = new AbortController();
      op.controller = controller;
      // An aborted reply leaves the write outcome unknown; retry the same key.
      op.timer = setTimeout(() => controller.abort(), 8_000);
      try {
        const result = await membersApi.updateChild(op.childId, op.patch, op.key, controller.signal);
        if (!live(op, true)) return false;
        if (controller.signal.aborted || result.child.id !== op.childId) {
          setSave({ status: 'failed', slotId: op.slotId, actionId: op.actionId });
          return false;
        }
        op.result = result.child;
        return adopt(op);
      } catch {
        if (live(op, true)) setSave({ status: 'failed', slotId: op.slotId, actionId: op.actionId });
        return false;
      } finally {
        clearTimeout(op.timer);
        op.timer = undefined;
        op.controller = undefined;
        op.inFlight = undefined;
      }
    })();
    op.inFlight = pending;
    return pending;
  };
  return {
    save,
    confirm: async (slotId: string, childId: string, patch: Record<string, unknown>, actionId: string) => {
      if (!mounted.current || current.current.paused || !current.current.isCurrent(options.scope, slotId, childId)) return false;
      const retained = operation.current;
      if (retained) return retained.scope === options.scope && retained.slotId === slotId
        && retained.childId === childId && retained.actionId === actionId ? run(retained) : false;
      if (!Object.keys(patch).length) { current.current.onSaved(slotId); return true; }
      const op: ChildReviewSaveOperation = { scope: options.scope, slotId, childId, actionId,
        key: `child-review:${actionId}`, patch: { ...patch } };
      operation.current = op;
      return run(op);
    },
    retry: async (slotId: string, actionId: string) => {
      const op = operation.current;
      return op?.slotId === slotId && op.actionId === actionId ? run(op) : false;
    },
  };
}

export function readDisplayAnswer(document: StationSessionDocument, requestId: string): DisplayAnswer | null {
  if (document.prompt?.requestId !== requestId) return null;
  if (document.prompt.kind === 'consent') {
    const prompt = ConsentDocumentPromptSchema.safeParse(document.prompt);
    const answer = ConsentAnswerSchema.safeParse(document.prompt.answer);
    return document.stage === 'input' && (document.step === 7 || document.step === null)
      && prompt.success && answer.success && answer.data.payload.requestId === requestId
      && answer.data.payload.visitorId === prompt.data.visitorId ? answer.data : null;
  }
  // SCRUM-1088 — the display's answer to the till's photo request, for the photo on screen.
  if (document.prompt.kind === 'photo') {
    const prompt = DisplayPhotoDocumentPromptSchema.safeParse(document.prompt);
    const answer = prompt.success ? prompt.data.answer : undefined;
    return document.stage === 'input' && answer && answer.payload.requestId === requestId
      && answer.payload.photoId === prompt.data?.photoId ? answer : null;
  }
  // SCRUM-1200 — the host's details the family filled in on the display, for the birthday booking on screen.
  if (document.prompt.kind === 'birthday_form') {
    const prompt = BirthdayFormDocumentPromptSchema.safeParse(document.prompt);
    const answer = prompt.success ? prompt.data.answer : undefined;
    return document.stage === 'input' && answer && answer.payload.requestId === requestId ? answer : null;
  }
  if (document.prompt.kind === 'child_review') {
    const prompt = ChildReviewDocumentPromptSchema.safeParse(document.prompt);
    const answer = ChildReviewAnswerSchema.safeParse(document.prompt.answer);
    return document.stage === 'input' && prompt.success && answer.success
      && answer.data.payload.requestId === requestId && answer.data.payload.visitorId === prompt.data.visitorId
      ? answer.data : null;
  }
  const answer = document.prompt.answer as Partial<ContactDisplayAnswer> | undefined;
  if (!answer || typeof answer.actionId !== 'string') return null;
  // SCRUM-1077 — the first screen's answer carries the language the guest chose for it.
  if (answer.type === 'skip_identify' && document.stage === 'identify') return { ...answer, language: document.language } as DisplayAnswer;
  if (answer.type === 'identify' && document.stage === 'identify' && typeof answer.phone === 'string') return { ...answer, language: document.language } as DisplayAnswer;
  if (answer.type === 'contact_done' && document.stage === 'input' && typeof answer.phone === 'string'
    && typeof answer.nickname === 'string' && ['whatsapp','telegram','line'].includes(answer.contactChannel ?? '')) return answer as DisplayAnswer;
  return null;
}

interface ConnectedDisplay { id: string; name: string; connected: boolean }
/** SCRUM-1041 — a display paired to this station, for the till's list of them. */
export interface PairedDisplay extends ConnectedDisplay {
  /** When it last called; null when the platform or box does not say. */
  lastSeenAt: string | null;
  /** Removed at this till, and still listed by the counter box serving it (`pairedRows`). */
  removing?: boolean;
}

/**
 * SCRUM-1041 — up to three displays on one till, each named so staff can tell
 * them apart: two paired under the same name are numbered in the order they
 * were paired ("Customer display 1", "Customer display 2"). A name used once
 * is shown as it is, so a till with one display reads exactly as before.
 */
export function labelDisplays<T extends { id: string; name: string }>(displays: readonly T[]): T[] {
  const ordered = [...displays].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const count = new Map<string, number>();
  for (const display of ordered) count.set(display.name, (count.get(display.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  const labelled = new Map(ordered.map((display) => {
    if (count.get(display.name)! < 2) return [display.id, display];
    const place = (seen.get(display.name) ?? 0) + 1;
    seen.set(display.name, place);
    return [display.id, { ...display, name: `${display.name} ${place}` }];
  }));
  return displays.map((display) => labelled.get(display.id)!);
}

/** SCRUM-1041 — displays this till removed in this tab. */
const removedDisplays = new Set<string>();
export function noteDisplayRemoved(id: string): void { removedDisplays.add(id); }

/**
 * SCRUM-1041 — the till's list of its displays, from what the platform or
 * the counter box lists. A display removed here is cut off at once on the
 * platform (its next call is refused), so it leaves the list at once. Through
 * a counter box it keeps showing until the box's copy of the station's
 * settings drops it (the removal asks the box to fetch it now; at most its
 * minute's refresh): until then it stays listed and connected, marked as
 * being removed, and leaves the list when the box no longer lists it.
 */
export function pairedRows(
  displays: readonly (ConnectedDisplay & { lastSeenAt?: string | null })[],
  viaBox: boolean,
  removed: ReadonlySet<string> = removedDisplays,
): PairedDisplay[] {
  return labelDisplays(displays.filter(display => viaBox || !removed.has(display.id))
    .map(({ id, name, connected, lastSeenAt }) => ({ id, name, connected, lastSeenAt: lastSeenAt ?? null,
      ...(viaBox && removed.has(id) ? { removing: true } : {}) })));
}

const POLL_MS = 1_500;
/** A refused claim waits this long, doubling to the cap, unless the till itself changes. */
const CLAIM_WAIT_FIRST_MS = 1_000;
const CLAIM_WAIT_MAX_MS = 30_000;
/**
 * THE PUBLISHER'S IDENTITY ON A STATION — the `holder` the lease is taken
 * under. The browser document keeps it through a paused or remounted till, and
 * since the reload fix it keeps it through a reload too: the id is written to
 * `sessionStorage` (this tab) with a `localStorage` copy keyed by station, so
 * a refreshed page comes back as the SAME holder and its lease and the display
 * carry on, rather than as "another till" the display refuses until the old
 * lease expires. Sign-out forgets it (`takeTicketDisplayLeaseForSignOut`): the
 * next shift on this browser is a new holder. The manager's takeover path on
 * the display is untouched — it is still the way to take a station from a
 * holder that is genuinely somebody else.
 */
const HOLDER_KEY_PREFIX = 'oto.display.holder.';
const holderKey = (stationId: string): string => `${HOLDER_KEY_PREFIX}${stationId}`;
type WebStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
function holderStores(): WebStorage[] {
  const found: WebStorage[] = [];
  for (const name of ['sessionStorage', 'localStorage'] as const) {
    try {
      const store = (globalThis as unknown as Record<string, WebStorage | undefined>)[name];
      if (store) found.push(store);
    } catch {
      // Blocked site data: the holder lives for this page only.
    }
  }
  return found;
}
const holders = new Map<string,string>();
function holderFor(stationId: string): string {
  let holder = holders.get(stationId);
  if (!holder) {
    // The tab's own memory first, then the browser's, then a new identity.
    for (const store of holderStores()) {
      try {
        const kept = store.getItem(holderKey(stationId));
        if (typeof kept === 'string' && kept.length > 0) { holder = kept; break; }
      } catch {
        // Try the next store.
      }
    }
    holder ??= crypto.randomUUID();
    holders.set(stationId, holder);
    for (const store of holderStores()) {
      try { store.setItem(holderKey(stationId), holder); } catch { /* best effort */ }
    }
  }
  return holder;
}
/**
 * SCRUM-964 — THE LEASE THIS BROWSER LAST HELD AT EACH STATION, and for whom.
 *
 * The box grants a lease to the account that claimed it: only that account
 * renews it, publishes under it or releases it (`heldBy`, `station-session.ts`).
 * When a session ends with the screen kept under the lock and a different
 * person carries it on, the box keeps the ended person's lease until it runs
 * out — 60 seconds after its last renewal (`STATION_LEASE_TTL_S`) — and
 * refuses the new person's claim meanwhile. This is how the till knows that
 * refusal is its own old lease running out, and when it will be free, on its
 * own clock: never another till.
 */
interface OwnLease { leaseId: string; account: string | null; renewedAt: number }
const ownLeases = new Map<string, OwnLease>();
const OWN_LEASE_PREFIX = 'oto.display.own-lease.';
function saveOwnLease(stationId: string, lease: OwnLease): void {
  ownLeases.set(stationId, lease);
  try { globalThis.sessionStorage?.setItem(OWN_LEASE_PREFIX + stationId, JSON.stringify(lease)); } catch { /* memory only */ }
}
function ownLeaseFor(stationId: string): OwnLease | undefined {
  const held = ownLeases.get(stationId);
  if (held) return held;
  try {
    const raw = globalThis.sessionStorage?.getItem(OWN_LEASE_PREFIX + stationId);
    if (!raw) return undefined;
    const value = JSON.parse(raw) as OwnLease;
    if (typeof value.leaseId !== 'string' || typeof value.account !== 'string' || !Number.isFinite(value.renewedAt)
      || value.renewedAt > Date.now() || Date.now() - value.renewedAt > 120_000) return undefined;
    ownLeases.set(stationId, value);
    return value;
  } catch { return undefined; }
}

/** SCRUM-964 — said while the till waits out its own lease from the session that ended. */
export const DISPLAY_HANDOVER_WAIT = 'The display is still held under the session that ended here; it follows this till within a minute.';

/** The lease named by a refusal's document, when the box sent one. */
function refusedLeaseId(failure: ApiError): string | null {
  const details = failure.details as { document?: { lease?: { leaseId?: unknown } | null } } | undefined;
  const id = details?.document?.lease?.leaseId;
  return typeof id === 'string' ? id : null;
}

/** Forget every station's holder, in memory and in both stores — the shift has ended. */
export function forgetDisplayHolders(): void {
  holders.clear();
  ownLeases.clear();
  for (const store of holderStores()) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && (key.startsWith(HOLDER_KEY_PREFIX) || key.startsWith(OWN_LEASE_PREFIX))) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    } catch {
      // Nothing to forget here.
    }
  }
}

interface DisplayPublisher {
  stationId: string;
  holder: string;
  leaseId: string | null;
  /** SCRUM-964 — the account the lease was claimed under; null before one is known. */
  account: string | null;
  renewedAt: number;
  lastPublished: string;
  promptKey: string;
  requestId: string;
  handled: Set<string>;
  signingOut: boolean;
  claiming: Promise<string | undefined> | null;
  processing: { actionId: string; promptKey: string } | null;
}

let signOutPublisher: DisplayPublisher | null = null;
// A new page on this browser can renew the same lease as the page it replaces.
// Finish giving that lease back before the next page claims and paints its screen.
const pageReleases = new Map<string, Promise<void>>();

function releasePageLease(channel: DisplayPublisher): void {
  if (!channel.leaseId && !channel.claiming) return;
  const { stationId } = channel;
  const release = async () => {
    const leaseId = channel.leaseId ?? await channel.claiming;
    if (leaseId) await bridgeApi.release(stationId, leaseId);
  };
  const pending = release().catch(() => undefined);
  pageReleases.set(stationId, pending);
  void pending.then(() => {
    if (pageReleases.get(stationId) === pending) pageReleases.delete(stationId);
  });
}

/**
 * SCRUM-1200 — what else ends with the staff session on this browser (the
 * birthday booking being made at the till: `birthdaySaleStore`). Each runs
 * once per sign-out, before the session's lease is handed back.
 */
const signOutListeners = new Set<() => void>();
export function onStaffSignOut(listener: () => void): () => void {
  signOutListeners.add(listener);
  return () => {
    signOutListeners.delete(listener);
  };
}

/** Stop publishing and release the captured lease before clearing this screen's bridge credentials. */
export function releaseDisplacedDisplay(stationId: string): void {
  const channel = signOutPublisher;
  if (!channel || channel.stationId !== stationId) return;
  channel.signingOut = true;
  const leaseId = channel.leaseId;
  if (leaseId) void bridgeApi.release(stationId, leaseId).catch(() => undefined);
}

/** Capture only this browser's own publisher before the staff session ends. */
export function takeTicketDisplayLeaseForSignOut(): Promise<string | undefined> {
  const channel = signOutPublisher;
  signOutPublisher = null;
  // The shift ends: the next sign-in on this browser is a new holder.
  forgetDisplayHolders();
  for (const listener of [...signOutListeners]) {
    try {
      listener();
    } catch {
      // A listener's fault never keeps the session from ending.
    }
  }
  if (!channel) return Promise.resolve(undefined);
  channel.signingOut = true;
  if (!channel.claiming) return Promise.resolve(channel.leaseId ?? undefined);
  // A claim already on the wire may have acquired the lease. Wait briefly
  // for its result, but a stalled connection must not prevent server sign-out.
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), 3_000);
    void channel.claiming!.then((leaseId) => { clearTimeout(timer); resolve(leaseId); });
  });
}

/** A lock pauses this publisher without discarding the current visitor's prompt. */
type DisplayPresentation = Pick<StationSessionDocument, 'stage' | 'step' | 'cart' | 'member' | 'totals' | 'payment' | 'prompt'>;
export interface StationDisplayState {
  key: string;
  supported: boolean;
  presentation: (requestId: string) => DisplayPresentation;
  /**
   * SCRUM-1088 — a hand-over that asks the display something hears its
   * answers here while it is held (the till's photo request); the page's own
   * answer handler waits until it is released. Answers as the page's handler
   * does: `false` leaves the answer to be read again.
   */
  onAnswer?: (answer: DisplayAnswer) => void | boolean | Promise<void | boolean>;
  /**
   * SCRUM-1088 — a hand-over that must not outlive a lock (the till's photo
   * request: the display would open its camera with nobody at the till). Once
   * it has gone to the display, a lock first puts the page's own screen back
   * there (`displayFarewellsBeforeLock`, `lib/displayLockFarewell.ts`).
   */
  endsOnLock?: boolean;
}
/** The cleanup belongs to this handoff only; a late cleanup cannot end its successor. */
export type StationDisplayHandoff = (state: StationDisplayState) => () => void;
const clearedHandoff: StationDisplayState = { key: 'tender:finished', supported: false,
  presentation: () => ({ stage: 'welcome', step: null, cart: null, member: null, totals: null, payment: null, prompt: null }) };

/**
 * Whether a separate display has this moment of the sale covered, so the till
 * need not draw the customer half itself (`inlineDisplay`, `pages/Till.tsx`).
 *
 * SCRUM-847 — the wait for a voucher price is covered: the display's own
 * waiting screen is what the family is meant to see for it, so the till's
 * layout does not jump to the split view and back for the length of a quote.
 * What is published for that wait is still marked unsupported.
 *
 * SCRUM-869 — a quote refreshing at the order stage is held by
 * `useTicketDisplay`, which keeps the last settled answer for it.
 */
export function ticketDisplayCovers(state: TicketDisplayState): boolean {
  return ticketDisplayPresentation(state.pricePending ? { ...state, pricePending: false } : state, '').cart.supported;
}

export function useTicketDisplay(stationId: string | null, state: TicketDisplayState, onAnswer: (answer: DisplayAnswer) => void | boolean | Promise<void | boolean>, active = true) {
  // SCRUM-869 — the order stage is held through a quote refresh as the form
  // steps are: the last priced order stays on the display until the new one
  // arrives, never the idle screen between the two.
  const refreshingInput = state.quoteRefreshing === true && (state.step === 7 || state.step === 8 || state.stage === 'order');
  // The staff layout keeps the last settled answer through that refresh:
  // full width after a priced order, the split view after a refusal or an
  // offline cart. Never a jump to the other and back for one edit.
  const holdingOrder = state.quoteRefreshing === true && state.stage === 'order';
  const settledCover = useRef<boolean | null>(null);
  const base: StationDisplayState = {
    key: `${state.sessionKey}:${state.stage}:${state.step}:${state.reviewRevision ?? 0}:${state.online === true}:${state.childReview?.visitorId ?? ''}:${state.consentRevision ?? ''}:${state.consent?.visitorId ?? ''}:${state.answerRevision ?? 0}`,
    supported: ticketDisplayCovers(state),
    presentation: requestId => ticketDisplayPresentation(state, requestId),
  };
  if (!holdingOrder) settledCover.current = base.supported;
  const held = holdingOrder && settledCover.current !== null ? { ...base, supported: settledCover.current } : base;
  return useStationDisplay(stationId, held, active, onAnswer, refreshingInput);
}

/**
 * The ticket and guest order surfaces share one leased presentation publisher.
 *
 * SCRUM-1088 — `watchOnly`: a page that does not drive the display (the phone
 * drop-off board) only reads which displays are connected; it takes the
 * station only while it hands the display something (the photo request) and
 * gives it back after, so it never keeps the counter's till from its own
 * display.
 */
export function useStationDisplay(stationId: string | null, state: StationDisplayState, active = true,
  onAnswer?: (answer: DisplayAnswer) => void | boolean | Promise<void | boolean>, basePaused = false, watchOnly = false) {
  const [temporary, setTemporary] = useState<{ stationId: string; state: StationDisplayState | null } | null>(null);
  const target = useRef(stationId);
  target.current = stationId;
  const handover: StationDisplayHandoff = useCallback((next) => {
    if (!stationId || target.current !== stationId) return () => undefined;
    const owner = { stationId, state: next };
    setTemporary(owner);
    // If the base quote is still refreshing, clear the finished QR now and
    // restore the base only when it is ready. Never leave a paid code behind it.
    return () => setTemporary(held => held === owner ? { stationId, state: null } : held);
  }, [stationId]);
  const held = temporary?.stationId === stationId ? temporary : null;
  useEffect(() => {
    if (!basePaused) setTemporary(value => value?.state === null ? null : value);
  }, [basePaused, temporary]);
  const shown = held?.state ?? (held && basePaused ? clearedHandoff : state);
  const answer = held ? held.state?.onAnswer : onAnswer;
  const publishing = active && (!basePaused || !!held);
  // SCRUM-1088 — the page's own screen, as it shows once a hand-over is let go; and whether to hold
  // the station at all (a page that only watches holds it only while it hands the display something).
  const own = basePaused ? clearedHandoff : state;
  const claims = !watchOnly || !!held?.state;
  const current = useRef({ state: shown, onAnswer: answer, active: publishing, own, claims, watchOnly });
  current.current = { state: shown, onAnswer: answer, active: publishing, own, claims, watchOnly };
  const publisher = useRef<DisplayPublisher | null>(null);
  const wake = useRef<((ownChange?: boolean) => void) | null>(null);
  // SCRUM-929 — a press of Theme > Display is a change to publish on its own,
  // even when nothing on the order moved.
  const [displayTheme, setDisplayTheme] = useState(customerDisplayTheme.toTell);
  useEffect(() => customerDisplayTheme.subscribe(() => setDisplayTheme(customerDisplayTheme.toTell())), []);
  const presentationSignature = JSON.stringify({ key: shown.key, presentation: shown.presentation(''), theme: displayTheme });
  useEffect(() => { wake.current?.(true); }, [presentationSignature]);
  const [connected, setConnected] = useState<ConnectedDisplay[]>([]);
  const [coach, setCoach] = useState<{ key: string; stationId: string; value: IdentifyProgress } | null>(null);
  /** SCRUM-1041 — every display paired here, connected or not; null while the list cannot be read. */
  const [presenceUnavailable, setPresenceUnavailable] = useState(false);
  const [paired, setPaired] = useState<PairedDisplay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // SCRUM-780 — on a counter box a lock ends the box session and the unlock
  // makes a new one. What the box said to the ended session is not news about
  // the next: the first read after the unlock says it again if it still holds.
  useEffect(() => { if (!active && hasBridgeOrigin()) setError(null); }, [active]);
  useEffect(() => {
    setConnected([]);
    setPresenceUnavailable(false);
    setPaired(null);
    setError(null);
    if (!stationId) return;
    const channel: DisplayPublisher = {
      stationId, holder: holderFor(stationId), leaseId: null, account: null, renewedAt: 0,
      lastPublished: '', promptKey: '', requestId: '', handled: new Set(),
      signingOut: false, claiming: null, processing: null,
    };
    publisher.current = channel;
    signOutPublisher = channel;
    return () => {
      if (publisher.current === channel) publisher.current = null;
      if (signOutPublisher === channel) signOutPublisher = null;
      // SCRUM-964 — a lease claimed for somebody no longer signed in is theirs
      // alone to give up: the box refuses anybody else's release.
      const theirs = channel.account !== null && signedInAccount.get() !== null && channel.account !== signedInAccount.get();
      if (!channel.signingOut && !theirs) releasePageLease(channel);
    };
  }, [stationId]);

  useEffect(() => {
    const channel = publisher.current;
    if (!stationId || !publishing || !channel || channel.stationId !== stationId) return;
    let stopped = false;
    /** SCRUM-1088 — a request that must not outlive a lock went to the display (`endsOnLock`). */
    let requestShown = false;
    /** SCRUM-1088 — the lock's farewell ran: this run publishes nothing more (the unlock starts a new one). */
    let farewelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const base = `/stations/${stationId}`;
    const paused = () => stopped || farewelled || channel.signingOut || !current.current.active || publisher.current !== channel;
    /**
     * Whether any display is watching, from the platform while it answers.
     * A local box owns its own presence list. For the virtual box lane, the platform
     * cannot say. The document is published to the box anyway: it is the box's document the
     * display follows, publishing to it is local and cheap, and the till never
     * waits on a display either way.
     */
    /**
     * SCRUM-1041 — the whole list is kept for the till's list of its displays
     * (each named apart, a removed one left out); the connected ones answer
     * whether any display is watching, as before.
     */
    const listed = (displays: readonly (ConnectedDisplay & { lastSeenAt?: string | null })[]): ConnectedDisplay[] => {
      const shown = pairedRows(displays, hasBridgeOrigin());
      if (!paused()) { setPaired(shown); setPresenceUnavailable(false); }
      return shown.filter(display => display.connected).map(({ id, name, connected }) => ({ id, name, connected }));
    };
    const watching = async (): Promise<ConnectedDisplay[] | 'unknown'> => {
      if (hasBridgeOrigin()) {
        try { return listed((await bridgeApi.displays(stationId)).displays); }
        catch (failure) {
          // Older bundles have no presence read; keep their existing publisher.
          if (failure instanceof ApiError && failure.status === 404 && failure.code === 'NOT_FOUND') { if (!paused()) setPaired(null); return 'unknown'; }
          throw failure;
        }
      }
      if (currentLane() === 'box') { setPaired(null); return 'unknown'; }
      try {
        const list = await api.get<{ displays: (ConnectedDisplay & { lastSeenAt?: string | null })[] }>(`${base}/displays`);
        return listed(list.displays);
      } catch (failure) {
        if (!isBoxLaneTrigger(failure)) throw failure;
        noteLaneFailure(failure);
        if (!paused()) { setPaired(null); setPresenceUnavailable(true); }
        return 'unknown';
      }
    };
    let running = false;
    let queued = false;
    let queuedOwnChange = false;
    let immediate: ReturnType<typeof setTimeout> | undefined;
    let documentCache: StationSessionDocument | null = null;
    /** Snapshots taken from the stream: a reply can tell whether one overtook it on the wire. */
    let delivered = 0;
    /** A lower number arrived on the stream: it may be late, or the box may have fallen. One read settles it. */
    let askBox = false;
    let streaming = false;
    let stopStream: (() => void) | null = null;
    let seenCache: ConnectedDisplay[] | 'unknown' = [];
    let watchedAt = -Infinity;
    let claimRefusals = 0;
    let claimWaitUntil = 0;
    const adoptSnapshot = (document: StationSessionDocument) => {
      if (documentCache && document.sequence < documentCache.sequence) { askBox = true; return; }
      documentCache = document;
      delivered += 1;
    };
    /**
     * A reply nothing overtook is the box's own word, even with a lower number:
     * a store restored from an earlier copy has fallen behind what this till
     * last saw, and quoting the old number would be refused for good. That box
     * has also lost what this till told it, so the presentation goes again.
     */
    const adoptReply = (document: StationSessionDocument, deliveredBefore: number) => {
      if (documentCache && document.sequence < documentCache.sequence) {
        if (delivered !== deliveredBefore) return;
        channel.lastPublished = '';
      }
      documentCache = document;
    };
    const noteClaimFailure = (failure: unknown) => {
      // A claim that never reached the box was not refused; the usual pace stands.
      if (!(failure instanceof ApiError)) return;
      claimWaitUntil = Date.now() + Math.min(CLAIM_WAIT_MAX_MS, CLAIM_WAIT_FIRST_MS * 2 ** claimRefusals);
      claimRefusals += 1;
    };
    /**
     * SCRUM-964 — let go of the lease claimed for the person signed in before.
     * Nothing is sent: only that person's session may release it, and it has
     * ended. The till claims afresh for whoever is signed in now, and the
     * publish that follows the claim puts the sale on screen as it is now.
     */
    let refusedHandOvers = 0;
    const handOver = (refused = false) => {
      channel.leaseId = null;
      channel.account = null;
      channel.lastPublished = '';
      claimRefusals = 0;
      claimWaitUntil = 0;
      // A box that keeps refusing the lease it has just granted is asked again
      // at the claim's own pace, never in a tight loop.
      if (refused && (refusedHandOvers += 1) > 1) {
        claimWaitUntil = Date.now() + Math.min(CLAIM_WAIT_MAX_MS, CLAIM_WAIT_FIRST_MS * 2 ** (refusedHandOvers - 2));
      }
    };
    /** The stream carries nothing a till uses until a display is there to answer it. */
    const followStream = (wanted: boolean) => {
      if (!wanted) {
        stopStream?.();
        stopStream = null;
        streaming = false;
        return;
      }
      stopStream ??= watchBridgeSnapshots(stationId, {
        onSnapshot: document => { adoptSnapshot(document); wakeNow(); },
        onState: value => { streaming = value; },
        onFailure: () => { /* The existing tick reads while the stream recovers. */ },
      });
    };
    const wakeNow = (ownChange = false) => {
      if (paused()) return;
      if (running) {
        queued = true;
        queuedOwnChange = queuedOwnChange || ownChange;
        return;
      }
      // The till's own change asks again at once; nothing else cuts a wait short.
      if (ownChange) claimWaitUntil = 0;
      else if (Date.now() < claimWaitUntil) return;
      clearTimeout(immediate);
      immediate = setTimeout(() => { void tick(false); }, 50);
    };
    wake.current = wakeNow;
    const tick = async (refresh = true) => {
      if (paused()) return;
      if (running) { queued = true; return; }
      running = true;
      clearTimeout(timer);
      try {
        if (Date.now() - watchedAt >= POLL_MS) {
          seenCache = await watching();
          watchedAt = Date.now();
        }
        const seen = seenCache;
        if (paused()) return;
        if (!current.current.claims) {
          // SCRUM-1088 — a page that only watches: the list, and nothing held. A station it
          // took to hand the display something is given back (the display's idle screen).
          followStream(false);
          setConnected(seen === 'unknown' ? [] : seen);
          if (channel.leaseId) {
            const leaseId = channel.leaseId;
            channel.leaseId = null;
            channel.account = null;
            channel.lastPublished = '';
            channel.promptKey = '';
            requestShown = false;
            await bridgeApi.release(stationId, leaseId).catch(() => undefined);
          }
          setError(null);
          return;
        }
        followStream(seen === 'unknown' || seen.length > 0);
        setConnected(seen === 'unknown' ? [] : seen);
        if (seen !== 'unknown' && !seen.length) {
          // SCRUM-780 — the read was answered and no display is watching:
          // nothing is wrong with the link, so what an earlier read left (the
          // box refused it, or did not answer) must not stay on the screen.
          setError(null);
          return;
        }
        // SCRUM-964 — the lease is the person's, not the till's. A different
        // person carrying on the screen an ended session kept takes a lease of
        // their own at once, rather than renewing and publishing under the old
        // one, which the box refuses to anybody but the account that claimed it.
        const who = signedInAccount.get();
        if (channel.leaseId && who !== null) {
          if (channel.account === null) channel.account = who;
          else if (channel.account !== who) handOver();
        }
        // The lease, the document and the publish go to the BOX through the
        // station bridge (offline plan Round 3): the same session manager on a
        // virtual box, and the one a Pi serves on the counter's LAN.
        let document: StationSessionDocument;
        const deliveredBefore = delivered;
        if (!channel.leaseId) {
          const releasing = pageReleases.get(stationId);
          if (releasing) {
            await releasing;
            if (paused()) return;
          }
          const acquisition = bridgeApi.lease(stationId, channel.holder);
          channel.claiming = acquisition.then((claimed) => claimed.lease.leaseId, () => undefined);
          const claimed = await acquisition.catch((failure: unknown) => { noteClaimFailure(failure); throw failure; });
          claimRefusals = 0;
          claimWaitUntil = 0;
          channel.leaseId = claimed.lease.leaseId;
          channel.account = who;
          channel.claiming = null;
          saveOwnLease(stationId, { leaseId: claimed.lease.leaseId, account: who, renewedAt: Date.now() });
          if (paused()) return;
          channel.renewedAt = Date.now();
          document = claimed.document;
          channel.lastPublished = '';
        } else if (Date.now() - channel.renewedAt >= 15_000) {
          const renewed = await bridgeApi.renew(stationId, channel.leaseId);
          if (paused()) return;
          document = renewed.document;
          channel.renewedAt = Date.now();
          const own = ownLeaseFor(stationId);
          if (own?.leaseId === channel.leaseId) saveOwnLease(stationId, { ...own, renewedAt: channel.renewedAt });
        } else if (documentCache && !askBox && (!refresh || streaming)) {
          document = documentCache;
        } else {
          askBox = false;
          document = (await bridgeApi.session(stationId)).document;
          if (paused()) return;
        }
        adoptReply(document, deliveredBefore);
        document = documentCache!;
        // SCRUM-929 — a box that keeps a display's look says so with the field
        // (null until a till tells one, when the display shows light, SCRUM-1203).
        // Until somebody presses Display here, this till's switch shows that look.
        const keepsTheme = 'theme' in document;
        if (keepsTheme) customerDisplayTheme.adopt(document.theme ?? (seen !== 'unknown' && seen.length > 0 ? 'light' : null));
        const latest = current.current;
        const key = latest.state.key;
        if (key !== channel.promptKey) {
          channel.promptKey = key;
          channel.requestId = crypto.randomUUID();
        }
        const hint = document.stage === 'identify' && document.prompt?.requestId === channel.requestId && !document.prompt.answer
          ? IdentifyProgressSchema.safeParse(document.prompt.progress) : null;
        setCoach(previous => {
          if (!hint?.success) return null;
          const value = hint.data;
          return previous?.key === key && previous.stationId === stationId && previous.value.field === value.field
            && previous.value.phoneState === value.phoneState && previous.value.nicknameEntered === value.nicknameEntered
            ? previous : { key, stationId, value };
        });
        const answer = latest.onAnswer ? readDisplayAnswer(document, channel.requestId) : null;
        if (answer && channel.processing?.promptKey === key) return;
        if (answer && !channel.handled.has(answer.actionId)) {
          const processing = { actionId: answer.actionId, promptKey: key };
          channel.processing = processing;
          try {
            const consumed = await latest.onAnswer?.(answer);
            if (paused()) return;
            if (consumed !== false) channel.handled.add(answer.actionId);
          } finally {
            if (channel.processing === processing) channel.processing = null;
          }
          // React applies the resulting stage/contact state before the next publish.
          return;
        }
        // SCRUM-929 — the look goes only to a box that keeps it: an older box
        // refuses a publication with a field it does not know.
        const told = keepsTheme ? customerDisplayTheme.toTell() : null;
        const payload = { ...latest.state.presentation(channel.requestId), ...(told ? { theme: told } : {}) };
        const signature = JSON.stringify(payload);
        if (signature !== channel.lastPublished) {
          const deliveredBeforePublish = delivered;
          // Marked before it is sent: a reply lost on the way may still have reached the display.
          const request = latest.state.endsOnLock === true;
          if (request) requestShown = true;
          const published = await bridgeApi.publish(stationId, { type: 'session.publish_display', leaseId: channel.leaseId,
            lastSeenSequence: document.sequence, actionId: crypto.randomUUID(), payload });
          if (!request) requestShown = false;
          if (paused()) return;
          adoptReply(published.document, deliveredBeforePublish);
          channel.lastPublished = signature;
        }
        refusedHandOvers = 0;
        setError(null);
      } catch (failure) {
        channel.claiming = null;
        if (paused()) return;
        /**
         * SCRUM-964 — "Not signed in": the staff session is gone, which the
         * till is about to say on its sign-in form. It is not news about the
         * display, so what the till last knew of it stands: the form the family
         * is filling there is still open (`useLockedFamilyFormWatch`).
         */
        if (failure instanceof ApiError && failure.status === 401 && failure.code === 'UNAUTHORIZED') return;
        let said = failure instanceof Error ? failure.message : 'The display could not connect.';
        if (failure instanceof ApiError && ['STATION_STALE','STATION_NO_LEASE'].includes(failure.code)) {
          channel.leaseId = null;
          channel.lastPublished = '';
        } else if (failure instanceof ApiError && failure.code === 'STATION_NOT_PERMITTED' && channel.leaseId) {
          // SCRUM-964 — the box says the lease is held by another account:
          // this till's own, claimed for the person signed in before. Never
          // retried under it: a lease of the till's own for the person here now.
          handOver(true);
        }
        const own = ownLeaseFor(stationId);
        const now = signedInAccount.get();
        if (failure instanceof ApiError && failure.code === 'STATION_NO_LEASE' && !channel.leaseId && own
          && own.account !== null && now !== null && own.account !== now && refusedLeaseId(failure) === own.leaseId) {
          // SCRUM-964 — the claim was refused for this till's own lease from the
          // session that ended, not for another till: it runs out 60 seconds
          // after its last renewal, and the till asks again then, not before
          // (sooner only when staff change the sale on screen).
          const freeAt = own.renewedAt + STATION_LEASE_TTL_S * 1000 + 500;
          const latest = Date.now() + STATION_LEASE_TTL_S * 1000 + 500;
          if (freeAt > Date.now()) claimWaitUntil = Math.min(freeAt, latest);
          said = DISPLAY_HANDOVER_WAIT;
        }
        setConnected([]);
        setError(said);
      } finally {
        running = false;
        if (!paused()) {
          const claimWait = claimWaitUntil - Date.now();
          timer = setTimeout(() => { void tick(); }, claimWait > 0 ? claimWait
            : current.current.claims && !streaming && (seenCache === 'unknown' || seenCache.length) ? 500 : POLL_MS);
          if (queued) {
            const ownChange = queuedOwnChange;
            queued = false;
            queuedOwnChange = false;
            wakeNow(ownChange);
          }
        }
      }
    };
    /**
     * SCRUM-1088 — before a lock reaches the platform: a request that must not
     * outlive it comes off the display. The page's own screen goes once more
     * (on the box's latest copy if the first try finds it moved on), or a page
     * that only watches gives the station back. This run then publishes
     * nothing more; the unlock starts a new one, which finds the page's screen
     * already there.
     */
    const farewell = (): Promise<void> | null => {
      const leaseId = channel.leaseId;
      if (!requestShown || farewelled || stopped || channel.signingOut || publisher.current !== channel || !leaseId) return null;
      farewelled = true;
      requestShown = false;
      clearTimeout(immediate);
      clearTimeout(timer);
      if (current.current.watchOnly) {
        channel.leaseId = null;
        channel.account = null;
        channel.lastPublished = '';
        channel.promptKey = '';
        return bridgeApi.release(stationId, leaseId).then(() => undefined, () => undefined);
      }
      const own = current.current.own;
      const requestId = crypto.randomUUID();
      const told = documentCache && 'theme' in documentCache ? customerDisplayTheme.toTell() : null;
      const payload = { ...own.presentation(requestId), ...(told ? { theme: told } : {}) };
      return (async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const sequence = attempt === 0 && documentCache ? documentCache.sequence
              : (await bridgeApi.session(stationId)).document.sequence;
            await bridgeApi.publish(stationId, { type: 'session.publish_display', leaseId,
              lastSeenSequence: sequence, actionId: crypto.randomUUID(), payload });
            channel.promptKey = own.key;
            channel.requestId = requestId;
            channel.lastPublished = JSON.stringify(payload);
            return;
          } catch {
            // Once more, on the box's latest copy of the document.
          }
        }
      })();
    };
    const forgetFarewell = registerDisplayLockFarewell(farewell);
    void tick();
    return () => {
      stopped = true;
      forgetFarewell();
      stopStream?.();
      if (wake.current === wakeNow) wake.current = null;
      clearTimeout(immediate);
      clearTimeout(timer);
    };
  }, [stationId, publishing]);
  const identifyProgress = active && connected.length > 0 && coach?.key === shown.key && coach.stationId === stationId ? coach.value : null;
  const disconnected = paired !== null && paired.every(display => !display.connected);
  return { connected, paired, disconnected, presenceUnavailable, error, supported: shown.supported, handover, identifyProgress };
}
