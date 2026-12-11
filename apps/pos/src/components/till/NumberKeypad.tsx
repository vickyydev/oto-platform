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
   * 80px keys of the customer's screen and the kiosk. SCRUM-1236 — 'fill': the
   * till's payment step, keys that stretch to fill their column (54px at least).
   */
  size?: 'lg' | 'md' | 'fill';
  /** SCRUM-1236 — 'card': the payment step's white keys at any size (the group sale's pad). */
  tone?: 'card';
}

export function NumberKeypad({ value, onChange, maxLength = 10, clearLabel = 'Clear', backspaceLabel = 'Backspace', size = 'lg', tone }: NumberKeypadProps) {
  const press = (digit: string) => {
    if (value.length >= maxLength) return;
    onChange(value + digit);
  };
  const backspace = () => onChange(value.slice(0, -1));

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const fill = size === 'fill';
  const md = size === 'md' || fill;
  const key = fill ? 'h-full min-h-[54px] compact:min-h-10 rounded-[12px]' : md ? 'h-14 rounded-[12px]' : 'h-20 rounded-2xl';
  const white = fill || tone === 'card';
  const digit = fill ? 'text-[22px]' : md ? (white ? 'text-2xl' : 'text-3xl') : 'text-4xl';
  // The till's payment step: white keys on the card, Clear and Backspace on the page's tint.
  const face = white ? 'bg-card border border-border' : 'bg-foreground/5 border border-foreground/10';
  const side = white ? 'bg-background border border-border' : face;

  return (
    <div className={fill ? 'grid h-full w-full grid-cols-3 grid-rows-4 gap-2' : `grid grid-cols-3 w-full max-w-md mx-auto ${md ? 'gap-2' : 'gap-3'}`}>
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => press(k)}
          className={`${key} ${face} ${digit} ${fill ? 'font-semibold' : 'font-bold'} text-foreground transition-transform active:scale-95 hover:bg-foreground/10`}
        >
          {k}
        </button>
      ))}
      <button
        type="button"
        onClick={() => onChange('')}
        className={`${key} ${side} ${fill ? 'text-sm' : md ? 'text-lg' : 'text-xl'} font-semibold text-foreground/70 transition-transform active:scale-95 hover:bg-foreground/10`}
      >
        {clearLabel}
      </button>
      <button
        type="button"
        onClick={() => press('0')}
        className={`${key} ${face} ${digit} ${fill ? 'font-semibold' : 'font-bold'} text-foreground transition-transform active:scale-95 hover:bg-foreground/10`}
      >
        0
      </button>
      <button
        type="button"
        onClick={backspace}
        className={`${key} ${side} flex items-center justify-center text-foreground/70 transition-transform active:scale-95 hover:bg-foreground/10`}
        aria-label={backspaceLabel}
      >
        <Delete className={fill ? 'w-[22px] h-[22px]' : md ? 'w-7 h-7' : 'w-8 h-8'} />
      </button>
    </div>
  );
}
