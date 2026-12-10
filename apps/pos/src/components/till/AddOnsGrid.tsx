import { useMemo, useState } from 'react';
import { SelectedAddOn, AddOnVariantQty, type AddOn, type InventoryItem } from '@/types';
import { getAddOns } from '@/mockApi';
import { inventoryFor, useSellableStockVersion } from '@/api/stock';
import { catalogueSizesOf } from '@/api/menu';
import { addOnVariantSummary } from '@/lib/pricing';
import { resolveRateToday } from '@/lib/pricingMode';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { AddOnVariantQtyModal } from '@/components/shared/AddOnVariantQtyModal';
import { Button } from '@/components/ui/button';
import { Ruler } from 'lucide-react';

interface AddOnsGridProps {
  /** Add-ons currently on the line (with their quantities). */
  selected: SelectedAddOn[];
  /**
   * Set the quantity of a single add-on on the line (0 removes it).
   * variantId is set when the add-on is single-variant stocked.
   */
  onSetQuantity: (addOnId: string, quantity: number, variantId?: string) => void;
  /**
   * Set the per-size breakdown of a multi-variant stocked add-on (e.g. grip socks
   * S/M/L), so different kids on one ticket can take different sizes.
   */
  onSetVariants: (addOnId: string, breakdown: AddOnVariantQty[]) => void;
}

/**
 * The most of one size the picker offers when its count is not known — the
 * grid's own cap for an add-on that is not stock-tracked.
 */
const UNCOUNTED_CAP = 99;

/**
 * What the grid knows about a stocked add-on's sizes (S2-14b round 2, H2).
 *
 * The platform's counts when it has answered (`inventoryFor`). When it has not —
 * the sellable-stock read failed or has not come back — a tracked add-on sold
 * in sizes still has its sizes in the CATALOGUE (`catalogueSizesOf`), so the
 * till offers those, uncounted, rather than a stepper with no size: a line
 * with no size is refused at commit (`STOCK_SIZE_REQUIRED`), which left the
 * counter with nothing it could press. "Unknown" is not "none left"; the
 * platform's guard at commit is still the rule.
 */
export function addOnStockView(addon: Pick<AddOn, 'id' | 'inventoryItemId'>): { inv: InventoryItem | null; counted: boolean } {
  if (!addon.inventoryItemId) return { inv: null, counted: false };
  const inv = inventoryFor(addon.inventoryItemId);
  if (inv) return { inv, counted: true };
  const sizes = catalogueSizesOf(addon.id);
  if (sizes.length === 0) return { inv: null, counted: false };
  return {
    counted: false,
    inv: {
      id: addon.inventoryItemId,
      name: '',
      linkedKind: 'addon',
      linkedId: addon.id,
      variants: sizes.map((s) => ({ id: s.id, label: s.label, stock: UNCOUNTED_CAP })),
    },
  };
}

/**
 * The shared "Extras & Add-ons" grid. Reused by StepAddTicket and DropOffLineConfig
 * so both surfaces offer the SAME list from getAddOns() (including Regular Socks
 * which moved here from the Participants section). Each add-on takes any quantity;
 * stocked multi-variant add-ons (e.g. grip socks) open a per-size quantity editor
 * so one ticket can mix sizes, each decrementing its own stock.
 */
