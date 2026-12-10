import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, Search, X } from 'lucide-react';
import {
  CUSTOM_PARTY_CATEGORY_WORDS,
  customPartyAdmissionOf,
  customPartyKidUnitOf,
  customPartyUnitPriceProblemOf,
  type CustomPartyCategory,
  type CustomPartyLine,
  type PartyBookingPackage,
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
import { useCustomPartyProgrammes, type CustomPartyProgrammesRead } from './useCustomPartyProgrammes';
import {
  CUSTOM_PARTY_ADMISSION_REQUIRED,
  CUSTOM_SHOP_TABS,
  admissionTicketsOf,
  customDraftSummaryOf,
  customMenuTabsOf,
  matchesSearch,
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
  type CustomShopTab,
  type CustomTicketOption,
} from './customPartyDraft';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toSatang = (baht: number | undefined) => Math.round((Number(baht) || 0) * 100);
/** SCRUM-1218 — the sections with a search box over their catalogue. */
const SEARCHED: readonly CustomPartyCategory[] = ['programme', 'decoration', 'food', 'reservation', 'shop'];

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
 *
 * SCRUM-1218 — in the booking (`showLines` false) the party's lines are not
 * drawn here: the order review beside the steps is where they change, and the
 * catalogue takes the width. A search box over Programs, Decoration, Food &
 * Drinks, Reservations and Shop finds an item by name across every tab of the
 * section. Food & Drinks keeps its Party, Food, Drinks and Special tabs; the
 * Shop has Merchandise, Workshop and Tickets & passes, the menu's own
 * categories of those names among them (their items are stored as before:
 * menu products under Food & Drinks, so the server and the kitchen plan read
 * them as they did).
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
  showLines = true,
  programmesRead,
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
  /** SCRUM-1218 — false in the booking: its order review holds the lines, and the builder fills its height at every width. */
  showLines?: boolean;
  /** SCRUM-1218 — the programmes as the booking read them; read here when not given. */
  programmesRead?: CustomPartyProgrammesRead;
}) {
  const catalog = useCatalogStore();
  const tiers = useMemo(() => [...catalog.tiers].sort((a, b) => a.sortOrder - b.sortOrder), [catalog.tiers]);
  const defaultRate = tiers.find((t) => t.isDefault)?.id ?? 'tourist';
  const d = draft ?? newCustomPartyDraft(defaultRate);
  const [category, setCategoryNow] = useState<CustomPartyCategory>('admission');
  const ownRead = useCustomPartyProgrammes(branchId, !programmesRead);
  const { programmes, error: programmesError } = programmesRead ?? ownRead;
  const [menuTab, setMenuTab] = useState<string | null>(null);
  const [shopTab, setShopTab] = useState<CustomShopTab>('Merchandise');
  // SCRUM-1218 — what is typed in the search box; cleared, the chosen tab shows again.
  const [search, setSearch] = useState('');
  const searching = search.trim() !== '';
  const setCategory = (c: CustomPartyCategory) => {
    setCategoryNow(c);
    setSearch('');
  };
  const [typed, setTyped] = useState({ name: '', qty: 1, price: '' });
  const typedPriceProblem = typed.price.trim() === '' ? null : customPartyUnitPriceProblemOf(Math.round(Number(typed.price) * 100));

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
  // SCRUM-1218 — Full Day Pass and Eat & Play only (every ticket when none is named so); nothing chosen for staff.
  const admissionTickets = admissionTicketsOf(tickets, ticket?.id ?? null);
  // While admission is required, nothing else is added before the kids' ticket (said under the catalogue).
  const needsTicket = CUSTOM_PARTY_ADMISSION_REQUIRED && !kids;
  const summary = customDraftSummaryOf(d);
  const totalOf = new Map(summary.lines.map((l) => [l.id, l.totalSatang]));

  const priceOf = (ww: { weekday: number; weekend: number }) => toSatang(rateMode === 'weekend' ? ww.weekend : ww.weekday);
  const parentOf = (catId: string) => catalog.menuCategories.find((c) => c.id === catId)?.parentId ?? catId;
  // SCRUM-1218 — the top menu categories under Food & Drinks (Party, Food, Drinks, Special) and under the Shop's tabs.
  const menuTabs = useMemo(() => customMenuTabsOf(catalog.menuCategories.filter((c) => !c.parentId)), [catalog.menuCategories]);
  const topMenu = menuTabs.food;
  const shopTopOf = useMemo(() => {
    const out = new Map<string, CustomShopTab>();
    for (const tab of CUSTOM_SHOP_TABS) for (const c of menuTabs.shop[tab]) out.set(c.id, tab);
    return out;
  }, [menuTabs]);
  const sellable = catalog.menuItems.filter((m) => UUID.test(m.id) && !!m.code);
  // Food & Drinks opens on the first top category that has something in it (an empty "Party" tab
  // said "Nothing is set up here yet" while Food held the menu); every tab stays to choose.
  const firstMenuWithItems = topMenu.find((c) => sellable.some((m) => parentOf(m.category) === c.id));
  const chosenMenuTab = menuTab ?? firstMenuWithItems?.id ?? topMenu[0]?.id ?? null;
  // The shelf's counts, re-read after every sale the till closes.
  useSellableStockVersion();

  /** A menu item as a line to add: stored as before (a menu product under Food & Drinks), whichever tab shows it. */
  const menuOption = (m: (typeof sellable)[number]): CustomItemOption => ({ category: 'food', kind: 'menu_product', ref: m.id, name: m.name, unitSatang: priceOf(m.price) });
  /** Food & Drinks: one top category's items, or (null) every Food & Drinks tab's. */
  const foodItemsOf = (tab: string | null): CustomItemOption[] => {
    const tops = new Set(topMenu.map((c) => c.id));
    return sellable
      .filter((m) => {
        const top = parentOf(m.category);
        if (tab) return top === tab;
        // A branch with no top categories at all: its whole menu, as before.
        return topMenu.length === 0 ? !shopTopOf.has(top) : tops.has(top);
      })
      .map(menuOption);
  };
  /** The till's own shop: its add-ons and merchandise. */
  const shopProducts = (): CustomItemOption[] => [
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
  /** The Shop's tab: today's shop items under Merchandise, and the menu's own categories of that name. */
  const shopItemsOf = (tab: CustomShopTab): CustomItemOption[] => [
    ...(tab === 'Merchandise' ? shopProducts() : []),
    ...sellable.filter((m) => shopTopOf.get(parentOf(m.category)) === tab).map(menuOption),
  ];

  /** The section a line is counted under: a menu product from a Shop tab's category counts under Shop. */
  const sectionOf = (l: CustomPartyLine): CustomPartyCategory => {
    if (l.source.kind !== 'menu_product') return l.category;
    const item = catalog.menuItems.find((m) => m.id === l.source.ref);
    return item && shopTopOf.has(parentOf(item.category)) ? 'shop' : l.category;
  };
  const counts = d.lines.reduce<Partial<Record<CustomPartyCategory, number>>>((acc, l) => {
    const s = sectionOf(l);
    return { ...acc, [s]: (acc[s] ?? 0) + 1 };
  }, {});

  /** What a section offers: its chosen tab, or while searching every tab of it, by name. */
  const shownItemsOf = (c: CustomPartyCategory): CustomItemOption[] => {
    if (!searching) {
      if (c === 'food') return foodItemsOf(chosenMenuTab);
      if (c === 'shop') return shopItemsOf(shopTab);
      return itemsOf(c);
    }
    const all = c === 'food' ? foodItemsOf(null) : c === 'shop' ? CUSTOM_SHOP_TABS.flatMap(shopItemsOf) : itemsOf(c);
    return all.filter((item) => matchesSearch(item.name, search));
  };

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
        return foodItemsOf(chosenMenuTab);
      case 'shop':
        return shopItemsOf(shopTab);
      default:
        return [];
    }
  };


  const setRate = (rate: string) => onChange(withGuestRate(d, rate, rateMode, ticket));

  // Another date with another rate (staff went back to Date and time): the price-list lines follow it,
  // agreed and free lines stay. A Build opened on the same rate changes nothing.
  const openedOnRate = useRef(rateMode);
  useEffect(() => {
    if (!draft || (!ticket && CUSTOM_PARTY_ADMISSION_REQUIRED)) return;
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
  // The chosen ticket pressed again comes off the party, with its adults' entry, while admission is optional.
  const chooseTicket = (t: CustomTicketOption) =>
    onChange(!CUSTOM_PARTY_ADMISSION_REQUIRED && kids && ticket?.id === t.id ? withoutLine(d, kids.id) : withKidTicket(d, t, rateMode));
  // After booking, food and drinks are shown read-only: they change through the kitchen plan.
  const lines = d.lines;
  const searchable = SEARCHED.includes(category) && !(category === 'food' && !withFood);
  const shown = category !== 'admission' && category !== 'other' && !(category === 'food' && !withFood) ? shownItemsOf(category) : [];
  const tabButton = (key: string, label: string, chosen: boolean, choose: () => void) => (
    <Button
      key={key}
      type="button"
      size="sm"
      variant={chosen && !searching ? 'default' : 'outline'}
      className="h-8"
      onClick={() => {
        choose();
        setSearch('');
      }}
      data-testid="custom-tab"
    >
      {label}
    </Button>
  );

  // Below a desk's width (the counter's iPad minis held sideways) the builder fills the height it is
  // given: the guest rate in one row, then the categories, the catalogue and the party's lines side by
  // side, each scrolling on its own, so neither hides under the buttons below. At a desk (xl and wider)
  // it stands as before: the catalogue, then the lines under it. SCRUM-1218 — in the booking (no lines
  // here) it fills its height at every width, the catalogue beside the categories.
  const fill = !showLines;
  return (
    <div className={fill ? 'h-full min-h-0 flex flex-col gap-2 xl:gap-3' : 'h-full min-h-0 flex flex-col gap-2 xl:block xl:h-auto xl:space-y-3'} data-testid="custom-party-builder">
      <div className={`shrink-0 rounded-xl border px-3 py-2 flex items-center gap-3 ${fill ? '' : 'xl:block xl:p-3 xl:space-y-2'}`}>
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
        className={
          fill
            ? 'flex-1 min-h-0 grid grid-cols-[150px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-2 xl:gap-3'
            : 'flex-1 min-h-0 grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-2 xl:grid-cols-[150px_minmax(0,1fr)] xl:grid-rows-none xl:gap-3'
        }
        data-testid="custom-build-panes"
      >
        <div className={fill ? 'min-h-0 overflow-y-auto' : 'min-h-0 overflow-y-auto xl:overflow-visible'}>
          <CustomPartyCategoryList chosen={category} counts={counts} onChoose={setCategory} />
        </div>
        <div className={`rounded-xl border p-3 min-h-0 flex flex-col gap-2 ${fill ? '' : 'xl:min-h-[180px] xl:max-h-[300px]'}`} data-testid="custom-items">
          {searchable && (
            <div className="relative shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${CUSTOM_PARTY_CATEGORY_WORDS[category]}`}
                aria-label={`Search ${CUSTOM_PARTY_CATEGORY_WORDS[category]}`}
                enterKeyHint="search"
                autoComplete="off"
                maxLength={100}
                className="h-10 pl-9 pr-10"
                data-testid="custom-search"
              />
              {searching && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8"
                  onClick={() => setSearch('')}
                  aria-label="Clear the search"
                  data-testid="custom-search-clear"
                >
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>
          )}
          {category === 'food' && withFood && topMenu.length > 0 && (
            <div className="shrink-0 flex flex-wrap gap-1.5" data-testid="custom-food-tabs">
              {topMenu.map((c) => tabButton(c.id, c.name, chosenMenuTab === c.id, () => setMenuTab(c.id)))}
            </div>
          )}
          {category === 'shop' && (
            <div className="shrink-0 flex flex-wrap gap-1.5" data-testid="custom-shop-tabs">
              {CUSTOM_SHOP_TABS.map((tab) => tabButton(tab, tab, shopTab === tab, () => setShopTab(tab)))}
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto" data-testid="custom-items-list">
            {category === 'admission' && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">One kids&apos; ticket for the party. Adults follow that ticket&apos;s adult price at this rate.</p>
                <div className={`grid gap-2 grid-cols-1 ${fill ? 'sm:grid-cols-2' : 'xl:grid-cols-2'}`}>
                  {admissionTickets.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => chooseTicket(t)}
                      aria-pressed={ticket?.id === t.id}
                      className={`text-left rounded-xl border p-3 transition-colors ${ticket?.id === t.id ? 'border-primary bg-primary/10' : 'hover:bg-muted/50'}`}
                      data-testid="custom-ticket"
                    >
                      <div className="font-bold text-sm">{t.name}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">฿{satangText(customPartyKidUnitOf(t.shape, d.guestRate, rateMode))} per kid</div>
                    </button>
                  ))}
                </div>
                {ticket && !CUSTOM_PARTY_ADMISSION_REQUIRED && (
                  <p className="text-xs text-muted-foreground" data-testid="custom-ticket-remove-hint">
                    To take admission off, press the chosen ticket again or bring Kids down to 0.
                  </p>
                )}
                {kids && adults && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label>Kids</Label>
                      <QuantityStepper
                        value={kids.quantity}
                        min={CUSTOM_PARTY_ADMISSION_REQUIRED ? 1 : 0}
                        max={500}
                        onChange={(n) => onChange(n <= 0 ? withoutLine(d, kids.id) : withQuantity(d, kids.id, n))}
                        ariaLabel="kid"
                      />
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
              <div className={`grid gap-2 grid-cols-1 ${fill ? 'sm:grid-cols-2' : 'xl:grid-cols-2'}`}>
                {shown.map((item) => (
                  <button
                    key={`${item.kind}:${item.ref}`}
                    type="button"
                    onClick={() => onChange(withItem(d, item))}
                    disabled={needsTicket}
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
                {shown.length === 0 && (category !== 'programme' || programmes) && (
                  <p className="text-sm text-muted-foreground col-span-full" data-testid="custom-items-none">
                    {searching
                      ? `Nothing in ${CUSTOM_PARTY_CATEGORY_WORDS[category]} is called “${search.trim()}”. Clear the search to see every item.`
                      : 'Nothing is set up here yet. Type it under Other.'}
                  </p>
                )}
              </div>
            )}
            {needsTicket && category !== 'admission' && <p className="text-xs text-amber-500 mt-2">Choose the kids&apos; ticket under Admission first.</p>}
          </div>
        </div>

        {showLines && (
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
        )}
      </div>
    </div>
  );
}
