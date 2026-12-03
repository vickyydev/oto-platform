import type { EodLine } from '@oto/shared';
import { channelLabel } from '@/lib/endOfDay';
import { groupedBahtText } from '@/lib/bahtText';
import type { EdcTerminal } from '@/types';

export function PartyTenderBreakdown({ lines, terminals }: { lines: EodLine[]; terminals: EdcTerminal[] }) {
  const tenders = lines.find(line => line.channel === 'party_prepay')?.partyTenders;
  if (!tenders?.length) return null;
  const cash = tenders.find(tender => tender.channel === 'cash');
  return (
    <div className="mt-3 text-sm text-muted-foreground">
      <p className="font-medium">Party prepayments by tender</p>
      <ul>
        {tenders.map(tender => (
          <li key={tender.channel}>
            {channelLabel(tender.channel, terminals)} · ฿{groupedBahtText(tender.amountSatang / 100)}
          </li>
        ))}
      </ul>
      {cash && <p>Count every banknote. The Cash reconciliation row deducts the ฿{groupedBahtText(cash.amountSatang / 100)} already on Party prepayments.</p>}
    </div>
  );
}
