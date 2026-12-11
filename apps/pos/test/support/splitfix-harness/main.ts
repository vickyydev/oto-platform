import { createElement as h, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { OperatorProvider } from '@/auth/OperatorContext';
import { StepCustomerType } from '@/components/till/StepCustomerType';
import { StepIdentify } from '@/components/till/StepIdentify';
import { StepConfirmation, type SaleIssue } from '@/components/till/StepConfirmation';
import { MenuGrid } from '@/components/fnb/MenuGrid';
import { MerchGrid } from '@/components/merch/MerchGrid';
import { MerchCustomerDisplay } from '@/components/merch/MerchCustomerDisplay';
import { StrandedList } from '@/components/eod/StrandedList';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { LanguageProvider } from '@/i18n/LanguageContext';
import { loadSellableStock } from '@/api/stock';
import { getMenuCategories, getTicketTypes } from '@/mockApi';
import { upsertMenuCategory, deleteMenuCategory } from '@/store/catalogStore';
import { HISTORY_SEARCH_PLACEHOLDER } from '@/lib/historyLookup';
import { platformId, type TaxBreakdownBaht } from '@/lib/cartWire';
import type { EodStrandedRow } from '@oto/shared';
import type { CartLine, Member, MenuItem, MerchItem, MerchOrderLine, Sale, TicketType, Wristband } from '@/types';
import type { EventCalendarItem, TicketCampaign } from '@oto/shared';
import { PartyCalendar } from '@/components/parties/calendar/PartyCalendar';
import { calendarGridOf } from '@/components/parties/calendar/partyCalendarDays';
import type { CampaignGroup } from '@/lib/campaigns';
import { CampaignsDoor, GoldenChoice, GoldenEntry, GroupSale, type GoldenGift } from '@/components/till/campaigns/CampaignsDoor';
import { FoodSafetyBanner } from '@/components/fnb/FoodSafetyBanner';
import { CatalogStoreProvider } from '@/store/CatalogStoreContext';
import { upsertTicketType } from '@/store/catalogStore';
import { CustomPartyBuilder } from '@/components/parties/booking/custom/CustomPartyBuilder';
import { CustomPartyLinesWindow } from '@/components/parties/CustomPartyLinesWindow';
import { newCustomPartyDraft, withItem, withKidTicket, ticketShapeOf, type CustomPartyDraft } from '@/components/parties/booking/custom/customPartyDraft';
import { readSplitFix } from './measure';
import { GROUPED_MENU, groupedDishes, readSubRows, revealInMenu, withLongName } from './sub-rows';
import { Ban, ChevronUp, Gift, GlassWater, ShoppingCart, StickyNote } from 'lucide-react';
import '@/fonts.css';
import '@/index.css';

/**
 * SCRUM-959 — the page `test/s959-split-view-measured.test.ts` drives: the
 * screens the split view's proof of 12 November found cut, each drawn by the
 * till's own components in the frame its page draws them in (the frames'
 * classes are pinned against the pages by the test), at the window the test
 * sets, with the till's chrome above at the height staging measured.
 *
 *   `tiers-two-line`   the rate cards after "Show all rates", for a member
 *                      whose name takes two lines (picture 01b);
 *   `identify`         the Membership Check waiting for the phone (20b);
 *   `confirm`          Payment Successful with the credit column (03d, 06d);
 *   `fnb-menu`         the F&B menu, staging's categories and dishes (20c,
 *                      14a), one dish in the order;
 *   `merch-grid`       the Shop's grid, staging's items (16a);
 *   `merch-display`    the Shop's customer half with two lines (16e);
 *   `history-search`   History's search row (14f);
 *   `stranded`         the phone End of Day's "Still counted inside" with a
 *                      long band code (17b).
 *   `fnb-menu-grouped` SCRUM-994: the F&B menu as staging groups it on 13
 *                      November (Food, Drinks, Special and their
 *                      sub-categories), three dishes in every one; at a
 *                      desk, or with `frame=phone` in the phone till's frame;
 *                      `long=1` adds a 40-character name under Drinks;
 *                      `banners=allergy[,noauth|,prepaid]` draws the staff
 *                      banners of a scanned band above the menu.
 *
 * `split=1` puts the staff half beside the customer half (`w-1/2`), as the
 * test harness the park runs on one screen does; `split=0` is full width.
 * `theme=dark` draws the page dark (the pictures); the default is light.
 */
const params = new URLSearchParams(window.location.search);
const screen = params.get('screen') ?? 'tiers-two-line';
const split = params.get('split') === '1';
const phoneFrame = params.get('frame') === 'phone';
const longName = params.get('long') === '1';
const dark = params.get('theme') === 'dark';
/** The till's chrome above the screen, when a reading needs staging's taller one (its banners: 258). */
const chrome = Number(params.get('chrome')) || 206;

// --- The platform's answers: an empty shelf, so nothing is stock-tracked ---------

const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href);
  if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
  const body = /\/stock\/sellable$/.test(url.pathname) ? { branchId: 'harness-branch', products: [] }
    // SCRUM-1203 — a Golden Ticket's code, checked: unused, a gift ticket (what the code step reads).
    : url.pathname === '/api/vouchers/lookup' ? { voucher: { code: 'ZZTESTGOLD1', effect: { type: 'gift_ticket' } } }
    // SCRUM-1200 — a Custom Party's lines (Change lines), its programmes and the day's packages.
    : /\/api\/parties\/[^/]+\/custom-lines$/.test(url.pathname) ? customLinesAnswer()
    : url.pathname === '/api/parties/booking/programmes' ? { programmes: [] }
    : url.pathname === '/api/parties/booking/packages' ? { date: '2027-01-07', rateMode: 'weekday', packages: [] }
    : undefined;
  return Promise.resolve(
    body === undefined
      ? new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 })
      : new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }),
  );
};

const noop = () => undefined;

// --- The ticket till ----------------------------------------------------------------

