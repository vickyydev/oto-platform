import { useMemo, useState } from 'react';
import { MenuItem, MenuCategoryDef } from '@/types';
import { resolveRateToday } from '@/lib/pricingMode';
import { bahtText } from '@/lib/bahtText';
import { getMenuCategories } from '@/mockApi';
import { inventoryFor, useSellableStockVersion } from '@/api/stock';
import { topLevelCategories, subCategoriesOf } from '@/lib/menu';
import { variantStatus, type VariantStatus } from '@/lib/inventory';
import { ScrollArea } from '@/components/ui/scroll-area';
import { CategoryRow } from '@/components/shared/CategoryRow';
import { itemSearchBox, noSearchMatch } from '@/components/shared/ItemSearchBox';
import { TILE_ADD, TILE_BASE, TILE_COUNT, TILE_GAP, TILE_IN_CART, TILE_NAME, TILE_PRICE } from '@/components/shared/itemTile';
import { cn } from '@/lib/utils';
import { hasModifiers } from '@/lib/fnb';
import { searchItems } from '@/lib/itemSearch';
import { Plus, SlidersHorizontal } from 'lucide-react';

interface MenuGridProps {
  items: MenuItem[];
  quantities: Record<string, number>;
  onAdd: (item: MenuItem) => void;
}

// A menu item's stock status across its tracked sizes, from the platform's
// figures (`api/stock.ts`). 'out' ONLY when every size is out: an item with a
// size left is still on sale, and the size picker disables the size that is
// not (S2-14b — the prototype greyed the whole slushie out when one flavour ran
// dry). 'low' when any size is low or out. undefined when the item isn't
// stock-tracked (no inventory link) — no badge.
function menuItemStockStatus(item: MenuItem): VariantStatus | undefined {
  if (!item.inventoryItemId) return undefined;
  const inv = inventoryFor(item.inventoryItemId);
  if (!inv || inv.variants.length === 0) return undefined;
  const statuses = inv.variants.map((v) => variantStatus(v));
  if (statuses.every((s) => s === 'out')) return 'out';
  if (statuses.some((s) => s !== 'ok')) return 'low';
  return 'ok';
}

interface MenuItemCardProps {
  item: MenuItem;
  qty: number;
  onAdd: (item: MenuItem) => void;
}

