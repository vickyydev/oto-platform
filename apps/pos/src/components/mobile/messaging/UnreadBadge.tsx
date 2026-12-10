/**
 * The red count on a Messages tab. Pinned to its icon's corner, as the phone
 * bar draws it; `inline` (SCRUM-1213) sits it after the label, as the till's
 * one top row draws its text-only tabs, and on the Settings button's corner.
 */
export function UnreadBadge({ count, inline = false }: { count: number; inline?: boolean }) {
  if (count <= 0) return null;
  return (
    <span
      className={`${inline ? 'relative' : 'absolute -top-1.5 -right-1.5'} min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none ring-2 ring-background`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
