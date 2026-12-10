import { Delete } from 'lucide-react';

interface NumberKeypadProps {
  value: string;
  onChange: (next: string) => void;
  maxLength?: number;
  /** The two keys' words, on a customer's screen. Left out, English: the staff screens. */
  clearLabel?: string;
  backspaceLabel?: string;
  /**
   * SCRUM-1213 — 'md': 56px keys, for a staff screen on an iPad mini where the
   * pad shares the step with other choices (the group sale). Left out, the
   * 80px keys of the customer's screen and the kiosk.
   */
  size?: 'lg' | 'md';
}

export function NumberKeypad({ value, onChange, maxLength = 10, clearLabel = 'Clear', backspaceLabel = 'Backspace', size = 'lg' }: NumberKeypadProps) {
  const press = (digit: string) => {
    if (value.length >= maxLength) return;
    onChange(value + digit);
  };
  const backspace = () => onChange(value.slice(0, -1));

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const md = size === 'md';
  const key = md ? 'h-14 rounded-xl' : 'h-20 rounded-2xl';
  const digit = md ? 'text-3xl' : 'text-4xl';

  return (
    <div className={`grid grid-cols-3 w-full max-w-md mx-auto ${md ? 'gap-2' : 'gap-3'}`}>
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => press(k)}
          className={`${key} bg-foreground/5 border border-foreground/10 ${digit} font-bold text-foreground transition-transform active:scale-95 hover:bg-foreground/10`}
        >
          {k}
        </button>
      ))}
      <button
        type="button"
        onClick={() => onChange('')}
        className={`${key} bg-foreground/5 border border-foreground/10 ${md ? 'text-lg' : 'text-xl'} font-semibold text-foreground/70 transition-transform active:scale-95 hover:bg-foreground/10`}
      >
        {clearLabel}
      </button>
      <button
        type="button"
        onClick={() => press('0')}
        className={`${key} bg-foreground/5 border border-foreground/10 ${digit} font-bold text-foreground transition-transform active:scale-95 hover:bg-foreground/10`}
      >
        0
      </button>
      <button
        type="button"
        onClick={backspace}
        className={`${key} bg-foreground/5 border border-foreground/10 flex items-center justify-center text-foreground/70 transition-transform active:scale-95 hover:bg-foreground/10`}
        aria-label={backspaceLabel}
      >
        <Delete className={md ? 'w-7 h-7' : 'w-8 h-8'} />
      </button>
    </div>
  );
}
