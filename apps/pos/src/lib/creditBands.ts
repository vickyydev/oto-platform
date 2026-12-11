import { useState } from 'react';
import { bandShortCode, parseBandShortCode } from '@oto/shared';
import { walletKeyOf } from '@/api/wallet';
import type { Wristband } from '@/types';

export interface CreditBand {
  id: string;
  key: string;
  label: string;
  shortCode: string | null;
  previewSatang: number;
  playCreditOnly: boolean;
}

function creditBand(wb: Wristband, playCreditOnly: boolean): CreditBand {
  const short = parseBandShortCode(wb.creditBandShortCode ?? '') ?? parseBandShortCode(wb.code);
  return {
    id: wb.creditWalletId ?? wb.id,
    key: walletKeyOf(wb),
    label: wb.holderName || wb.customerNickname || 'Guest',
    shortCode: bandShortCode(wb.code) ?? (short ? `${short.prefix}-${short.tail}` : null),
    previewSatang: playCreditOnly ? (wb.shareableCreditSatang ?? 0) : Math.round(wb.creditBalanceTHB * 100),
    playCreditOnly,
  };
}

/** Removing the guest's credit leaves their name, allergies and prepaid food on the order. */
export function useCreditBands(scope: string | number, guest: Wristband | null) {
  const identity = JSON.stringify([scope, guest?.id ?? null]);
  const empty = { identity, removedGuest: false, added: [] as CreditBand[] };
  const [stored, setStored] = useState(empty);
  const selection = stored.identity === identity ? stored : empty;
  if (stored.identity !== identity) setStored(empty);
  const primary = guest && guest.creditBalanceTHB > 0 ? creditBand(guest, false) : null;
  const rows = [...(primary && !selection.removedGuest ? [primary] : []), ...selection.added];
  return {
    rows,
    balance: rows.reduce((sum, row) => sum + row.previewSatang, 0) / 100,
    wallets: (useCredit: boolean) => rows.map(row => ({ ...row, useCredit })),
    add(wb: Wristband): string | null {
      const band = creditBand(wb, true);
      if (rows.some(row => row.id === band.id || row.key === band.key)) return 'This wristband is already on this order.';
      if (primary?.id === band.id && selection.removedGuest && selection.added.length === 0) {
        setStored({ ...selection, removedGuest: false });
      } else {
        if (band.previewSatang <= 0) return wb.creditNote || 'This wristband has no play credit available for this order.';
        setStored({ ...selection, added: [...selection.added, band] });
      }
      return null;
    },
    remove(id: string) {
      setStored({ ...selection, removedGuest: selection.removedGuest || id === primary?.id,
        added: selection.added.filter(row => row.id !== id) });
    },
    setBoxPreview(band: CreditBand, available: number) {
      setStored(current => {
        if (current.identity !== identity || !current.added.includes(band) || band.previewSatang === available) return current;
        return { ...current, added: current.added.map(row => row === band ? { ...row, previewSatang: available } : row) };
      });
    },
  };
}

export type CreditBandList = ReturnType<typeof useCreditBands>;
