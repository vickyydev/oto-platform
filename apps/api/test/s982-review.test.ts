import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Cross-screen landing pins complement POS runtime recovery tests and the
// disposable two-account browser test. No platform money behavior is changed.
const root = resolve(import.meta.dirname, '../../..');
const screens = ['pages/Till.tsx', 'components/mobile/MobileTill.tsx', 'pages/OrderStation.tsx',
  'pages/MerchStation.tsx', 'components/mobile/order-station/MobileOrderStation.tsx'];
describe('SCRUM-982 adversarial review: a kept charge cannot become another order', () => {
  for (const screen of screens) {
    const source = readFileSync(resolve(root, 'apps/pos/src', screen), 'utf8');
    it(`HIGH: ${screen} supplies its existing sale to payment recovery before collection`, () => {
      if (screen === 'pages/MerchStation.tsx') {
        expect(source).toContain('resumeSaleId: recovered?.id ?? recordedPayments.resumeSaleId(saleWriter.committed, paymentScope)');
        expect(source).toContain("active: stage === 'payment' && recoveryInScope");
        expect(source).toContain('paused: locked || !recoveryInScope');
      } else {
        expect(source).toMatch(/resumeSaleId: (?:resumed\?\.saleId \?\? )?recordedPayments\.resumeSaleId\(saleWriter\.committed, paymentScope\)/);
      }
      expect(source).toMatch(/recordedPayments\.replay\(saleWriter\.committed, (?:scope|paymentScope)\)/);
      expect(source).toMatch(/recordedPayments\.record\((?:scope|paymentScope), \(\) => saleWriter\.commit\(/);
    });
    it(`HIGH: ${screen} keeps late preparation behind scope and lock guards`, () => {
      const start = source.indexOf('const existing = recordedPayments.replay(');
      expect(start).toBeGreaterThan(0);
      if (screen === 'pages/MerchStation.tsx') {
        const preparation = source.slice(source.indexOf('const recordSaleOnPlatform ='), start);
        const beforeRecovered = preparation.split('if (recovered) {')[0];
        expect(beforeRecovered).toContain('if (staffLocked.current || saleEpochRef.current !== epoch || !paymentContextCurrent()) return');
        expect(preparation).toMatch(/if \(recovered\) \{\s*if \(!recoveryInScope \|\| recovered\.stationId !== saleIdentity\?\.stationId \|\| saleWriter\.committed\?\.id !== recovered\.id\) \{\s*return \{ ok: false,/);
        expect(preparation).toContain('saleId: recovered.id, replay: true');
        return;
      }
      expect(source.slice(start - 450, start)).toContain('staffLocked.current');
      expect(source.slice(start - 450, start)).toContain('epoch');
    });
  }
  it('HIGH: all three item screens refresh their payment callback when B continues', () => {
    for (const screen of screens.slice(2)) {
      const source = readFileSync(resolve(root, 'apps/pos/src', screen), 'utf8');
      expect(source).not.toContain("stage === 'payment' && paymentSnapshotRef.current?.epoch !== paymentEpoch");
      expect(source).toContain('paymentOrderIdentity(');
    }
  });
});
