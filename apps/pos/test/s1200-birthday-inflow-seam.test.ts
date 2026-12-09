// @vitest-environment jsdom
//
// SCRUM-1200 — THE TILL AND ITS CUSTOMER DISPLAY, JOINED. The till's booking
// flow and the display's booking screen are mounted side by side on the
// contract's transport (INFLOW_CONTRACT §2): the till hands its display over
// with `useBirthdayDisplay`, the station keeps one document (the cart read by
// the shared `readDisplayBirthdayCart`, the form's answer checked with
// `BirthdayFormAnswerSchema`, kept across a republish of the same prompt), the
// display draws `readBirthdayDisplay` of that document and sends the family's
// entries back, and the till reads them with `readDisplayAnswer`. The box's
// own rules for the kind are pinned in packages/box-agent's test. Every name
// and figure here is invented test data.
import * as React from 'react';
import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BirthdayFormAnswerSchema,
  readDisplayBirthdayCart,
  type BirthdayFormEntries,
  type EventCalendarItem,
  type PartyBookingPackagesAnswer,
  type StationSessionDocument,
} from '@oto/shared';

const TODAY = '2099-12-10';
const BRANCH = '0193f9a0-0000-7000-8000-000000000002';

const book = vi.fn(async () => ({ eventId: '0193f9a0-0000-7000-8000-0000000000e1', bookingNumber: 'B-9002' }));
const packagesAnswer = {
  branchId: BRANCH,
  date: '2099-12-12',
  rateMode: 'weekend',
  packages: [{ templateId: 'gold', name: 'ZZ TEST Gold', description: null, priceSatang: 1_200_000, kidsIncluded: 10, adultsIncluded: 10, hours: 3, includedSummary: null }],
} as unknown as PartyBookingPackagesAnswer;

vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', timezone: 'Asia/Bangkok' } }) }));
vi.mock('@/auth/OperatorContext', () => ({ useOperator: () => ({ can: () => true }) }));
vi.mock('@/api/catalogBridge', () => ({ apiBranchIdForSlug: () => BRANCH }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: 'station-1' } }) }));
vi.mock('@/api/events', () => ({
  eventsToday: () => TODAY,
  useEventCalendar: () => ({
    days: [{ date: '2099-12-12', rateMode: 'weekend' }],
    events: [] as EventCalendarItem[],
    loaded: true,
    error: null,
  }),
}));
vi.mock('@/components/parties/booking/bookingApi', () => ({
  partyBookingApi: { packages: vi.fn(async () => packagesAnswer), book },
}));
vi.mock('@/components/parties/booking/BookingConfirmationCard', () => ({
  BookingConfirmationCard: () => React.createElement('button', { 'data-testid': 'booking-confirmation' }, 'Send confirmation'),
}));
vi.mock('@/i18n/LanguageContext', async () => {
  const actual = await vi.importActual<typeof import('@/i18n/LanguageContext')>('@/i18n/LanguageContext');
  return { ...actual, useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: actual.tFor('en') }) };
});

const { BirthdaySaleFlow } = await import('@/components/parties/booking/BirthdaySaleFlow');
const { birthdaySale, useBirthdaySale } = await import('@/components/parties/booking/birthdaySaleStore');
const { useBirthdayDisplay } = await import('@/components/parties/booking/useBirthdayDisplay');
const { readDisplayAnswer } = await import('@/lib/displaySession');
const { BirthdayCustomerDisplay } = await import('@/components/display/BirthdayCustomerDisplay');
const { readBirthdayDisplay } = await import('@/components/display/birthdayDisplay');
type StationDisplayState = import('@/lib/displaySession').StationDisplayState;

// The screens are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

// --- The station: one document, written only here, read by both screens ----------------

const WELCOME: StationSessionDocument = {
  stationId: 'station-1', boxId: 'box', schemaVersion: 1, sequence: 1, stage: 'welcome', language: 'en',
  lease: null, takeoverCount: 0, updatedAt: '2099-12-10T00:00:00Z',
};
let doc: StationSessionDocument = WELCOME;
let held: StationDisplayState | null = null;
const docListeners = new Set<() => void>();
const write = (next: StationSessionDocument) => {
  doc = { ...next, sequence: doc.sequence + 1 };
  for (const l of docListeners) l();
};
const station = {
  subscribe: (l: () => void) => {
    docListeners.add(l);
    return () => docListeners.delete(l);
  },
  get: () => doc,
};