export function AddOnsGrid({ selected, onSetQuantity, onSetVariants }: AddOnsGridProps) {
  const allAddOns = useMemo(() => getAddOns(), []);
  // S2-14b — the counts are the platform's (`api/stock.ts`): re-draw when they move.
  useSellableStockVersion();

  // Which add-on's per-size editor is open
  const [sizeAddOnId, setSizeAddOnId] = useState<string | null>(null);

  const sizeAddOn = sizeAddOnId ? allAddOns.find((a) => a.id === sizeAddOnId) ?? null : null;
  const sizeInvItem = sizeAddOn ? addOnStockView(sizeAddOn).inv : null;
  const sizeInitial = sizeAddOnId
    ? selected.find((a) => a.id === sizeAddOnId)?.variantBreakdown ?? []
    : [];

  const handleChange = (addOnId: string, next: number) => {
    const addOn = allAddOns.find((a) => a.id === addOnId);
    if (!addOn) return;

    if (addOn.inventoryItemId) {
      const invItem = addOnStockView(addOn).inv;
      if (invItem && invItem.variants.length === 1) {
        // Single-variant: enforce stock limit before delegating.
        const singleVar = invItem.variants[0];
        if (singleVar && next > singleVar.stock) return;
        onSetQuantity(addOnId, next, singleVar?.id);
        return;
      }
    }

    onSetQuantity(addOnId, next);
  };

  const handleConfirmSizes = (breakdown: AddOnVariantQty[]) => {
    if (!sizeAddOnId) return;
    onSetVariants(sizeAddOnId, breakdown);
    setSizeAddOnId(null);
  };

  /**
   * SCRUM-884 / SCRUM-918 — THE SPLIT VIEW. Beside the customer display the
   * till's column is 310px of a 1440 window and 430px of a 1680 one, and two
   * cards a row left each name a letter ("F..", "R..") beside the stepper and
   * "Out of stock" one word a line. On a till screen (`md:`, 768px and up)
   * whose grid is narrower than 36rem (`@max-xl/addons`), the cards take one a
   * row and a name wraps between its words instead of being cut. The grid
   * keys to its own width (`@container/addons`), so a till at full width — a
   * column of 615px or more on any window from 1024px — and the phone keep
   * the prototype's two cards a row exactly as before. (Class names are
   * written whole: Tailwind finds them in the source as they stand.)
   */
  return (
    <>
      <div className="@container/addons">
      {/* SCRUM-1236 — the owner's design draws each add-on as a 64px tile: the
          name with its price in the till's colour, a caption under it, the
          control at the end; one the shelf has none of greyed, with a tag
          saying so. Three a row where the grid is 56rem or wider. */}
      <div className="grid grid-cols-2 gap-2.5 @4xl/addons:grid-cols-3 md:@max-xl/addons:grid-cols-1">
        {allAddOns.map((addon) => {
          const selectedEntry = selected.find((a) => a.id === addon.id);
          const qty = selectedEntry?.quantity ?? 0;

          // Resolve stock from inventory for display (if linked); the catalogue's
          // sizes, uncounted, when the platform's counts have not answered (H2).
          const { inv: invItem, counted } = addOnStockView(addon);
          const isMultiVariant = (invItem?.variants.length ?? 0) > 1;
          const totalStock = invItem && counted
            ? invItem.variants.reduce((sum, v) => sum + v.stock, 0)
            : null;
          const isOos = totalStock !== null && totalStock <= 0;
          const breakdown = selectedEntry?.variantBreakdown ?? [];

          return (
            <div
              key={addon.id}
              className={`flex items-center justify-between gap-2 min-h-16 rounded-[14px] border pl-3 pr-2.5 py-2 transition-all ${
                isOos ? 'bg-muted opacity-75' : qty > 0 ? 'bg-primary/[0.07] border-primary' : 'bg-card'
              }`}
            >
              <div className="min-w-0 flex flex-col gap-1">
                <div className={`text-[13px] font-semibold leading-tight truncate md:@max-xl/addons:whitespace-normal ${isOos ? 'text-muted-foreground' : ''}`}>{addon.name}</div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <span className={`text-xs font-bold ${isOos ? 'text-muted-foreground' : 'text-primary'}`}>+฿{resolveRateToday(addon.price)}</span>
                  {isOos && (
                    <span className="inline-flex items-center h-5 px-[7px] rounded-full bg-foreground/10 text-[10px] font-bold uppercase tracking-[0.3px] text-muted-foreground whitespace-nowrap">
                      Out of stock
                    </span>
                  )}
                </div>
                {isMultiVariant && breakdown.length > 0 && (
                  <div className="text-xs text-muted-foreground truncate">
                    {addOnVariantSummary(breakdown)}
                  </div>
                )}
              </div>
              {isMultiVariant ? (
                <Button
                  variant={qty > 0 ? 'default' : 'outline'}
                  size="sm"
                  className="gap-1.5 shrink-0 rounded-full"
                  disabled={isOos}
                  onClick={() => setSizeAddOnId(addon.id)}
                >
                  <Ruler className="w-4 h-4" />
                  {qty > 0 ? `${qty} · sizes` : 'Sizes'}
                </Button>
              ) : (
                <div className="shrink-0">
                  <QuantityStepper
                    value={qty}
                    onChange={(next) => handleChange(addon.id, next)}
                    ariaLabel={addon.name}
                    max={isOos ? 0 : 99}
                    size="sm"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
      </div>

      {sizeAddOn && sizeInvItem && (
        <AddOnVariantQtyModal
          open={!!sizeAddOnId}
          itemName={sizeAddOn.name}
          variants={sizeInvItem.variants}
          initial={sizeInitial}
          onConfirm={handleConfirmSizes}
          onCancel={() => setSizeAddOnId(null)}
        />
      )}
    </>
  );
}
