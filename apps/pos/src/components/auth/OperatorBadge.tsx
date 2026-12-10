import { useOperator } from '@/auth/OperatorContext';
import { Button } from '@/components/ui/button';
import { UserRound, Lock } from 'lucide-react';

/**
 * Top-corner chip showing the signed-in operator plus a manual Lock button.
 * The button now locks rather than signs out (S2-01a) — exactly what its
 * label always said; signing out is offered on the lock screen itself.
 *
 * SCRUM-1213 — `inRow`: the till's top row draws it at the row's 44px control
 * height, the name cut with an ellipsis at 150px (and narrower still where
 * the row runs short, so the tabs never move), the whole name in its tooltip.
 * The phone bar keeps the chip as it was.
 */
export function OperatorBadge({ inRow = false }: { inRow?: boolean } = {}) {
  const { operator, lockNow } = useOperator();
  if (!operator) return null;

  // Show just the operator's nickname (e.g. "Som"), dropping the parenthetical
  // desk/role suffix carried in the seed name (e.g. "Som (Reception)").
  const nickname = operator.name.replace(/\s*\([^)]*\)\s*$/, '').trim();

  return (
    <div className={inRow ? 'flex min-w-0 items-center gap-2' : 'flex items-center gap-2 shrink-0'}>
      <div
        className={
          inRow
            ? 'flex min-w-0 items-center gap-2 rounded-full border bg-card/60 pl-2 pr-3 h-11'
            : 'flex items-center gap-2 rounded-full border bg-card/60 pl-2 pr-3 h-9'
        }
        title={inRow ? nickname : undefined}
      >
        <span className="w-6 h-6 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0">
          <UserRound className="w-3.5 h-3.5" />
        </span>
        <span className={inRow ? 'min-w-0 max-w-[150px] truncate text-sm font-bold leading-tight' : 'text-sm font-bold leading-tight'}>
          {nickname}
        </span>
      </div>
      <Button
        variant="outline"
        size="icon"
        className={inRow ? 'h-11 w-11 shrink-0 rounded-xl' : 'h-9 w-9'}
        onClick={lockNow}
        title="Lock screen"
        aria-label="Lock screen"
      >
        <Lock className="w-4 h-4" />
      </Button>
    </div>
  );
}