/** Staging's member of picture 01b: the name takes two lines in the split view. */
const twoLineMember: Member = {
  id: '01990000-0000-7000-8000-000000000959',
  phone: '+66898884010',
  nickname: 'ZZ TEST 884 Expat Verified Member',
  tierVerification: {
    tier: 'expat', proofType: 'Passport', verifiedAt: '2026-11-12T03:00:00.000Z',
    verifiedBy: 'Som', verifiedById: 'account-1', expiresAt: '2030-01-01',
  },
};

function paidSale(): Sale {
  const ticket = getTicketTypes()[0]!;
  const line: CartLine = { id: 'line-1', ticketType: ticket, tier: 'tourist', kids: 1, adults: 1, socks: 0, addOns: [], lineTotal: 1040 };
  return {
    id: 'harness-sale-959', operatorId: 'account-1', operatorName: 'Som', tier: 'tourist', lines: [line],
    manualDiscounts: [], paymentMethod: 'cash', total: 1040, creditGrants: [],
    bracelets: { adults: 1, children: 1 }, createdAt: '2026-11-12T09:00:00.000Z', status: 'completed', refunds: [],
  } as unknown as Sale;
}

/** The platform's answer for it: one F&B credit, printed on the receipt (staging's 03d). */
const paidIssue = {
  number: { kind: 'receipt', number: 'Z88401-000001' },
  bands: null,
  lines: [],
  printJobs: [{ id: 'job-1', kind: 'receipt', status: 'printed', reprintOf: null }],
  grants: [{ walletId: 'wallet-1', creditSatang: 35_000, personIndex: 0, role: 'adult', gateAccess: true, qrCode: 'QR-959' }],
  issuedVouchers: [],
} as unknown as SaleIssue;

/**
 * SCRUM-1208's printing rows on Payment Successful, as the till draws them
 * for a sale the platform holds: two child bands and an adult band sent to
 * their printer, the receipt printed, and "Print again" under each (the
 * account may reprint). With `credit=1` the sale also granted F&B credit, so
 * the credit column stands beside the bracelets. A synthetic sale.
 */
const PRINT_SALE_ID = '01990000-0000-7000-8000-000000001208';
const withCredit = params.get('credit') === '1';

function printSale(): Sale {
  const ticket = getTicketTypes()[0]!;
  const line: CartLine = { id: 'line-1', ticketType: ticket, tier: 'tourist', kids: 2, adults: 1, socks: 0, addOns: [], lineTotal: 1500 };
  return { ...paidSale(), id: PRINT_SALE_ID, lines: [line], total: 1500, bracelets: { adults: 1, children: 2 } } as unknown as Sale;
}

function printIssue(): SaleIssue {
  const band = (id: string, kind: 'kid' | 'adult', shortCode: string, childName: string | null) =>
    ({ id, kind, status: 'active', shortCode, saleLineId: 'sl-1', childId: null, childName, printedJobId: null, createdAt: '2026-11-12T09:00:00.000Z' });
  const job = (id: string, kind: string, subjectType: string, subjectId: string, status: string) => ({
    id, kind, role: null, status, stationId: null, deviceId: null, deviceLabel: null, subjectType, subjectId,
    reprintOf: null, reprintReason: null, errorCode: null, errorMessage: null, queuedAt: '2026-11-12T09:00:00.000Z',
  });
  return {
    number: { kind: 'receipt', number: 'Z12081-000001' },
    bands: [band('k1', 'kid', 'T1-7KMQ4X', 'ZZ TEST Mia'), band('k2', 'kid', 'T1-9RTW2C', 'ZZ TEST Leo'), band('a1', 'adult', 'T1-4HJD8P', null)],
    lines: [{ id: 'sl-1', cartLineId: platformId('line-1') }],
    printJobs: [
      job('j-k1', 'kids_wristband', 'band', 'k1', 'queued'),
      job('j-k2', 'kids_wristband', 'band', 'k2', 'queued'),
      job('j-a1', 'adult_wristband', 'band', 'a1', 'queued'),
      job('j-r', 'receipt', 'sale', PRINT_SALE_ID, 'printed'),
    ],
    grants: withCredit ? paidIssue.grants : [],
    issuedVouchers: [],
  } as unknown as SaleIssue;
}

/** Payment Successful with its printing rows, in the till's step-6 frame. */
function ConfirmPrintFrame() {
  const staffTill = h('div', { className: 'flex h-full w-full bg-background text-foreground overflow-hidden' },
    h('div', { className: 'flex-1 flex flex-col border-r bg-card/30 min-w-0' },
      h('div', { id: 'region', className: 'flex-1 min-h-0 overflow-hidden relative p-(--pad)' },
        h('div', { className: 'flex h-full min-h-0 flex-col' },
          h('div', { className: 'min-h-0 flex-1' }, h(StepConfirmation, {
            sale: printSale(), onNewSale: noop, issue: printIssue(), printing: { stationId: null, mayReprint: true },
          }))))));
  return h(LanguageProvider, null, h(OperatorProvider, null, chromeAnd(chrome, staffTill)));
}

/**
 * SCRUM-1203's Campaigns door, drawn with synthetic campaigns: a group
 * campaign (School, its voucher collected) and the Golden Ticket Entry (Child
 * + Adult, Child left with us), the gift sold at ฿1,500.
 */
