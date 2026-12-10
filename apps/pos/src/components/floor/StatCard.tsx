import { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/**
 * One glanceable figure on the Floor Report: an icon, a label, a big number, and
 * an optional sub-line for context. Reused for every headline stat so the report
 * reads as one consistent set of cards (no copy-pasted markup per metric).
 */
export function StatCard({
  icon,
  label,
  value,
  sub,
  size = 'md',
  look,
  className,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** 'lg' = the hero revenue number; 'md' = the supporting stats. */
  size?: 'md' | 'lg';
  /** SCRUM-1236 — the iPad's Today as the owner's design draws it; the phone keeps its own. */
  look?: 'till';
  className?: string;
}) {
  const till = look === 'till';
  return (
    <Card
      className={cn(
        till ? 'rounded-[14px] bg-card shadow-none px-4 py-3.5 flex flex-col gap-1' : 'p-5 bg-card/50 flex flex-col gap-2',
        className,
      )}
    >
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className="text-primary">{icon}</span>
        <span className={till ? 'text-[13px]' : 'text-sm font-medium'}>{label}</span>
      </div>
      <div
        className={cn(
          'tabular-nums',
          till ? 'font-extrabold leading-[1.1]' : 'font-bold leading-none',
          till ? (size === 'lg' ? 'text-4xl' : 'text-3xl') : size === 'lg' ? 'text-5xl' : 'text-3xl',
        )}
      >
        {value}
      </div>
      {sub && <div className={till ? 'text-xs text-muted-foreground' : 'text-sm text-muted-foreground'}>{sub}</div>}
    </Card>
  );
}
