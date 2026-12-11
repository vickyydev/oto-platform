import { maxNannyCareHours } from '@oto/shared';

export function NannyHoursSelect({ ticketHours, fullDayHours, value, onChange, disabled }: {
  ticketHours: number | null; fullDayHours: number; value: number;
  onChange: (hours: number) => void; disabled?: boolean;
}) {
  const max = maxNannyCareHours(ticketHours, fullDayHours);
  if (!max) return null;
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      Nanny hours
      <select className="h-11 rounded-xl border bg-card px-3 text-base" value={value}
        disabled={disabled} onChange={event => onChange(Number(event.target.value))}>
        {value > 0 && !Number.isInteger(value) && <option disabled value={value}>{value} hours (ticket duration)</option>}
        {Array.from({ length: max }, (_, i) => i + 1).map(hours => (
          <option key={hours} value={hours}>{hours} {hours === 1 ? 'hour' : 'hours'}</option>
        ))}
      </select>
      <span className="text-xs font-normal text-muted-foreground">
        This ticket covers up to {max} {max === 1 ? 'hour' : 'hours'} of nanny care.
      </span>
    </label>
  );
}
