import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BIRTHDAY_DISPLAY_STAGE, BIRTHDAY_FORM_INTENT, type DisplayBirthdayCart, type StationSessionDocument } from '@oto/shared';
vi.mock('@/i18n/LanguageContext', async () => {
  const actual = await vi.importActual<typeof import('@/i18n/LanguageContext')>('@/i18n/LanguageContext');
  return { ...actual, useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: actual.tFor('en') }) };
});
import { BirthdayCustomerDisplay } from '@/components/display/BirthdayCustomerDisplay';
import {
  birthdaySendDue, entriesText, readBirthdayDisplay, shownFieldValue, takenFields, type BirthdayDisplayView,
} from '@/components/display/birthdayDisplay';
import { goesAgainByItself, sentAgainWhenBack } from '@/lib/displaySendQueue';
import { DICTIONARY } from '@/i18n/dictionary';

/**
 * SCRUM-1200 — THE CUSTOMER DISPLAY TAKES PART IN A BIRTHDAY BOOKING.
 *
 * The till publishes the booking as a `birthday` cart while staff make it.
 * The display shows only that booking (date, time, package, price, summary,
 * deposit, booking number), and on the host step a form the family fills
 * whose entries go back to the till as `display.birthday_form`. Every other
 * display screen is untouched: a document that is not a birthday booking in
 * its shape is not shown as one.
 */

const KEY = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e6f';
const EMPTY_FORM = { hostName: '', phone: '', childName: '', guestOrdersPaidBy: null };

function cart(step: DisplayBirthdayCart['step'], overrides: Partial<DisplayBirthdayCart> = {}): DisplayBirthdayCart {
  const later = step === 'summary' || step === 'deposit' || step === 'booked';
  return {
    kind: 'birthday', supported: true, bookingKey: KEY, step,
    date: '2026-12-19', startTime: '14:00', endTime: '17:00', rateMode: 'weekend',
    package: { name: 'ZZ TEST package', priceSatang: 1_200_000 }, kids: 10, adults: 8,
    form: EMPTY_FORM,
    summary: later ? { lines: [{ label: 'ZZ TEST package', amountSatang: 1_200_000 }, { label: 'ZZ TEST extra adult', amountSatang: 30_000 }],
      totalSatang: 1_230_000, paidSatang: 0, balanceSatang: 1_230_000 } : null,
    deposit: step === 'deposit' ? { amountSatang: 500_000, methodKind: 'qr', methodLabel: 'QR', status: 'collecting' } : null,
    booked: step === 'booked' ? { bookingNumber: 'ZZ-0001', label: 'pending_deposit' } : null,
    ...overrides,
  };
}

const QR = { saleId: null, amountSatang: 500_000, qrPayload: 'ZZ TEST qr payload', qrImageUrl: null,
  expiresAt: null, status: 'pending' as const, offline: false, online: true };

function documentOf(step: DisplayBirthdayCart['step'], extra: Partial<StationSessionDocument> = {}, overrides: Partial<DisplayBirthdayCart> = {}): StationSessionDocument {
  return { stationId: 'station', boxId: 'box', schemaVersion: 1, sequence: 9, stage: BIRTHDAY_DISPLAY_STAGE[step],
    language: 'en', lease: null, takeoverCount: 0, updatedAt: '2026-12-09T12:00:00Z', step: null,
    cart: cart(step, overrides), member: null, totals: null, payment: null, prompt: null, ...extra } as StationSessionDocument;
}