function campaignTicket(id: string, name: string, campaign: Partial<TicketCampaign>): TicketType {
  const base = getTicketTypes()[0]!;
  return {
    ...base, id, name, durationLabel: 'Full Day',
    campaign: { name: 'Campaign', mode: 'standard', validFrom: null, validUntil: '2026-12-31', voucherRequired: false, fixedTier: null, goldenOption: null, ...campaign },
  } as TicketType;
}
const schoolGroup: CampaignGroup = {
  name: 'ZZ TEST School Visit', mode: 'group', golden: false, fixedTier: null, voucherRequired: true, validUntil: '2026-12-31',
  tickets: [campaignTicket('c-school', 'School Admission Ticket', { name: 'ZZ TEST School Visit', mode: 'group', voucherRequired: true })],
};
const goldenGroup: CampaignGroup = {
  name: 'Golden Ticket Entry', mode: 'standard', golden: true, fixedTier: 'tourist', voucherRequired: false, validUntil: null,
  tickets: [
    campaignTicket('c-golden-ca', 'Golden Ticket Child + Adult', { name: 'Golden Ticket Entry', fixedTier: 'tourist', goldenOption: 'child_adult', validUntil: null }),
    campaignTicket('c-golden-do', 'Golden Ticket Drop-Off', { name: 'Golden Ticket Entry', fixedTier: 'tourist', goldenOption: 'child_dropoff', validUntil: null }),
  ],
};
const goldenGiftOnSale: GoldenGift = {
  item: { id: 's-golden', name: 'Golden Ticket', category: 'Tickets & passes', active: true, price: { weekday: 1500, weekend: 1500 } } as MerchItem,
  unitTHB: 1500,
};

function tillScreen(): ReactNode {
  switch (screen) {
    case 'campaign-list':
      return h(CampaignsDoor, {
        campaigns: [schoolGroup, goldenGroup], onBack: noop, onStandard: noop, onGroupSale: noop, onGolden: noop,
        requirementForAge: () => 'none', goldenGift: goldenGiftOnSale, onGoldenGiftSale: noop,
      });
    case 'campaign-group':
      return h(GroupSale, { group: schoolGroup, onBack: noop, onConfirm: noop });
    case 'golden-choice':
      return h(GoldenChoice, { title: goldenGroup.name, gift: goldenGiftOnSale, entry: true, onBack: noop, onSell: noop, onEntry: noop, onSellNow: noop });
    case 'golden-entry':
      return h(GoldenEntry, { group: goldenGroup, onBack: noop, onConfirm: noop, requirementForAge: (age: number) => (age < 4 ? 'nanny' : 'drop_off'), giftPriceTHB: 1500 });
    case 'golden-sell-now':
      return h(GoldenEntry, { group: goldenGroup, onBack: noop, onConfirm: noop, requirementForAge: () => 'drop_off', soldNow: goldenGiftOnSale });
    case 'tiers-two-line':
      return h(StepCustomerType, { member: twoLineMember, selectedTier: 'expat', onPickTier: noop, onRequestVerify: noop, onShowAllTiers: noop, showAllTiers: true });
    case 'identify':
      // SCRUM-1203: the till offers Campaigns beside Birthday Sale while no number is in, as here;
      // drawn with a campaign on sale, its widest (the count beside the word).
      return h(StepIdentify, { phone: '', nickname: '', member: null, onRedeemBooking: noop, onCampaigns: noop, campaignCount: 1 });
    default:
      throw new Error(`no till screen "${screen}"`);
  }
}

/** The counter till's frame, as `pages/Till.tsx` draws it (classes pinned by the test). */
function TillFrame() {
  const staffTill = h('div', { className: 'flex h-full w-full bg-background text-foreground overflow-hidden' },
    h('div', { className: 'flex-1 flex flex-col border-r bg-card/30 min-w-0' },
      h('div', { id: 'region', className: 'flex-1 min-h-0 overflow-hidden relative p-(--pad)' }, tillScreen())),
    h('div', { className: 'w-(--pane) min-w-0 bg-card flex flex-col px-5 pt-4 pb-5 overflow-y-auto compact:px-3.5 compact:pt-3 compact:pb-3.5' }));
  return chromeAnd(chrome, staffTill);
}

/** Payment Successful: the till's step 6, the order column gone (`pages/Till.tsx`). */
function ConfirmFrame() {
  const staffTill = h('div', { className: 'flex h-full w-full bg-background text-foreground overflow-hidden' },
    h('div', { className: 'flex-1 flex flex-col border-r bg-card/30 min-w-0' },
      h('div', { id: 'region', className: 'flex-1 min-h-0 overflow-hidden relative p-(--pad)' },
        h('div', { className: 'flex h-full min-h-0 flex-col' },
          h('div', { className: 'min-h-0 flex-1' }, h(StepConfirmation, { sale: paidSale(), onNewSale: noop, issue: paidIssue }))))));
  return chromeAnd(chrome, staffTill);
}

/** The window: the till's chrome at staging's height, the staff half, and the customer half when split. */
function chromeAnd(chrome: number, staff: ReactNode, customer: ReactNode = null) {
  return h('div', { className: 'h-[100dvh] w-full flex flex-col bg-background' },
    h('div', { className: 'shrink-0', style: { height: chrome }, 'data-chrome': 'staging' }),
    h('div', { className: 'flex-1 flex min-h-0' },
      h('div', { className: `${split ? 'w-1/2 border-r border-foreground/10' : 'w-full'} h-full min-w-0` }, staff),
      split ? h('div', { className: 'w-1/2 h-full min-w-0' }, customer) : null));
}

/**
 * SCRUM-1200's birthday booking, step 1 (Date and time), as far as it can be
 * drawn without the branch, the operator and the platform's calendar read:
 * the 30-day calendar (`PartyCalendar`) in `BirthdaySaleFlow`'s own frame
 * (its main column beside the 360px booking panel, the heading, the scrolling
 * step area and its two-column grid from 1100px), three synthetic parties on
 * 15 November. The day panel beside it is the flow's own markup, not drawn.
 */
