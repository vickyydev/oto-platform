import { useAdminScreenRuntime } from '../../../runtime/AdminScreenRuntime';
import { isApiError, idemKey } from "../../../api/client";
import { type StockAdjustReasonType, type StockItemBody } from "@oto/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { InventoryPanelPorts } from '../../../runtime/operations';
import { Package, AlertTriangle, Pencil, Plus, MapPin } from "lucide-react";
import { type InventoryItem, type InventoryVariant } from "../../../model/types";
import { useCatalogStore } from "../../../runtime/AdminScreenRuntime";
import { useBranch } from "../../../runtime/AdminScreenRuntime";
import { Button } from "../../ui/button";
import { Badge } from "../../ui/badge";
import { InventoryItemFormDialogWithPorts } from "./InventoryItemFormDialog";
import { StockAdjustModal } from "./StockAdjustModal";
import { StockLocationsPanelWithPorts } from "./StockLocationsPanel";


import { getRestockAlerts } from "../../../lib/inventory";

type Tab = 'items' | 'locations';

function variantStockBadge(v: InventoryVariant) {
  if (v.stock <= 0) {
    return (
      <Badge variant="destructive" className="gap-1 text-[11px]">
        <AlertTriangle className="w-3 h-3" />
        Out
      </Badge>
    );
  }
  if (v.lowStockThreshold !== undefined && v.stock <= v.lowStockThreshold) {
    return (
      <Badge className="gap-1 text-[11px] bg-amber-500 hover:bg-amber-500">
        <AlertTriangle className="w-3 h-3" />
        Low · {v.stock}
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-[11px] tabular-nums">
      {v.stock}
    </Badge>
  );
}

/**
 * Unified Inventory admin panel with two tabs:
 *   Items     — every InventoryItem with variants, stock, and edit/adjust actions.
 *   Locations — manager-only: add/edit/toggle stock locations + sell-point designation.
 */
export function InventoryPanel() {
  const runtime = useAdminScreenRuntime();
  const inventoryItemToStockBody = runtime.api.stock.inventoryItemToStockBody;
  const stockApi = runtime.api.stock.stockApi;
  const stockErrorWords = runtime.api.stock.stockErrorWords;
  const useStockModule = runtime.api.stock.useStockModule;
  const catalogueSizesOf = runtime.api.menu.catalogueSizesOf;
  const reloadMenuInto = runtime.api.menu.reloadMenuInto;

  // The sellables an item can link to are the catalogue's (platform-hydrated);
  // the items, sizes, places and counts are the platform's stock (S2-14b round 2).
  const { merchItems, addOns, menuItems } = useCatalogStore();
  const { branch } = useBranch();
  const branchId = branch?.apiId ?? null;
  const stock = useStockModule(branchId);
  return <InventoryPanelWithPorts key={runtime.session.operator?.id + ':' + branchId} ports={{
    branch, stock, merchItems, addOns, menuItems, stockApi, stockErrorWords,
    inventoryItemToStockBody, catalogueSizesOf, reloadMenuInto,
  }} />;
}

export function InventoryPanelWithPorts({ ports }: { ports: InventoryPanelPorts }) {
  const { branch, stock, merchItems, addOns, menuItems, stockApi, stockErrorWords,
    inventoryItemToStockBody, catalogueSizesOf, reloadMenuInto, isCurrent } = ports;
  const branchId = branch?.apiId ?? null;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = useCallback(() => mounted.current && (isCurrent?.() ?? true), [isCurrent]);
  const inventory = stock.inventory;
  const stockLocations = stock.locations;

  const [tab, setTab] = useState<Tab>('items');
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const pendingSave = useRef<{ actionId: string; branchId: string; groupId: string | null; body: StockItemBody } | null>(null);
  const saveInFlight = useRef(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [adjusting, setAdjusting] = useState<{
    item: InventoryItem;
    variant: InventoryVariant;
  } | null>(null);

  const openAdd = () => {
    if (!current() || ports.catalogueReady === false) return;
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (item: InventoryItem) => {
    if (!current() || ports.catalogueReady === false) return;
    setEditing(item);
    setFormOpen(true);
  };

  const openAdjust = (item: InventoryItem, variant: InventoryVariant) => {
    if (!current()) return;
    setAdjusting({ item, variant });
  };

  const handleAdjust = async (delta: number, reasonType: StockAdjustReasonType, reason: string) => {
    if (!adjusting || !branchId || !current()) return;
    try {
      // An increase lands at the sell point; a decrease takes from the sell
      // point first and then the cascade — never past what the branch holds.
      await stockApi.adjust(branchId, { stockItemId: adjusting.variant.id, delta, reasonType, reason });
      if (current()) setAdjusting(null);
    } catch (err) {
      if (current()) window.alert(stockErrorWords(err));
    }
  };

  const handleSave = async (newItem: InventoryItem) => {
    if (!branchId || saveInFlight.current || !current() || ports.catalogueReady === false) return;
    const existing = editing;
    const existingSizeIds = new Set(existing?.variants.map((v) => v.id) ?? []);
    const productSized = newItem.linkedId ? catalogueSizesOf(newItem.linkedId).length > 0 : false;
    pendingSave.current ??= { actionId: idemKey(), branchId, groupId: existing?.id ?? null,
      body: inventoryItemToStockBody(newItem, { existingSizeIds, productSized, newItem: !existing }) };
    const pending = pendingSave.current;
    if (pending.branchId !== branchId) { window.alert('Return to the original park to check this unfinished save.'); return; }
    saveInFlight.current = true; setSaving(true); setSavePending(true); setUnconfirmed(false);
    try {
      // One write: the item, its sizes, packs, pars and reorder settings, and
      // the link to the sellable it stocks (all of a sized product's sizes or
      // none — the platform refuses a partial link).
      await stockApi.saveItem(
        pending.branchId, pending.groupId, pending.body, pending.actionId,
      );
      if (!current()) return;
      // The sell grids read "tracked" from the menu's links: read it back.
      if (branch) await reloadMenuInto(branchId, branch.id).catch(() => undefined);
      if (!current()) return;
      pendingSave.current = null; setSavePending(false); setFormOpen(false);
    } catch (err) {
      if (!current()) return;
      if (isApiError(err) && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT') {
        pendingSave.current = null; setSavePending(false);
        window.alert(stockErrorWords(err));
      } else {
        setUnconfirmed(true);
      }
    } finally { saveInFlight.current = false; if (current()) setSaving(false); }
  };

  // All locations (active + retired) for the form's par inputs
  const activeLocations = stockLocations.filter((l) => l.active);

  const merch = inventory.filter((i) => i.linkedKind === 'merch');
  const addon = inventory.filter((i) => i.linkedKind === 'addon');
  const menu = inventory.filter((i) => i.linkedKind === 'menu');
  const alerts = getRestockAlerts(inventory);

  const renderItem = (item: InventoryItem) => (
    <div
      key={item.id}
      className={`rounded-2xl border bg-foreground/[0.02] p-4 ${
        item.active === false ? 'opacity-50 border-foreground/6' : 'border-foreground/10'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        {item.photoUrl && (
          <img
            src={item.photoUrl}
            alt={item.name}
            className="w-14 h-14 shrink-0 rounded-lg object-cover border border-foreground/10"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium truncate">{item.name}</span>
            {item.sku && (
              <span className="text-[10px] font-mono text-foreground/40">{item.sku}</span>
            )}
            <span className="text-[11px] rounded-full bg-foreground/5 px-2 py-0.5 text-foreground/40">
              {item.linkedKind === 'merch'
                ? 'Merch'
                : item.linkedKind === 'menu'
                  ? 'F&B'
                  : 'Add-on'}
            </span>
            {item.category && (
              <span className="text-[11px] rounded-full bg-foreground/5 px-2 py-0.5 text-foreground/40">
                {item.category}
              </span>
            )}
            {item.active === false && (
              <Badge variant="outline" className="text-[11px] text-foreground/40">Retired</Badge>
            )}
            <span className="text-[11px] text-foreground/35 font-mono">{item.linkedId}</span>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {item.variants.map((v) => (
              <div key={v.id} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-sm font-medium">{v.label}</span>
                {v.sku && (
                  <span className="text-[10px] font-mono text-foreground/35">{v.sku}</span>
                )}
                {variantStockBadge(v)}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs text-foreground/60"
                  onClick={() => openAdjust(item, v)}
                >
                  Adjust
                </Button>
              </div>
            ))}
          </div>
        </div>
        <Button
          variant="outline"
          size="icon"
          className="shrink-0"
          onClick={() => openEdit(item)}
          aria-label={`Edit ${item.name}`}
          disabled={ports.catalogueReady === false}
        >
          <Pencil className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      {(stock.error || !branchId) && (
        <p role="status" className="text-xs text-foreground/50">
          {stock.error ?? 'This branch is not on the platform yet, so it has no stock to manage.'}
        </p>
      )}

      {/* Tab strip */}
      <div className="flex gap-1 border-b border-foreground/10 -mb-2">
        <TabButton active={tab === 'items'} onClick={() => setTab('items')}>
          <Package className="w-3.5 h-3.5" />
          Items
        </TabButton>
        <TabButton active={tab === 'locations'} onClick={() => setTab('locations')}>
          <MapPin className="w-3.5 h-3.5" />
          Locations
          <span className="ml-1 text-[10px] font-normal text-foreground/40">(manager)</span>
        </TabButton>
      </div>

      {/* ── Items tab ── */}
      {tab === 'items' && (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-foreground/50">
              {inventory.length} items · {inventory.reduce((s, i) => s + i.variants.length, 0)} variants
            </p>
            <Button onClick={openAdd} disabled={ports.catalogueReady === false}>
              <Plus className="w-4 h-4" />
              New item
            </Button>
          </div>

          {inventory.length === 0 && (
            <div className="rounded-2xl border border-dashed border-foreground/15 bg-foreground/[0.02] px-6 py-12 text-center text-sm text-foreground/50">
              No inventory items yet.
            </div>
          )}

          {alerts.length > 0 && (
            <div className="rounded-2xl border border-amber-400/30 bg-amber-400/[0.07] p-4">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Needs restocking · {alerts.length}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
                {alerts.map(({ item, variant, status }) => (
                  <div key={`${item.id}-${variant.id}`} className="flex items-center gap-2 text-sm">
                    <span className="font-medium">{item.name}</span>
                    {item.variants.length > 1 && (
                      <span className="text-foreground/50">· {variant.label}</span>
                    )}
                    {status === 'out' ? (
                      <Badge variant="destructive" className="text-[11px]">Out</Badge>
                    ) : (
                      <Badge className="text-[11px] bg-amber-500 hover:bg-amber-500">Low · {variant.stock}</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {merch.length > 0 && (
            <section>
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-foreground/40">
                <Package className="w-3.5 h-3.5" />
                Merch items
              </h3>
              <div className="flex flex-col gap-2">{merch.map(renderItem)}</div>
            </section>
          )}

          {addon.length > 0 && (
            <section>
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-foreground/40">
                <Package className="w-3.5 h-3.5" />
                Stocked add-ons
              </h3>
              <div className="flex flex-col gap-2">{addon.map(renderItem)}</div>
            </section>
          )}

          {menu.length > 0 && (
            <section>
              <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-foreground/40">
                <Package className="w-3.5 h-3.5" />
                Stocked F&amp;B items
              </h3>
              <div className="flex flex-col gap-2">{menu.map(renderItem)}</div>
            </section>
          )}

          {/* S2-14b — every figure here is the platform's ledger: sales take
              stock, refunds put it back, and each adjustment is a movement with
              the reason and the person who made it. */}
          <p className="text-xs text-foreground/35">
            Sale decrements and refund restores happen automatically. Deliveries go in through
            Receive in the stock module. Use "Adjust" for shrinkage or recount corrections and pick
            its type — these are stamped with your operator ID.
          </p>
        </>
      )}

      {/* ── Locations tab ── */}
      {tab === 'locations' && <StockLocationsPanelWithPorts branchId={branchId} locations={stockLocations} ports={{ stockApi, stockErrorWords, isCurrent: current }} />}

      {/* Dialogs (always mounted so state survives tab switch) */}
      <InventoryItemFormDialogWithPorts
        catalogueSizesOf={catalogueSizesOf}
        open={formOpen}
        busy={saving}
        frozen={savePending}
        unconfirmed={unconfirmed}
        item={editing}
        stockLocations={activeLocations}
        merchItems={merchItems}
        addOns={addOns}
        menuItems={menuItems}
        onClose={() => { if (!savePending) setFormOpen(false); }}
        // The link to the sellable is written by the platform with the item
        // (`setProductStockLinks`), so both sides of it change together: the
        // product's "tracked" marker is the platform's, read back with the menu.
        onSave={(newItem) => void handleSave(newItem)}
      />

      {adjusting && (
        <StockAdjustModal
          open
          itemName={adjusting.item.name}
          variantLabel={adjusting.variant.label}
          currentStock={adjusting.variant.stock}
          onClose={() => setAdjusting(null)}
          onAdjust={(delta, reasonType, reason) => void handleAdjust(delta, reasonType, reason)}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 transition-colors ${
        active
          ? 'border-primary text-primary'
          : 'border-transparent text-foreground/50 hover:text-foreground/80'
      }`}
    >
      {children}
    </button>
  );
}
