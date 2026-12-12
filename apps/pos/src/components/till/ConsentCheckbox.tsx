import type { ComponentProps } from 'react';

type ConsentCheckboxProps = Omit<ComponentProps<'input'>, 'type' | 'onChange'> & {
  onCheckedChange: (checked: boolean) => void;
};

/** A native checkbox lets the wrapping label activate it anywhere on the row, including on iPad. */
export function ConsentCheckbox({ checked, onCheckedChange, className, ...props }: ConsentCheckboxProps) {
  return <input {...props} type="checkbox" checked={checked} data-state={checked ? 'checked' : 'unchecked'}
    onChange={event => onCheckedChange(event.currentTarget.checked)}
    className={`shrink-0 cursor-pointer accent-primary disabled:cursor-default disabled:opacity-50 ${className ?? ''}`} />;
}