function BirthdayWhenFrame() {
  const windowStart = '2026-11-12';
  const grid = calendarGridOf(windowStart);
  const days = grid.weeks.flat().map((date) => ({ date, rateMode: (new Date(`${date}T00:00:00Z`).getUTCDay() % 6 === 0 ? 'weekend' : 'weekday') as 'weekday' | 'weekend' }));
  const party = (id: string, start: string, end: string, label: 'pending_deposit' | 'confirmed'): EventCalendarItem => ({
    id, date: '2026-11-15', type: 'party', appEventType: 'birthday', status: 'upcoming', title: `ZZ TEST party ${id}`, startTime: start, endTime: end,
    packageName: 'Party Package A', kids: 12, adults: 10, label, bookingNumber: `PB-00${id}`,
  } as EventCalendarItem);
  // SCRUM-1236 — the counter iPad's layout: the calendar across the left pane, the start time's card under
  // it and one alert pinned to its foot; the day's parties and Next in the 344px booking pane.
  const hourButtons = Array.from({ length: 11 }, (_, i) => String(9 + i).padStart(2, '0'));
  const timeButton = 'h-10 min-w-0 rounded-[10px] border-[1.5px] border-border bg-card flex items-center justify-center text-sm font-semibold tabular-nums';
  const caption = 'text-[11px] font-bold uppercase tracking-wide text-muted-foreground';
  const flow = h('div', { className: 'flex h-full w-full bg-background text-foreground overflow-hidden' },
    h('main', { className: 'flex-1 min-w-0 flex flex-col gap-2.5 px-5 pt-3.5 pb-4' },
      h('div', { className: 'shrink-0 h-7 flex items-center justify-between gap-3' },
        h('h2', { className: 'text-[22px] font-bold leading-tight whitespace-nowrap' }, 'Birthday Sale'),
        h(Button, { variant: 'outline', className: 'h-8 px-2.5 rounded-[10px] text-[13px] font-semibold' }, 'Cancel booking')),
      h('ol', { className: 'shrink-0 flex items-center gap-1.5' },
        ...['Date & time', 'Package', 'Host & guests', 'Summary'].map((s, i) => h('li', { key: s, className: 'shrink-0 flex items-center gap-1.5' },
          i > 0 ? h('span', { className: 'w-4 h-px bg-border' }) : null,
          h('span', { className: 'h-9 rounded-full flex items-center gap-2 pl-1.5 pr-3.5 text-[13px] font-semibold whitespace-nowrap bg-muted' },
            h('span', { className: 'w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold bg-card' }, String(i + 1)), s)))),
      h('div', { id: 'region', className: 'flex-1 min-h-0 flex flex-col overflow-y-auto' },
        h('div', { className: 'min-h-full flex flex-col gap-2.5' },
          h(PartyCalendar, {
            compact: true, windowStart, onWindowStartChange: noop, today: '2026-11-11', selected: '2026-11-15', onSelect: noop, days,
            events: [party('1', '10:00', '12:00', 'confirmed'), party('2', '13:00', '15:00', 'pending_deposit'), party('3', '16:00', '18:00', 'confirmed')],
            loaded: true, error: null, isPickable: (date: string) => date >= windowStart,
          }),
          h('section', { className: 'shrink-0 rounded-2xl border bg-card px-3.5 pt-2.5 pb-3 flex flex-col gap-2', 'data-testid': 'birthday-time-card' },
            h('div', { className: 'h-6 flex items-center justify-between gap-2' },
              h('span', { className: 'text-[15px] font-bold' }, 'Start time'),
              h('span', { className: 'text-[15px] font-bold text-primary tabular-nums' }, '16:00 – 18:00')),
            h('div', { className: 'flex flex-col gap-1' }, h('span', { className: caption }, 'Hour'),
              h('div', { className: 'grid grid-cols-11 gap-1.5' }, ...hourButtons.map((hour) => h('button', { key: hour, type: 'button', className: timeButton }, hour)))),
            h('div', { className: 'grid grid-cols-2 gap-4' },
              h('div', { className: 'flex flex-col gap-1' }, h('span', { className: caption }, 'Minute'),
                h('div', { className: 'grid grid-cols-4 gap-1.5' }, ...['00', '15', '30', '45'].map((m) => h('button', { key: m, type: 'button', className: timeButton }, `:${m}`)))),
              h('div', { className: 'flex flex-col gap-1' }, h('span', { className: caption }, 'Other time'),
                h('input', { type: 'time', defaultValue: '16:00', className: 'h-10 rounded-[10px] border px-3 bg-card' })))),
          h('section', { className: 'mt-auto shrink-0 flex flex-col gap-1.5', 'data-testid': 'birthday-alerts' },
            h('div', { className: 'h-4 flex items-center gap-2' }, h('span', { className: caption }, 'Alerts')),
            h('ul', { className: 'flex gap-2 overflow-x-auto pb-1' },
              h('li', { className: 'w-[300px] shrink-0 list-none rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[13px] leading-snug' },
                'Three parties are already booked at this time. A manager must approve a fourth.')))))),
    h('aside', { className: 'w-[344px] shrink-0 min-h-0 bg-card border-l flex flex-col gap-2 px-5 pt-4 pb-5' },
      h('div', { className: 'flex-1 min-h-0' }),
      h('div', { className: 'shrink-0 flex flex-col gap-1', 'data-testid': 'birthday-day-panel' },
        ...['10:00 – 12:00', '13:00 – 15:00', '16:00 – 18:00'].map((t) => h('div', { key: t, className: 'h-[34px] px-2.5 rounded-[9px] bg-muted/60 flex items-center text-xs font-bold' }, t))),
      h('div', { className: 'shrink-0 grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2.5' },
        h(Button, { className: 'h-14 col-span-2 rounded-[14px] text-base font-bold' }, 'Next'))));
  // SCRUM-1236 — under the till's one-row top bar (64px).
  return chromeAnd(64, flow);
}

/**
 * SCRUM-1200 — a Custom Party: the till's five admission tickets (platform ids),
 * and a party of 5 kids and 2 adults on 2 Hours Play with a decoration, a
 * reservation and a typed line, as the walk of 10 December built it.
 */
const CUSTOM_TICKETS = ['1 Hour Play', '2 Hours Play', 'Full Day Pass', 'Eat & Play Kids Pass', '1 Kid + 1 Adult (1 hour)'].map((name, i) => ({
  id: `0193f9a0-0000-7000-8000-0000000012${String(i).padStart(2, '0')}`,
  name, durationLabel: name, hours: 1 + i,
  prices: { tourist: { weekday: 690 + 200 * i, weekend: 790 + 200 * i }, expat: { weekday: 600 + 200 * i, weekend: 700 + 200 * i }, thai: { weekday: 500 + 200 * i, weekend: 600 + 200 * i } },
}) as unknown as TicketType);

