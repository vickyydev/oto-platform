import { useEffect, useMemo, useState } from 'react';
import { ApiError, NetworkError, isMissingRoute } from '@/api/client';
import { mergeLookup, lookupSales, parseHistorySearch, type HistorySearch, type HistoryTxn } from '@/api/history';

/**
 * HISTORY'S SEARCH BOX, ASKING THE PLATFORM — S2-11 (SCRUM-208).
 *
 * The box filters the day's rows as it always did. When what was typed (or
 * scanned — a scanner that types into the box reads the band's QR) is a band
 * code or a phone number (`parseHistorySearch`), the platform is asked too,
 * through `GET /sales/lookup`, and its finds join the rows on screen: a band
 * sold yesterday, a member's sales on any day. Asked once the typing pauses,
 * so a phone number is not looked up digit by digit.
 */

/**
 * What History's search box says while it is empty.
 *
 * SCRUM-959 — it named everything the box finds ("Search by name, receipt
 * number, bracelet, phone, operator, amount…", 525px of text), in a field the
 * trading-day control (SCRUM-238) leaves 346px at a desk window of 1280 or
 * more and 298px at 1024, so it read "…bracelet, p" (staging's 14f). The
 * prototype's own words ("Search by name, order number, operator, amount…",
 * 386px) are cut there too. These fit at every desk width; the box still
 * finds a phone, an operator or an amount typed into it, and the phone and
 * the bracelet have their own buttons beside it.
 */
export const HISTORY_SEARCH_PLACEHOLDER = 'Search by name, receipt, bracelet…';

/** Why the lookup could not answer, in the words the rest of History uses. */
export function explainLookup(err: unknown, by: 'band' | 'phone' | 'receipt'): string {
  const subject = by === 'band' ? 'a bracelet' : by === 'receipt' ? 'a receipt number' : 'a phone number';
  if (err instanceof NetworkError) {
    return `No connection to the platform, so ${subject} cannot be looked up here.`;
  }
  if (isMissingRoute(err)) {
    return `This deployment cannot look a sale up by ${subject} yet (S2-11).`;
  }
  return err instanceof ApiError ? err.message : `${subject[0]!.toUpperCase()}${subject.slice(1)} could not be looked up.`;
}

export interface SearchLookup {
  search: HistorySearch | { kind: 'receipt'; receipt: string };
  relatedSales: HistoryTxn[];
  /** True while a band or phone is being asked about. */
  pending: boolean;
  /** The sales found; null when nothing was asked or the ask failed. */
  sales: HistoryTxn[] | null;
  error: string | null;
}

/** How long the typing has to pause before the platform is asked. */
export const LOOKUP_PAUSE_MS = 350;

/**
 * The lookup for what is in the search box. `version` asks again without the
 * box changing — after a refund here, say, when the rows found are stale.
 */
export function useSearchLookup(query: string, branchId: string | null, version = 0): SearchLookup {
  const search = useMemo(() => {
    const parsed = parseHistorySearch(query);
    const receipt = query.trim().toUpperCase();
    return parsed.kind === 'text' && /^[A-Z0-9]+(?:-[A-Z0-9]+)*-\d{6,}$/.test(receipt)
      ? { kind: 'receipt' as const, receipt } : parsed;
  }, [query]);
  const key =
    search.kind === 'band' ? `band:${search.code}` : search.kind === 'phone' ? `phone:${search.phone}` : search.kind === 'receipt' ? `receipt:${search.receipt}` : '';
  const [answer, setAnswer] = useState<{ key: string; sales: HistoryTxn[] | null; relatedSales: HistoryTxn[]; error: string | null }>({
    key: '',
    sales: null,
    relatedSales: [],
    error: null,
  });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const cut = key.indexOf(':');
    const by = key.slice(0, cut) as 'band' | 'phone' | 'receipt';
    const value = key.slice(cut + 1);
    const tag = `${branchId}/${key}#${version}`;
    const timer = setTimeout(() => {
      const byValue = by === 'band' ? { band: value } : by === 'receipt' ? { receipt: value } : { phone: value };
      const lookups = [lookupSales(branchId, byValue, 50, true)];
      // A printed numeric short band code can also be a till receipt number.
      if (by === 'band' && /-\d{6,}$/.test(value)) lookups.push(lookupSales(branchId, { receipt: value }, 50, true));
      Promise.all(lookups)
        .then(results => {
          if (!cancelled) setAnswer({ key: tag, sales: mergeLookup([], results.flatMap(result => result.sales)),
            relatedSales: results.flatMap(result => result.relatedSales ?? []), error: null });
        })
        .catch((err: unknown) => {
          if (!cancelled) setAnswer({ key: tag, sales: null, relatedSales: [], error: explainLookup(err, by) });
        });
    }, LOOKUP_PAUSE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, branchId, version]);

  const current = key !== '' && answer.key === `${branchId}/${key}#${version}`;
  return {
    search,
    pending: key !== '' && !current,
    sales: current ? answer.sales : null,
    relatedSales: current ? answer.relatedSales : [],
    error: current ? answer.error : null,
  };
}
