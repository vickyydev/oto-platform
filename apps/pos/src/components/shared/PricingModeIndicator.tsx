import { useEffect, useState } from 'react';
import { CalendarDays, Sun } from 'lucide-react';
import { setBranchRateMode, todayRateMode } from '@/lib/pricingMode';
import { useBranch } from '@/branch/BranchContext';
import { catalogApi } from '@/api/platform';
import type { RateModeResult } from '@/lib/pricingMode';

/**
 * Small always-visible chip naming today's active pricing mode + reason
 * ("Weekend pricing — Songkran" / "Weekend pricing" / "Weekday pricing").
 *
 * Sprint 1 rebuild (SCRUM-36): the chip is driven by the API pricing
 * resolver for today's date at the active branch; the local ported
 * computation stays as the fallback while the fetch is in flight (its
 * holiday data is hydrated from the same API, so the two agree).
 *
 * SCRUM-229: each answer is also handed to the cart's resolver
 * (`setBranchRateMode`), so the chip and the price the till charges are the
 * same answer rather than two computations that happened to agree. This poll
 * is what keeps that answer live — a minute apart, so a day or holiday
 * rollover reaches the prices as quickly as it reaches the chip.
 *
 * SCRUM-1213 — the till's top row no longer draws the chip, but it still runs
 * the poll (`usePricingModeAnswer`) on every staff page, so the prices stay
 * live. The words are shown in the Settings window ("Pricing today") and as a
 * small pill where a ticket is being chosen (`PricingModePill`).
 */
export function usePricingModeAnswer(): RateModeResult {
  const { branch } = useBranch();
  const [remote, setRemote] = useState<RateModeResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRemote(null);
    // The answer is NOT cleared here. This header mounts on every page, so
    // clearing on mount would drop the cart back onto the device's clock for
    // the length of a fetch on every navigation. A branch switch re-hydrates
    // the catalog (BranchContext → loadCatalogFromApi), which sets both the
    // branch timezone and a fresh answer, and the poll below re-aims at the
    // new branch's id in the same tick.
    if (!branch?.apiId) return;
    const load = () =>
      catalogApi
        .pricingMode(branch.apiId!)
        .then((r) => {
          if (cancelled) return;
          setBranchRateMode(r);
          setRemote({ mode: r.mode, reason: r.reason, overrideName: r.overrideName });
        })
        .catch(() => {});
    load();
    const timer = window.setInterval(load, 60_000); // day/holiday rollovers
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [branch?.apiId]);

  return remote ?? todayRateMode();
}

/**
 * The chip itself. `words` 'always' shows the reason at every width (the
 * Settings window, the ticket screens); 'xl' keeps the header's old rule of
 * the icon alone below xl.
 */
export function PricingModeChip({ answer, words = 'xl' }: { answer: RateModeResult; words?: 'xl' | 'always' }) {
  const { mode, reason, overrideName } = answer;
  const isWeekend = mode === 'weekend';
  return (
    <span
      title={reason}
      data-testid="pricing-mode"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
        isWeekend
          ? 'bg-amber-500/15 text-amber-500'
          : 'bg-foreground/5 text-foreground/50'
      }`}
    >
      {overrideName ? <CalendarDays className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
      {/* The words from xl (SCRUM-505): below it the header's labels drop to
          their icons so the tabs keep their room (see `StationHeader`). The
          colour and the icon still tell weekend and holiday from weekday, and
          the tooltip carries the words. This chip is drawn only in the station
          header (768px and up), so the prototype's `sm:` never hid anything. */}
      <span className={words === 'always' ? undefined : 'sr-only xl:not-sr-only'}>{reason}</span>
    </span>
  );
}

export function PricingModeIndicator() {
  return <PricingModeChip answer={usePricingModeAnswer()} />;
}

/**
 * SCRUM-1213 — "Weekday pricing" / "Weekend pricing" stays visible where a
 * price is being chosen. It reads the answer the top row's poll last handed
 * the cart (`todayRateMode`), so it never disagrees with the price charged,
 * and looks again each minute.
 */
export function PricingModePill() {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return <PricingModeChip answer={todayRateMode()} words="always" />;
}