function customDraft(): CustomPartyDraft {
  const t = CUSTOM_TICKETS[1]!;
  let d = withKidTicket(newCustomPartyDraft('tourist'), { id: t.id, name: t.name, shape: ticketShapeOf(t), kidsCredit: false }, 'weekday');
  d = { ...d, lines: d.lines.map((l) => (l.category === 'admission' ? { ...l, quantity: l.audience === 'kids' ? 5 : 2 } : l)) };
  d = withItem(d, { category: 'decoration', kind: 'package_line_template', ref: 'decor-classic', name: 'ZZ TEST Decoration Classic', unitSatang: 400_000 });
  d = withItem(d, { category: 'reservation', kind: 'package_line_template', ref: 'table-res', name: 'ZZ TEST Table Reservation', unitSatang: 300_000 });
  d = withItem(d, { category: 'shop', kind: 'shop_product', ref: 'balloons', name: 'ZZ TEST Balloons', unitSatang: 15_000 });
  return d;
}

function customLinesAnswer() {
  const d = customDraft();
  return { eventId: 'harness-party', guestRate: d.guestRate, rateMode: 'weekday', adultsIncluded: 0, settled: false, totalSatang: 0, version: 'v1',
    creditPreview: { adultsSatang: 0, reservationsSatang: 0, eatAndPlaySatang: 0 }, lines: d.lines.map((l) => ({ ...l, totalSatang: l.unitSatang * l.quantity })) };
}

/**
 * SCRUM-1200 — "Build the party" in `BirthdaySaleFlow`'s own frame (its main
 * column beside the 360px booking panel, the heading with the five steps, the
 * step area and Back / Next under it), under the till's chrome as the walk of
 * 10 December saw it: the header, the out-of-stock line and the overdue line
 * (258px).
 */
function BirthdayBuildFrame() {
  for (const t of CUSTOM_TICKETS) upsertTicketType(t);
  const flow = h('div', { className: 'flex h-full w-full bg-background text-foreground overflow-hidden' },
    h('div', { className: 'flex-1 flex flex-col border-r bg-card/30 min-w-0' },
      h('div', { className: 'flex-1 min-h-0 flex flex-col p-6' },
        h('div', { className: 'shrink-0 mb-4 flex items-start justify-between gap-4' },
          h('div', { className: 'min-w-0' },
            h('h2', { className: 'text-3xl font-bold tracking-tight' }, 'Birthday Sale'),
            h('ol', { className: 'mt-3 flex flex-wrap gap-2 text-xs' },
              ...['1. Date and time', '2. Package', '3. Build the party', '4. Host and guests', '5. Summary'].map((s) => h('li', { key: s, className: 'rounded-full px-3 py-1 font-semibold bg-muted' }, s)))),
          h(Button, { variant: 'ghost', className: 'gap-2 shrink-0' }, 'Cancel booking')),
        h('div', { id: 'region', className: 'flex-1 min-h-0 -mx-2 px-2 overflow-hidden' },
          h('div', { className: 'h-full min-h-0 flex flex-col', 'data-testid': 'birthday-build' },
            h(CatalogStoreProvider, null,
              h(CustomPartyBuilder, { draft: customDraft(), onChange: noop, rateMode: 'weekday', pkg: null, branchId: 'harness-branch', showLines: false })))),
        h('div', { className: 'shrink-0 pt-4 flex items-center justify-end gap-2 flex-wrap', 'data-testid': 'birthday-buttons' },
          h(Button, { size: 'lg', variant: 'outline', className: 'h-14 px-6 gap-2' }, 'Back'),
          h(Button, { size: 'lg', className: 'h-14 px-8 gap-2' }, 'Next')))),
    h('div', { className: 'w-(--pane) min-w-0 bg-card flex flex-col px-5 pt-4 pb-5 overflow-y-auto compact:px-3.5 compact:pt-3 compact:pb-3.5' }));
  return chromeAnd(258, flow);
}

/** SCRUM-1200 — the party page's "Change lines" window, open on the same party. */
function CustomLinesWindowFrame() {
  for (const t of CUSTOM_TICKETS) upsertTicketType(t);
  // The window's own text is read by the test; the region under it is empty.
  return chromeAnd(206, h(CatalogStoreProvider, null,
    h('div', { id: 'region' }),
    h(CustomPartyLinesWindow, { open: true, onOpenChange: noop, eventId: 'harness-party', branchId: 'harness-branch', date: '2027-01-07' })));
}

// --- F&B and the Shop ---------------------------------------------------------------

/** Staging's menu on 12 November: twenty-two top-level categories (picture 20c). */
const STAGING_CATEGORIES = [
  'Breakfast', 'Sides', 'Sharing', 'Soup', 'Salads', 'Pasta', 'Pizza', 'Mains', 'Asian Food', 'Kids', 'Desserts',
  'Coffee', 'Iced Coffee', 'Chocolate', 'Soda', 'Smoothies', 'Juice', 'Tea pot', 'Soft drinks', 'Kids juice', 'Wine', 'Beer',
];
const catId = (name: string) => `cat-${name.toLowerCase().replace(/\W+/g, '-')}`;

