import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, X } from 'lucide-react';

/**
 * SCRUM-1236 — THE SEARCH BOX above the F&B menu and the Shop, as the owner's
 * design of 11 December draws it: one 44px box across the column, the
 * magnifier at its left, and an X at its right once something is typed. The
 * X is the box's full height, so a finger finds it. What it filters, and how,
 * is the grid's (`lib/itemSearch.ts`).
 *
 * Plain functions that return the grid's own elements, not components of
 * their own: the box is part of the grid's drawing, as it was when it was
 * written inside the F&B menu.
 */
export function itemSearchBox({ value, onChange, placeholder }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative mb-2.5 shrink-0">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
      <Input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-11 rounded-[12px] bg-card pl-10 pr-11 text-[15px] md:text-[15px]"
      />
      {value.length > 0 && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-[12px] text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** Nothing the till holds answers the search: one plain line, and the way back. */
export function noSearchMatch({ what, query, onClear }: { what: string; query: string; onClear: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 px-2 py-10 text-center text-sm text-muted-foreground">
      <span className="min-w-0 break-words">No {what} match “{query}”</span>
      <Button type="button" variant="outline" className="h-11 rounded-[12px]" onClick={onClear}>
        Clear search
      </Button>
    </div>
  );
}
