import { useMemo, useState } from 'react';
import { MerchItem } from '@/types';
import { isLowStock, isOutOfStock } from '@/lib/merch';
import { useSellableStockVersion, withPlatformStock } from '@/api/stock';
import { resolveRateToday } from '@/lib/pricingMode';
import { bahtText } from '@/lib/bahtText';
import { ScrollArea } from '@/components/ui/scroll-area';
import { CategoryRow } from '@/components/shared/CategoryRow';
import { itemSearchBox, noSearchMatch } from '@/components/shared/ItemSearchBox';
import { TILE_ADD, TILE_BASE, TILE_COUNT, TILE_GAP, TILE_IN_CART, TILE_NAME, TILE_PRICE } from '@/components/shared/itemTile';
import { searchItems } from '@/lib/itemSearch';
import { cn } from '@/lib/utils';
import { Plus, Ban, AlertTriangle } from 'lucide-react';

interface MerchGridProps {
  items: MerchItem[];
  // Units of each item already committed to the cart — drives the in-cart badge
  // and the remaining-availability clamp (can't add past on-hand stock).
  quantities: Record<string, number>;
  onAdd: (item: MerchItem) => void;
  stockConfirmed?: boolean;
}

/**
 * SCRUM-959 — THE SHOP IN THE SPLIT VIEW, as the F&B menu (`fnb/MenuGrid`):
 * keyed to the grid's own width (`@container/merch`), not the window's, so
 * beside the customer half the tiles are wide enough for a whole name with
 * the plus inside ("School Admissio", picture 16a) — two a row under 36rem,
 * one under 24rem — and the categories keep to one row that scrolls
 * sideways. A desk at full width, and the phone, are exactly as they were.
 *
 * SCRUM-1236 — the owner's design of 11 December, as the F&B menu's: the
 * tiles 8px apart (`shared/itemTile`), the categories 44px pills with the
 * chosen one filled, and the search box above them.
 */
// SCRUM-1236 — three a row on a small desk too (the owner's responsive note: down to 900px).
const ITEM_TILES = `grid grid-cols-2 lg:grid-cols-3 compact:grid-cols-3 ${TILE_GAP} pb-2 md:@max-xl/merch:grid-cols-2! md:@max-sm/merch:grid-cols-1!`;
const CATEGORY_ROW =
  'flex gap-1.5 mb-2.5 shrink-0 flex-wrap md:@max-xl/merch:flex-nowrap md:@max-xl/merch:overflow-x-auto md:@max-xl/merch:-mx-2 md:@max-xl/merch:px-2';

// Pseudo-id for the "All" chip that shows every item regardless of category.
const ALL = '__all__';
const labelFor = (item: MerchItem) => item.category?.trim() || 'Other';

function CatChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-chosen={active || undefined}
      className={cn(
        'px-4 h-11 rounded-full text-sm transition-all active:scale-95 md:@max-xl/merch:shrink-0 md:@max-xl/merch:whitespace-nowrap',
        active
          ? 'bg-primary text-primary-foreground font-bold shadow-sm'
          : 'bg-muted text-muted-foreground font-semibold hover:text-foreground'
      )}
    >
      {label}
    </button>
  );
}

function StockLine({
  tracked,
  out,
  low,
  remaining,
  stock,
}: {
  /**
   * Whether anything counts this item at all (S2-09b).
   *
   * An item the platform does not stock-track (no stock item linked, S2-14b)
   * used to render its count as `Infinity in stock` — the literal word, on a
   * shelf tile, in front of a guest. It says nothing, which is the truth:
   * nobody is counting it.
   */
  tracked: boolean;
  out: boolean;
  low: boolean;
  remaining: number;
  stock: number;
}) {
  if (!tracked) return null;
  if (out) {
    return (
      <div className="flex items-center gap-1.5 text-xs font-bold text-destructive">
        <Ban className="w-3.5 h-3.5 shrink-0" />
        Out of stock
      </div>
    );
  }
  if (remaining <= 0) {
    return (
      <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        All {stock} in cart
      </div>
    );
  }
  if (low) {
    return (
      <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Low stock · {remaining} left
      </div>
    );
  }
  return (
    <div className="text-xs text-muted-foreground tabular-nums">{remaining} in stock</div>
  );
}

