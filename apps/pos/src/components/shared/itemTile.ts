/**
 * SCRUM-1236 — THE ITEM TILE of the F&B menu and the Shop, as the owner's
 * design of 11 December draws it: a white card at least 96px tall (84px on a
 * small screen, `--tile`, the owner's responsive note) with 14px
 * corners, the name in 13px, the price in the till's colour at the foot, and
 * a round plus at the right of the price; an item already on the order has
 * the till's colour round its edge, a light wash, and the count beside the
 * plus in a filled pill. The whole tile is the button, as before. A name too
 * long for two lines takes a third: the tile grows, the name is never cut.
 */
export const TILE_BASE =
  'relative min-h-(--tile) rounded-[14px] border bg-card text-card-foreground px-2.5 pt-2.5 pb-2 flex flex-col justify-between gap-1.5 select-none transition-all';
export const TILE_IN_CART = 'border-primary border-[1.5px] bg-primary/10';
export const TILE_NAME = 'text-[13px] font-semibold leading-tight';
export const TILE_PRICE = 'text-primary text-sm font-bold tabular-nums whitespace-nowrap';
/** The round plus of an item not yet on the order. */
export const TILE_ADD =
  'w-[30px] h-[30px] rounded-full border-[1.5px] border-primary bg-card text-primary flex items-center justify-center shrink-0';
/** The filled pill of an item on the order: its count and the plus. */
export const TILE_COUNT =
  'h-[30px] min-w-[30px] pl-2.5 pr-1 rounded-full bg-primary text-primary-foreground flex items-center gap-1 text-[13px] font-bold tabular-nums shrink-0';
/** The tiles' grid gap, as drawn (8px). */
export const TILE_GAP = 'gap-2';
