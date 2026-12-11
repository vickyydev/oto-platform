import { z } from 'zod';
import { StationSessionDocumentSchema } from './station-session';
import { DisplayFnbCartSchema, readDisplayFnbCart } from './display-fnb';
import { DisplayMerchCartSchema, readDisplayMerchCart } from './display-merch';
import { DisplayTenderCartSchema, readDisplayTenderCart } from './display-tender';

const text = z.string().max(500);
const id = z.string().min(1).max(200);
const count = z.number().int().min(0).max(100_000);
const money = z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER / 100)
  .refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.001);
const taxMode = z.enum(['none', 'inclusive', 'exclusive']);

// Safe live coaching before the guest submits contact details. Free text and
// digits cannot enter this message or be retained in a station event.
export const IDENTIFY_PROGRESS_INTENT = 'display.identify_progress';
export const IdentifyProgressSchema = z.object({
  field: z.enum(['language', 'phone', 'nickname', 'channel']),
  phoneState: z.enum(['empty', 'incomplete', 'ready']),
  nicknameEntered: z.boolean(),
}).strict();
export type IdentifyProgress = z.infer<typeof IdentifyProgressSchema>;

const translations = z.object({
  en: text.optional(), th: text.optional(), ru: text.optional(), zh: text.optional(), fr: text.optional(),
});

/**
 * Captured presentation rows; a display never resolves a catalog price. An
 * add-on row brings its translated names with it for the same reason (SCRUM-729);
 * a publisher that sends none leaves the display on the name it was sold under.
 */
export const DisplayLineBreakdownSchema = z.object({
  rows: z.array(z.object({
    key: id, kind: z.enum(['kids', 'adults', 'socks', 'addon']), label: text,
    translations: translations.optional(),
    unitPrice: money, quantity: count, subtotal: money, unpriced: z.boolean().optional(),
  })).max(200),
  priced: z.boolean(), lengthChosen: z.boolean(),
});
const component = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('kids') }), z.object({ kind: z.literal('adults') }),
  z.object({ kind: z.literal('socks') }), z.object({ kind: z.literal('addon'), addOnId: id }),
]);

