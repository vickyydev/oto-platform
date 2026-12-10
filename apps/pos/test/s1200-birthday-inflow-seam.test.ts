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
// A platform till: the deposit's own check (`partyWriteBlocker`) asks for a station id in its shape.
const TILL_STATION = '0193f9a0-0000-7000-8000-000000000051';
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: TILL_STATION } }) }));
vi.mock('@/lib/lane', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/lane')>()), currentLane: () => 'platform' }));

// --- The deposit's QR: the gateway's side, invented -----------------------------------------
// Opening the QR records nothing (`startPartyDepositTenderOnPlatform`); the deposit is
// recorded on the platform when the gateway confirms, and read back under the same ids
// (`takePartyDepositOnPlatform`). The attempt is read while it waits (`paymentsApi.read`).
const QR_ATTEMPT = '0193f9a0-0000-7000-8000-0000000000a1';
type AttemptStatus = 'created' | 'approved' | 'cancelled';
const attemptOf = (status: AttemptStatus) => ({
  id: QR_ATTEMPT, saleId: null, method: 'qr', provider: 'simulator', status, amountSatang: 200_000, tenderedSatang: null,
  changeSatang: null, terminalRef: null, tid: null, approvalCode: null, last4: null, invoiceNo: 'ZZTEST0001', tranRef: 'ZZTEST',
  actionId: 'party-deposit:x', offline: false, paidAt: status === 'approved' ? '2099-12-10T00:01:00.000Z' : null, createdAt: '2099-12-10T00:00:00.000Z',
});
const qrAnswer = (status: AttemptStatus) => ({
  route: 'gateway' as const, attempt: attemptOf(status), replayed: false, outstandingSatang: 200_000,
  qrPayload: 'ZZTESTQRPAYLOAD', qrImageUrl: null, expiresAt: '2099-12-10T00:20:00.000Z', expiryTimerMs: null,
});
let gateway: AttemptStatus = 'created';
const startQr = vi.fn(async (_args: { amount: number; shownDeposit: number; ids: { id: string; actionId: string } }) => ({ ok: true as const, answer: qrAnswer('created') }));
const recordDeposit = vi.fn(async (args: { amount: number; ids: { id: string; actionId: string } }) => ({
  ok: true as const, party: {}, answer: { deposit: { amountSatang: args.amount * 100 }, edit: null },
}));
const readAttempt = vi.fn(async () => ({ ...qrAnswer(gateway), deviceLabel: null }));
const cancelAttempt = vi.fn(async () => {
  gateway = 'cancelled';
  return { attempt: attemptOf('cancelled'), replayed: false, outstandingSatang: null };
});
vi.mock('@/api/parties', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/parties')>()),
  startPartyDepositTenderOnPlatform: startQr,
  takePartyDepositOnPlatform: recordDeposit,
}));
vi.mock('@/api/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/payments')>();
  return { ...actual, paymentsApi: { ...actual.paymentsApi, read: readAttempt, cancel: cancelAttempt } };
});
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

/** The staff lock, as the till page has it: the hand-over is kept above it, every screen under it unmounts. */
let locked = false;
const lockListeners = new Set<() => void>();
const lock = { subscribe: (l: () => void) => (lockListeners.add(l), () => lockListeners.delete(l)), get: () => locked };
const setLocked = (next: boolean) => act(() => {
  locked = next;
  for (const l of lockListeners) l();
});