function MenuItemCard({ item, qty, onAdd }: MenuItemCardProps) {
  const inCart = qty > 0;
  const stock = menuItemStockStatus(item);
  const outOfStock = stock === 'out';
  const stockBadge = stock && stock !== 'ok' && !inCart;
  return (
    <div
      role="button"
      tabIndex={outOfStock ? -1 : 0}
      aria-disabled={outOfStock}
      onClick={() => !outOfStock && onAdd(item)}
      onKeyDown={(e) => {
        if (outOfStock) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onAdd(item);
        }
      }}
      className={cn(
        TILE_BASE,
        outOfStock
          ? 'opacity-50 cursor-not-allowed border-destructive/40'
          : 'cursor-pointer active:scale-[0.97]',
        !outOfStock && (inCart ? TILE_IN_CART : 'hover:border-primary/50')
      )}
    >
      {stockBadge && (
        <span
          className={cn(
            'absolute top-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
            stock === 'out'
              ? 'bg-destructive text-destructive-foreground'
              : 'bg-amber-500 text-black'
          )}
        >
          {stock === 'out' ? 'Out' : 'Low'}
        </span>
      )}
      <div className={cn('flex flex-col gap-0.5 min-w-0', stockBadge && 'pr-10')}>
        <div className={TILE_NAME}>{item.name}</div>
        {hasModifiers(item) && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <SlidersHorizontal className="w-3 h-3" />
            Customizable
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-1.5">
        <span className={TILE_PRICE}>฿{bahtText(resolveRateToday(item.price))}</span>
        {inCart ? (
          <span className={TILE_COUNT}>
            {qty}
            <Plus className="w-4 h-4" strokeWidth={2.4} />
          </span>
        ) : (
          <span className={TILE_ADD}>
            <Plus className="w-4 h-4" strokeWidth={2.4} />
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * SCRUM-959 — THE MENU IN THE SPLIT VIEW. The grid keyed its columns to the
 * window (`lg:grid-cols-3`), not to its own column: beside the customer half
 * at 1440 the column is 290px wide, so three tiles of 89px each put the count
 * badge on the dish's name ("Fren[1] fries") and the plus on its price, and
 * staging's twenty-two categories wrapped down the whole column before any
 * dish (pictures 14a, 20c). Keyed to the menu's own width
 * (`@container/menu`), as SCRUM-884 keyed the till's steps: under 36rem the
 * tiles go two a row (one under 24rem, the 1440 split view) and the
 * categories stay on one row that scrolls sideways, as the prototype's own
 * sub-category chips below did until SCRUM-994. A desk at full width gives
 * the menu 595px or
 * more (a window of 1024), so it is exactly as it was there; so is the phone,
 * under `md`.
 *
 * SCRUM-1236 — the owner's design of 11 December: the tiles 8px apart, the
 * tabs pills of 44px in the band's colour with the chosen one filled, without
 * the icons; the columns and where the row wraps are as above.
 */
// SCRUM-1236 — three a row on a small desk too (the owner's responsive note: down to 900px).
const MENU_TILES = `grid grid-cols-2 lg:grid-cols-3 compact:grid-cols-3 ${TILE_GAP} pb-2 md:@max-xl/menu:grid-cols-2! md:@max-sm/menu:grid-cols-1!`;
const CATEGORY_ROW =
  'flex gap-1.5 mb-2.5 shrink-0 flex-wrap md:@max-xl/menu:flex-nowrap md:@max-xl/menu:overflow-x-auto md:@max-xl/menu:-mx-2 md:@max-xl/menu:px-2';
/** A tab: a 44px pill, the chosen one filled in the till's colour (the top row's tabs, `StationHeader`). */
const TAB = 'flex items-center px-4 h-11 rounded-full text-sm transition-all active:scale-95';
const TAB_CHOSEN = 'bg-primary text-primary-foreground font-bold shadow-sm';
const TAB_IDLE = 'bg-muted text-muted-foreground font-semibold hover:text-foreground';

/**
 * SCRUM-994 — THE SUB-CATEGORIES IN ROWS. The prototype draws a tab's
 * sub-categories as one row of pills that scrolls sideways, and so did this
 * grid until now. On the owner's word of 13 November ("scroll is not good
 * here. it can slow the process. show all of them in rows"), a deliberate
 * change from the prototype: they are equal buttons in aligned columns that
 * wrap into rows, every one on screen at once, with no sideways scroll at any
 * width. The columns follow the menu column's own width (`@container/menu`),
 * as SCRUM-959's dish tiles do: at least 5.75rem each under 28rem (three in
 * the 1440 split view, whose column is 290px, and on a phone), 6.75rem from
 * 28rem up (five at a 1024 desk, eight at 1440). A label too long for one
 * line takes a second ("Free Drinks Menu" in a narrow column), never an
 * ellipsis; the side padding is 6px so that "Free Drinks" still fits one
 * line of a 290px column's chip (at 8px it took three lines). Which
 * sub-category is chosen, and when the block shows, is as before.
 *
 * A chip is AT LEAST 40px tall, not exactly: a name the platform allows (up
 * to 40 characters, `MenuCategoryBodySchema`) can need three lines or four in
 * a narrow column, and then its row grows to hold it, the chips beside it
 * grow with it and the columns stay where they are; a fixed 40px let it spill
 * over the chips of the next row. Its corners are 20px, half of 40: the same
 * pill as `rounded-full` on every 40px chip, and a rounded box, not an oval,
 * on a row that grew. SCRUM-1236: 44px now, a finger's press as every other
 * control on the counter iPad, with 22px corners.
 *
 * The rows stand at the top of the dishes' own scroll, not above it. A short
 * menu column (a phone, or a 1366x768 split view whose two columns stack
 * twelve chips in six rows) under the staff banners of a scanned band (the
 * allergy alert, "Food not authorized", the prepaid entitlements) left a
 * fixed block of four to six rows no room below it: the dishes got 77px at
 * 360x740 with the allergy alert, 0px with it and the entitlements. In the
 * scroll, the rows and the dishes move up together, and only when the column
 * is too short for both; where it is not, it draws as it did, every chip and
 * the first dishes on screen at once.
 */
const SUB_CATEGORY_GRID =
  'mb-3 grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-1.5 @md/menu:grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] @md/menu:gap-2';

/**
 * SCRUM-994 — THE CHOSEN SUB-CATEGORY ON THE LIGHT THEME. The chosen chip was
 * drawn for the dark theme only: a 20% amber wash, amber-400 text and an
 * amber-500 outline. On the light theme that is amber on cream, about 1.4:1,
 * and the chosen one hardly stood out among the white chips ("Make it
 * stronger", 18 November). On the light theme it is now solid amber-500 with
 * amber-950 text (7:1) and an amber-700 outline (4.7:1 on the page); the dark
 * theme keeps its own classes through `dark:`. Colour only: the border stays
 * 1px, so size, corners and rows are as they were.
 */
const SUB_CHIP_CHOSEN =
  'bg-amber-500 text-amber-950 border border-amber-700 dark:bg-amber-500/20 dark:text-amber-400 dark:border-amber-500';

/**
 * SCRUM-997 — a sub-category not chosen, under the mouse. Its writing turned
 * amber-400 on the white chip, about 1.7:1 on the light theme; it now turns
 * amber-800 there (7:1). The dark theme keeps amber-400 through `dark:hover:`.
 * Colour only: the resting colours and the hover outline are as they were.
 */
const SUB_CHIP_IDLE =
  'bg-card border text-muted-foreground hover:text-amber-800 dark:hover:text-amber-400 hover:border-amber-500/50';

// Pseudo-id for the "Other" sub-chip that gathers items assigned directly to a
// top-level category (i.e. not placed in any of its sub-categories).
const OTHER = '__other__';

export function MenuGrid({ items, quantities, onAdd }: MenuGridProps) {
  // Re-draw the badges when the platform's stock figures move (after a sale).
  useSellableStockVersion();
  const [search, setSearch] = useState('');
  const query = search.trim();
  // SCRUM-1236 — the search reads every dish the till holds, whatever its
  // category, by its name, its other-language name and its code (`lib/itemSearch`).
  const searchResults = useMemo(() => (query ? searchItems(items, query) : []), [items, query]);
  // Snapshot categories at mount (admin edits flow in on the next route mount),
  // matching how the POS reads the rest of the catalog.
  const categories = useMemo<MenuCategoryDef[]>(() => getMenuCategories(), []);
  const topLevels = useMemo(() => topLevelCategories(categories), [categories]);

  // Items grouped by their (sub)category id — an item's `category` may point at a
  // top-level category directly, or at one of its sub-categories.
  const grouped = useMemo(() => {
    const map: Record<string, MenuItem[]> = {};
    for (const cat of categories) map[cat.id] = [];
    for (const item of items) map[item.category]?.push(item);
    return map;
  }, [items, categories]);

  // How many items live under a top-level branch (direct + every sub-category).
  const branchCount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const top of topLevels) {
      let n = grouped[top.id]?.length ?? 0;
      for (const sub of subCategoriesOf(top.id, categories)) {
        n += grouped[sub.id]?.length ?? 0;
      }
      counts[top.id] = n;
    }
    return counts;
  }, [topLevels, grouped, categories]);

  // Primary tabs: top-level categories that have at least one item in their branch.
  const visibleTopLevels = topLevels.filter((c) => (branchCount[c.id] ?? 0) > 0);

  const [activeTop, setActiveTop] = useState<string>(
    () => visibleTopLevels[0]?.id ?? ''
  );
  const activeTopId = visibleTopLevels.some((c) => c.id === activeTop)
    ? activeTop
    : visibleTopLevels[0]?.id ?? '';

  // Secondary chips for the active top-level: each sub-category that has items,
  // plus an "Other" chip when items sit directly on the top-level. Hidden
  // entirely when the top-level has no populated sub-categories (flat list).
  const subChips = useMemo(() => {
    if (!activeTopId) return [];
    const chips: { id: string; name: string }[] = [];
    for (const sub of subCategoriesOf(activeTopId, categories)) {
      if ((grouped[sub.id]?.length ?? 0) > 0) {
        chips.push({ id: sub.id, name: sub.name });
      }
    }
    // Only surface the catch-all when sub-categories exist AND direct items exist.
    if (chips.length > 0 && (grouped[activeTopId]?.length ?? 0) > 0) {
      chips.push({ id: OTHER, name: 'Other' });
    }
    return chips;
  }, [activeTopId, categories, grouped]);

  const [activeSub, setActiveSub] = useState<string>('');
  // Default the sub-selection to the first chip whenever the chip set changes.
  const activeSubId = useMemo(() => {
    if (subChips.length === 0) return '';
    return subChips.some((c) => c.id === activeSub) ? activeSub : subChips[0].id;
  }, [subChips, activeSub]);

  const shown = useMemo(() => {
    if (!activeTopId) return [];
    // No sub-chips → flat list of every item in the branch (direct items only,
    // since a populated sub-category would have produced a chip).
    if (subChips.length === 0) return grouped[activeTopId] ?? [];
    if (activeSubId === OTHER) return grouped[activeTopId] ?? [];
    return grouped[activeSubId] ?? [];
  }, [activeTopId, activeSubId, subChips, grouped]);

  return (
    <div className="@container/menu flex flex-col h-full min-h-0">
      {itemSearchBox({ value: search, onChange: setSearch, placeholder: 'Search dish…' })}

      {query ? (
        <ScrollArea className="flex-1 -mx-2 px-2">
          {searchResults.length === 0 ? (
            noSearchMatch({ what: 'dishes', query, onClear: () => setSearch('') })
          ) : (
            <div className={MENU_TILES}>
              {searchResults.map((item) => (
                <MenuItemCard key={item.id} item={item} qty={quantities[item.id] ?? 0} onAdd={onAdd} />
              ))}
            </div>
          )}
        </ScrollArea>
      ) : (
        <>
          {/* SCRUM-963 — in the one-row state, a mouse wheel and two arrows move it (`CategoryRow`). */}
          <CategoryRow className={CATEGORY_ROW} chosen={activeTopId}>
            {visibleTopLevels.map((cat) => {
              const isActive = cat.id === activeTopId;
              return (
                <button
                  key={cat.id}
                  type="button"
                  data-chosen={isActive || undefined}
                  onClick={() => {
                    setActiveTop(cat.id);
                    setActiveSub('');
                  }}
                  className={cn(TAB, 'md:@max-xl/menu:shrink-0 md:@max-xl/menu:whitespace-nowrap', isActive ? TAB_CHOSEN : TAB_IDLE)}
                >
                  {cat.name}
                </button>
              );
            })}
          </CategoryRow>

          <ScrollArea className="flex-1 -mx-2 px-2">
            {/* Secondary level: sub-category chips (only when the top-level has them), in rows at the top of the dishes' scroll (SCRUM-994) */}
            {subChips.length > 0 && (
              <div data-testid="sub-category-grid" className={SUB_CATEGORY_GRID}>
                {subChips.map((chip) => {
                  const isActive = chip.id === activeSubId;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setActiveSub(chip.id)}
                      className={cn(
                        'min-h-11 px-1.5 rounded-[1.375rem] flex items-center justify-center text-center text-sm font-semibold leading-tight transition-all active:scale-95',
                        isActive
                          ? SUB_CHIP_CHOSEN
                          : SUB_CHIP_IDLE
                      )}
                    >
                      {chip.name}
                    </button>
                  );
                })}
              </div>
            )}

            <div className={MENU_TILES}>
              {shown.map((item) => (
                <MenuItemCard key={item.id} item={item} qty={quantities[item.id] ?? 0} onAdd={onAdd} />
              ))}
            </div>
          </ScrollArea>
        </>
      )}
    </div>
  );
}
