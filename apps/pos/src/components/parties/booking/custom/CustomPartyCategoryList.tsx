import { CUSTOM_PARTY_CATEGORIES, CUSTOM_PARTY_CATEGORY_WORDS, type CustomPartyCategory } from '@oto/shared';

/**
 * SCRUM-1200 — the Custom Party's categories, in the park's words and order,
 * as the till's menu lists its tabs: the chosen one highlighted, each with how
 * many lines the party has in it.
 */
export function CustomPartyCategoryList({
  chosen,
  counts,
  onChoose,
}: {
  chosen: CustomPartyCategory;
  counts: Partial<Record<CustomPartyCategory, number>>;
  onChoose: (c: CustomPartyCategory) => void;
}) {
  return (
    <nav className="flex flex-col gap-1" aria-label="Party categories" data-testid="custom-categories">
      {CUSTOM_PARTY_CATEGORIES.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChoose(c)}
          className={`w-full text-left rounded-lg px-3 py-2 text-sm font-semibold flex items-center justify-between gap-2 transition-colors ${
            chosen === c ? 'bg-primary text-primary-foreground' : 'hover:bg-muted/60'
          }`}
          data-testid={`custom-category-${c}`}
        >
          <span className="truncate">{CUSTOM_PARTY_CATEGORY_WORDS[c]}</span>
          {(counts[c] ?? 0) > 0 && (
            <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${chosen === c ? 'bg-primary-foreground/20' : 'bg-primary/15 text-primary'}`}>
              {counts[c]}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
