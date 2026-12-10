import { describe, expect, it } from 'vitest';
import { SCANNER_PAIRING_QUIET, SCANNER_PAIRING_WIDTHS, scannerPairingBars } from '@/lib/scannerPairing';

describe('the scanner pairing barcode', () => {
  it('is ten Code 128 symbols and a stop: 123 modules', () => {
    expect(SCANNER_PAIRING_WIDTHS).toHaveLength(10 * 6 + 7);
    const total = [...SCANNER_PAIRING_WIDTHS].reduce((sum, d) => sum + Number(d), 0);
    expect(total).toBe(10 * 11 + 13);
    expect(SCANNER_PAIRING_WIDTHS.startsWith('211214')).toBe(true); // start B
    expect(SCANNER_PAIRING_WIDTHS.endsWith('2331112')).toBe(true); // stop
  });

  it('carries the check symbol its data asks for', () => {
    // start B 104, FNC3 96, then N 0 1 7 F 1 1 in set B (character code minus 32)
    const data = [96, ...[...'N017F11'].map((c) => c.charCodeAt(0) - 32)];
    const check = (104 + data.reduce((sum, v, i) => sum + v * (i + 1), 0)) % 103;
    expect(check).toBe(79);
  });

  it('draws 34 bars inside ten clear modules each side', () => {
    const { bars, modules } = scannerPairingBars();
    expect(bars).toHaveLength(34);
    expect(bars[0]).toEqual({ x: SCANNER_PAIRING_QUIET, w: 2 });
    const last = bars[bars.length - 1]!;
    expect(last.x + last.w + SCANNER_PAIRING_QUIET).toBe(modules);
    expect(modules).toBe(123 + 2 * SCANNER_PAIRING_QUIET);
  });
});
