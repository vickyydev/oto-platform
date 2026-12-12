import { resolveSupervisionOutcome } from '@/lib/supervision';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NannyHoursSelect } from '@/components/till/NannyHoursSelect';
import { computeNannyGroups, makeDropOffLine, normalizeDropOffFees, resolveDropOffPricing } from '@/lib/dropoff';
import { getDropOffPricing, getTicketTypes } from '@/mockApi';
import type { CheckIn } from '@/types';

beforeEach(() => { vi.stubGlobal('React', React); });

describe('nanny care on a ticket', () => {
  it('keeps the full consent and photo flow when a family chooses care above the minimum', () => {
    for (const base of ['none', 'drop_off', 'nanny'] as const) {
      expect(resolveSupervisionOutcome(base, false, false, true)).toEqual({ effective: 'nanny', service: 'nanny', needsConsent: true });
    }
    expect(resolveSupervisionOutcome('nanny', false, false).service).toBe('nanny');
    expect(resolveSupervisionOutcome('none', false, false).service).toBeNull();
  });

  it.each([1, 2, 8])('offers each whole hour up to the %i-hour admission', (hours) => {
    const markup = renderToStaticMarkup(React.createElement(NannyHoursSelect, {
      ticketHours: hours, fullDayHours: 8, value: hours, onChange: () => undefined,
    }));
    const choices = Array.from(markup.matchAll(/<option value="(\d+)"/g), match => Number(match[1]));
    expect(choices).toEqual(Array.from({ length: hours }, (_, index) => index + 1));
  });

  it('charges the shared nanny once for the longest care booking and keeps both full-day admissions', () => {
    const pricing = { ...resolveDropOffPricing(getDropOffPricing(), 'weekday'), nannyHourlyRateTHB: 330 };
    const ticket = getTicketTypes().find(t => t.hours === 8)!;
    const lines = [3, 4].map(hours => {
      const ci = { id: `stay-${hours}`, registrationId: 'family', childName: 'ZZ TEST Child', childAge: 2 } as CheckIn;
      const line = makeDropOffLine({ ci, ticket, tier: 'tourist', service: 'nanny', lengthChosen: true,
        nannyId: 'same-nanny', pricing });
      return { ...line, dropOff: { ...line.dropOff!, nannyHours: hours } };
    });
    const priced = normalizeDropOffFees(lines, pricing);
    expect(priced.map(line => [line.ticketType.hours, line.dropOff!.hours, line.dropOff!.serviceFeeTHB]))
      .toEqual([[8, 3, 0], [8, 4, 1320]]);
    expect(computeNannyGroups(priced, pricing)).toMatchObject([{ hours: 4, fee: 1320 }]);
    const [single] = normalizeDropOffFees([lines[0]!], pricing);
    expect(single!.dropOff!.serviceFeeTHB).toBe(990);
    const shorterTicket = getTicketTypes().find(t => t.hours === 2)!;
    const [shorter] = normalizeDropOffFees([{ ...lines[1]!, ticketType: shorterTicket }], pricing);
    expect(shorter!.dropOff).toMatchObject({ hours: 2, nannyHours: 2, serviceFeeTHB: 660 });
  });
});
