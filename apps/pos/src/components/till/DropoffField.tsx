import { useRef, useState, type FocusEvent, type ReactNode } from 'react';

/** Keep the text under the active keyboard if the other screen changes the same field.
 * Each edit is still sent live. Leaving the field commits the last finished text. */
export function DropoffField({ value, onChange, children }: {
  value: string;
  onChange: (value: string) => void;
  children: (value: string, change: (value: string) => void) => ReactNode;
}) {
  const focused = useRef(false);
  const [typing, setTyping] = useState<string | null>(null);
  const finish = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    focused.current = false;
    if (typing !== null && typing !== value) onChange(typing);
    setTyping(null);
  };
  return <div onFocusCapture={() => { focused.current = true; }} onBlurCapture={finish}>
    {children(typing ?? value, next => {
      if (focused.current) setTyping(next);
      onChange(next);
    })}
  </div>;
}