function seedMenu(): MenuItem[] {
  for (const c of getMenuCategories()) deleteMenuCategory(c.id);
  STAGING_CATEGORIES.forEach((name, i) => upsertMenuCategory({
    id: catId(name), name, sortOrder: i + 1, defaultPrepStation: 'kitchen', defaultTaxCategory: 'fnb',
  } as Parameters<typeof upsertMenuCategory>[0]));
  const dish = (id: string, name: string, cat: string, baht: number): MenuItem =>
    ({ id, name, category: catId(cat), price: { weekday: baht, weekend: baht } });
  return [
    dish('m-american', 'American Breakfast', 'Breakfast', 290),
    dish('m-pancakes', 'Pancakes', 'Breakfast', 175),
    dish('m-omelette', 'Thai Omelette with Rice', 'Breakfast', 150),
    dish('m-granola', 'Granola Strawberry Yoghurt', 'Breakfast', 190),
    dish('m-croissant', 'Croissant', 'Breakfast', 95),
    dish('m-fries', 'French fries', 'Sides', 175),
    dish('m-wedges', 'Potato Wedges', 'Sides', 160),
    dish('m-nachos', 'Nachos to Share', 'Sharing', 250),
    dish('m-tomyum', 'Tom Yum Soup', 'Soup', 180),
    dish('m-caesar', 'Caesar Salad', 'Salads', 220),
    dish('m-carbonara', 'Carbonara', 'Pasta', 260),
    dish('m-margherita', 'Margherita Pizza', 'Pizza', 320),
    dish('m-chicken-rice', 'Grilled Chicken Rice', 'Mains', 240),
    dish('m-padthai', 'Pad Thai', 'Asian Food', 190),
    dish('m-nuggets', 'Chicken Nuggets', 'Kids', 150),
    dish('m-brownie', 'Chocolate Brownie', 'Desserts', 140),
    dish('m-cappuccino', 'Cappuccino', 'Coffee', 110),
    dish('m-americano', 'Americano', 'Coffee', 90),
    dish('m-iced-latte', 'Iced Latte', 'Iced Coffee', 120),
    dish('m-hot-choc', 'Hot Chocolate', 'Chocolate', 110),
    dish('m-cola', 'Coca-Cola', 'Soda', 60),
    dish('m-mango', 'Mango Smoothie', 'Smoothies', 130),
    dish('m-orange', 'Orange Juice', 'Juice', 100),
    dish('m-tea', 'English Breakfast Tea', 'Tea pot', 90),
    dish('m-water', 'Mineral Water', 'Soft drinks', 30),
    dish('m-apple', 'Apple Juice Box', 'Kids juice', 45),
    dish('m-red', 'House Red Wine', 'Wine', 220),
    dish('m-chang', 'Chang Beer', 'Beer', 120),
  ];
}

/** Staging's shop on 12 November (pictures 16a, 16e). */
function shopItems(): MerchItem[] {
  const item = (id: string, name: string, category: string, baht: number): MerchItem =>
    ({ id, name, category, active: true, price: { weekday: baht, weekend: baht } });
  return [
    item('s-golden', 'Golden Ticket', 'Tickets & passes', 1500),
    item('s-school', 'School Admission Ticket', 'Tickets & passes', 250),
    item('s-thai-int', 'Thai-International Admission Ticket', 'Tickets & passes', 200),
    item('s-helium-65', 'Helium Balloon (65)', 'Balloons', 65),
    item('s-helium-75', 'Helium Balloon (75)', 'Balloons', 75),
    item('s-foil-s', 'Helium Foil Balloon S', 'Balloons', 150),
    item('s-backpack', 'Deer Kids Backpack', 'Merchandise', 1050),
    item('s-dino', 'Dino Monster Truck', 'Merchandise', 1200),
    item('s-bracelet', 'OTO CS Bracelet', 'Merchandise', 100),
    item('s-workshop', 'Slime Workshop', 'Workshop', 350),
  ];
}

/**
 * The F&B and Shop stations' order stage, as `pages/OrderStation.tsx` and
 * `pages/MerchStation.tsx` draw it at a desk (classes pinned by the test): the
 * menu column (the region read) beside the 380px order column.
 */
function ItemFrame({ grid, banners }: { grid: ReactNode; banners?: ReactNode[] }) {
  const staff = h('div', { className: 'h-full w-full flex flex-col bg-background text-foreground overflow-hidden' },
    h('div', { className: 'flex-1 min-h-0' },
      h('div', { className: 'flex h-full min-h-0' },
        h('div', { id: 'region', className: 'flex-1 min-w-0 flex flex-col p-(--pad) border-r bg-card/20' },
          ...(banners ?? []),
          h('div', { className: 'flex-1 min-h-0' }, grid)),
        h('div', { className: 'w-(--pane) shrink-0 bg-sidebar p-6 overflow-y-auto compact:px-3.5 compact:py-3' }))));
  // F&B and the Shop: the harness banner, the header and the stock strip (staging's 146px, picture 14a).
  return chromeAnd(146, staff);
}

/**
 * SCRUM-994 — staging's menu grouped on 13 November (`GROUPED_MENU`), three
 * dishes in every sub-category; with `long=1`, Drinks also has a name as long
 * as the platform takes (`withLongName`).
 */
function seedGroupedMenu(): MenuItem[] {
  for (const c of getMenuCategories()) deleteMenuCategory(c.id);
  const items: MenuItem[] = [];
  Object.entries(GROUPED_MENU).forEach(([tab, names], i) => {
    upsertMenuCategory({ id: catId(tab), name: tab, sortOrder: i + 1, defaultPrepStation: 'kitchen', defaultTaxCategory: 'fnb' });
    const subs = longName && tab === 'Drinks' ? withLongName(names) : names;
    subs.forEach((sub, j) => {
      upsertMenuCategory({ id: catId(sub), name: sub, parentId: catId(tab), sortOrder: j + 1 });
      groupedDishes(sub).forEach((name, k) => {
        const baht = 100 + j * 10 + k * 5;
        items.push({ id: `m-${catId(sub)}-${k + 1}`, name, category: catId(sub), price: { weekday: baht, weekend: baht } });
      });
    });
  });
  return items;
}

/**
 * SCRUM-994 — the staff banners the F&B till draws above the menu once a band
 * is scanned (`banners=allergy`, `allergy,noauth` or `allergy,prepaid`): the
 * allergy alert (`FoodSafetyBanner`), "Food not authorized" (it stays after
 * an override, as "Overridden by …"), and the prepaid entitlements, as
 * `pages/OrderStation.tsx` (desk) and `MobileOrderStation` (phone) draw them
 * (classes pinned by the s994 test). A synthetic child.
 */