export const DisplayCartSchema = z.object({
  supported: z.boolean(), nickname: z.string().max(100),
  sale: z.object({
    id, tier: id, total: money,
    lines: z.array(z.object({
      id, name: text, translations: translations.optional(), lineTotal: money,
      promoItem: z.object({ name: text }).optional(), breakdown: DisplayLineBreakdownSchema,
    })).max(200),
    manualDiscounts: z.array(z.object({
      id, scope: z.enum(['order', 'line']), targetLineId: id.optional(),
      targetComponent: component.optional(), targetLabel: text.optional(),
      type: z.enum(['percent', 'fixed', 'comp']), value: money,
    })).max(200),
    // Issued wallet/band identifiers are deliberately absent from summaries.
    creditGrants: z.array(z.object({
      type: z.enum(['fnb_credit', 'item']), label: text,
      valueTHB: money.optional(), quantity: count.optional(),
    })).max(200),
    bracelets: z.object({ adults: count, children: count }),
  }),
  voucherPrize: z.object({ nameEn: text, nameTh: text.nullable() }).nullable(),
  nothingToPay: z.boolean(),
});
export const DisplayMemberSchema = z.object({ id, nickname: z.string().max(100), tier: id });
export const DisplayTotalsSchema = z.object({
  manualAmounts: z.record(id, money).refine(value => Object.keys(value).length <= 200),
  discountAmount: money, total: money,
  taxBreakdown: z.object({
    serviceChargeTotal: money,
    categories: z.array(z.object({
      taxMode, taxName: text.optional(), tax: money, secondaryTaxMode: taxMode,
      secondaryTaxName: text.optional(), secondaryTax: money,
    })).max(20),
  }),
});
const imageUrl = z.string().max(2_000_000).refine(value => {
  if (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
});
export const DisplayPaymentSchema = z.object({
  saleId: id.nullable(), amountSatang: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  qrPayload: z.string().min(1).max(10_000).nullable(), qrImageUrl: imageUrl.nullable(),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
  status: z.enum(['idle', 'pending', 'paid', 'blocked', 'failed']),
  offline: z.boolean(), online: z.boolean(),
  /**
   * S2-14a round 2 — stored-value credit taken, or about to be, on this order,
   * in satang: the figure behind the guest display's "From your credit / Left
   * to pay" rows (plan §2.3). A figure only — never the wallet, its key or its
   * balance, which the display is not permitted to hold.
   */
  creditSatang: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  creditBands: z.array(z.object({
    shortCode: z.string().regex(/^[A-Z0-9]{1,6}-[A-Z0-9]{6}$/).nullable(),
    amountSatang: z.number().int().nonnegative(),
  })).optional(),
});
export type DisplayCart = z.infer<typeof DisplayCartSchema>;
export type DisplayMember = z.infer<typeof DisplayMemberSchema>;
export type DisplayTotals = z.infer<typeof DisplayTotalsSchema>;
export type DisplayPayment = z.infer<typeof DisplayPaymentSchema>;
export type DisplayLineBreakdown = z.infer<typeof DisplayLineBreakdownSchema>;

const diagnosticFrame = StationSessionDocumentSchema.pick({
  stationId: true, boxId: true, schemaVersion: true, sequence: true, stage: true,
  language: true, takeoverCount: true, updatedAt: true,
});
const diagnosticPayment = DisplayPaymentSchema.omit({ qrPayload: true, qrImageUrl: true }).extend({
  hasQrPayload: z.boolean(), hasQrImage: z.boolean(),
});
const legacyCart = z.object({ supported: z.boolean(), sale: z.object({ tier: id }) });

/** A finite diagnostic, never a replayable payment QR or visitor answer. */
export const DisplayDiagnosticDocumentSchema = diagnosticFrame.extend({
  cart: z.union([DisplayFnbCartSchema, DisplayMerchCartSchema, DisplayTenderCartSchema, DisplayCartSchema, legacyCart]).nullable(),
  member: DisplayMemberSchema.nullable(), totals: DisplayTotalsSchema.nullable(),
  payment: diagnosticPayment.nullable(),
  prompt: z.object({ kind: z.string().min(1).max(32), requestId: z.string().min(1).max(64).optional(),
    hasAnswer: z.boolean(), answeredAt: z.string().datetime({ offset: true }).optional() }).nullable(),
});
export type DisplayDiagnosticDocument = z.infer<typeof DisplayDiagnosticDocumentSchema>;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** Rebuild before both storage and read; unknown nested fields never survive. */
export function projectDisplayDiagnosticDocument(input: unknown): DisplayDiagnosticDocument | null {
  const source = record(input);
  const frame = diagnosticFrame.safeParse(source);
  if (!source || !frame.success) return null;
  const cart = DisplayCartSchema.safeParse(source.cart);
  const rawCart = record(source.cart);
  const isFnb = rawCart?.kind === 'fnb';
  const isMerch = rawCart?.kind === 'merch';
  const isTender = rawCart?.kind === 'tender';
  const isGuestOrder = isFnb || isMerch || isTender;
  const guestCart = isFnb ? readDisplayFnbCart(rawCart, frame.data.stage)
    : isMerch ? readDisplayMerchCart(rawCart, frame.data.stage)
      : isTender ? readDisplayTenderCart(rawCart, frame.data.stage) : null;
  const rawSale = record(rawCart?.sale);
  const legacy = rawSale && !('id' in rawSale) ? legacyCart.safeParse(rawCart) : null;
  const member = DisplayMemberSchema.safeParse(source.member);
  const totals = DisplayTotalsSchema.safeParse(source.totals);
  const rawPayment = record(source.payment);
  const payment = diagnosticPayment.safeParse(rawPayment ? {
    ...rawPayment,
    hasQrPayload: rawPayment.hasQrPayload ?? (typeof rawPayment.qrPayload === 'string' && rawPayment.qrPayload.length > 0),
    hasQrImage: rawPayment.hasQrImage ?? (typeof rawPayment.qrImageUrl === 'string' && rawPayment.qrImageUrl.length > 0),
  } : null);
  const rawPrompt = record(source.prompt);
  const prompt = DisplayDiagnosticDocumentSchema.shape.prompt.safeParse(rawPrompt ? {
    kind: rawPrompt.kind, requestId: rawPrompt.requestId,
    hasAnswer: rawPrompt.hasAnswer ?? (rawPrompt.answer !== undefined && rawPrompt.answer !== null),
    answeredAt: rawPrompt.answeredAt,
  } : null);
  return {
    ...frame.data, cart: isGuestOrder ? guestCart : cart.success ? cart.data : legacy?.success ? legacy.data : null,
    member: isGuestOrder ? null : member.success ? member.data : null,
    totals: isTender || isGuestOrder && !guestCart?.supported ? null : totals.success ? totals.data : null,
    payment: isGuestOrder && !guestCart?.supported ? null : payment.success ? payment.data : null,
    prompt: isGuestOrder ? null : prompt.success ? prompt.data : null,
  };
}

export const DisplaySnapshotResponseSchema = z.object({
  snapshot: z.object({ stationId: z.string().uuid(), boxId: z.string().uuid(),
    journalEpoch: z.number().int().positive().nullable(), preparedAt: z.string().datetime({ offset: true }),
    responseKind: z.enum(['session', 'intent']), statusCode: z.union([z.literal(200), z.literal(403), z.literal(409)]),
    document: DisplayDiagnosticDocumentSchema,
  }).nullable(),
  revoked: z.boolean(), targetChanged: z.boolean(),
});
export type DisplaySnapshotResponse = z.infer<typeof DisplaySnapshotResponseSchema>;
