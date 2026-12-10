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
 *
 * SCRUM-1236 — on the row the chip stands alone at the left, the name's
 * initial in its circle; the row draws Lock with its other controls, at the
 * right end (`StationHeader`). Everywhere else the chip keeps its Lock button.
 */
export function OperatorBadge({ inRow = false }: { inRow?: boolean } = {}) {
  const { operator, lockNow } = useOperator();
  if (!operator) return null;

  // Show just the operator's nickname (e.g. "Som"), dropping the parenthetical
  // desk/role suffix carried in the seed name (e.g. "Som (Reception)").
  const nickname = operator.name.replace(/\s*\([^)]*\)\s*$/, '').trim();

  // SCRUM-1236 — under 1000px wide (the owner's responsive note) the chip is
  // the initial alone, a circle the size of the row's other controls; the
  // whole name stays its tooltip and its name for a screen reader.
  if (inRow) {
    return (
      <div
        className="flex min-w-0 items-center gap-2 rounded-full border bg-background pl-1.5 pr-3 h-11 narrow:h-(--icon) narrow:w-(--icon) narrow:shrink-0 narrow:justify-center narrow:p-0"
        title={nickname}
      >
        <span
          aria-hidden="true"
          className="w-8 h-8 rounded-full bg-primary/15 text-primary text-sm font-bold flex items-center justify-center shrink-0 narrow:w-7 narrow:h-7 narrow:text-[13px]"
        >
          {nickname.charAt(0).toUpperCase() || <UserRound className="w-3.5 h-3.5" />}
        </span>
        <span className="min-w-0 max-w-[150px] truncate text-sm font-semibold leading-tight narrow:sr-only">{nickname}</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 shrink-0">
      <div className="flex items-center gap-2 rounded-full border bg-card/60 pl-2 pr-3 h-9">
        <span className="w-6 h-6 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0">
          <UserRound className="w-3.5 h-3.5" />
        </span>
        <span className="text-sm font-bold leading-tight">{nickname}</span>
      </div>
      <Button
        variant="outline"
        size="icon"
        className="h-9 w-9"
        onClick={lockNow}
        title="Lock screen"
        aria-label="Lock screen"
      >
        <Lock className="w-4 h-4" />
      </Button>
    </div>
  );
}