/** `session.publish_display`: the till's presentation, the cart only in its shape, the answer kept for the same prompt. */
function publish(state: StationDisplayState) {
  const p = state.presentation(`form-${state.key.split(':')[1]}`);
  const cart = readDisplayBirthdayCart(p.cart, p.stage);
  expect(cart).not.toBeNull();
  const before = doc.prompt as { kind?: string; requestId?: string; answer?: unknown } | null | undefined;
  const prompt = p.prompt as { kind: string; requestId: string } | null;
  const kept = prompt && before?.kind === prompt.kind && before.requestId === prompt.requestId && before.answer
    ? { ...prompt, answer: before.answer } : prompt;
  write({ ...WELCOME, stage: p.stage, step: p.step, cart, member: null, totals: null, payment: p.payment, prompt: kept } as StationSessionDocument);
}

/** The till page's one publisher: a hand-over is drawn; its cleanup puts the till's own screen back. */
const handover = (state: StationDisplayState) => {
  held = state;
  publish(state);
  return () => {
    if (held !== state) return;
    held = null;
    write(WELCOME);
  };
};

/** `display.birthday_form`: only for the open form on the host step; the till hears it on its next snapshot. */
const sent: BirthdayFormEntries[] = [];
function sendEntries(requestId: string, entries: BirthdayFormEntries): boolean {
  const prompt = doc.prompt as { kind?: string; requestId?: string } | null | undefined;
  const cart = doc.cart as { kind?: string; step?: string } | undefined;
  if (prompt?.kind !== 'birthday_form' || prompt.requestId !== requestId || cart?.kind !== 'birthday' || cart.step !== 'host') return false;
  const answer = BirthdayFormAnswerSchema.parse({ type: 'birthday_form', actionId: `a${sent.length + 1}`, payload: { requestId, entries } });
  sent.push(entries);
  write({ ...doc, prompt: { ...prompt, answer, answeredAt: '2099-12-10T00:00:01Z' } } as StationSessionDocument);
  const read = readDisplayAnswer(doc, requestId);
  expect(read).not.toBeNull();
  void held?.onAnswer?.(read!);
  return true;
}

// --- The two screens --------------------------------------------------------------------

function TillSide() {
  const sale = useBirthdaySale();
  useBirthdayDisplay(handover, sale);
  return sale ? React.createElement(BirthdaySaleFlow, { sale }) : React.createElement('div', { 'data-testid': 'till-start' });
}

function DisplaySide() {
  const document = useSyncExternalStore(station.subscribe, station.get, station.get);
  const view = readBirthdayDisplay(document);
  // As the display page: a birthday booking in its shape draws its screens, anything else the display's own.
  return view
    ? React.createElement(BirthdayCustomerDisplay, { key: view.cart.bookingKey, view, sequence: document.sequence, sending: false, sendEntries })
    : React.createElement('div', { 'data-testid': 'display-welcome' }, 'Welcome');
}

