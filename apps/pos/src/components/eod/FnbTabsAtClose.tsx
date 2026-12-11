import { formatTHB, type EndOfDayRecord } from '@oto/shared';
import { Card } from '@/components/ui/card';

export function FnbTabsAtClose({ tabs }: { tabs: EndOfDayRecord['fnbTabsAtClose'] }) {
  if (!tabs?.length) return null;
  return <Card className="space-y-2 p-4" data-testid="fnb-tabs-at-close">
    <h3 className="font-semibold">Unpaid F&amp;B tabs at close</h3>
    {tabs.map(tab => <div key={tab.reference} className="flex justify-between gap-2 text-sm">
      <span>FB-{tab.reference}{tab.leftAt && ' · Left unpaid'}</span>
      <strong>{formatTHB(tab.balanceSatang)}</strong>
    </div>)}
  </Card>;
}
