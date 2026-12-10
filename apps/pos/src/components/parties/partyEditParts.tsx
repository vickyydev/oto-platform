import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { PARTY_CARD } from './partyLayout';

/**
 * The party Edit form's own parts (the prototype's PartyEditForm), shared with
 * its kitchen and bar sections (SCRUM-907, PartyKitchenPlanEditor), so both
 * draw the same card, label and grid.
 * SCRUM-1236 — as the design page draws them: the party page's card, a 14px
 * heading, 12px labels over their fields, 8px between.
 */

export function Section({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <Card className={PARTY_CARD}>
      <div className="flex items-center gap-2 mb-2 text-sm font-bold">
        <Icon className="w-4 h-4 text-primary" />
        {title}
      </div>
      <div className="space-y-2">{children}</div>
    </Card>
  );
}

export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`block min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function Grid2({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2">{children}</div>;
}