describe('SCRUM-1200: which documents the display shows as a birthday booking', () => {
  it('shows every step of a booking in its shape, its form only on the host step and its payment only on the deposit', () => {
    for (const step of ['when', 'package', 'summary', 'booked'] as const) {
      expect(readBirthdayDisplay(documentOf(step))?.cart.step).toBe(step);
    }
    const host = readBirthdayDisplay(documentOf('host', { prompt: { kind: 'birthday_form', requestId: 'form-1',
      answer: { type: 'birthday_form', actionId: 'a', payload: { requestId: 'form-1', entries: { hostName: 'ZZ TEST host' } } } } }));
    expect(host?.form).toEqual({ requestId: 'form-1', answered: { hostName: 'ZZ TEST host' } });
    expect(readBirthdayDisplay(documentOf('deposit', { payment: QR }))?.payment?.qrPayload).toBe('ZZ TEST qr payload');
    expect(readBirthdayDisplay(documentOf('summary', { payment: QR }))?.payment).toBeNull();
    expect(readBirthdayDisplay(documentOf('when', { prompt: { kind: 'birthday_form', requestId: 'form-1' } }))?.form).toBeNull();
  });

  it('shows nothing of a booking that is out of its shape or carries another family', () => {
    expect(readBirthdayDisplay(documentOf('when', { stage: 'input' }))).toBeNull();
    expect(readBirthdayDisplay(documentOf('when', { member: { nickname: 'ZZ TEST member' } }))).toBeNull();
    expect(readBirthdayDisplay(documentOf('when', { totals: { subtotal: 1, discount: 0, total: 1 } }))).toBeNull();
    expect(readBirthdayDisplay(documentOf('summary', {}, { summary: null }))).toBeNull();
    expect(readBirthdayDisplay(documentOf('when', { cart: { ...cart('when'), note: 'ZZ TEST note' } }))).toBeNull();
    expect(readBirthdayDisplay(documentOf('when', { cart: { kind: 'tender', supported: true, subject: 'party_balance', method: 'qr' } }))).toBeNull();
    expect(readBirthdayDisplay(null)).toBeNull();
  });
});

describe('SCRUM-1200: the family\'s entries go to the till', () => {
  it('sends what the station has not taken, once per copy of the document', () => {
    const entries = { hostName: 'ZZ TEST host' };
    expect(birthdaySendDue({ entries: {}, delivered: null, lastTried: null, sequence: 1 })).toBe(false);
    expect(birthdaySendDue({ entries, delivered: null, lastTried: null, sequence: 1 })).toBe(true);
    expect(birthdaySendDue({ entries, delivered: null, lastTried: { text: entriesText(entries), sequence: 1 }, sequence: 1 })).toBe(false);
    // Refused because the till published in between: it goes again on the newer copy.
    expect(birthdaySendDue({ entries, delivered: null, lastTried: { text: entriesText(entries), sequence: 1 }, sequence: 2 })).toBe(true);
    expect(birthdaySendDue({ entries, delivered: entriesText(entries), lastTried: null, sequence: 3 })).toBe(false);
    // Key order never makes the same entries look new.
    expect(entriesText({ phone: '+66800000000', hostName: 'ZZ TEST' })).toBe(entriesText({ hostName: 'ZZ TEST', phone: '+66800000000' }));
  });

  it('shows the family\'s own entry until the till takes it, then the published value (the last entry wins)', () => {
    const entries = { hostName: 'ZZ TEST family' };
    const published = { ...EMPTY_FORM, hostName: 'ZZ TEST staff' };
    expect(shownFieldValue('hostName', { published, entries, active: 'hostName', taken: { hostName: true } })).toBe('ZZ TEST family');
    expect(shownFieldValue('hostName', { published, entries, active: 'phone', taken: {} })).toBe('ZZ TEST family');
    expect(shownFieldValue('hostName', { published, entries, active: 'phone', taken: { hostName: true } })).toBe('ZZ TEST staff');
    expect(shownFieldValue('childName', { published, entries, active: null, taken: {} })).toBe('');
    const taken = takenFields({ ...EMPTY_FORM, hostName: 'ZZ TEST family' }, entries, {});
    expect(taken).toEqual({ hostName: true });
    expect(takenFields({ ...EMPTY_FORM, hostName: 'ZZ TEST family' }, entries, taken)).toBe(taken);
  });

  it('goes again by itself and never locks the form', () => {
    const intent = { type: BIRTHDAY_FORM_INTENT, payload: { requestId: 'form-1', entries: {} } };
    expect(goesAgainByItself(intent)).toBe(true);
    expect(sentAgainWhenBack(intent)).toBe(true);
    // The other answers are as they were.
    expect(goesAgainByItself({ type: 'display.identify', payload: {} })).toBe(false);
    expect(sentAgainWhenBack({ type: 'display.identify' })).toBe(true);
    expect(sentAgainWhenBack({ type: 'display.photo' })).toBe(false);
  });
});

