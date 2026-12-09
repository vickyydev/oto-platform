import { useCallback, useEffect, useRef, useState } from 'react';
import { PartyPopper, Ban } from 'lucide-react';
import { PARTY_ORDER_PAYER_WORDS, newId, type PartyBandAnswer, type PartyOrderPayer } from '@oto/shared';
import { resolvePartyBand } from '@/api/partyGuestOrders';
import type { Wristband } from '@/types';

/**
 * SCRUM-1200 (wave 2) — A PARTY WRISTBAND AT THE FOOD COUNTER.
 *
 * The band on the order is looked up as a party band. A party band shows the
 * party's booking number and time and who pays by default (the host's answer
 * at booking); staff may switch this one order the other way before it is
 * placed. A band of no party changes nothing; a band no longer active or a
 * party cancelled or completed is shown in plain words and the order is an
 * ordinary one. At the shop (`hostPays: false`) there is no switch: the guest
 * pays there and the sale is linked to the party.
 */

type PartyHit = Extract<PartyBandAnswer, { status: 'party' }>;
type PartyRefusal = Extract<PartyBandAnswer, { status: 'refused' }>;

export interface PartyOrderState {
  /** The party the band on this order belongs to, when it is one that can take orders. */
  party: PartyHit | null;
  refusal: PartyRefusal | null;
  /** Who pays for THIS order: the host's default until staff switch it. */
  payer: PartyOrderPayer;
  setPayer: (payer: PartyOrderPayer) => void;
  /** The order goes on the party bill instead of being paid at the counter. */
  chargesToParty: boolean;
  /** The ids of one press of "charge to the party", kept for its retry. */
  chargeIds: () => { id: string; actionId: string };
  /** A definite answer: the next press is a new one. */
  forgetChargeIds: () => void;
  /**
   * Whether this station can put an order on the party bill. The shop cannot:
   * a charge on the bill moves no stock, so a shop order is always the
   * guest's own paid sale, linked to the party.
   */
  hostPaysHere: boolean;
}

/**
 * The party behind the band on the order, by its code. Null code: no band,
 * nothing looked up. `hostPays: false` (the shop): every order is the guest's.
 */
export function usePartyOrder(branchId: string | null, code: string | null, opts: { hostPays?: boolean } = {}): PartyOrderState {
  const hostPaysHere = opts.hostPays ?? true;
  const [answer, setAnswer] = useState<PartyBandAnswer | null>(null);
  const [payer, setPayer] = useState<PartyOrderPayer>(hostPaysHere ? 'host' : 'guest');
  const ids = useRef<{ id: string; actionId: string } | null>(null);

  useEffect(() => {
    setAnswer(null);
    ids.current = null;
    if (!branchId || !code?.trim()) return;
    let current = true;
    resolvePartyBand(branchId, code)
      .then((found) => {
        if (!current) return;
        setAnswer(found);
        if (found.status === 'party') setPayer(hostPaysHere ? found.party.payer : 'guest');
      })
      // A lookup that could not be made leaves the order an ordinary one.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [branchId, code, hostPaysHere]);

  const party = answer?.status === 'party' ? answer : null;
  const chargeIds = useCallback(() => {
    if (!ids.current) ids.current = { id: newId(), actionId: newId() };
    return ids.current;
  }, []);
  const forgetChargeIds = useCallback(() => {
    ids.current = null;
  }, []);
  return {
    party,
    refusal: answer?.status === 'refused' ? answer : null,
    payer,
    setPayer,
    chargesToParty: hostPaysHere && party !== null && payer === 'host',
    chargeIds,
    forgetChargeIds,
    hostPaysHere,
  };
}

/** The look up of a code no tab knows: a party band opens its own tab. */
export async function partyBandOf(branchId: string | null, code: string): Promise<PartyHit | null> {
  if (!branchId) return null;
  try {
    const found = await resolvePartyBand(branchId, code);
    return found.status === 'party' ? found : null;
  } catch {
    return null;
  }
}

/**
 * A party wristband no tab knows, opened as its own tab with no credit (the
 * shop's `findPartyBand`): the band's id and code, worded by its label. Null
 * for any other code.
 */
export async function partyBandTab(branchId: string | null, code: string): Promise<Wristband | null> {
  const hit = await partyBandOf(branchId, code);
  return hit ? { id: hit.band.id, code, customerNickname: hit.band.label, creditBalanceTHB: 0, gateAccess: false } : null;
}

const time = (t: string | null) => (t ? t.slice(0, 5) : '');

/** The banner on the order stage, staff side only. */
export function PartyOrderBanner({ state }: { state: PartyOrderState }) {
  if (state.refusal) {
    return (
      <div role="status" className="mb-4 shrink-0 rounded-xl border border-red-500/50 bg-red-500/10 px-4 py-3 text-red-900 dark:text-red-100">
        <div className="flex items-start gap-2.5">
          <Ban className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-300" />
          <div className="min-w-0">
            <div className="text-sm font-bold uppercase tracking-wide text-red-800 dark:text-red-200">Party wristband</div>
            <div className="text-sm">{state.refusal.message} This order is an ordinary order, paid here.</div>
          </div>
        </div>
      </div>
    );
  }
  const hit = state.party;
  if (!hit) return null;
  const p = hit.party;
  const when = [p.date, [time(p.startTime), time(p.endTime)].filter(Boolean).join(' to ')].filter(Boolean).join(', ');
  const options: { payer: PartyOrderPayer; label: string }[] = [
    { payer: 'host', label: 'Host pays (party bill)' },
    { payer: 'guest', label: 'Guest pays here' },
  ];
  return (
    <div data-testid="party-order-banner" className="mb-4 shrink-0 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3">
      <div className="flex items-start gap-2.5">
        <PartyPopper className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="text-sm">
            <span className="font-bold">Party {p.bookingNumber ?? p.title}</span>
            {when && <span className="text-muted-foreground"> · {when}</span>}
            <span className="text-muted-foreground"> · {hit.band.label}</span>
          </div>
          <div className="text-sm font-semibold">{PARTY_ORDER_PAYER_WORDS[p.payer]}</div>
          {!state.hostPaysHere && (
            <div data-testid="party-order-shop-note" className="text-xs text-muted-foreground">
              At the shop the guest pays here, and the sale is recorded under the party. Shop items the host pays for go on the party bill from the party page.
            </div>
          )}
          {state.hostPaysHere && <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Who pays for this order">
            <span className="text-xs text-muted-foreground">This order:</span>
            {options.map((o) => (
              <button
                key={o.payer}
                type="button"
                role="radio"
                aria-checked={state.payer === o.payer}
                onClick={() => state.setPayer(o.payer)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                  state.payer === o.payer
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-foreground/20 bg-background hover:bg-foreground/5'
                }`}
              >
                {o.label}
              </button>
            ))}
            {state.payer !== p.payer && (
              <span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                Changed for this order only
              </span>
            )}
          </div>}
          {state.chargesToParty && (
            <div className="text-xs text-muted-foreground">
              Nothing is paid here: the order goes on the party bill. The kitchen and bar tickets print as for any food order.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
