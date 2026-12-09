import { z } from 'zod';
import { PARTY_DEPOSIT_RULES } from './party-booking';
import type { StationSessionStage } from './station-session';

/**
 * SCRUM-1200 — a birthday booking made at the till, on its paired customer
 * display: what the till shows the family while it books, and the host's
 * details the family fills in. Only this booking: never a member record,
 * another family's party, or the staff note.
 */
export const BIRTHDAY_DISPLAY_STEPS = ['when', 'package', 'host', 'summary', 'deposit', 'booked'] as const;
export type BirthdayDisplayStep = (typeof BIRTHDAY_DISPLAY_STEPS)[number];

/** The document stage each step is published under. */
export const BIRTHDAY_DISPLAY_STAGE: Record<BirthdayDisplayStep, StationSessionStage> = {
  when: 'order', package: 'order', host: 'input', summary: 'order', deposit: 'payment', booked: 'thankyou',
};

export const BIRTHDAY_FORM_INTENT = 'display.birthday_form';

const satang = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const guests = z.number().int().min(0).max(100_000);
const requestId = z.string().min(1).max(64);

export const DisplayBirthdayFormSchema = z.object({
  hostName: z.string().max(200),
  phone: z.string().max(40),
  childName: z.string().max(200),
  guestOrdersPaidBy: z.enum(PARTY_DEPOSIT_RULES).nullable(),
}).strict();
export type DisplayBirthdayForm = z.infer<typeof DisplayBirthdayFormSchema>;

export const DisplayBirthdayCartSchema = z.object({
  kind: z.literal('birthday'),
  supported: z.literal(true),
  bookingKey: z.string().uuid(),
  step: z.enum(BIRTHDAY_DISPLAY_STEPS),
  date: isoDate.nullable(),
  startTime: clockTime.nullable(),
  endTime: clockTime.nullable(),
  rateMode: z.enum(['weekday', 'weekend']).nullable(),
  package: z.object({ name: z.string().min(1).max(200), priceSatang: satang }).strict().nullable(),
  kids: guests.nullable(),
  adults: guests.nullable(),
  form: DisplayBirthdayFormSchema,
  summary: z.object({
    lines: z.array(z.object({ label: z.string().min(1).max(200), amountSatang: satang }).strict()).max(50),
    totalSatang: satang, paidSatang: satang, balanceSatang: satang,
  }).strict().nullable(),
  deposit: z.object({
    amountSatang: satang,
    methodKind: z.string().max(32).nullable(),
    methodLabel: z.string().max(100).nullable(),
    status: z.enum(['choosing', 'collecting', 'received']),
  }).strict().nullable(),
  booked: z.object({
    bookingNumber: z.string().max(40).nullable(),
    label: z.enum(['pending_deposit', 'confirmed']).nullable(),
  }).strict().nullable(),
}).strict();
export type DisplayBirthdayCart = z.infer<typeof DisplayBirthdayCartSchema>;

/** The cart as published for `stage`, or null when it does not belong to that stage. */
export function readDisplayBirthdayCart(value: unknown, stage: string): DisplayBirthdayCart | null {
  const parsed = DisplayBirthdayCartSchema.safeParse(value);
  if (!parsed.success) return null;
  const cart = parsed.data;
  if (BIRTHDAY_DISPLAY_STAGE[cart.step] !== stage) return null;
  if ((cart.step === 'summary' || cart.step === 'deposit' || cart.step === 'booked') && !cart.summary) return null;
  if ((cart.step === 'deposit') !== (cart.deposit !== null)) return null;
  if ((cart.step === 'booked') !== (cart.booked !== null)) return null;
  return cart;
}

export const BirthdayFormPromptSchema = z.object({ kind: z.literal('birthday_form'), requestId }).strict();
export type BirthdayFormPrompt = z.infer<typeof BirthdayFormPromptSchema>;

export const BirthdayFormEntriesSchema = z.object({
  hostName: z.string().max(200),
  phone: z.string().max(40),
  childName: z.string().max(200),
  guestOrdersPaidBy: z.enum(PARTY_DEPOSIT_RULES),
}).partial().strict();
export type BirthdayFormEntries = z.infer<typeof BirthdayFormEntriesSchema>;

export const BirthdayFormAnswerSchema = z.object({
  type: z.literal('birthday_form'),
  actionId: z.string().min(1).max(64),
  payload: z.object({ requestId, entries: BirthdayFormEntriesSchema }).strict(),
}).strict();
export type BirthdayFormAnswer = z.infer<typeof BirthdayFormAnswerSchema>;

/** The prompt as the document holds it once answered. */
export const BirthdayFormDocumentPromptSchema = BirthdayFormPromptSchema.extend({
  answer: BirthdayFormAnswerSchema.optional(),
  answeredAt: z.string().nullable().optional(),
});
