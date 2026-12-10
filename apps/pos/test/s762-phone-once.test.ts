import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerDisplay, type CustomerStage } from '@/components/till/CustomerDisplay';
import { ConsentCapture } from '@/components/till/ConsentCapture';
import { StepIdentify } from '@/components/till/StepIdentify';
import { LanguageProvider, tFor } from '@/i18n/LanguageContext';
import { DICTIONARY } from '@/i18n/dictionary';
import type { SupportedLang } from '@/i18n/types';
import { routeToPayment } from '@/lib/customerContact';
import type { Sale } from '@/types';

// The add-on grid reads a live store with no server snapshot, and says nothing of what is tested here.
vi.mock('@/components/till/AddOnsGrid', () => ({ AddOnsGrid: () => null }));

/**
 * SCRUM-762 — THE PHONE NUMBER IS ASKED ONCE, AT THE START, AND IT IS REQUIRED.
 *
 * Agreed by the park on 30 October: the customer screen asks for the number at
 * the very beginning with no Skip and a line saying why it is needed; a member
 * is recognised from it; the same number is used at payment and the family is
 * not asked for it again before paying.
 *
 * SCRUM-863 (the owner, 12 November) — asking once is the ordinary sale's rule
 * only. The drop-off and nanny forms start from the same number and channel
 * and ask the family to confirm or change them, as the prototype's form does;
 * the assertions on those forms below follow that ruling.
 */

beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => vi.unstubAllGlobals());

