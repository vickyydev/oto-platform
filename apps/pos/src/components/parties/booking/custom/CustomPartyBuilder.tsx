import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import {
  customPartyAdmissionOf,
  customPartyKidUnitOf,
  customPartyUnitPriceProblemOf,
  type CustomPartyCategory,
  type PartyBookingPackage,
  type PartyBookingProgramme,
  type RateMode,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { useCatalogStore } from '@/store/CatalogStoreContext';
import { inventoryFor, useSellableStockVersion, withPlatformStock } from '@/api/stock';
import { shopListedItems } from '@/lib/campaigns';
import { isOutOfStock } from '@/lib/merch';
import { satangText } from '@/lib/bahtText';
import { CustomPartyCategoryList } from './CustomPartyCategoryList';
import { CustomPartyLineRow } from './CustomPartyLineRow';
import { customPartyApi } from './customPartyApi';
import {
  customDraftSummaryOf,
  newCustomPartyDraft,
  programmeLimitsOf,
  programmeWordsOf,
  ticketShapeOf,
  withGuestRate,
  withItem,
  withKidTicket,
  withPrice,
  withProgrammeExtras,
  withQuantity,
  withTypedLine,
  withoutLine,
  type CustomItemOption,
  type CustomPartyDraft,
  type CustomTicketOption,
} from './customPartyDraft';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toSatang = (baht: number | undefined) => Math.round((Number(baht) || 0) * 100);

/**
 * SCRUM-1200 — "BUILD THE PARTY" (CUSTOM_PARTY_CONTRACT §2): the guest rate
 * first, then the categories on the left and what each offers on the right, as
 * the till's menu; the party's lines below, each with its quantity and its
 * price (price list, agreed, or free as agreed). The booking's right-hand
 * panel shows the running Total, Paid and Balance.
 *
 * Everything offered comes from data the till already loads (tickets, tiers,
 * menu, shop) or the OTO App serves (programmes, the Custom Party package's
 * decoration and reservations); nothing is priced in code. Used by the booking
 * and, without food, by "Change lines" on the party page.
 */
export function CustomPartyBuilder({
  draft,
  onChange: onDraftChange,
  rateMode,
  pkg,
  branchId,
  withFood = true,
  readOnlyRate = false,
  repriceOnOpen = true,
}: {
  draft: CustomPartyDraft | null;
  onChange: (d: CustomPartyDraft) => void;
  rateMode: RateMode;
  pkg: Pick<PartyBookingPackage, 'addOns'> | null;
  branchId: string | null;
  withFood?: boolean;
  readOnlyRate?: boolean;
  /**
   * False on "Change lines" (D1.3): a booked party opens on the prices it was booked at, and a
   * later price-list change touches none of them; only a change of rate re-prices.
   */
  repriceOnOpen?: boolean;
}) {
  const catalog = useCatalogStore();
  const tiers = useMemo(() => [...catalog.tiers].sort((a, b) => a.sortOrder - b.sortOrder), [catalog.tiers]);
  const defaultRate = tiers.find((t) => t.isDefault)?.id ?? 'tourist';
  const d = draft ?? newCustomPartyDraft(defaultRate);
  const [category, setCategory] = useState<CustomPartyCategory>('admission');
  const [programmes, setProgrammes] = useState<PartyBookingProgramme[] | null>(null);
  const [programmesError, setProgrammesError] = useState<string | null>(null);
  const [menuTab, setMenuTab] = useState<string | null>(null);
  const [typed, setTyped] = useState({ name: '', qty: 1, price: '' });
  const typedPriceProblem = typed.price.trim() === '' ? null : customPartyUnitPriceProblemOf(Math.round(Number(typed.price) * 100));

  useEffect(() => {
    if (!branchId || programmes) return;
    let live = true;
    customPartyApi
      .programmes(branchId)
      .then((a) => live && setProgrammes(a.programmes))
      .catch((err: unknown) => live && setProgrammesError(err instanceof Error ? err.message : 'The programmes could not be read.'));
    return () => {
      live = false;
    };
  }, [branchId, programmes]);

  // SCRUM-1200: each programme's extra children follow the kids and the programme, so every change
  // passes through them once the programme list (its limits and extra-child prices) is read.
  const limitOf = useMemo(() => (programmes ? programmeLimitsOf(programmes) : null), [programmes]);
  const onChange = (next: CustomPartyDraft) => onDraftChange(limitOf ? withProgrammeExtras(next, limitOf) : next);
  // A party opened before its extra children were shown (or on another count) is put in step on opening.
  useEffect(() => {
    if (!draft || !limitOf) return;
    const next = withProgrammeExtras(draft, limitOf);
    if (next !== draft) onDraftChange(next);
    // Once, when the programme list arrives: every later change passes through onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limitOf]);

  const tickets: CustomTicketOption[] = useMemo(
    () =>
      catalog.ticketTypes
        .filter((t) => !t.campaign && UUID.test(t.id))
        .map((t) => ({
          id: t.id,
          name: t.name,
          shape: ticketShapeOf(t),
          kidsCredit: t.creditRule?.appliesTo === 'kids' || t.creditRule?.appliesTo === 'both',
        })),
    [catalog.ticketTypes],
  );
  const { kids, adults } = customPartyAdmissionOf(d.lines);
  const ticket = tickets.find((t) => t.id === kids?.source.ref) ?? null;
  const summary = customDraftSummaryOf(d);
  const totalOf = new Map(summary.lines.map((l) => [l.id, l.totalSatang]));
  const counts = d.lines.reduce<Partial<Record<CustomPartyCategory, number>>>((acc, l) => ({ ...acc, [l.category]: (acc[l.category] ?? 0) + 1 }), {});

  const priceOf = (ww: { weekday: number; weekend: number }) => toSatang(rateMode === 'weekend' ? ww.weekend : ww.weekday);
  const topMenu = useMemo(() => {
    const tops = catalog.menuCategories.filter((c) => !c.parentId);
    const party = tops.filter((c) => /party/i.test(c.name));
    return [...party, ...tops.filter((c) => !party.includes(c))];
  }, [catalog.menuCategories]);
  const parentOf = (catId: string) => catalog.menuCategories.find((c) => c.id === catId)?.parentId ?? catId;
  // Food & Drinks opens on the first top category that has something in it (an empty "Party" tab
  // said "Nothing is set up here yet" while Food held the menu); every tab stays to choose.
  const firstMenuWithItems = topMenu.find((c) => catalog.menuItems.some((m) => UUID.test(m.id) && !!m.code && parentOf(m.category) === c.id));
  const chosenMenuTab = menuTab ?? firstMenuWithItems?.id ?? topMenu[0]?.id ?? null;
  // The shelf's counts, re-read after every sale the till closes.
  useSellableStockVersion();

  const itemsOf = (c: CustomPartyCategory): CustomItemOption[] => {
    switch (c) {
      case 'programme':
        return (programmes ?? []).map((p) => ({
          category: 'programme',
          kind: 'entertainment_template',
          ref: p.templateId,
          name: p.name,
          unitSatang: p.priceIsFrom ? null : p.unitSatang,
          hint: p.priceIsFrom ? `from ฿${satangText(p.unitSatang)}` : p.category,
        }));
      case 'decoration':
      case 'reservation':
        return (pkg?.addOns ?? [])
          .filter((a) => (a.category ?? '').toLowerCase() === c)
          .map((a) => ({ category: c, kind: 'package_line_template', ref: a.templateLineId, name: a.label, unitSatang: a.priceIsFrom ? null : a.unitSatang }));
      case 'food':
        return catalog.menuItems
          .filter((m) => UUID.test(m.id) && !!m.code && (!chosenMenuTab || parentOf(m.category) === chosenMenuTab))
          .map((m) => ({ category: 'food', kind: 'menu_product', ref: m.id, name: m.name, unitSatang: priceOf(m.price) }));
      case 'shop':
        return [
          ...catalog.addOns
            .filter((a) => UUID.test(a.id))
            .map((a) => {
              const socks = /sock/i.test(a.name);
              const inv = inventoryFor(a.inventoryItemId);
              return {
                category: 'shop' as const, kind: 'shop_product' as const, ref: a.id, name: a.name, unitSatang: priceOf(a.price), freeOnly: socks,
                hint: socks ? 'Free pairs as agreed; paid pairs are counted at settlement' : null,
                outOfStock: !!inv && inv.variants.reduce((sum, v) => sum + v.stock, 0) <= 0,
              };
            }),
          // As the Shop lists them: an item sold from Campaigns only (the Golden Ticket) is not a party line.
          ...shopListedItems(catalog.merchItems)
            .filter((m) => m.active && UUID.test(m.id))
            .map((m) => ({
              category: 'shop' as const, kind: 'shop_product' as const, ref: m.id, name: m.name, unitSatang: priceOf(m.price),
              outOfStock: isOutOfStock(withPlatformStock(m)),
            })),
        ];
      default:
        return [];
    }
  };

  const setRate = (rate: string) => onChange(withGuestRate(d, rate, rateMode, ticket));

  // Another date with another rate (staff went back to Date and time): the price-list lines follow it,
  // agreed and free lines stay. A Build opened on the same rate changes nothing.
  const openedOnRate = useRef(rateMode);
  useEffect(() => {
    if (!draft || !ticket) return;
    if (!repriceOnOpen && rateMode === openedOnRate.current) return;
    const find = (ref: string | null) =>
      catalog.menuItems.find((m) => m.id === ref) ?? catalog.addOns.find((a) => a.id === ref) ?? catalog.merchItems.find((m) => m.id === ref) ?? null;
    const next = withGuestRate(draft, draft.guestRate, rateMode, ticket, (l) => {
      if (l.source.kind !== 'menu_product' && l.source.kind !== 'shop_product') return null;
      const item = find(l.source.ref);
      return item ? priceOf(item.price) : null;
    });
    const prices = (ls: typeof draft.lines) => ls.map((l) => `${l.unitSatang}:${l.catalogueUnitSatang}`).join(',');
    if (prices(next.lines) !== prices(draft.lines) || next.freePerKid !== draft.freePerKid) onChange(next);
    // Only a change of rate re-prices; every other change is staff's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateMode]);
  const chooseTicket = (t: CustomTicketOption) => onChange(withKidTicket(d, t, rateMode));
  // After booking, food and drinks are shown read-only: they change through the kitchen plan.
  const lines = d.lines;

  // Below a desk's width (the counter's iPad minis held sideways) the builder fills the height it is
  // given: the guest rate in one row, then the categories, the catalogue and the party's lines side by
  // side, each scrolling on its own, so neither hides under the buttons below. At a desk (xl and wider)
  // it stands as before: the catalogue, then the lines under it.
  return (
    <div className="h-full min-h-0 flex flex-col gap-2 xl:block xl:h-auto xl:space-y-3" data-testid="custom-party-builder">
      <div className="shrink-0 rounded-xl border px-3 py-2 flex items-center gap-3 xl:block xl:p-3 xl:space-y-2">
        <Label className="shrink-0">Guest rate</Label>
        <div className="flex-1 grid grid-cols-3 gap-2">
          {tiers.map((t) => (
            <Button
              key={t.id}
              type="button"
              variant={d.guestRate === t.id ? 'default' : 'outline'}
              className="h-10 xl:h-11"
              disabled={readOnlyRate}
              onClick={() => setRate(t.id)}
              data-testid={`custom-rate-${t.id}`}
            >
              {t.name}
            </Button>
          ))}
        </div>
      </div>

      <div
        className="flex-1 min-h-0 grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-2 xl:grid-cols-[150px_minmax(0,1fr)] xl:grid-rows-none xl:gap-3"
        data-testid="custom-build-panes"
      >
        <div className="min-h-0 overflow-y-auto xl:overflow-visible">
          <CustomPartyCategoryList chosen={category} counts={counts} onChoose={setCategory} />
        </div>
        <div className="rounded-xl border p-3 min-h-0 overflow-y-auto xl:min-h-[180px] xl:max-h-[300px]" data-testid="custom-items">
          {category === 'admission' && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">One kids&apos; ticket for the party. Adults follow that ticket&apos;s adult price at this rate.</p>
              <div className="grid gap-2 grid-cols-1 xl:grid-cols-2">
                {tickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => chooseTicket(t)}
                    className={`text-left rounded-xl border p-3 transition-colors ${ticket?.id === t.id ? 'border-primary bg-primary/10' : 'hover:bg-muted/50'}`}
                    data-testid="custom-ticket"
                  >
                    <div className="font-bold text-sm">{t.name}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">฿{satangText(customPartyKidUnitOf(t.shape, d.guestRate, rateMode))} per kid</div>
                  </button>
                ))}
              </div>
              {kids && adults && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Kids</Label>
                    <QuantityStepper value={kids.quantity} min={1} max={500} onChange={(n) => onChange(withQuantity(d, kids.id, n))} ariaLabel="kid" />
                  </div>
                  <div className="space-y-1">
                    <Label>Adults</Label>
                    <QuantityStepper value={adults.quantity} min={0} max={500} onChange={(n) => onChange(withQuantity(d, adults.id, n))} ariaLabel="adult" />
                  </div>
                </div>
              )}
            </div>
          )}
          {category === 'food' && !withFood && (
            <p className="text-sm text-muted-foreground">After booking, food and drinks change through the kitchen plan or are ordered on the party&apos;s tab.</p>
          )}
          {category === 'food' && withFood && topMenu.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {topMenu.map((c) => (
                <Button key={c.id} type="button" size="sm" variant={chosenMenuTab === c.id ? 'default' : 'outline'} className="h-8" onClick={() => setMenuTab(c.id)}>
                  {c.name}
                </Button>
              ))}
            </div>
          )}
          {category === 'programme' && !programmes && (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              {programmesError ?? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Reading the programmes…
                </>
              )}
            </p>
          )}
          {category === 'other' && (
            <div className="grid grid-cols-2 xl:grid-cols-[minmax(0,1fr)_90px_110px_auto] gap-2 items-end">
              <div className="space-y-1 col-span-2 xl:col-span-1">
                <Label htmlFor="custom-typed-name">Item</Label>
                <Input id="custom-typed-name" value={typed.name} maxLength={200} onChange={(e) => setTyped({ ...typed, name: e.target.value })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custom-typed-qty">Quantity</Label>
                <Input id="custom-typed-qty" type="number" min={1} value={typed.qty} onChange={(e) => setTyped({ ...typed, qty: Math.max(1, Number(e.target.value) || 1) })} className="h-10" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custom-typed-price">Price ฿ each</Label>
                <Input id="custom-typed-price" type="number" min={0} value={typed.price} onChange={(e) => setTyped({ ...typed, price: e.target.value })} className="h-10" />
              </div>
              <Button
                type="button"
                className="h-10 gap-1"
                disabled={!typed.name.trim() || typed.price.trim() === '' || !!typedPriceProblem}
                onClick={() => {
                  onChange(withTypedLine(d, typed.name, typed.qty, Number(typed.price)));
                  setTyped({ name: '', qty: 1, price: '' });
                }}
                data-testid="custom-typed-add"
              >
                <Plus className="w-4 h-4" /> Add
              </Button>
              {typedPriceProblem && (
                <p className="col-span-full text-xs text-destructive" role="alert" data-testid="custom-typed-price-problem">
                  {typedPriceProblem}
                </p>
              )}
            </div>
          )}
          {category !== 'admission' && category !== 'other' && !(category === 'food' && !withFood) && (
            <div className="grid gap-2 grid-cols-1 xl:grid-cols-2">
              {itemsOf(category).map((item) => (
                <button
                  key={`${item.kind}:${item.ref}`}
                  type="button"
                  onClick={() => onChange(withItem(d, item))}
                  disabled={!kids}
                  className="text-left rounded-xl border p-2.5 hover:bg-muted/50 disabled:opacity-50"
                  data-testid="custom-item"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-sm break-words">{item.name}</span>
                    <span className="text-xs font-bold tabular-nums shrink-0">
                      {item.freeOnly ? 'Free' : item.unitSatang === null ? 'Agreed' : `฿${satangText(item.unitSatang)}`}
                    </span>
                  </div>
                  {item.hint && <div className="text-[11px] text-muted-foreground mt-0.5">{item.hint}</div>}
                  {item.outOfStock && (
                    <div className="text-[11px] text-destructive mt-0.5" data-testid="custom-item-out">
                      Out of stock now
                    </div>
                  )}
                </button>
              ))}
              {itemsOf(category).length === 0 && (category !== 'programme' || programmes) && (
                <p className="text-sm text-muted-foreground">Nothing is set up here yet. Type it under Other.</p>
              )}
            </div>
          )}
          {!kids && category !== 'admission' && <p className="text-xs text-amber-500 mt-2">Choose the kids&apos; ticket under Admission first.</p>}
        </div>

        <div className="min-h-0 overflow-y-auto space-y-2 xl:col-span-2 xl:overflow-visible" data-testid="custom-lines">

        {lines.map((l) => (
          <CustomPartyLineRow
            key={l.id}
            line={l}
            total={totalOf.get(l.id) ?? 0}
            freeAdults={summary.adultsIncluded}
            readOnly={!withFood && l.category === 'food'}
            onQuantity={(n) => onChange(withQuantity(d, l.id, n))}
            onPrice={(basis, agreed) => onChange(withPrice(d, l.id, basis, agreed))}
            onRemove={() => onChange(withoutLine(d, l.id))}
            words={programmeWordsOf(l, limitOf)}
          />
        ))}
        </div>
      </div>
    </div>
  );
}