export function MerchGrid({ items: given, quantities, onAdd, stockConfirmed = true }: MerchGridProps) {
  // S2-14b — the counts on the tiles are the platform's (`api/stock.ts`):
  // everything the branch holds, re-read after every sale the till closes.
  const stockVersion = useSellableStockVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => given.map(withPlatformStock), [given, stockVersion]);
  // Distinct free-text category labels — merch categories are plain strings
  // (not the structured F&B category tree). Uncategorised items group under "Other".
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) set.add(labelFor(it));
    return Array.from(set);
  }, [items]);

  const [active, setActive] = useState<string>(ALL);
  const activeCat = active === ALL || categories.includes(active) ? active : ALL;

  // SCRUM-1236 — THE SHOP'S SEARCH, on the owner's word of 11 December: what
  // is typed filters every item the till holds, whatever its category, by its
  // name and its SKU (`lib/itemSearch`), with no request. While it is typed
  // the categories step aside, as on the F&B menu; clearing it brings back
  // the category that was chosen.
  const [search, setSearch] = useState('');
  const query = search.trim();

  const shown = useMemo(() => {
    if (query) return searchItems(items, query);
    if (activeCat === ALL) return items;
    return items.filter((it) => labelFor(it) === activeCat);
  }, [items, activeCat, query]);

  return (
    <div className="@container/merch flex flex-col h-full min-h-0">
      {itemSearchBox({ value: search, onChange: setSearch, placeholder: 'Search shop items…' })}

      {/* SCRUM-963 — in the one-row state, a mouse wheel and two arrows move it (`CategoryRow`). */}
      {!query && categories.length > 1 && (
        <CategoryRow className={CATEGORY_ROW} chosen={activeCat}>
          <CatChip label="All" active={activeCat === ALL} onClick={() => setActive(ALL)} />
          {categories.map((c) => (
            <CatChip
              key={c}
              label={c}
              active={activeCat === c}
              onClick={() => setActive(c)}
            />
          ))}
        </CategoryRow>
      )}

      <ScrollArea className="flex-1 -mx-2 px-2">
        {query && shown.length === 0 && noSearchMatch({ what: 'shop items', query, onClear: () => setSearch('') })}
        <div className={ITEM_TILES}>
          {shown.map((item) => {
            const inCart = quantities[item.id] ?? 0;
            const tracked = item.stock !== undefined;
            const remaining = tracked ? item.stock! - inCart : Infinity;
            const out = isOutOfStock(item);
            const low = isLowStock(item);
            const blocked = out || remaining <= 0;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={blocked ? -1 : 0}
                aria-disabled={blocked}
                onClick={() => {
                  if (!blocked) onAdd(item);
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !blocked) {
                    e.preventDefault();
                    onAdd(item);
                  }
                }}
                className={cn(
                  TILE_BASE,
                  blocked
                    ? 'opacity-60 cursor-not-allowed'
                    : 'cursor-pointer active:scale-[0.97]',
                  inCart > 0 && !blocked
                    ? TILE_IN_CART
                    : !blocked
                      ? 'hover:border-primary/50'
                      : ''
                )}
              >
                {item.photoUrl && (
                  <img
                    src={item.photoUrl}
                    alt={item.name}
                    className="w-full h-24 object-cover rounded-lg pointer-events-none select-none"
                    draggable={false}
                  />
                )}
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className={TILE_NAME}>{item.name}</div>
                  {item.sku && (
                    <div className="text-[11px] text-muted-foreground font-mono">
                      {item.sku}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <StockLine
                    tracked={tracked && stockConfirmed}
                    out={out}
                    low={low}
                    remaining={remaining}
                    stock={item.stock ?? 0}
                  />
                  <div className="flex items-center justify-between gap-1.5">
                    <span className={TILE_PRICE}>
                      ฿{bahtText(resolveRateToday(item.price))}
                    </span>
                    {blocked ? (
                      <span className="flex items-center gap-1 shrink-0">
                        {inCart > 0 && <span className={cn(TILE_COUNT, 'pr-2.5')}>{inCart}</span>}
                        <span className="w-[30px] h-[30px] rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                          <Ban className="w-4 h-4" />
                        </span>
                      </span>
                    ) : inCart > 0 ? (
                      <span className={TILE_COUNT}>
                        {inCart}
                        <Plus className="w-4 h-4" strokeWidth={2.4} />
                      </span>
                    ) : (
                      <span className={TILE_ADD}>
                        <Plus className="w-4 h-4" strokeWidth={2.4} />
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}