const under = (lang: SupportedLang, element: ReactElement): string => {
  vi.stubGlobal('window', {
    localStorage: { getItem: () => lang, setItem: () => undefined },
    location: { search: '' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  return renderToStaticMarkup(createElement(LanguageProvider, { storageKey: 'zz-test-762', children: element }));
};

const sale = {
  id: 'sale-762', operatorId: 'private', operatorName: 'Private', tier: 'tourist', total: 0, lines: [],
  manualDiscounts: [], creditGrants: [], bracelets: { adults: 0, children: 0 }, createdAt: '', status: 'open', refunds: [],
} as unknown as Sale;

const display = (lang: SupportedLang, stage: CustomerStage, props: { phone?: string; nickname?: string; fixedPhone?: string } = {}) =>
  under(lang, createElement(CustomerDisplay, {
    stage, sale, phone: props.phone ?? '', nickname: props.nickname ?? '', member: null,
    onPhoneChange: () => undefined, onNicknameChange: () => undefined, onIdentify: () => undefined,
    onCustomerDone: () => undefined, fixedPhone: props.fixedPhone,
  }));

/** The text of every button on the screen, in order. */
const buttons = (html: string): string[] =>
  [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '').trim());
const continueButton = (html: string): string => {
  const all = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  const hit = all.find((m) => m[2]!.replace(/<[^>]+>/g, '').trim() === tFor('en')('common.continue'));
  return hit?.[1] ?? '';
};

describe('the first customer screen', () => {
  it.each(['en', 'th', 'ru'] as const)('%s: asks for the number with the safety line, and offers no skip', (lang) => {
    const t = tFor(lang);
    const html = display(lang, 'identify');
    expect(html).toContain(t('till.identify.title').replace(/'/g, '&#x27;'));
    expect(html).toContain(t('till.identify.safety').replace(/'/g, '&#x27;'));
    expect(html).toContain('data-testid="identify-safety"');
    expect(buttons(html)).toContain(t('common.continue'));
    // No way past this screen without a number, in any language.
    for (const word of ['skip', 'Skip', 'пропустить', 'ข้าม']) expect(html.includes(word), word).toBe(false);
  });

  it('keeps Continue off until a number is typed', () => {
    expect(continueButton(display('en', 'identify'))).toContain(" disabled=\"\"");
    expect(continueButton(display('en', 'identify', { phone: '0812345678' }))).not.toContain(" disabled=\"\"");
  });

  it('the old skip wording and the "find my membership" button are gone from every language', () => {
    expect(DICTIONARY['till.identify.skip']).toBeUndefined();
    expect(DICTIONARY['till.identify.findMembership']).toBeUndefined();
    for (const key of ['till.identify.title', 'till.identify.subtitle', 'till.identify.safety', 'till.input.phoneKept']) {
      const entry = DICTIONARY[key]!;
      for (const lang of ['en', 'zh', 'th', 'ru', 'fr'] as const) expect(entry[lang], `${key} ${lang}`).toBeTruthy();
      for (const lang of ['zh', 'th', 'ru', 'fr'] as const) expect(entry[lang], `${key} ${lang}`).not.toBe(entry.en);
      expect(entry.en.toLowerCase()).not.toContain('skip');
    }
  });
});

describe('the details screen before payment', () => {
  it('shows the number given at the start instead of asking for it again', () => {
    const html = display('ru', 'input', { phone: '+66812345678', fixedPhone: '+66812345678' });
    expect(html).toContain('data-testid="input-kept-phone"');
    expect(html).toContain('+66 81 234 5678');
    expect(html).toContain(tFor('ru')('till.input.phoneKept'));
    // The keypad the number is typed on is not there.
    expect(html).not.toContain('aria-label="Select country code"');
  });

  it('still asks for a number nobody has given', () => {
    const html = display('en', 'input');
    expect(html).not.toContain('data-testid="input-kept-phone"');
    expect(html).toContain('aria-label="Select country code"');
  });

  it('SCRUM-783: shows the stored form of a ZZ TEST number typed with a leading zero', () => {
    const raw = '+660898020001';
    const html = display('en', 'input', { phone: raw, fixedPhone: raw });
    expect(html).toContain('+66 89 802 0001');
    expect(html).not.toContain(raw);
  });

  it('keeps Done off until there is a number: the details screen is no way past it', () => {
    const done = (html: string) => html.match(/<button\b[^>]*data-testid="input-done"[^>]*>/)?.[0] ?? '';
    expect(done(display('en', 'input'))).toContain(' disabled=""');
    expect(done(display('en', 'input', { phone: '   ', nickname: 'Mama' }))).toContain(' disabled=""');
    expect(done(display('en', 'input', { phone: '0812345678' }))).not.toContain(' disabled=""');
    expect(done(display('en', 'input', { phone: '+66812345678', fixedPhone: '+66812345678' }))).not.toContain(' disabled=""');
  });
});

describe('where Pay takes the order (routeToPayment)', () => {
  const base = { hasMember: false, supervisionResolved: false, phone: '', nickname: '', verificationPending: false };
  it('a member or a resolved supervision flow goes straight to payment', () => {
    expect(routeToPayment({ ...base, hasMember: true })).toBe('payment');
    expect(routeToPayment({ ...base, supervisionResolved: true, phone: '0812345678' })).toBe('payment');
  });
  it('a number given at the start is reused: the details step is not shown', () => {
    expect(routeToPayment({ ...base, phone: '0812345678' })).toBe('contact_known');
    expect(routeToPayment({ ...base, phone: '0812345678', nickname: 'Mama', verificationPending: true })).toBe('contact_known');
  });
  it('the details step opens only for what is missing', () => {
    expect(routeToPayment(base)).toBe('details');
    // A verified rate needs a name before a new profile can hold it.
    expect(routeToPayment({ ...base, phone: '0812345678', verificationPending: true })).toBe('details');
  });
});

describe('the drop-off and nanny forms', () => {
  const consentProps = {
    slots: [{ id: 's1', name: 'Mai', age: '6', waived: false, optIn: false, allergiesMedical: '', foodRestrictions: '' }],
    parentName: '', consentAck: false,
    policy: {
      bands: [{ id: 'b', label: 'All', minAge: 0, maxAge: null, requirement: 'nanny' }],
      siblingWaiver: { enabled: false, guardianMinAge: 18, waivableRequirement: 'drop_off', staffOnly: true }, confirmations: [],
    },
    parentPhone: '+66812345678', onParentPhoneChange: () => undefined,
    onParentNameChange: () => undefined, onConsentAckChange: () => undefined, onUpdateChild: () => undefined,
    acknowledgedConfirmationIds: [], onToggleConfirmation: () => undefined,
  };

  it('SCRUM-863: the customer is asked to confirm the number, starting from the one given at the start', () => {
    const html = under('th', createElement(ConsentCapture, consentProps as never));
    expect(html).toContain(tFor('th')('superviseConsent.phoneNumber'));
    // The number field itself, holding the number from the first screen.
    expect(html).toMatch(/<input type="tel"[^>]*value="812345678"/);
    expect(html).not.toContain('data-testid="consent-kept-phone"');
    expect(html).not.toContain(tFor('th')('till.input.phoneKept'));
  });

  it('staff can still correct it on their own copy', () => {
    const html = under('en', createElement(ConsentCapture, { ...consentProps, staffScreen: true } as never));
    expect(html).not.toContain('data-testid="consent-kept-phone"');
    expect(html).toMatch(/<input type="tel"[^>]*value="812345678"/);
  });

  it('SCRUM-783: a ZZ TEST number typed with a leading zero stays as typed in the field, with its stored form beside it', () => {
    const html = under('en', createElement(ConsentCapture, { ...consentProps, parentPhone: '+660898020001' } as never));
    expect(html).toMatch(/<input type="tel"[^>]*value="0898020001"/);
    expect(html).toContain('+66898020001');
  });
});

describe('the till', () => {
  const till = readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');

  it('has no walk-in skip at the membership check, from its own screen or from the display', () => {
    expect(till).not.toMatch(/handleSkipIdentify/);
    expect(till).not.toMatch(/skip_identify/);
    // An answer with no number (a Skip from a display that still shows one, or
    // details sent empty) moves nothing on: the screen is asked again.
    expect(till).toMatch(/answer\.type === 'identify' && step === 1 && answer\.phone\?\.trim\(\)/);
    expect(till).toMatch(/answer\.type === 'contact_done' && step === 4 && answer\.phone\?\.trim\(\)/);
    expect(till).toMatch(/finishCustomerContact\(answer\.phone, answer\.nickname, answer\.contactChannel\);\s*\} else \{[\s\S]*?setDisplayAnswerRevision\(previous => previous \+ 1\);\s*\}\s*\}, !locked\);/);
    const html = renderToStaticMarkup(createElement(StepIdentify, { phone: '', nickname: '', member: null }));
    expect(html).not.toMatch(/Skip/);
    // SCRUM-1236 — the owner's design takes the child-safety sentence off this step.
    expect(html).not.toContain('data-testid="identify-phone-required"');
  });

  it('SCRUM-1236: the step draws no customer screen button of its own; the top row has it', () => {
    const html = renderToStaticMarkup(createElement(StepIdentify, { phone: '', nickname: '', member: null }));
    expect(html).not.toContain('Show customer screen to enter the phone');
    expect(till.slice(till.indexOf('<StepIdentify'), till.indexOf('{step === 2 && ('))).not.toContain('onShowCustomerScreen');
    expect(till).toMatch(/onToggle: \(\) => setShowCustomerDisplay\(v => !v\)/);
  });

  it('starts the drop-off and nanny forms from the number given at the start', () => {
    expect(till).toMatch(/setSuperParentPhone\(customerPhone\.trim\(\) \|\| member\?\.phone \|\| ''\)/);
    expect(till).toMatch(/setSuperParentContactMethod\(customerContactChannel\)/);
    // SCRUM-863 — and the family's side asks for it there; nothing fixes it any more.
    expect(till).not.toMatch(/parentPhoneKept|gatePhoneKept/);
  });
});
