import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isFnbStation } from '@/lib/fnbStation';

/**
 * SCRUM-1239 — AN F&B STATION (owner, 11 Dec): a till whose "What it sells"
 * (Console → Devices → the station) has F&B ticked and Tickets not. It opens
 * on F&B and has no Tickets tab; a counter till is unchanged.
 */

const src = (file: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', file), 'utf8');

describe('SCRUM-1239: which station is an F&B station', () => {
  it('F&B without Tickets is one, with or without Drop-off or Parties', () => {
    expect(isFnbStation({ capabilities: ['fnb'] })).toBe(true);
    expect(isFnbStation({ capabilities: ['fnb', 'parties'] })).toBe(true);
    expect(isFnbStation({ capabilities: ['fnb', 'dropoff'] })).toBe(true);
  });

  it('a counter till is not: nothing ticked, Tickets ticked, no station at all', () => {
    expect(isFnbStation({ capabilities: [] })).toBe(false);
    expect(isFnbStation({})).toBe(false);
    expect(isFnbStation({ capabilities: ['tickets', 'fnb'] })).toBe(false);
    expect(isFnbStation({ capabilities: ['tickets'] })).toBe(false);
    expect(isFnbStation({ capabilities: ['parties'] })).toBe(false);
    expect(isFnbStation(null)).toBe(false);
  });

  it('the till opens F&B in place of Tickets, and its header draws no Tickets tab', () => {
    const app = src('App.tsx');
    expect(app).toContain('const fnbHome = !isMobile && location === "/" && isFnbStation(station);');
    expect(app).toContain('if (fnbHome) return <Redirect to="/order-station" replace />;');
    const header = src('components/shared/StationHeader.tsx');
    expect(header).toContain('const showTickets = !isFnbStation(useStation().station);');
    // The Focus strip draws its own; the top row's tabs are one list (SCRUM-1236, the "More" menu).
    expect(header.match(/\{showTickets && \(active === 'tickets'/g)).toHaveLength(1);
    expect(header).toContain("...(showTickets ? [{ key: 'tickets' as const, label: 'Tickets', href: '/' }] : []),");
  });
});
