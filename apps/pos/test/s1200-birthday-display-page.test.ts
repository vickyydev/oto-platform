import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BIRTHDAY_FORM_INTENT, type StationSessionDocument } from '@oto/shared';
vi.mock('react', async () => ({ ...await vi.importActual('react'), ...await import('./support/hooks') }));
vi.mock('@/i18n/LanguageContext', async () => {
  const actual = await vi.importActual<typeof import('@/i18n/LanguageContext')>('@/i18n/LanguageContext');
  return { ...actual, useLanguage: () => ({ lang: 'en', t: actual.tFor('en') }) };
});
const view = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/displaySession', () => ({ readTicketDisplayView: view.read }));
const mock = vi.hoisted(() => ({ session: vi.fn(), pairing: vi.fn(), start: vi.fn(), stream: vi.fn(), intent: vi.fn() }));
vi.mock('@/api/bridge', () => ({ displayBridgeApi: { session: mock.session, intent: mock.intent }, watchBridgeSnapshots: mock.stream }));
vi.mock('@/api/display', async () => ({ ...await vi.importActual('@/api/display'), displayApi: { pairing: mock.pairing, start: mock.start }, readDisplayCredential: () => 'a'.repeat(64), rememberDisplayCredential: () => true }));
import Display from '@/pages/Display';
import { BirthdayCustomerDisplay } from '@/components/display/BirthdayCustomerDisplay';
import { renderHook } from './support/hooks';
import { settle } from './support/fixtures';

/**
 * SCRUM-1200 — THE PAIRED DISPLAY PAGE PICKS THE BIRTHDAY BOOKING SCREEN.
 *
 * A document holding a birthday booking in its shape is drawn by the birthday
 * screens and never read as a ticket sale; one out of its shape, or with
 * anybody's member record beside it, falls back to the display's own idle
 * screen. The host form's entries go out as `display.birthday_form`, quietly.
 */

const KEY = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e6f';
const base: StationSessionDocument = { stationId: 'station', boxId: 'box', schemaVersion: 1, sequence: 5, stage: 'welcome', language: 'en', lease: null, takeoverCount: 0, updatedAt: '2026-12-09T00:00:00Z' };
const session = { station: { id: 'station', name: 'ZZ TEST counter', kind: 'till' }, device: { id: 'display', name: 'ZZ TEST screen' }, document: base };
const cart = (step: 'when' | 'host') => ({
  kind: 'birthday', supported: true, bookingKey: KEY, step,
  date: '2026-12-19', startTime: '14:00', endTime: '17:00', rateMode: 'weekend',
  package: { name: 'ZZ TEST package', priceSatang: 1_200_000 }, kids: 10, adults: 8,
  form: { hostName: '', phone: '', childName: '', guestOrdersPaidBy: null },
  summary: null, deposit: null, booked: null,
});
const booking = { ...base, stage: 'order' as const, cart: cart('when'), member: null, totals: null, payment: null, prompt: null };
const hostForm = { ...base, stage: 'input' as const, cart: cart('host'), member: null, totals: null, payment: null,
  prompt: { kind: 'birthday_form', requestId: 'form-1' } };

beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('React', React);
  view.read.mockReturnValue(null);
  mock.pairing.mockResolvedValue({ status: 'paired', station: session.station });
  mock.intent.mockImplementation(async (_station, _bearer, intent) => ({ document: { ...hostForm, sequence: intent.lastSeenSequence + 1 } }));
  mock.stream.mockImplementation((_id, handlers) => { listener = handlers; return vi.fn(); });
});
let listener: { onSnapshot: (document: StationSessionDocument) => void; onState: (value: boolean) => void; onFailure: (failure: unknown) => void };
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const mount = async (document: StationSessionDocument) => {
  mock.session.mockResolvedValue({ ...session, document });
  let tree: unknown;
  const hook = renderHook(() => { tree = Display(); });
  await settle();
  return { hook, tree: () => tree, text: () => JSON.stringify(tree) };
};

/** The birthday screen's element in the page's tree, if the page chose it. */
function birthdayElement(tree: unknown): { props: Record<string, unknown> } | null {
  if (!tree || typeof tree !== 'object') return null;
  const element = tree as { type?: unknown; props?: Record<string, unknown> };
  if (element.type === BirthdayCustomerDisplay && element.props) return element as { props: Record<string, unknown> };
  const children = element.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = birthdayElement(child);
    if (found) return found;
  }
  return null;
}

describe('SCRUM-1200: the display page and a birthday booking', () => {
  it('draws a booking in its shape with the birthday screens, never as a ticket sale', async () => {
    const page = await mount(booking as StationSessionDocument);
    const element = birthdayElement(page.tree());
    expect(element).not.toBeNull();
    expect(page.text()).toContain('ZZ TEST package');
    expect(page.text()).not.toContain('Welcome to OTO Park');
    expect(view.read).not.toHaveBeenCalled();
    page.hook.unmount();
  });

  it('falls back to its own screen for a booking out of its shape or with a member beside it', async () => {
    for (const changes of [{ member: { nickname: 'ZZ TEST member' } }, { stage: 'payment' }, { cart: { ...cart('when'), note: 'ZZ TEST note' } }]) {
      const page = await mount({ ...booking, ...changes } as StationSessionDocument);
      expect(birthdayElement(page.tree())).toBeNull();
      expect(page.text()).not.toContain('ZZ TEST package');
      expect(page.text()).not.toContain('ZZ TEST member');
      expect(page.text()).toContain('Welcome to OTO Park');
      page.hook.unmount();
    }
  });

  it('sends the family\'s entries on the host form as display.birthday_form', async () => {
    const page = await mount(hostForm as StationSessionDocument);
    const element = birthdayElement(page.tree());
    expect(element?.props.sequence).toBe(5);
    const sendEntries = element?.props.sendEntries as (requestId: string, entries: Record<string, unknown>) => boolean;
    expect(sendEntries('form-1', { hostName: 'ZZ TEST host' })).toBe(true);
    await settle();
    const sent = mock.intent.mock.calls.find(([, , intent]) => intent.type === BIRTHDAY_FORM_INTENT)?.[2];
    expect(sent?.payload).toEqual({ requestId: 'form-1', entries: { hostName: 'ZZ TEST host' } });
    expect(typeof sent?.actionId).toBe('string');
    page.hook.unmount();
  });

  it('ends the booking screen at once when the till moves on, with no booking value left', async () => {
    const page = await mount(booking as StationSessionDocument);
    expect(birthdayElement(page.tree())).not.toBeNull();
    listener.onSnapshot({ ...base, sequence: 6, stage: 'welcome', cart: null, member: null, totals: null, payment: null, prompt: null });
    await settle();
    expect(birthdayElement(page.tree())).toBeNull();
    expect(page.text()).not.toContain('ZZ TEST package');
    page.hook.unmount();
  });

  it('says a dropped line over the host form, not above it, so nothing under the family\'s finger moves', async () => {
    const page = await mount(hostForm as StationSessionDocument);
    listener.onSnapshot(hostForm as StationSessionDocument); listener.onState(true);
    mock.session.mockRejectedValue(new Error('offline'));
    listener.onState(false); listener.onFailure(new Error('dropped'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(page.text()).toContain('display-form-reconnecting');
    expect(page.text()).not.toContain('"className":"shrink-0 px-4 py-2 text-sm"');
    expect(birthdayElement(page.tree())).not.toBeNull();
    page.hook.unmount();
  });
});
