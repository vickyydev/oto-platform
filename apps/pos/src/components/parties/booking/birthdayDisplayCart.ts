import {
  BIRTHDAY_DISPLAY_STAGE,
  DisplayBirthdayCartSchema,
  DisplayPaymentSchema,
  partyBookingLabelOf,
  type BirthdayDisplayStep,
  type DisplayBirthdayCart,
  type DisplayPayment,
  type PartyBookingPackage,
  type StationSessionStage,
} from '@oto/shared';
import { paymentMethodKind, paymentMethodLabel } from '@/lib/payments';
import { bookingEndTimeOf, bookingSummaryOf, guestCountOf } from './bookingDraft';
import type { BirthdaySaleState } from './birthdaySaleStore';
import { customDraftSummaryOf, customOfSale, customSummaryLinesOf } from './custom/customPartyDraft';

/**
 * SCRUM-1200 — THE BIRTHDAY BOOKING AS THE CUSTOMER DISPLAY SHOWS IT
 * (INFLOW_CONTRACT §2.2, §2.3): built from the till's booking and nothing
 * else. Only this booking: never the staff note, never a member record or
 * another family's party. Pure, so the unit runner reads it as it is.
 */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The display's step for the till's step: the Booked step shows the deposit while staff take it. */
export function birthdayDisplayStepOf(s: Pick<BirthdaySaleState, 'step' | 'depositOpen'>): BirthdayDisplayStep {
  if (s.step === 'booked') return s.depositOpen ? 'deposit' : 'booked';
  // SCRUM-1200 — a Custom Party's Build step shows the family the package step (no new display kind).
  if (s.step === 'build') return 'package';
  return s.step;
}

const clip = (v: string, max: number) => v.slice(0, max);
const count = (text: string) => {
  const n = guestCountOf(text);
  return typeof n === 'number' ? n : null;
};

export interface BirthdayDisplayPublication {
  stage: StationSessionStage;
  cart: DisplayBirthdayCart;
  /**
   * The deposit's QR while it waits for the gateway (INFLOW_CONTRACT §2.2):
   * only on the deposit step, only while a QR is collecting, only as it
   * parses; null otherwise.
   */
  payment: DisplayPayment | null;
}

/** The QR the deposit shows the family now, or null: none on screen, or not a QR being collected. */
export function birthdayDepositQrOf(s: Pick<BirthdaySaleState, 'step' | 'depositOpen' | 'deposit'>): DisplayPayment | null {
  const d = s.deposit;
  if (birthdayDisplayStepOf(s) !== 'deposit' || d.stage !== 'collect' || !d.frozen || paymentMethodKind(d.frozen.method) !== 'qr') return null;
  if (!d.qrPayment || (!d.qrPayment.qrPayload && !d.qrPayment.qrImageUrl) || d.qrPayment.status === 'paid') return null;
  const parsed = DisplayPaymentSchema.safeParse(d.qrPayment);
  return parsed.success ? parsed.data : null;
}

/** The cart the till publishes for the booking, or null when it would not pass the display's own check. */
export function birthdayDisplayCartOf(
  s: BirthdaySaleState,
  pkg: PartyBookingPackage | null,
  rateMode: 'weekday' | 'weekend' | null,
): BirthdayDisplayPublication | null {
  const step = birthdayDisplayStepOf(s);
  const d = s.draft;
  const startTime = TIME.test(d.startTime) ? d.startTime : null;
  const endTime = startTime ? bookingEndTimeOf(startTime, pkg?.hours ?? null) : null;
  const paidSatang = Math.round(s.deposit.recordedBaht * 100);
  // SCRUM-1200 — a Custom Party: its lines are the summary, its total the package's price, its admission the counts.
  const custom = customOfSale(s, pkg);
  const customSummary = custom ? customDraftSummaryOf(custom) : null;
  const summary =
    step === 'summary' || step === 'deposit' || step === 'booked' ? bookingSummaryOf(pkg, paidSatang, custom ? customSummaryLinesOf(custom) : null) : null;
  const deposit = s.deposit;
  const typed = Number(deposit.amountText);
  const amountBaht = deposit.frozen?.amount ?? (deposit.stage === 'done' ? deposit.lastBaht : Number.isInteger(typed) && typed > 0 ? typed : 0);
  const method = deposit.frozen?.method ?? (deposit.method || null);
  const payment = birthdayDepositQrOf(s);
  // A QR with nothing on screen (not shown yet, cancelled, expired) is back at the deposit choice.
  const qrIdle = deposit.stage === 'collect' && !!deposit.frozen && paymentMethodKind(deposit.frozen.method) === 'qr' && !payment;
  const cart: DisplayBirthdayCart = {
    kind: 'birthday',
    supported: true,
    bookingKey: d.id,
    step,
    date: DATE.test(d.date) ? d.date : null,
    startTime,
    endTime: endTime && TIME.test(endTime) ? endTime : null,
    rateMode,
    package: pkg ? { name: clip(pkg.name, 200) || 'Package', priceSatang: customSummary ? customSummary.totalSatang : pkg.priceSatang } : null,
    // SCRUM-1218 — a Custom Party with no kids' ticket counts its guests as a fixed package does.
    kids: customSummary?.hasAdmission ? customSummary.kids : count(d.kidsText),
    adults: customSummary?.hasAdmission ? customSummary.adults : count(d.adultsText),
    form: {
      hostName: clip(d.hostName, 200),
      phone: clip(d.phone, 40),
      childName: clip(d.childName, 200),
      guestOrdersPaidBy: d.guestOrdersPaidBy,
    },
    summary: summary
      ? {
          lines: summary.lines.slice(0, 50).map((l) => ({ label: clip(l.label, 200) || 'Package', amountSatang: l.amountSatang })),
          totalSatang: summary.totalSatang,
          paidSatang: summary.paidSatang,
          balanceSatang: summary.balanceSatang,
        }
      : null,
    deposit:
      step === 'deposit'
        ? {
            amountSatang: Math.round(amountBaht * 100),
            methodKind: method ? clip(paymentMethodKind(method), 32) : null,
            methodLabel: method ? clip(paymentMethodLabel(method), 100) : null,
            status: deposit.stage === 'done' ? 'received' : deposit.stage === 'collect' && !qrIdle ? 'collecting' : 'choosing',
          }
        : null,
    booked:
      step === 'booked'
        ? {
            bookingNumber: s.saved?.bookingNumber ? clip(s.saved.bookingNumber, 40) : null,
            label: partyBookingLabelOf({ appEventType: 'birthday', appStatus: 'upcoming', depositSatang: paidSatang }),
          }
        : null,
  };
  const parsed = DisplayBirthdayCartSchema.safeParse(cart);
  return parsed.success ? { stage: BIRTHDAY_DISPLAY_STAGE[step], cart: parsed.data, payment } : null;
}
