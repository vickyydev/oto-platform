import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Touch-sized numeric field used everywhere staff enter a counted figure on the
 * End-of-Day screen (terminal actuals, cash counted/float, voucher counts). Empty
 * means an outstanding count. Money accepts satang and vouchers are whole units.
 */
export function AmountInput({
  value,
  onChange,
  disabled,
  unit = 'baht',
  className,
  ariaLabel,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  disabled?: boolean;
  unit?: 'baht' | 'count';
  className?: string;
  ariaLabel?: string;
}) {
  const money = unit === 'baht';
  return (
    <div className={cn('relative', className)}>
      {money && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          ฿
        </span>
      )}
      <Input
        type="number"
        inputMode={money ? 'decimal' : 'numeric'}
        step={money ? 0.01 : 1}
        min={0}
        aria-label={ariaLabel}
        disabled={disabled}
        value={value ?? ''}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') return onChange(null);
          const amount = Math.max(0, e.target.valueAsNumber);
          if (!Number.isFinite(amount)) return;
          if (!money) return onChange(Math.floor(amount));
          if (!e.target.validity.stepMismatch) onChange(amount);
        }}
        className={cn('h-11 text-right text-base tabular-nums [color-scheme:dark]', money && 'pl-8')}
      />
    </div>
  );
}
