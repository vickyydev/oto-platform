// @vitest-environment jsdom
//
// SCRUM-1218 — THE CUSTOMER SCREEN'S KEYBOARD STAYS OPEN WHILE THE FAMILY TYPES.
//
// The till and the customer screen joined as on the counter: the till hands its
// display the booking (`useBirthdayDisplay`), the publisher here mints a new
// request whenever the hand-over's key changes, as the till's one publisher does
// (`useStationDisplay`: `channel.promptKey` / `channel.requestId`), and keeps the
// form's answer across a republish of the same request, as the box does. The
// customer screen is on the counter's touch monitor (`kioskFlags.screenKeyboard`).
//
// Found on the counter: a letter typed on the screen's keyboard reached the till,
// the till republished the form under a new request (its key held the whole cart,
// what the family typed with it), and the form was drawn afresh with its keyboard
// closed. Pinned here: the keyboard, the field and what was typed survive the
// republication; the keyboard opens by itself on the first field and moves to the
// field touched; the last entry still wins between the till and the screen. Every
// name and figure is invented test data.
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
const seam = vi.hoisted(() => ({ flags: { screenKeyboard: true } }));

const packagesAnswer = {
  branchId: BRANCH,
  date: '2099-12-12',
  rateMode: 'weekend',
  packages: [{ templateId: 'gold', name: 'ZZ TEST Gold', description: null, priceSatang: 1_200_000, kidsIncluded: 10, adultsIncluded: 10, hours: 3, includedSummary: null }],
} as unknown as PartyBookingPackagesAnswer;

vi.mock('@/lib/kioskFlags', async () => ({
  ...(await vi.importActual<typeof import('@/lib/kioskFlags')>('@/lib/kioskFlags')),
  kioskFlags: seam.flags,
}));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', timezone: 'Asia/Bangkok' } }) }));
vi.mock('@/auth/OperatorContext', () => ({ useOperator: () => ({ can: () => true }) }));
vi.mock('@/api/catalogBridge', () => ({ apiBranchIdForSlug: () => BRANCH }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: '0193f9a0-0000-7000-8000-000000000051' } }) }));
vi.mock('@/api/events', () => ({
  eventsToday: () => TODAY,
  useEventCalendar: () => ({ days: [{ date: '2099-12-12', rateMode: 'weekend' }], events: [] as EventCalendarItem[], loaded: true, error: null }),
}));
vi.mock('@/components/parties/booking/bookingApi', () => ({
  partyBookingApi: { packages: vi.fn(async () => packagesAnswer), book: vi.fn() },
}));
vi.mock('@/components/parties/booking/BookingConfirmationCard', () => ({ BookingConfirmationCard: () => null }));
vi.mock('@/i18n/LanguageContext', async () => {
  const actual = await vi.importActual<typeof import('@/i18n/LanguageContext')>('@/i18n/LanguageContext');
  return { ...actual, useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: actual.tFor('en') }) };
});

const { BirthdaySaleFlow } = await import('@/components/parties/booking/BirthdaySaleFlow');
const { birthdaySale, useBirthdaySale } = await import('@/components/parties/booking/birthdaySaleStore');
const { useBirthdayDisplay } = await import('@/components/parties/booking/useBirthdayDisplay');
const { readDisplayAnswer } = await import('@/lib/displaySession');
const { BirthdayCustomerDisplay } = await import('@/components/display/BirthdayCustomerDisplay');
const { readBirthdayDisplay, BIRTHDAY_FORM_DEBOUNCE_MS } = await import('@/components/display/birthdayDisplay');
type StationDisplayState = import('@/lib/displaySession').StationDisplayState;

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

// --- The station, and the till's one publisher ------------------------------------------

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
const station = { subscribe: (l: () => void) => (docListeners.add(l), () => docListeners.delete(l)), get: () => doc };

/** As `useStationDisplay`: a hand-over under another key is another request; the same key keeps its request. */
let promptKey = '';
let requestId = '';
let minted = 0;
const requests: string[] = [];
function publish(state: StationDisplayState) {
  if (state.key !== promptKey) {
    promptKey = state.key;
    minted += 1;
    requestId = `request-${minted}`;
  }
  const p = state.presentation(requestId);
  const cart = readDisplayBirthdayCart(p.cart, p.stage);
  expect(cart).not.toBeNull();
  const before = doc.prompt as { kind?: string; requestId?: string; answer?: unknown } | null | undefined;
  const prompt = p.prompt as { kind: string; requestId: string } | null;
  if (prompt) requests.push(prompt.requestId);
  const kept = prompt && before?.kind === prompt.kind && before.requestId === prompt.requestId && before.answer ? { ...prompt, answer: before.answer } : prompt;
  write({ ...WELCOME, stage: p.stage, step: p.step, cart, member: null, totals: null, payment: p.payment, prompt: kept } as StationSessionDocument);
}
const handover = (state: StationDisplayState) => {
  held = state;
  publish(state);
  return () => {
    if (held !== state) return;
    held = null;
    write(WELCOME);
  };
};

const sent: BirthdayFormEntries[] = [];
function sendEntries(formRequestId: string, entries: BirthdayFormEntries): boolean {
  const prompt = doc.prompt as { kind?: string; requestId?: string } | null | undefined;
  if (prompt?.kind !== 'birthday_form' || prompt.requestId !== formRequestId) return false;
  const answer = BirthdayFormAnswerSchema.parse({ type: 'birthday_form', actionId: `a${sent.length + 1}`, payload: { requestId: formRequestId, entries } });
  sent.push(entries);
  write({ ...doc, prompt: { ...prompt, answer, answeredAt: '2099-12-10T00:00:01Z' } } as StationSessionDocument);
  const read = readDisplayAnswer(doc, formRequestId);
  expect(read).not.toBeNull();
  void held?.onAnswer?.(read!);
  return true;
}

