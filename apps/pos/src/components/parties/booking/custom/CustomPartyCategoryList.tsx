import { CUSTOM_PARTY_CATEGORIES, CUSTOM_PARTY_CATEGORY_WORDS, type CustomPartyCategory } from '@oto/shared';

/**
 * SCRUM-1200 — the Custom Party's categories, in the park's words and order,
 * as the till's menu lists its tabs: the chosen one highlighted, each with how
 * many lines the party has in it. SCRUM-1236 — drawn as the design page's
 * sidebar: tall rows, the chosen one filled, the count in a round badge.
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
    <nav className="flex flex-col gap-0.5" aria-label="Party categories" data-testid="custom-categories">
      {CUSTOM_PARTY_CATEGORIES.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChoose(c)}
          aria-current={chosen === c ? 'true' : undefined}
          className={`w-full h-11 text-left rounded-[12px] px-3 compact:px-2 text-sm flex items-center justify-between gap-2 compact:gap-1 transition-colors ${
            chosen === c ? 'bg-primary text-primary-foreground font-bold' : 'font-semibold hover:bg-muted/60'
          }`}
          data-testid={`custom-category-${c}`}
        >
          <span className="truncate">{CUSTOM_PARTY_CATEGORY_WORDS[c]}</span>
          {(counts[c] ?? 0) > 0 && (
            <span
              className={`shrink-0 min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums flex items-center justify-center ${
                chosen === c ? 'bg-white/25' : 'bg-primary/15 text-primary'
              }`}
            >
              {counts[c]}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
