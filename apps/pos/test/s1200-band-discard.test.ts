import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bandStateLine } from '@/lib/bandDiscard';

/**
 * SCRUM-1200 — DISCARD A BAND ISSUED BY MISTAKE: the screen's rules.
 *
 * A live band says nothing extra and offers Discard; a discarded band says who
 * discarded it, when and why; a band a refund stopped, or one replaced, says
 * so. "Discard band" sits beside reprint in History (desktop and handheld), in
 * the party's Arrivals block, and after a scan at the till; the confirmation
 * window says nothing is refunded. Every name here is invented test data.
 */

const at = () => '14:05';
const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('what a band row says', () => {
  it('a live band says nothing extra', () => {
    expect(bandStateLine({ status: 'active' }, at)).toBeNull();
    expect(bandStateLine({ status: 'active', discarded: null }, at)).toBeNull();
  });

  it('a discarded band names who, when and why', () => {
    const discarded = { at: '2026-12-09T07:05:00.000Z', byName: 'ZZ TEST Som', reason: 'issued twice' };
    expect(bandStateLine({ status: 'revoked', discarded }, at)).toBe('Discarded by ZZ TEST Som at 14:05 · issued twice');
    expect(bandStateLine({ status: 'revoked', discarded: { ...discarded, reason: null } }, at)).toBe(
      'Discarded by ZZ TEST Som at 14:05',
    );
  });

  it('a band stopped by a refund, or replaced, says it is no longer valid', () => {
    expect(bandStateLine({ status: 'revoked', discarded: null }, at)).toBe('No longer valid: stopped by a refund');
    expect(bandStateLine({ status: 'replaced' }, at)).toBe('No longer valid: replaced by a new band');
  });
});

describe('where Discard band sits', () => {
  it('beside the reprint history in History, on the counter and the handheld', () => {
    expect(source('components/history/SaleDetail.tsx')).toContain('<SaleBandDiscards bands={detail?.bands ?? []}');
    expect(source('components/mobile/history/MobileTransactionDetail.tsx')).toContain('<SaleBandDiscards bands={detail?.bands ?? []}');
  });

  it('in the party Arrivals block and after a scan at the till', () => {
    expect(source('components/parties/PartyArrivals.tsx')).toContain('<PartyArrivalBands bands={bands}');
    expect(source('components/parties/PartyDetail.tsx')).toContain("mayDiscardBands={can('pos:band:discard')}");
    expect(source('components/till/WristbandLookup.tsx')).toContain('<BandScanDiscard holder={holder} onDone={onClose} />');
  });

  it('the confirmation window names the band, takes a reason and says nothing is refunded', () => {
    const dialog = source('components/bands/BandDiscardDialog.tsx');
    expect(dialog).toContain('bandDiscardTitle(band)');
    expect(dialog).toContain('Reason (optional)');
    expect(dialog).toContain('BAND_DISCARD_NO_REFUND');
  });
});

describe('a discarded band on the till band lookup', () => {
  // The lookup's own actions from the gate rules and Add Drop-Off stay with the
  // band that can still be used: a discarded band offers none of them.
  const lookup = source('components/till/WristbandLookup.tsx');

  it('offers no Add Drop-Off: the button and the chooser need an active band', () => {
    expect(lookup).toContain("{holder.status === 'active' && holder.saleId && onAddDropOff &&");
    expect(bandStateLine({ status: 'revoked', discarded: { at: '2026-12-09T07:05:00.000Z', byName: null, reason: null } }, at)).not.toBeNull();
  });

  it('offers no Allow exit', () => {
    expect(lookup).toContain("{!holder.discarded && holder.kind === 'adult' && can('pos:gate:allow_exit') && <AllowExit");
  });

  it('offers no second discard, and says who discarded it instead', () => {
    const scan = source('components/till/BandScanDiscard.tsx');
    expect(scan).toContain("if (!holder.bandId || holder.status !== 'active' || !can('pos:band:discard')) return null;");
    expect(scan).toContain('if (holder.discarded) {');
  });
});