function TillSide() {
  const sale = useBirthdaySale();
  useBirthdayDisplay(handover, sale);
  const isLocked = useSyncExternalStore(lock.subscribe, lock.get, lock.get);
  if (isLocked) return null;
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
  locked = false;
  gateway = 'created';
  sent.length = 0;
  book.mockClear();
  startQr.mockClear();
  recordDeposit.mockClear();
  readAttempt.mockClear();
  cancelAttempt.mockClear();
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
    // SCRUM-1218 — who pays for what guests order is no longer asked on the screen.
    expect(onDisplay('birthday-payer-host_pays')).toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    // What the family entered reaches the till, in one cumulative send.
    expect(sent.at(-1)).toMatchObject({ hostName: 'ZZ TEST Family', childName: 'ZZ TEST Child' });
    expect(tillField('booking-host')!.value).toBe('ZZ TEST Family');
    expect(tillField('booking-child')!.value).toBe('ZZ TEST Child');
    expect(tillField('booking-phone')!.value).toContain('812345678');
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

  // --- The deposit by QR in the Booked step --------------------------------------------------

  /** Through to the Booked step, then "Take deposit now" with ฿2,000 by QR, frozen: nothing sent yet. */
  async function bookAndFreezeQrDeposit() {
    await openAndChooseThroughPackage();
    await press(inTill('birthday-next'));
    await act(async () => birthdaySale.update((s) => ({
      ...s,
      draft: { ...s.draft, hostName: 'ZZ TEST Host', phone: '0812345678', kidsText: '10', adultsText: '2', guestOrdersPaidBy: 'host_pays' },
    })));
    await press(inTill('birthday-next'));
    await press(inTill('birthday-save'));
    await settle();
    expect(inTill('booking-label')!.textContent).toBe('Pending deposit');
    await press(inTill('birthday-take-deposit'));
    // QR first, then the deposit window's other methods.
    const step = inTill('birthday-deposit-step')!;
    const methods = [...step.querySelectorAll('.grid button')].map((b) => b.textContent?.trim());
    expect(methods[0]).toBe('PromptPay');
    expect(methods).toEqual(expect.arrayContaining(['Cash', 'Card']));
    await typeInto(tillField('birthday-deposit-amount'), '2000');
    await press([...step.querySelectorAll('.grid button')].find((b) => b.textContent?.trim() === 'PromptPay') ?? null);
    await press(inTill('birthday-deposit-take'));
    expect(inTill('birthday-deposit-qr')).not.toBeNull();
    // Nothing is opened, nothing recorded, on that press: the display waits at the deposit choice.
    expect(startQr).not.toHaveBeenCalled();
    expect(recordDeposit).not.toHaveBeenCalled();
    expect(doc.payment ?? null).toBeNull();
  }

  const waitForPoll = () => act(async () => { await new Promise((r) => setTimeout(r, 1700)); });

  it('QR first: the display shows the QR while it waits, and one deposit is recorded only when the gateway confirms', async () => {
    await bookAndFreezeQrDeposit();
    await press(inTill('party-deposit-qr-show'));
    await settle();
    // The QR is opened for the amount staff entered, against the deposit shown; nothing is recorded.
    expect(startQr).toHaveBeenCalledTimes(1);
    expect(startQr.mock.calls[0]![0]).toMatchObject({ amount: 2000, shownDeposit: 0 });
    expect(recordDeposit).not.toHaveBeenCalled();
    // The display: the deposit step, its payment with the QR and the amount.
    expect(doc.stage).toBe('payment');
    expect(doc.payment).toMatchObject({ amountSatang: 200_000, qrPayload: 'ZZTESTQRPAYLOAD', status: 'pending' });
    expect(onDisplay('birthday-deposit-qr')).not.toBeNull();
    expect(displayHost.textContent).toContain('฿2000');
    // Staff cannot leave a waiting QR.
    expect((inTill('birthday-done') as HTMLButtonElement).disabled).toBe(true);

    // Still waiting on the next read: nothing recorded.
    await waitForPoll();
    expect(recordDeposit).not.toHaveBeenCalled();

    // The gateway confirms: the deposit is read back once, under the ids the QR was opened with.
    gateway = 'approved';
    await waitForPoll();
    await settle();
    expect(recordDeposit).toHaveBeenCalledTimes(1);
    expect(recordDeposit.mock.calls[0]![0].ids).toEqual(startQr.mock.calls[0]![0].ids);
    // The Booked step shows it as it shows a cash deposit: recorded, Paid, the label Confirmed.
    expect(inTill('birthday-deposit-step')!.textContent).toContain('Deposit recorded');
    expect(inTill('booking-label')!.textContent).toBe('Confirmed');
    expect(birthdaySale.get()!.deposit).toMatchObject({ stage: 'done', recordedBaht: 2000, lastBaht: 2000, qrIds: null, qrPayment: null });
    // The display: "Deposit received", and the QR's payment is gone from the document.
    expect(onDisplay('birthday-deposit-received')).not.toBeNull();
    expect(doc.payment ?? null).toBeNull();
    // More reads record nothing more.
    await waitForPoll();
    expect(recordDeposit).toHaveBeenCalledTimes(1);
  }, 20_000);

  it('a cancelled QR records nothing and the display goes back to the deposit choice', async () => {
    await bookAndFreezeQrDeposit();
    await press(inTill('party-deposit-qr-show'));
    await settle();
    expect(doc.payment).toMatchObject({ qrPayload: 'ZZTESTQRPAYLOAD' });
    expect(inTill('party-deposit-qr-back')!.textContent).toContain('Cancel QR');
    await press(inTill('party-deposit-qr-back'));
    await settle();
    expect(cancelAttempt).toHaveBeenCalledTimes(1);
    expect(recordDeposit).not.toHaveBeenCalled();
    expect(doc.payment ?? null).toBeNull();
    expect((doc.cart as { deposit?: { status?: string } }).deposit?.status).toBe('choosing');
    expect(onDisplay('birthday-deposit-qr')).toBeNull();
    expect(birthdaySale.get()!.deposit).toMatchObject({ recordedBaht: 0, qrIds: null, qrPayment: null });
  }, 20_000);

  it('an expired QR records nothing and the display goes back to the deposit choice', async () => {
    await bookAndFreezeQrDeposit();
    await press(inTill('party-deposit-qr-show'));
    await settle();
    // The QR's time runs out: the gateway closes the attempt with no money.
    gateway = 'cancelled';
    await waitForPoll();
    await settle();
    expect(recordDeposit).not.toHaveBeenCalled();
    expect(doc.payment ?? null).toBeNull();
    expect((doc.cart as { deposit?: { status?: string } }).deposit?.status).toBe('choosing');
    expect(birthdaySale.get()!.deposit).toMatchObject({ recordedBaht: 0, qrIds: null });
    expect(inTill('booking-label')!.textContent).toBe('Pending deposit');
  }, 20_000);

  it('a lock during a waiting QR: the same QR comes back under the same ids and its money is recorded once', async () => {
    await bookAndFreezeQrDeposit();
    await press(inTill('party-deposit-qr-show'));
    await settle();
    const opened = startQr.mock.calls[0]![0].ids;
    expect(birthdaySale.get()!.deposit.qrIds).toEqual(opened);
    // Locked: the screen goes, the booking and the QR's ids stay; the family pays meanwhile.
    await setLocked(true);
    expect(inTill('birthday-deposit-step')).toBeNull();
    gateway = 'approved';
    await setLocked(false);
    await settle();
    // Back: the same press again, the same request; nothing was recorded by the press.
    expect(startQr).toHaveBeenCalledTimes(2);
    expect(startQr.mock.calls[1]![0].ids).toEqual(opened);
    await waitForPoll();
    await settle();
    expect(recordDeposit).toHaveBeenCalledTimes(1);
    expect(recordDeposit.mock.calls[0]![0].ids).toEqual(opened);
    expect(birthdaySale.get()!.deposit).toMatchObject({ stage: 'done', recordedBaht: 2000 });
  }, 20_000);
});