const bannerSet = (params.get('banners') ?? '').split(',').filter(Boolean);
const bannerBand = { allergiesMedical: 'Peanut allergy (severe), carries EpiPen', holderName: 'Mia' } as unknown as Wristband;
const ENTITLEMENTS = ['Kids Meal', 'Apple Juice Box'];

function noAuthBody(size: string): ReactNode {
  return h('div', { className: 'flex items-start gap-2.5' },
    h(Ban, { className: 'mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300' }),
    h('div', { className: 'min-w-0' },
      h('div', { className: `${size} font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200` }, 'Food not authorized'),
      h('div', { className: size }, 'Parent did not authorize food orders for this child.')));
}

function prepaidBody(): ReactNode[] {
  return [
    h('div', { key: 'head', className: 'flex items-center gap-2 mb-2.5' },
      h(Gift, { className: 'w-4 h-4 text-violet-700 dark:text-violet-300 shrink-0' }),
      h('span', { className: 'text-xs font-bold uppercase tracking-wide text-violet-800 dark:text-violet-200' }, 'Prepaid entitlements · Mia')),
    h('div', { key: 'items', className: 'flex flex-wrap gap-2' },
      ...ENTITLEMENTS.map((name) => h('button', {
        key: name, type: 'button',
        className: 'flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-all border-violet-500/50 text-violet-900 dark:text-violet-100 bg-violet-500/15 hover:bg-violet-500/25 active:scale-[0.97]',
      },
      h(Gift, { className: 'w-3.5 h-3.5 shrink-0' }),
      h('span', null, name),
      h('span', { className: 'tabular-nums text-xs text-violet-700 dark:text-violet-300' }, '1 left')))),
  ];
}

/** The desk's banners: each its own block above the menu, in the menu column. */
function deskBanners(): ReactNode[] | undefined {
  if (bannerSet.length === 0) return undefined;
  return [
    h(FoodSafetyBanner, { key: 'allergy', wristband: bannerBand }),
    bannerSet.includes('noauth')
      ? h('div', { key: 'noauth', className: 'mb-4 shrink-0 rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-3 text-amber-900 dark:text-amber-100' }, noAuthBody('text-sm'))
      : null,
    bannerSet.includes('prepaid')
      ? h('div', { key: 'prepaid', className: 'mb-4 shrink-0 rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3' }, ...prepaidBody())
      : null,
  ];
}

/** The phone's banners, above the order-note bar. */
function phoneBanners(): ReactNode[] {
  if (bannerSet.length === 0) return [];
  return [
    h('div', { key: 'safety', className: 'shrink-0 px-4 pt-3 space-y-2' },
      h(FoodSafetyBanner, { wristband: bannerBand, compact: true }),
      bannerSet.includes('noauth')
        ? h('div', { className: 'rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-3 text-amber-900 dark:text-amber-100' }, noAuthBody('text-xs'))
        : null),
    bannerSet.includes('prepaid')
      ? h('div', { key: 'prepaid', className: 'shrink-0 px-4 pt-3' },
        h('div', { className: 'rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3' }, ...prepaidBody()))
      : null,
  ];
}

/**
 * The phone till's F&B order stage, as `MobileShell` and `MobileOrderStation`
 * draw it (classes pinned by the s994 test): the top bar, the staff banners
 * when asked for, the order-note bar, the menu (the region read), the sticky
 * cart bar and the bottom tabs.
 */
