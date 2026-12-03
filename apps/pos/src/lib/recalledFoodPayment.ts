import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DisplayFnbCartSchema, DisplayTotalsSchema, PAYMENT_ATTEMPT_TAKEN_STATUSES,
  PAYMENT_ATTEMPT_TERMINAL_STATUSES, isStoredValueTender, type DisplayFnbCart, type DisplayTotals,
} from '@oto/shared';
import { getSale, type ApiSaleDetail } from '@/api/history';
import { ApiError } from '@/api/client';
import type { PaymentStageController } from '@/lib/usePaymentStage';

type GuestOrder = { cart: DisplayFnbCart; totals: DisplayTotals };
type SavedPayment = { saleId: string; guest: GuestOrder | null };

function readFoodPayment(key: string | null): SavedPayment | null {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (typeof data.saleId !== 'string') return null;
    const cart = DisplayFnbCartSchema.safeParse(data.guest?.cart);
    const totals = DisplayTotalsSchema.safeParse(data.guest?.totals);
    return { saleId: data.saleId, guest: cart.success && totals.success ? { cart: cart.data, totals: totals.data } : null };
  } catch { return null; }
}

export function useRecalledFoodPayment(branchId?: string, stationId?: string, accountId?: string) {
  const key = branchId && stationId && accountId ? `oto.food-payment.${branchId}.${stationId}.${accountId}` : null;
  const saved = useMemo(() => readFoodPayment(key), [key]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [read, setRead] = useState<{ key: string; detail?: ApiSaleDetail; error?: string } | null>(null);
  const active = !!key && !!saved && saved.saleId !== dismissed;
  const detail = active && read?.key === key ? read.detail : undefined;
  const error = active && read?.key === key ? read.error : undefined;
  useEffect(() => {
    if (!active || !key || !saved) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const detail = await getSale(saved!.saleId);
        if (!current) return;
        if (detail.sale.id !== saved!.saleId || detail.sale.stationId !== stationId || detail.sale.branchId !== branchId || detail.sale.salesChannel !== 'fnb') {
          setRead({ key: key!, error: 'Open the original station to review this order.' });
          return;
        }
        setRead({ key: key!, detail });
        if (detail.sale.status !== 'tendering' || (detail.attempts?.length && detail.attempts.every(a => PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status)))) return;
      } catch (err) {
        if (!current) return;
        setRead({ key: key!, error: 'Checking the recorded payment. Wait before taking any money.' });
        if (err instanceof ApiError && [403, 404].includes(err.status)) return;
      }
      if (current) timer = setTimeout(() => { void update(); }, 900);
    }
    void update();
    return () => { current = false; clearTimeout(timer); };
  }, [active, key, saved, branchId, stationId]);
  const remember = useCallback((saleId: string, guest: GuestOrder | null) => {
    if (!key) return;
    try { sessionStorage.setItem(key, JSON.stringify({ saleId, guest })); } catch { /* History still has the saved order. */ }
  }, [key]);
  const clear = useCallback(() => {
    if (!key) return;
    try { sessionStorage.removeItem(key); } catch { /* The current screen may still move on. */ }
    setDismissed(saved?.saleId ?? null);
  }, [key, saved]);

  let guest = null;
  if (detail && saved?.guest && detail.sale.status === 'finalised' && detail.sale.receiptNumber && detail.pickupCode
    && Math.round(saved.guest.totals.total * 100) === detail.sale.totals.grossSatang) {
    const payment = { cash: 0, card: 0, promptpay: 0, credit: 0 };
    for (const attempt of (detail.attempts ?? []).filter(a => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status))) {
      if (isStoredValueTender(attempt)) payment.credit += attempt.amountSatang / 100;
      else if (attempt.method === 'cash') payment.cash += attempt.amountSatang / 100;
      else if (attempt.method === 'card') payment.card += attempt.amountSatang / 100;
      else if (attempt.method === 'qr') payment.promptpay += attempt.amountSatang / 100;
    }
    const cart = DisplayFnbCartSchema.safeParse({ ...saved.guest.cart, completion: {
      saleId: detail.sale.id, pickupCode: detail.pickupCode, total: detail.sale.totals.grossSatang / 100, payment,
    } });
    if (cart.success) guest = { cart: cart.data, totals: saved.guest.totals };
  }
  const pending = !detail || (detail.sale.status === 'tendering' && (!detail.attempts?.length
    || detail.attempts.some(a => !PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status))));
  return { active, detail, error, guest, pending, remember, clear, previousGuest: detail ? saved?.guest : null };
}

export function useFoodCardCheckpoint(
  recovery: ReturnType<typeof useRecalledFoodPayment>, stage: string,
  payment: PaymentStageController['state'], saleId: string | undefined, guest: GuestOrder | null = null,
) {
  const savedSale = useRef<string | null>(null);
  const { active, remember, clear } = recovery;
  const terminalSale = !active && stage === 'payment' && payment.kind === 'card'
    && (payment.phase === 'busy' || payment.phase === 'pending' || payment.attempt) ? saleId : null;
  useEffect(() => {
    if (!terminalSale || savedSale.current === terminalSale) return;
    remember(terminalSale, guest);
    savedSale.current = terminalSale;
  }, [terminalSale, guest, remember]);
  useEffect(() => {
    if (stage === 'confirmation' && savedSale.current) {
      clear();
      savedSale.current = null;
    }
  }, [stage, clear]);
}