describe('SCRUM-1200: the birthday screens', () => {
  beforeEach(() => { vi.stubGlobal('React', React); });
  const html = (view: BirthdayDisplayView) => renderToStaticMarkup(
    React.createElement(BirthdayCustomerDisplay, { view, sequence: 9, sending: false, sendEntries: () => true }),
  ).replace(/&#x27;/g, "'");
  const viewOf = (document: StationSessionDocument) => {
    const view = readBirthdayDisplay(document);
    if (!view) throw new Error('not a birthday view');
    return view;
  };

  it('shows the date, time, package and its price as they are chosen', () => {
    const shown = html(viewOf(documentOf('package')));
    expect(shown).toContain('Birthday booking');
    expect(shown).toContain('19 Dec 2026');
    expect(shown).toContain('14:00–17:00');
    expect(shown).toContain('ZZ TEST package');
    expect(shown).toContain('Weekend price');
    expect(shown).toContain('12,000');
    const early = html(viewOf(documentOf('when', {}, { startTime: null, endTime: null, package: null, kids: null, adults: null })));
    expect(early).toContain('Being chosen with the team');
  });

  it('asks the family for the parent\'s name, phone and birthday child; who pays for guests is not asked (SCRUM-1218)', () => {
    const shown = html(viewOf(documentOf('host', { prompt: { kind: 'birthday_form', requestId: 'form-1' } },
      { form: { hostName: 'ZZ TEST host', phone: '', childName: '', guestOrdersPaidBy: 'host_pays' } })));
    expect(shown).toContain("Parent's name");
    expect(shown).not.toContain('Your name');
    expect(shown).toContain('ZZ TEST host');
    expect(shown).toContain('Phone Number');
    expect(shown).toContain("Birthday child's name");
    expect(shown).not.toContain('Who pays for what guests order during the party?');
    expect(shown).not.toContain('birthday-payer-');
    expect(shown).not.toContain('ZZ TEST note');
    // Every language says "Parent's name" in its own words.
    expect(Object.values(DICTIONARY['display.birthday.hostName'])).not.toContain('Your name');
  });

  it('shows the summary with Total, Paid and Balance', () => {
    const shown = html(viewOf(documentOf('summary')));
    expect(shown).toContain('ZZ TEST extra adult');
    expect(shown).toContain('Total');
    expect(shown).toContain('Paid');
    expect(shown).toContain('Balance');
    expect(shown).toContain('12,300');
  });

  it('shows the deposit amount, and the QR when QR is the method', () => {
    const qr = html(viewOf(documentOf('deposit', { payment: QR })));
    expect(qr).toContain('birthday-deposit-qr');
    expect(qr).toContain('฿5000');
    const cash = html(viewOf(documentOf('deposit', {}, { deposit: { amountSatang: 500_000, methodKind: 'cash', methodLabel: 'Cash', status: 'collecting' } })));
    expect(cash).toContain('Pay by cash');
    expect(cash).toContain('5,000');
    const received = html(viewOf(documentOf('deposit', {}, { deposit: { amountSatang: 500_000, methodKind: 'cash', methodLabel: 'Cash', status: 'received' } })));
    expect(received).toContain('Deposit received');
  });

  it('shows the booking number and a thank-you once booked', () => {
    const shown = html(viewOf(documentOf('booked')));
    expect(shown).toContain('ZZ-0001');
    expect(shown).toContain('Your party is booked!');
    expect(shown).toContain('Awaiting deposit');
    expect(shown).toContain('Thank you');
  });

  it('carries every new text in each of the display\'s languages', () => {
    const keys = Object.keys(DICTIONARY).filter(key => key.startsWith('display.birthday.'));
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      for (const lang of ['en', 'zh', 'th', 'ru', 'fr'] as const) expect(DICTIONARY[key][lang], `${key} ${lang}`).toBeTruthy();
    }
  });
});
