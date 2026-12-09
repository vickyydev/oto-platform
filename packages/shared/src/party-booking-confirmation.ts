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

// --- SCRUM-1207: the booking confirmation by SMS, and its short link -----------

/**
 * The characters a party's short link code is made of: digits and capital
 * letters without the look-alikes 0/O and 1/I/L, so a code read aloud or
 * typed from a phone screen is never mistaken.
 */
export const PARTY_LINK_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const PARTY_LINK_CODE_LENGTH = 7;
/** A code the page answers to: six to eight characters of the alphabet. */
export const PARTY_LINK_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{6,8}$/;
export const isPartyLinkCode = (code: string): boolean => PARTY_LINK_CODE_PATTERN.test(code);

/** One SMS: 160 characters of the GSM basic alphabet. */
export const PARTY_SMS_MAX_LENGTH = 160;

/**
 * Plain GSM characters only: accents are dropped from their letters, and
 * anything outside a conservative ASCII subset of the GSM basic alphabet
 * (Thai script, emoji, the baht sign, the GSM extension characters that count
 * double) is left out, so the text is always one plain SMS.
 */
export function gsmPlain(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 !"#$%&'()*+,\-./:;<=>?@_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const isGsmPlain = (text: string): boolean => /^[A-Za-z0-9 !"#$%&'()*+,\-./:;<=>?@_]*$/.test(text);

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "Sat 13 Dec" from yyyy-MM-dd; the input as it is when it is not a date. */
export function shortDayWords(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (Number.isNaN(at.getTime())) return isoDate;
  return `${WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
}

/** "13,900 THB" — the baht sign is not a GSM character. */
export const thbWords = (satang: number): string => {
  const whole = satang % 100 === 0;
  return `${(satang / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })} THB`;
};

/**
 * The booking confirmation as ONE plain SMS (SCRUM-1207): English, GSM
 * characters only, at most 160 characters including the link. Without a link
 * it still reads as a whole message. When the words run long the package goes
 * first, then the park's name is shortened; the link is never cut.
 */
export function partyBookingSmsText(f: PartyBookingConfirmationFacts & { linkUrl: string | null }): string {
  const park = gsmPlain(f.parkName) || 'OTO';
  const num = f.bookingNumber ? gsmPlain(f.bookingNumber) : '';
  const pkg = f.packageName ? gsmPlain(f.packageName) : '';
  const when = `${shortDayWords(f.eventDate)} ${timeWords(f.startTime)}`;
  const money =
    f.paidSatang > 0
      ? `Paid ${thbWords(f.paidSatang)}, balance ${thbWords(f.balanceSatang)}.`
      : `Total ${thbWords(f.totalSatang)}, deposit pending.`;
  const link = f.linkUrl ? ` Details: ${f.linkUrl}` : '';
  const build = (name: string, withPackage: boolean): string =>
    `${name}: birthday booking${num ? ` ${num}` : ''}, ${when}${withPackage && pkg ? `, ${pkg}` : ''}. ${money}${link}`;
  const short = park.slice(0, 16).trim();
  const tries = [build(park, true), build(park, false), build(short, false)];
  const fits = tries.find((t) => t.length <= PARTY_SMS_MAX_LENGTH);
  if (fits) return fits;
  // Last resort: the words before the link are cut to what is left.
  const last = build(short, false);
  const head = last.slice(0, last.length - link.length);
  return `${head.slice(0, Math.max(0, PARTY_SMS_MAX_LENGTH - link.length)).trimEnd()}${link}`;
}

/** Why the till cannot send the SMS itself: the window says so and offers Copy. */
export const PARTY_SMS_CANNOT_SEND = ['NO_PHONE', 'SMS_NOT_SWITCHED_ON'] as const;
export type PartySmsCannotSend = (typeof PARTY_SMS_CANNOT_SEND)[number];

export const PARTY_SMS_CANNOT_SEND_WORDS: Record<PartySmsCannotSend, string> = {
  NO_PHONE: 'This booking has no phone number. Add one on the party first.',
  SMS_NOT_SWITCHED_ON:
    "Not sent: text messages are not switched on. Copy the message and send it from the park's phone.",
};

export const PartySmsPreviewSchema = z.object({
  eventId: z.string(),
  /** The booking's phone, E.164; null when the booking has none. */
  phone: z.string().nullable(),
  text: z.string(),
  /** The short link the text carries; null when no link base is configured. */
  link: z.string().nullable(),
  /** A digest of the number and the words: Send carries it, and a changed message is refused. */
  fingerprint: z.string(),
  canSend: z.boolean(),
  cannotSend: z.object({ code: z.enum(PARTY_SMS_CANNOT_SEND), message: z.string() }).nullable(),
  lastSent: PartyConfirmationRecordSchema.nullable(),
});
export type PartySmsPreview = z.infer<typeof PartySmsPreviewSchema>;

export const PartySmsSendAnswerSchema = z.object({
  eventId: z.string(),
  record: PartyConfirmationRecordSchema,
});
export type PartySmsSendAnswer = z.infer<typeof PartySmsSendAnswerSchema>;