function TillSide() {
  const sale = useBirthdaySale();
  useBirthdayDisplay(handover, sale);
  return sale ? React.createElement(BirthdaySaleFlow, { sale }) : null;
}
function DisplaySide() {
  const document = useSyncExternalStore(station.subscribe, station.get, station.get);
  const view = readBirthdayDisplay(document);
  return view
    ? React.createElement(BirthdayCustomerDisplay, { key: view.cart.bookingKey, view, sequence: document.sequence, sending: false, sendEntries })
    : React.createElement('div', { 'data-testid': 'display-welcome' });
}

let tillHost: HTMLDivElement;
let displayHost: HTMLDivElement;
let tillRoot: Root;
let displayRoot: Root;
beforeEach(() => {
  seam.flags.screenKeyboard = true;
  doc = WELCOME;
  held = null;
  promptKey = '';
  requestId = '';
  requests.length = 0;
  sent.length = 0;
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
const afterTheTypingSettles = () => act(async () => { await new Promise((r) => setTimeout(r, BIRTHDAY_FORM_DEBOUNCE_MS + 60)); });
const inTill = (id: string) => tillHost.querySelector<HTMLElement>(`[data-testid="${id}"]`);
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
/** The screen keyboard under a field (one keyboard on the form at a time). */
const keyboards = () => [...displayHost.querySelectorAll('[data-testid="screen-keyboard"]')];
const keyboardUnder = (fieldTestId: string) => onDisplay(fieldTestId)!.parentElement!.querySelector('[data-testid="screen-keyboard"]');
const letter = (key: string) => [...displayHost.querySelectorAll('[data-testid="screen-keyboard"] button')].find((b) => b.textContent === key) ?? null;

async function toTheHostStep() {
  await act(async () => birthdaySale.open(TODAY, 'account-1'));
  await press(inTill('calendar-day-2099-12-12'));
  await press(inTill('birthday-time-16:00'));
  await press(inTill('birthday-next'));
  await settle();
  await press([...tillHost.querySelectorAll('button')].find((b) => b.textContent?.includes('ZZ TEST Gold')) ?? null);
  await press(inTill('birthday-next'));
  expect(onDisplay('birthday-host-form')).not.toBeNull();
}

describe('SCRUM-1218: the customer screen keyboard while the family types their name', () => {
  it('opens by itself on the first field, and moves to the field the family touches', async () => {
    await toTheHostStep();
    expect(keyboards()).toHaveLength(1);
    expect(keyboardUnder('birthday-host-name')).not.toBeNull();
    await press(onDisplay('birthday-child-name'));
    expect(keyboards()).toHaveLength(1);
    expect(keyboardUnder('birthday-child-name')).not.toBeNull();
    expect(keyboardUnder('birthday-host-name')).toBeNull();
  });

  it('stays open, on the same field with what was typed, while the till takes each letter', async () => {
    await toTheHostStep();
    const firstRequest = requests.at(-1);
    await press(onDisplay('birthday-host-name'));
    for (const key of ['Z', 'Z']) await press(letter(key));
    await afterTheTypingSettles();
    // The letters reached the till, and the till republished the form with them.
    expect(sent.at(-1)).toMatchObject({ hostName: 'Zz' });
    expect(birthdaySale.get()!.draft.hostName).toBe('Zz');
    expect((doc.cart as { form?: { hostName?: string } }).form?.hostName).toBe('Zz');
    // The same form: the same request, its keyboard still open under the name, the name kept.
    expect(requests.at(-1)).toBe(firstRequest);
    expect(keyboardUnder('birthday-host-name')).not.toBeNull();
    expect((onDisplay('birthday-host-name') as HTMLInputElement).value).toBe('Zz');
    // Typing goes on where it was.
    await press(letter('T'));
    await afterTheTypingSettles();
    // (Names read as names: a word carries on in lower case.)
    expect(birthdaySale.get()!.draft.hostName).toBe('Zzt');
    expect(keyboardUnder('birthday-host-name')).not.toBeNull();
  });

  it('a change of the guests on the till republishes the same form: the keyboard and the typing stay', async () => {
    await toTheHostStep();
    await press(onDisplay('birthday-host-name'));
    await press(letter('Z'));
    await act(async () => birthdaySale.update((s) => ({ ...s, draft: { ...s.draft, kidsText: '12' } })));
    expect((doc.cart as { kids?: number }).kids).toBe(12);
    expect(keyboardUnder('birthday-host-name')).not.toBeNull();
    expect((onDisplay('birthday-host-name') as HTMLInputElement).value).toBe('Z');
  });

  it('the last entry still wins: staff typing on the till shows on the screen once the family has moved on', async () => {
    await toTheHostStep();
    await press(onDisplay('birthday-host-name'));
    await press(letter('Z'));
    await afterTheTypingSettles();
    expect(birthdaySale.get()!.draft.hostName).toBe('Z');
    // The family moves to the child's name; staff then type the host's name on the till.
    await press(onDisplay('birthday-child-name'));
    await typeInto(tillHost.querySelector<HTMLInputElement>('#booking-host'), 'ZZ TEST Host');
    expect(birthdaySale.get()!.draft.hostName).toBe('ZZ TEST Host');
    expect((onDisplay('birthday-host-name') as HTMLInputElement).value).toBe('ZZ TEST Host');
    // The family types again on the name: their entry is the last, and the till takes it.
    await press(onDisplay('birthday-host-name'));
    await press(letter('Q'));
    await afterTheTypingSettles();
    expect(birthdaySale.get()!.draft.hostName).toBe('ZZ TEST Hostq');
  });
});
