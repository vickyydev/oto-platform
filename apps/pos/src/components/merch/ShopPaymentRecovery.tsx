import { useEffect, useRef, useState } from 'react';
import { shopPaymentBookmark } from '@/lib/shopPaymentBookmark';
import { GREGORIAN } from '@/lib/gregorian';
import { salesApi, type ApiSale } from '@/api/sales';
import { Button } from '@/components/ui/button';

interface Props {
  branchId: string;
  stationId: string;
  accountId: string;
  manager: boolean;
  onOpen: (sale: ApiSale) => void;
}

export function ShopPaymentRecovery({ branchId, stationId, accountId, manager, onOpen }: Props) {
  const open = useRef(onOpen);
  open.current = onOpen;
  const [sales, setSales] = useState<ApiSale[]>([]);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    const refresh = async () => {
      const list = await salesApi.list({ branchId, stationId, shopPaymentRecovery: true, limit: 100 });
      const pending = list.sales.filter(sale =>
        sale.stationId === stationId && !sale.hold && sale.lineKinds?.includes('merch_item') &&
        (manager || sale.soldBy?.accountId === accountId || sale.resumedFromHold?.accountId === accountId));
      if (current) {
        const original = pending.find(sale => sale.id === shopPaymentBookmark(branchId, stationId));
        if (original) { open.current(original); return; }
        setSales(pending);
        setFailed(false);
      }
    };
    void refresh().catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [branchId, stationId, accountId, manager, revision]);

  if (failed) return <p role="status" className="p-3">Could not check earlier shop payments. <Button variant="outline" onClick={() => setRevision(value => value + 1)}>Check again</Button></p>;
  if (!sales.length) return null;
  return <section aria-label="Unfinished shop payments" className="max-h-40 overflow-auto border-b p-3">
    <p className="font-semibold">Check the original payment before collecting again</p>
    {sales.map(sale => <Button key={sale.id} variant="outline" className="mr-2 mt-2" onClick={() => onOpen(sale)}>
      Check ฿{(sale.totals.grossSatang / 100).toFixed(2)} · {new Date(sale.occurredAt).toLocaleString(undefined, GREGORIAN)}
    </Button>)}
  </section>;
}