function PhoneOrderFrame({ grid }: { grid: ReactNode }) {
  return h('div', { className: 'h-[100dvh] flex flex-col bg-background text-foreground overflow-hidden' },
    h('div', { className: 'shrink-0 flex items-center gap-3 px-4 h-14 border-b bg-card/30' }),
    h('div', { className: 'flex-1 min-h-0 overflow-hidden' },
      h('div', { className: 'h-full flex flex-col bg-background text-foreground overflow-hidden' },
        h('div', { className: 'flex-1 min-h-0 flex flex-col' },
          ...phoneBanners(),
          h('div', { className: 'shrink-0 px-4 pt-2 pb-1' },
            h('div', { className: 'w-full flex items-center gap-2 h-9 px-3 rounded-xl border text-sm transition-colors cursor-pointer select-none border-dashed bg-card/50 text-muted-foreground' },
              h(StickyNote, { className: 'w-3.5 h-3.5 shrink-0' }),
              h('span', { className: 'truncate flex-1' }, 'Add order note…'))),
          h('div', { id: 'region', className: 'flex-1 min-h-0 px-4 pt-2 pb-1' }, grid)),
        h('button', { type: 'button', className: 'w-full flex items-center justify-between gap-3 bg-card border-t px-4 py-3 active:bg-muted transition-colors' },
          h('div', { className: 'flex items-center gap-3' },
            h('div', { className: 'relative' }, h(ShoppingCart, { className: 'w-5 h-5 text-primary' })),
            h('span', { className: 'text-sm text-muted-foreground' }, 'No items yet')),
          h('div', { className: 'flex items-center gap-2' },
            h('span', { className: 'text-lg font-bold tabular-nums' }, '฿0'),
            h(ChevronUp, { className: 'w-4 h-4 text-muted-foreground' }))))),
    h('nav', { className: 'shrink-0 grid border-t bg-card/30', style: { gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' } },
      h('button', { type: 'button', className: 'w-full flex flex-col items-center justify-center gap-0.5 py-2.5 text-[10px] font-semibold transition-colors text-primary' },
        h('span', { className: 'relative' }, h(GlassWater, { className: 'w-5 h-5 text-primary' })),
        'F&B')));
}

/** The Shop's customer half with two lines on the order, as the station draws it in the split view. */
function MerchDisplayFrame() {
  const items = shopItems();
  const lines: MerchOrderLine[] = [
    { id: 'l1', merchItem: items[8]!, qty: 1, lineTotal: 100 },
    { id: 'l2', merchItem: items[3]!, qty: 1, lineTotal: 65 },
  ];
  const tax = { netSubtotal: 0, discountTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, grandTotal: 165, serviceChargeTotal: 0, categories: [] } as unknown as TaxBreakdownBaht;
  const display = h(LanguageProvider, null,
    h('div', { id: 'region', className: 'h-full' },
      h(MerchCustomerDisplay, {
        stage: 'order', wristband: null, lines, manualDiscounts: [], total: 165, taxBreakdown: tax,
        promptpayAmount: null, completedOrder: null, newBalance: null,
      })));
  return chromeAnd(146, h('div', { className: 'h-full' }), h('div', { className: 'w-full h-full light' }, display));
}

// --- History's search row -----------------------------------------------------------

/** `pages/History.tsx`'s body and its search row (classes pinned by the test). */
function HistoryFrame() {
  return h('div', { className: 'h-[100dvh] w-full flex flex-col bg-background text-foreground overflow-hidden' },
    // The station header and the stock strip (staging's 97px, picture 14f).
    h('div', { className: 'shrink-0', style: { height: 97 } }),
    h('div', { className: 'flex-1 min-h-0 px-5 pt-3.5 pb-5' },
      h('div', { id: 'region', className: 'mx-auto h-full max-w-5xl flex flex-col min-h-0' },
        h('div', { className: 'shrink-0 mb-2.5 flex items-center gap-2.5' },
          h('div', { className: 'relative flex-1' },
            h('input', {
              type: 'text', placeholder: HISTORY_SEARCH_PLACEHOLDER, readOnly: true, value: '',
              className: HISTORY_SEARCH_CLASS,
            })),
          h('div', { className: 'relative shrink-0' },
            // SCRUM-1219 — History's trading day is the till's own date field now, at its fixed width.
            h('input', { type: 'text', readOnly: true, value: '12 Nov 2026', className: 'h-11 pl-10 pr-3 rounded-[12px] bg-card border border-input text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 w-44' })),
          h(Button, { variant: 'outline', className: 'h-11 px-3.5 gap-2 shrink-0 rounded-xl bg-card border-input text-sm font-semibold' }, 'Find by phone'),
          h(Button, { className: 'h-11 px-4 gap-2 shrink-0 rounded-xl text-sm font-bold' }, 'Scan bracelet')))));
}

/** History's search field (pinned against `pages/History.tsx` by the test). */
const HISTORY_SEARCH_CLASS =
  'w-full h-11 pl-11 pr-12 placeholder-shown:pr-4 rounded-[12px] bg-card border border-input text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40';

// --- The phone's End of Day ---------------------------------------------------------

/** Staging's row of picture 17b: a child checked in on a band whose code has no break in it. */
const strandedRow: EodStrandedRow = {
  kind: 'checkin',
  subjectId: '01990000-0000-7000-8000-000000000960',
  bandCode: 'Z88401229PF69WPVWDEXKX7PTKWSVQEHH.G8F379S6EPK3M2Q',
  childName: 'ZZ TEST Mali 884 G',
  childrenWithBand: 0,
  lastGateEvent: null,
  checkedInAt: '2026-11-12T16:11:00.000Z',
  sale: { saleId: '01990000-0000-7000-8000-000000000961', receiptNumber: 'Z88401-000005' },
  guardian: { name: 'ZZ TEST 884 guardian G', phone: '+66898884014' },
};

/** `MobileTodayPage`'s scrolling body and `MobileEndOfDayTab`'s column (classes pinned by the test). */
function PhoneEodFrame() {
  return h('div', { className: 'h-[100dvh] w-full flex flex-col bg-background text-foreground overflow-hidden' },
    h('div', { className: 'h-full flex flex-col overflow-hidden' },
      h(ScrollArea, { className: 'flex-1 min-h-0' },
        h('div', { className: 'p-4' },
          h('div', { id: 'region', className: 'space-y-3 pb-4' },
            h(StrandedList, {
              compact: true, rows: [strandedRow], override: null, readOnly: false, resolving: null, error: null,
              canOverride: false, overrideReason: '', onOverrideReason: noop, onResolve: noop,
            }),
            h(Button, { size: 'lg', className: 'w-full h-14 text-lg font-bold gap-2' }, 'Close Day'))))));
}

// --- The page -----------------------------------------------------------------------

function Page() {
  useEffect(() => {
    void loadSellableStock('harness-branch').then(() => {
      document.documentElement.dataset.ready = '1';
    });
  }, []);
  switch (screen) {
    case 'confirm':
      return h(ConfirmFrame);
    case 'confirm-print':
      return h(ConfirmPrintFrame);
    case 'birthday-when':
      return h(BirthdayWhenFrame);
    case 'birthday-build':
      return h(BirthdayBuildFrame);
    case 'custom-lines-window':
      return h(CustomLinesWindowFrame);
    case 'fnb-menu': {
      const items = seedMenu();
      return h(ItemFrame, { grid: h(MenuGrid, { items, quantities: { 'm-pancakes': 1 }, onAdd: noop }) });
    }
    case 'fnb-menu-grouped': {
      const grid = h(MenuGrid, { items: seedGroupedMenu(), quantities: {}, onAdd: noop });
      return phoneFrame ? h(PhoneOrderFrame, { grid }) : h(ItemFrame, { grid, banners: deskBanners() });
    }
    case 'merch-grid':
      return h(ItemFrame, { grid: h(MerchGrid, { items: shopItems(), quantities: { 's-helium-65': 1 }, onAdd: noop }) });
    case 'merch-display':
      return h(MerchDisplayFrame);
    case 'history-search':
      return h(HistoryFrame);
    case 'stranded':
      return h(PhoneEodFrame);
    default:
      return h(TillFrame);
  }
}

window.__readSplitFix = readSplitFix;
window.__readSubRows = readSubRows;
window.__revealInMenu = revealInMenu;
// SCRUM-963 — whether the last wheel turned over the page was taken by
// something on it (the one-row categories), or left to the page.
window.addEventListener('wheel', (event) => {
  (window as unknown as { __lastWheelTaken: boolean }).__lastWheelTaken = event.defaultPrevented;
}, { passive: true });
document.documentElement.classList.add(dark ? 'dark' : 'light');
createRoot(document.getElementById('root')!).render(h(Page));
