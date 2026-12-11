import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Info, Loader2, Minus, Plus, Search, X } from 'lucide-react';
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
 * categories of those names among them. A menu item picked under the Shop is
 * a shop line (the owner's answer of 11 Dec): off the kitchen plan, and
 * changed after booking like the shop's own items.
 *
 * SCRUM-1236 — laid out as the design page's "Build the party": the sections
 * in a sidebar with their counts, the search and the guest rate (a segmented
 * control) in one toolbar, the sub-categories as chips, and each item a
 * till-style tile, three a row, that turns tinted with − count + once added.
 * Every press calls the same draft changes as before.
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
  const programmeChips = useMemo(() => {
    const names: string[] = [];
    for (const p of programmes ?? []) {
      const c = (p.category ?? '').trim();
      if (c && !names.includes(c)) names.push(c);
    }
    return names.length >= 2 ? names : [];
  }, [programmes]);
  const [menuTab, setMenuTab] = useState<string | null>(null);
  const [shopTab, setShopTab] = useState<CustomShopTab>('Merchandise');
  // SCRUM-1218 — what is typed in the search box; cleared, the chosen tab shows again.
  const [search, setSearch] = useState('');
  const searching = search.trim() !== '';
  const setCategory = (c: CustomPartyCategory) => {
    setCategoryNow(c);
    setSearch('');
  };
  // SCRUM-1236 — Programs' chips: All, then each category the programme list names (shown when it names two or more).
  const [programmeChip, setProgrammeChip] = useState<string | null>(null);
  const chosenChip = programmeChip !== null && programmeChips.includes(programmeChip) ? programmeChip : null;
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
  /** SCRUM-1236 — a menu item's tile sub-line: its own menu category, where it sits under a top one. */
  const subCategoryOf = (catId: string) => {
    const c = catalog.menuCategories.find((x) => x.id === catId);
    return c?.parentId ? c.name : null;
  };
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

  /** A menu item under Food & Drinks as a line to add: a menu product, for the kitchen plan. */
  const menuOption = (m: (typeof sellable)[number]): CustomItemOption => ({
    category: 'food', kind: 'menu_product', ref: m.id, name: m.name, unitSatang: priceOf(m.price), hint: subCategoryOf(m.category),
  });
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
          hint: socks ? 'Agreed pairs free · extra counted at settlement' : null,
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
  /**
   * SCRUM-1218 — a menu item picked under the Shop is a shop line (the owner's answer of 11 Dec): a shop
   * product under Shop, so it stays off the kitchen plan and is changed after booking like the shop's own
   * items. The api prices it from the same product by its id.
   */
  const shopMenuOption = (m: (typeof sellable)[number]): CustomItemOption => ({ ...menuOption(m), category: 'shop', kind: 'shop_product' });
  /** The Shop's tab: today's shop items under Merchandise, and the menu's own categories of that name. */
  const shopItemsOf = (tab: CustomShopTab): CustomItemOption[] => [
    ...(tab === 'Merchandise' ? shopProducts() : []),
    ...sellable.filter((m) => shopTopOf.get(parentOf(m.category)) === tab).map(shopMenuOption),
  ];

  /** The section a line is counted under: a menu product from a Shop tab's category (booked before SCRUM-1218's fix) counts under Shop. */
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
      return itemsOf(c, c === 'programme' ? chosenChip : null);
    }
    const all = c === 'food' ? foodItemsOf(null) : c === 'shop' ? CUSTOM_SHOP_TABS.flatMap(shopItemsOf) : itemsOf(c);
    return all.filter((item) => matchesSearch(item.name, search));
  };

  const itemsOf = (c: CustomPartyCategory, programmeCategory: string | null = null): CustomItemOption[] => {
    switch (c) {
      case 'programme':
        return (programmes ?? []).filter((p) => programmeCategory === null || (p.category ?? '').trim() === programmeCategory).map((p) => ({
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
  const fill = !showLines;
  // SCRUM-1236 — a section's sub-categories as chips under the search (the chosen one tinted).
  const tabButton = (key: string, label: string, chosen: boolean, choose: () => void, testId = 'custom-tab') => (
    <button
      key={key}
      type="button"
      aria-pressed={chosen && !searching}
      className={`h-8 px-3 rounded-full border-[1.5px] text-[13px] whitespace-nowrap transition-colors ${
        chosen && !searching ? 'border-primary bg-primary/10 text-primary font-bold' : 'border-border bg-card font-semibold hover:bg-muted/50'
      }`}
      onClick={() => {
        choose();
        setSearch('');
      }}
      data-testid={testId}
    >
      {label}
    </button>
  );

  /** The party's lines of one catalogue item (a programme may stand on the party more than once). */
  const linesOf = (item: CustomItemOption) => d.lines.filter((l) => l.source.kind === item.kind && l.source.ref === item.ref);
  /** One fewer: the last of its lines down by one, or off the party at one (as the order review's own controls do). */
  const oneFewer = (ls: readonly CustomPartyLine[]) => {
    const last = ls.at(-1);
    if (last) onChange(last.quantity > 1 ? withQuantity(d, last.id, last.quantity - 1) : withoutLine(d, last.id));
  };
  /** SCRUM-1236 — the added tile's − count + in its corner. */
  const countPill = (name: string, count: number, fewer: () => void, more: () => void) => (
    <div className="absolute right-2.5 bottom-2 h-7 p-px rounded-full bg-primary text-primary-foreground flex items-center" data-testid="custom-item-count">
      <button type="button" aria-label={`Remove one ${name}`} onClick={fewer} className="w-[26px] h-[26px] rounded-full flex items-center justify-center hover:bg-white/15">
        <Minus className="w-4 h-4" strokeWidth={2.4} />
      </button>
      <span className="min-w-[18px] text-center text-[13px] font-bold tabular-nums">{count}</span>
      <button type="button" aria-label={`Add one more ${name}`} onClick={more} className="w-[26px] h-[26px] rounded-full flex items-center justify-center hover:bg-white/15">
        <Plus className="w-4 h-4" strokeWidth={2.4} />
      </button>
    </div>
  );
  const outTag = (
    <span className="h-5 px-[7px] rounded-full bg-muted-foreground/15 text-muted-foreground text-[10px] font-bold uppercase tracking-wide flex items-center whitespace-nowrap" data-testid="custom-item-out">
      Out of stock now
    </span>
  );
  /**
   * SCRUM-1236 — one catalogue item as a till-style tile: name (two lines at most), its sub-line, its
   * price and, in the corner, "+"; added, the tile is tinted and the corner holds − count +. A press on
   * the tile adds one, as before; an item the shelf holds none of today is dimmed with its tag.
   */
  const itemTile = (item: CustomItemOption) => {
    const ls = linesOf(item);
    const count = ls.reduce((s, l) => s + l.quantity, 0);
    const added = ls.length > 0;
    return (
      <div key={`${item.kind}:${item.ref}`} className="relative">
        <button
          type="button"
          onClick={() => onChange(withItem(d, item))}
          disabled={needsTicket}
          className={`w-full ${fill ? 'h-(--tile)' : 'h-24'} text-left rounded-[14px] px-2.5 pt-2.5 pb-2 flex flex-col justify-between gap-1 transition-colors disabled:opacity-50 ${
            added ? 'border-[1.5px] border-primary bg-primary/5' : item.outOfStock ? 'border bg-muted opacity-75' : 'border bg-card hover:bg-muted/50'
          }`}
          data-testid="custom-item"
        >
          <div className="min-w-0 flex flex-col gap-0.5">
            <span className="text-[13px] font-semibold leading-tight line-clamp-2 break-words">{item.name}</span>
            {added && item.outOfStock ? <div className="flex">{outTag}</div> : item.hint && <div className="text-[11px] text-muted-foreground truncate">{item.hint}</div>}
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="text-sm font-bold tabular-nums whitespace-nowrap">{item.freeOnly ? 'Free' : item.unitSatang === null ? 'Agreed' : `฿${satangText(item.unitSatang)}`}</div>
            {added ? (
              <div aria-hidden="true" className="w-[72px] h-7 shrink-0" />
            ) : item.outOfStock ? (
              outTag
            ) : (
              <div aria-hidden="true" className="w-[30px] h-[30px] shrink-0 rounded-full border-[1.5px] border-primary bg-card text-primary flex items-center justify-center">
                <Plus className="w-4 h-4" strokeWidth={2.4} />
              </div>
            )}
          </div>
        </button>
        {added && !needsTicket && countPill(item.name, count, () => oneFewer(ls), () => onChange(withItem(d, item)))}
      </div>
    );
  };
  const typedLines = d.lines.filter((l) => l.source.kind === 'typed');
  const tileGrid = fill ? 'grid-cols-3' : 'grid-cols-2 xl:grid-cols-3';

  // Below a desk's width (the counter's iPad minis held sideways) the builder fills the height it is
  // given: the categories, the catalogue and the party's lines side by side, each scrolling on its own,
  // so neither hides under the buttons below. At a desk (xl and wider) it stands as before: the
  // catalogue, then the lines under it. SCRUM-1218 — in the booking (no lines here) it fills its height
  // at every width, the catalogue beside the categories. SCRUM-1236 — the guest rate is a segmented
  // control in the catalogue's toolbar, beside the search.
  return (
    <div className={fill ? 'h-full min-h-0 flex flex-col' : 'h-full min-h-0 flex flex-col xl:block xl:h-auto'} data-testid="custom-party-builder">
      <div
        className={
          fill
            ? 'flex-1 min-h-0 grid grid-cols-[150px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-3.5 compact:grid-cols-[132px_minmax(0,1fr)] compact:gap-3'
            : 'flex-1 min-h-0 grid grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-2 xl:grid-cols-[150px_minmax(0,1fr)] xl:grid-rows-none xl:gap-3'
        }
        data-testid="custom-build-panes"
      >
        <div className={`min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${fill ? '' : 'xl:overflow-visible'}`}>
          <CustomPartyCategoryList chosen={category} counts={counts} onChoose={setCategory} />
        </div>
        <section aria-label="Items" className={`min-h-0 flex flex-col gap-2.5 ${fill ? '' : 'xl:min-h-[180px] xl:max-h-[300px]'}`} data-testid="custom-items">
          <div className={`shrink-0 flex items-center gap-2.5 ${fill ? 'compact:flex-wrap compact:gap-2' : 'flex-wrap xl:flex-nowrap'}`}>
            {searchable ? (
              <div className={`relative flex-1 min-w-0 ${fill ? 'compact:basis-full compact:order-last' : ''}`}>
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-muted-foreground pointer-events-none" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Search ${CUSTOM_PARTY_CATEGORY_WORDS[category]}`}
                  aria-label={`Search ${CUSTOM_PARTY_CATEGORY_WORDS[category]}`}
                  enterKeyHint="search"
                  autoComplete="off"
                  maxLength={100}
                  className="h-11 rounded-[12px] bg-card pl-10 pr-10 text-[15px]"
                  data-testid="custom-search"
                />
                {searching && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9"
                    onClick={() => setSearch('')}
                    aria-label="Clear the search"
                    data-testid="custom-search-clear"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                )}
              </div>
            ) : (
              <p
                className={`min-w-0 text-[13px] leading-snug text-muted-foreground flex items-center gap-2 ${fill || category === 'other' ? 'flex-1' : 'basis-full xl:basis-auto xl:flex-1'} ${
                  fill ? 'compact:basis-full compact:order-last' : ''
                }`}
              >
                <Info className="w-4 h-4 shrink-0 text-sky-700" />
                {category === 'other'
                  ? 'Anything not on the list: it goes on the party’s bill with the price you type.'
                  : category === 'food'
                    ? 'After booking, food and drinks change through the kitchen plan or are ordered on the party’s tab.'
                    : 'One kids’ ticket for the party. Adults follow that ticket’s adult price at this rate.'}
              </p>
            )}
            {/* Under Other, as the design page draws it, the typed item's card stands alone: the rate is set on the other sections. */}
            {category !== 'other' && (
              <div role="group" aria-label="Guest rate" className={`shrink-0 ml-auto flex items-center gap-0.5 p-1 rounded-full bg-muted ${fill ? 'compact:ml-0' : ''}`}>
                {tiers.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={d.guestRate === t.id}
                    className={`h-9 px-3 rounded-full text-[13px] whitespace-nowrap transition-colors disabled:opacity-60 ${
                      d.guestRate === t.id ? 'bg-primary text-primary-foreground font-bold' : 'text-muted-foreground font-semibold hover:bg-card/70'
                    }`}
                    disabled={readOnlyRate}
                    onClick={() => setRate(t.id)}
                    data-testid={`custom-rate-${t.id}`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {category === 'programme' && programmeChips.length > 0 && (
            <div className="shrink-0 flex flex-wrap gap-1.5" data-testid="custom-programme-tabs">
              {tabButton('all', 'All', chosenChip === null, () => setProgrammeChip(null), 'custom-programme-tab')}
              {programmeChips.map((c) => tabButton(c, c, chosenChip === c, () => setProgrammeChip(c), 'custom-programme-tab'))}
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
          <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5" data-testid="custom-items-list">
            {category === 'admission' && (
              <div className="flex flex-col gap-2.5">
                <div className={`grid gap-2 grid-cols-1 ${fill ? 'sm:grid-cols-2' : 'xl:grid-cols-2'}`}>
                  {admissionTickets.map((t) => {
                    const on = ticket?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => chooseTicket(t)}
                        aria-pressed={on}
                        className={`relative ${fill ? 'min-h-(--tile)' : 'min-h-[96px]'} text-left rounded-[14px] px-3 pt-2.5 pb-2 flex flex-col justify-between gap-1 transition-colors ${
                          on ? 'border-[1.5px] border-primary bg-primary/5' : 'border bg-card hover:bg-muted/50'
                        }`}
                        data-testid="custom-ticket"
                      >
                        <div className="font-bold text-sm leading-tight pr-8 line-clamp-2 break-words">{t.name}</div>
                        <div className="text-sm tabular-nums">
                          <span className="font-bold">฿{satangText(customPartyKidUnitOf(t.shape, d.guestRate, rateMode))}</span>
                          <span className="text-xs text-muted-foreground"> per kid</span>
                        </div>
                        {on && (
                          <span aria-hidden="true" className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {ticket && !CUSTOM_PARTY_ADMISSION_REQUIRED && (
                  <p className="text-xs text-muted-foreground" data-testid="custom-ticket-remove-hint">
                    To take admission off, press the chosen ticket again or bring Kids down to 0.
                  </p>
                )}
                {kids && adults && (
                  <div className="rounded-[14px] border bg-card px-3 py-2.5 grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-[13px] font-semibold">Kids</Label>
                      <QuantityStepper
                        value={kids.quantity}
                        min={CUSTOM_PARTY_ADMISSION_REQUIRED ? 1 : 0}
                        max={500}
                        onChange={(n) => onChange(n <= 0 ? withoutLine(d, kids.id) : withQuantity(d, kids.id, n))}
                        ariaLabel="kid"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[13px] font-semibold">Adults</Label>
                      <QuantityStepper value={adults.quantity} min={0} max={500} onChange={(n) => onChange(withQuantity(d, adults.id, n))} ariaLabel="adult" />
                    </div>
                  </div>
                )}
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
              <div className="flex flex-col gap-2.5">
                <div className={`rounded-2xl border bg-card p-3.5 grid gap-3 items-end ${fill ? 'grid-cols-[minmax(0,1fr)_120px_96px]' : 'grid-cols-2 xl:grid-cols-[minmax(0,1fr)_120px_96px]'}`}>
                  <div className={`space-y-1.5 min-w-0 ${fill ? '' : 'col-span-2 xl:col-span-1'}`}>
                    <Label htmlFor="custom-typed-name" className="text-[13px] font-semibold">Item</Label>
                    <Input id="custom-typed-name" value={typed.name} maxLength={200} onChange={(e) => setTyped({ ...typed, name: e.target.value })} className="h-12 rounded-[12px] text-[15px]" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="custom-typed-price" className="text-[13px] font-semibold">Price ฿ each</Label>
                    <Input id="custom-typed-price" type="number" min={0} value={typed.price} onChange={(e) => setTyped({ ...typed, price: e.target.value })} className="h-12 rounded-[12px] text-[15px] font-semibold tabular-nums" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="custom-typed-qty" className="text-[13px] font-semibold">Quantity</Label>
                    <Input id="custom-typed-qty" type="number" min={1} value={typed.qty} onChange={(e) => setTyped({ ...typed, qty: Math.max(1, Number(e.target.value) || 1) })} className="h-12 rounded-[12px] text-[15px] font-semibold tabular-nums" />
                  </div>
                  <Button
                    type="button"
                    className="col-span-full h-12 rounded-[12px] gap-2 text-[15px] font-bold"
                    disabled={!typed.name.trim() || typed.price.trim() === '' || !!typedPriceProblem}
                    onClick={() => {
                      onChange(withTypedLine(d, typed.name, typed.qty, Number(typed.price)));
                      setTyped({ name: '', qty: 1, price: '' });
                    }}
                    data-testid="custom-typed-add"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2.4} /> Add to the party
                  </Button>
                  {typedPriceProblem && (
                    <p className="col-span-full text-xs text-destructive" role="alert" data-testid="custom-typed-price-problem">
                      {typedPriceProblem}
                    </p>
                  )}
                </div>
                {fill && typedLines.length > 0 && (
                  <>
                    <div className="h-[22px] pt-1 flex items-center justify-between">
                      <h3 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Added under Other</h3>
                      <span className="text-xs text-muted-foreground">
                        {typedLines.length} {typedLines.length === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                    <div className={`grid gap-2 content-start ${tileGrid}`} data-testid="custom-typed-lines">
                      {typedLines.map((l) => (
                        <div key={l.id} className="relative">
                          <div className="h-(--tile) rounded-[14px] border-[1.5px] border-primary bg-primary/5 px-2.5 pt-2.5 pb-2 flex flex-col justify-between gap-1">
                            <div className="min-w-0 flex flex-col gap-0.5">
                              <span className="text-[13px] font-semibold leading-tight line-clamp-2 break-words">{l.name}</span>
                              <div className="text-[11px] text-muted-foreground truncate">Custom item</div>
                            </div>
                            <div className="text-sm font-bold tabular-nums whitespace-nowrap">฿{satangText(l.unitSatang)}</div>
                          </div>
                          {countPill(
                            l.name,
                            l.quantity,
                            () => oneFewer([l]),
                            () => onChange(withQuantity(d, l.id, l.quantity + 1)),
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            {category !== 'admission' && category !== 'other' && !(category === 'food' && !withFood) && (
              <div className={`grid gap-2 content-start ${tileGrid}`}>
                {shown.map(itemTile)}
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
        </section>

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
