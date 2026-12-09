import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { ConsentCapture } from '@/components/till/ConsentCapture';
import type { SupervisedSlot } from '@/components/till/SupervisionGate';
import { DICTIONARY } from '@/i18n/dictionary';
import { supervisionIncluded } from '@/lib/campaigns';
import type { SupervisionPolicy, TicketType } from '@/types';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')), useId: () => 'zz-w15' }));
vi.mock('@/i18n/LanguageContext', () => ({
  useLanguage: () => ({ lang: 'en', t: (key: string, vars?: Record<string, string | number>) => vars ? `${key}:${Object.values(vars).join(',')}` : key }),
  tFor: () => (key: string, vars?: Record<string, string | number>) => vars ? `${key}:${Object.values(vars).join(',')}` : key,
}));
beforeEach(() => { vi.stubGlobal('React', React); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/**
 * A GOLDEN TICKET'S CHILD LEFT WITH US has the Nanny or Drop-Off included, so
 * the Drop-Off form on the till ("Edit details" and the till's own customer
 * half) says "included with the ticket", never a price per hour. A paid
 * Drop-Off or Nanny still quotes its fee. Invented test data.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join('') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const campaign = (goldenOption: 'child_adult' | 'child_dropoff'): TicketCampaign => ({
  name: 'ZZ TEST Golden Ticket Entry', mode: 'standard', validFrom: null, validUntil: null,
  voucherRequired: true, fixedTier: null, goldenOption,
});
const GOLDEN_DROP = { id: 'zz-golden-drop', name: 'ZZ TEST Golden Child + Drop-Off', hours: 8,
  prices: { tourist: { weekday: 0, weekend: 0 } }, campaign: campaign('child_dropoff') } as unknown as TicketType;
const PLAY = { id: 'zz-play', name: 'ZZ TEST Play 2h', hours: 2, prices: { tourist: { weekday: 500, weekend: 500 } } } as unknown as TicketType;

const slot = (ticketType: TicketType): SupervisedSlot => ({
  id: 'zz-kid', sourceLineId: 'zz-line', ticketType, name: 'ZZ TEST Kid', age: '3', waived: false,
  allergiesMedical: '', foodRestrictions: '', mayOrderFood: false,
});
const policy: SupervisionPolicy = {
  bands: [{ id: 'b', label: 'All', minAge: 0, maxAge: null, requirement: 'nanny' }],
  siblingWaiver: { enabled: false, guardianMinAge: 18, waivableRequirement: 'drop_off', staffOnly: true },
  confirmations: [],
};

const noteOf = (ticketType: TicketType): string => {
  const view = renderHook((now: SupervisedSlot) => ConsentCapture({
    slots: [now], parentName: 'ZZ TEST Parent', consentAck: false, policy, parentPhone: '', parentContactMethod: 'whatsapp',
    onParentPhoneChange: () => undefined, onParentContactMethodChange: () => undefined, onParentNameChange: () => undefined,
    onConsentAckChange: () => undefined, onUpdateChild: () => undefined,
    acknowledgedConfirmationIds: [], onToggleConfirmation: () => undefined, staffScreen: true, ticksReadOnly: true,
  } as never), slot(ticketType));
  const note = elements(view.result.current).find((node) => node.props['data-testid'] === 'consent-requirement-note');
  return note ? words(note) : '';
};

describe('W15 — a Golden Ticket child left with us: supervision included', () => {
  it('the Golden Ticket child left with us reads "included with the ticket", no hourly price', () => {
    expect(supervisionIncluded(GOLDEN_DROP)).toBe(true);
    const note = noteOf(GOLDEN_DROP);
    expect(note).toBe('superviseConsent.requiredIncluded');
    expect(note).not.toContain('requiredNannyRate');
    expect(DICTIONARY['superviseConsent.requiredIncluded']?.en).toBe('Required for this age — included with the ticket');
  });

  it('a paid ticket still quotes the Nanny by the hour', () => {
    expect(supervisionIncluded(PLAY)).toBe(false);
    expect(noteOf(PLAY)).toMatch(/^superviseConsent\.requiredNannyRate:/);
  });
});
