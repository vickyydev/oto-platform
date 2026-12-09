import { describe, expect, it } from 'vitest';
import { apiPackageToTicketType, ticketTypeToApiBody } from '../src/lifted/api/mappers';
import type { ApiTicketPackage } from '../src/lifted/api/platform';
import type { TicketType } from '../src/lifted/model/types';

/**
 * SCRUM-1203 — the ticket editor reads and writes a ticket's switch and its
 * campaign; a ticket the editor knows nothing of those for writes neither, so
 * the stored values stay as they are.
 */
const stored = (over: Partial<ApiTicketPackage> = {}): ApiTicketPackage => ({
  id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  operatorId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c',
  branchId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d',
  name: 'Emirates 2 Hours',
  description: null,
  durationLabel: '2 Hours',
  hours: 2,
  prices: { tourist: { weekday: 35000, weekend: 35000 } },
  tierPricing: null,
  adultRules: null,
  freebies: null,
  creditRule: null,
  gateAccess: true,
  translations: null,
  active: false,
  campaign: {
    name: 'Emirates Campaign', mode: 'standard', validFrom: null, validUntil: '2026-12-31',
    voucherRequired: false, fixedTier: null, goldenOption: null,
  },
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
  archivedAt: null,
  ...over,
});

describe('SCRUM-1203 — the ticket editor carries the switch and the campaign', () => {
  it('reads both off the stored ticket and writes them back', () => {
    const ticket = apiPackageToTicketType(stored());
    expect(ticket.active).toBe(false);
    expect(ticket.campaign).toMatchObject({ name: 'Emirates Campaign', validUntil: '2026-12-31' });
    const body = ticketTypeToApiBody(ticket);
    expect(body.active).toBe(false);
    expect(body.campaign).toMatchObject({ name: 'Emirates Campaign', mode: 'standard' });
  });

  it('a regular ticket reads with no campaign', () => {
    const ticket = apiPackageToTicketType(stored({ campaign: null, active: true }));
    expect(ticket.campaign).toBeNull();
    expect(ticketTypeToApiBody(ticket)).toMatchObject({ active: true, campaign: null });
  });

  it('a ticket that does not say leaves the stored switch and campaign alone', () => {
    const { active: _a, campaign: _c, ...rest } = apiPackageToTicketType(stored());
    const body = ticketTypeToApiBody(rest as TicketType);
    expect(body).not.toHaveProperty('active');
    expect(body).not.toHaveProperty('campaign');
  });
});
