import { z } from 'zod';
import { formatTHB } from './money';

/**
 * SCRUM-1200 — THE BOOKING CONFIRMATION A FAMILY RECEIVES ON WHATSAPP.
 *
 * The till prepares it from the booking: the park, the day and the start time,
 * the package, the booking number, the total, what is paid and the balance,
 * and, while nothing is paid, that the booking is not confirmed yet. English
 * first, Thai after it, as the payment page writes its words to a family
 * (`routes/webhooks.ts`). Nothing is sent on one press: the window shows who
 * it goes to and these exact words, and staff press Send (or Copy).
 */

export interface PartyBookingConfirmationFacts {
  parkName: string;
  /** yyyy-MM-dd */
  eventDate: string;
  /** HH:mm */
  startTime: string;
  packageName: string | null;
  bookingNumber: string | null;
  totalSatang: number;
  paidSatang: number;
  balanceSatang: number;
}

function dayWords(isoDate: string, locale: 'en-GB' | 'th-TH'): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (Number.isNaN(at.getTime())) return isoDate;
  const words = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at);
  return locale === 'en-GB' ? words.replace(',', '') : words;
}

const timeWords = (hhmm: string): string => (/^\d{2}:\d{2}/.test(hhmm) ? hhmm.slice(0, 5) : hhmm);

/** The message, English then Thai. Pure: the same booking is the same words. */
export function partyBookingConfirmationText(f: PartyBookingConfirmationFacts): string {
  const confirmed = f.paidSatang > 0;
  const time = timeWords(f.startTime);
  const en = [
    `Hello from ${f.parkName}!`,
    confirmed ? 'Your birthday party booking is confirmed.' : 'Thank you for your birthday party booking.',
    '',
    ...(f.bookingNumber ? [`Booking number: ${f.bookingNumber}`] : []),
    `Date: ${dayWords(f.eventDate, 'en-GB')}, ${time}`,
    ...(f.packageName ? [`Package: ${f.packageName}`] : []),
    `Total: ${formatTHB(f.totalSatang)}`,
    `Paid: ${formatTHB(f.paidSatang)}`,
    `Balance: ${formatTHB(f.balanceSatang)}`,
    '',
    confirmed
      ? 'We look forward to seeing you!'
      : 'Nothing has been paid yet, so this booking is not confirmed. It is confirmed once a deposit is paid.',
  ];
  const th = [
    `สวัสดีค่ะ จาก ${f.parkName}`,
    confirmed ? 'การจองปาร์ตี้วันเกิดของคุณได้รับการยืนยันแล้วค่ะ' : 'ขอบคุณที่จองปาร์ตี้วันเกิดกับเราค่ะ',
    '',
    ...(f.bookingNumber ? [`หมายเลขการจอง: ${f.bookingNumber}`] : []),
    `วันที่: ${dayWords(f.eventDate, 'th-TH')} เวลา ${time} น.`,
    ...(f.packageName ? [`แพ็กเกจ: ${f.packageName}`] : []),
    `ยอดรวม: ${formatTHB(f.totalSatang)}`,
    `ชำระแล้ว: ${formatTHB(f.paidSatang)}`,
    `ยอดคงเหลือ: ${formatTHB(f.balanceSatang)}`,
    '',
    confirmed
      ? 'แล้วพบกันนะคะ'
      : 'ยังไม่มีการชำระเงิน การจองนี้จึงยังไม่ได้รับการยืนยัน การจองจะได้รับการยืนยันเมื่อชำระเงินมัดจำแล้วค่ะ',
  ];
  return [...en, '', '---', '', ...th].join('\n');
}

/** Why the till cannot send it itself: the window says so and offers Copy. */
export const PARTY_CONFIRMATION_CANNOT_SEND = ['NO_PHONE', 'NO_WHATSAPP_LINE', 'NO_CONVERSATION', 'OUTSIDE_WINDOW'] as const;
export type PartyConfirmationCannotSend = (typeof PARTY_CONFIRMATION_CANNOT_SEND)[number];

export const PARTY_CONFIRMATION_CANNOT_SEND_WORDS: Record<PartyConfirmationCannotSend, string> = {
  NO_PHONE: 'This booking has no phone number. Add one on the party first.',
  NO_WHATSAPP_LINE: "This park's WhatsApp number is not connected to the POS. Copy the message and send it from the park's phone.",
  NO_CONVERSATION:
    "This number has not written to the park on WhatsApp yet, so the POS cannot send to it. Copy the message and send it from the park's phone.",
  OUTSIDE_WINDOW:
    "This number last wrote to the park more than 24 hours ago, so WhatsApp does not let the POS send it now. Copy the message and send it from the park's phone.",
};

/** The last confirmation sent for a party: when, to which number (its end), by whom, and whether WhatsApp took it. */
export const PartyConfirmationRecordSchema = z.object({
  at: z.string(),
  phoneEnding: z.string().nullable(),
  byName: z.string().nullable(),
  accepted: z.boolean(),
  /** The channel's refusal word when it did not take it; null when it did. */
  refusal: z.string().nullable(),
});
export type PartyConfirmationRecord = z.infer<typeof PartyConfirmationRecordSchema>;

export const PartyConfirmationQuerySchema = z.object({ branchId: z.string().uuid() }).strict();

export const PartyConfirmationPreviewSchema = z.object({
  eventId: z.string(),
  /** The booking's phone, E.164; null when the booking has none. */
  phone: z.string().nullable(),
  text: z.string(),
  /** A digest of the number, the thread and the words: Send carries it, and a changed message is refused. */
  fingerprint: z.string(),
  canSend: z.boolean(),
  cannotSend: z.object({ code: z.enum(PARTY_CONFIRMATION_CANNOT_SEND), message: z.string() }).nullable(),
  lastSent: PartyConfirmationRecordSchema.nullable(),
});
export type PartyConfirmationPreview = z.infer<typeof PartyConfirmationPreviewSchema>;

export const PartyConfirmationSendBodySchema = z
  .object({ branchId: z.string().uuid(), fingerprint: z.string().min(1).max(64) })
  .strict();
export type PartyConfirmationSendBody = z.infer<typeof PartyConfirmationSendBodySchema>;

export const PartyConfirmationSendAnswerSchema = z.object({
  eventId: z.string(),
  messageId: z.string(),
  record: PartyConfirmationRecordSchema,
});
export type PartyConfirmationSendAnswer = z.infer<typeof PartyConfirmationSendAnswerSchema>;