let tillHost: HTMLDivElement;
let displayHost: HTMLDivElement;
let tillRoot: Root;
let displayRoot: Root;
beforeEach(() => {
  doc = WELCOME;
  held = null;
  sent.length = 0;
  book.mockClear();
  tillHost = document.createElement('div');
  displayHost = document.createElement('div');
  document.body.append(tillHost, displayHost);
  tillRoot = createRoot(tillHost);
  displayRoot = createRoot(displayHost);
  birthdaySale.close();
  act(() => {
    tillRoot.render(React.createElement(TillSide));
    displayRoot.render(React.createElement(DisplaySide));
  });
});
afterEach(() => {
  act(() => {
    tillRoot.unmount();
    displayRoot.unmount();
  });
  tillHost.remove();
  displayHost.remove();
  birthdaySale.close();
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const inTill = (id: string) => tillHost.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? document.querySelector<HTMLElement>(`body > [role] [data-testid="${id}"]`);
const onDisplay = (id: string) => displayHost.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => (el as HTMLElement).click());
};
const typeInto = async (input: HTMLInputElement | null, value: string) => {
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input!.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const tillField = (id: string) => tillHost.querySelector<HTMLInputElement>(`#${id}`);
const displayKey = (digit: string) =>
  [...displayHost.querySelectorAll('[data-testid="birthday-phone"] button')].find((b) => b.textContent?.trim() === digit) ?? null;

async function openAndChooseThroughPackage() {
  await act(async () => birthdaySale.open(TODAY, 'account-1'));
  await press(inTill('calendar-day-2099-12-12'));
  await press(inTill('birthday-time-16:00'));
  await press(inTill('birthday-next'));
  await settle();
  await press([...tillHost.querySelectorAll('button')].find((b) => b.textContent?.includes('ZZ TEST Gold')) ?? null);
}

describe('SCRUM-1200: the till and its customer display, joined', () => {
  it('shows what staff choose, brings back what the family types, then the summary and the booking number', async () => {
    expect(onDisplay('display-welcome')).not.toBeNull();
    await openAndChooseThroughPackage();
    // Steps 1 and 2: the display shows the booking as it is chosen, with its price.
    expect(onDisplay('display-birthday')!.getAttribute('data-step')).toBe('package');
    expect(displayHost.textContent).toContain('16:00');
    expect(displayHost.textContent).toContain('ZZ TEST Gold');
    expect(onDisplay('birthday-price')!.textContent).toBe('฿12,000');

    // Step 3: the display asks the family for the host's details.
    await press(inTill('birthday-next'));
    await press(tillHost.querySelector('[aria-label="Add one kid"]'));
    expect(onDisplay('birthday-host-form')).not.toBeNull();
    await typeInto(onDisplay('birthday-host-name') as HTMLInputElement, 'ZZ TEST Family');
    for (const d of '812345678') await press(displayKey(d));
    await typeInto(onDisplay('birthday-child-name') as HTMLInputElement, 'ZZ TEST Child');
    await press(onDisplay('birthday-payer-host_pays'));
    await settle();
    // What the family entered reaches the till, in one cumulative send.
    expect(sent.at(-1)).toMatchObject({ hostName: 'ZZ TEST Family', childName: 'ZZ TEST Child', guestOrdersPaidBy: 'host_pays' });
    expect(tillField('booking-host')!.value).toBe('ZZ TEST Family');
    expect(tillField('booking-child')!.value).toBe('ZZ TEST Child');
    expect(tillField('booking-phone')!.value).toContain('812345678');
    expect(birthdaySale.get()!.draft.guestOrdersPaidBy).toBe('host_pays');
    // The staff note stays on the till.
    await act(async () => birthdaySale.update((s) => ({ ...s, draft: { ...s.draft, note: 'ZZ TEST staff only' } })));
    // Staff type on the till too: the last entry of a field wins, and the display shows it.
    await typeInto(tillField('booking-host'), 'ZZ TEST Host');
    expect(birthdaySale.get()!.draft.hostName).toBe('ZZ TEST Host');
    expect((onDisplay('birthday-host-name') as HTMLInputElement).value).toBe('ZZ TEST Host');

    // Step 4: the summary with Total, Paid and Balance on the display.
    await press(inTill('birthday-next'));
    expect(onDisplay('display-birthday')!.getAttribute('data-step')).toBe('summary');
    const totals = onDisplay('birthday-totals')!.textContent!;
    expect(totals).toContain('฿12,000');
    expect(totals).toContain('฿0');
    expect(JSON.stringify(doc)).not.toContain('ZZ TEST staff only');

    // Saved: the booking number and a thank-you.
    await press(inTill('birthday-save'));
    await settle();
    expect(book).toHaveBeenCalledTimes(1);
    expect(inTill('booking-number')!.textContent).toBe('B-9002');
    expect(onDisplay('birthday-booked')).not.toBeNull();
    expect(onDisplay('birthday-booking-number')!.textContent).toBe('B-9002');

    // Done: the display goes back to its own screen.
    await press(inTill('birthday-done'));
    expect(birthdaySale.get()).toBeNull();
    expect(onDisplay('display-welcome')).not.toBeNull();
  });

  it('discarding the booking returns the display to its welcome screen', async () => {
    await openAndChooseThroughPackage();
    expect(onDisplay('display-birthday')).not.toBeNull();
    await press(inTill('birthday-leave'));
    expect(document.body.textContent).toContain('Discard this booking?');
    // Asked, nothing has gone yet: the display still shows the booking.
    expect(onDisplay('display-birthday')).not.toBeNull();
    await press(document.querySelector('[data-testid="birthday-discard"]'));
    expect(birthdaySale.get()).toBeNull();
    expect(onDisplay('display-birthday')).toBeNull();
    expect(onDisplay('display-welcome')).not.toBeNull();
    expect(doc.stage).toBe('welcome');
    expect(doc.cart).toBeUndefined();
  });
});
