import React, { createElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { buildCartPayload, localQuote, type CartIdentity } from '@/api/sales';
import { apiPackageToTicketType } from '@/api/mappers';
import type { ApiTicketPackage } from '@/api/platform';
import { StepIdentify } from '@/components/till/StepIdentify';
import { CampaignsDoor, GoldenEntry, GroupSale } from '@/components/till/campaigns/CampaignsDoor';
import { StepAddTicket } from '@/components/till/StepAddTicket';
import {
  GOLDEN_NANNY_INCLUDED,
  buildCampaignLine,
  buildGoldenLine,
  buildGroupLine,
  campaignOnSale,
  campaignRoute,
  canAddCampaignTicket,
  goldenNannyNotice,
  groupCampaigns,
  isGroupLine,
  lineTierFor,
  readTicketCampaign,
  regularTickets,
  ticketsForStep,
  unaccompaniedKids,
} from '@/lib/campaigns';
import { getDropOffPricing, getTicketTypes } from '@/mockApi';
import { makeDropOffLine, normalizeDropOffFees, resolveDropOffPricing } from '@/lib/dropoff';
import type { CartLine, CheckIn, TicketType } from '@/types';

/**
 * SCRUM-1203 — CAMPAIGNS AT THE TICKET TILL: the three doors of the reception
 * start screen, the Campaigns list grouped by campaign name, the group sale's
 * line, the voucher tick, Golden Ticket Entry, and Park Admission as before.
 * Every name and figure here is invented test data.
 */

// The screens are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
const noop = () => undefined;

const campaign = (over: Partial<TicketCampaign> & { name: string }): TicketCampaign => ({
  mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null, ...over,
});
const ticket = (id: string, name: string, priceTHB: number, c: TicketCampaign | null, durationLabel = name): TicketType => ({
  id, name, durationLabel, hours: 2,
  prices: { tourist: { weekday: priceTHB, weekend: priceTHB }, thai: { weekday: priceTHB, weekend: priceTHB } },
  ...(c ? { campaign: c } : {}),
});

const regular2h = ticket('t-regular-2h', 'ZZ TEST 2 Hours', 500, null);
const school = ticket('t-school', 'ZZ TEST School Admission', 250, campaign({ name: 'ZZ TEST School Admission Ticket', mode: 'group' }));
const international = ticket('t-intl', 'ZZ TEST International Admission', 300, campaign({ name: 'ZZ TEST International Admission Ticket', mode: 'group' }));
const emirates = (id: string, label: string, price: number) =>
  ticket(id, `ZZ TEST Emirates ${label}`, price, campaign({ name: 'ZZ TEST Emirates Campaign', validUntil: '2026-12-31' }), label);
const emirates1h = emirates('t-em-1h', '1 Hour', 200);
const emirates2h = emirates('t-em-2h', '2 Hours', 300);
const emiratesDay = emirates('t-em-day', 'Full Day', 600);
const thaiKid = ticket('t-thai-kid', 'ZZ TEST Thai Kid Voucher', 200,
  campaign({ name: 'ZZ TEST Thai Kid Voucher', voucherRequired: true, fixedTier: 'thai' }));
const goldenAdult = ticket('t-golden-adult', 'ZZ TEST Golden Child + Adult', 0,
  campaign({ name: 'ZZ TEST Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_adult' }));
const goldenDrop = ticket('t-golden-drop', 'ZZ TEST Golden Child + Drop-Off', 0,
  campaign({ name: 'ZZ TEST Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_dropoff' }));
const expired = ticket('t-expired', 'ZZ TEST Old Promo', 100, campaign({ name: 'ZZ TEST Old Promo', validUntil: '2026-11-30' }));
const future = ticket('t-future', 'ZZ TEST New Year', 100, campaign({ name: 'ZZ TEST New Year', validFrom: '2027-01-01' }));

const catalogue = [regular2h, school, emirates1h, international, emirates2h, thaiKid, goldenAdult, emiratesDay, goldenDrop, expired, future];
const TODAY = '2026-12-09';

const identity: CartIdentity = {
  branchId: 'branch-1',
  stationId: 'station-1',
  tier: 'tourist',
  accountId: 'account-1',
  accountName: 'ZZ TEST Reception',
};

describe('the catalogue grouped into campaigns', () => {
  const groups = groupCampaigns(catalogue, TODAY);

  it('one campaign per name, in catalogue order, regular tickets and out-of-date campaigns left out', () => {
    expect(groups.map((g) => g.name)).toEqual([
      'ZZ TEST School Admission Ticket',
      'ZZ TEST Emirates Campaign',
      'ZZ TEST International Admission Ticket',
      'ZZ TEST Thai Kid Voucher',
      'ZZ TEST Golden Ticket Entry',
    ]);
    const em = groups.find((g) => g.name === 'ZZ TEST Emirates Campaign')!;
    expect(em.tickets.map((t) => t.id)).toEqual(['t-em-1h', 't-em-2h', 't-em-day']);
    expect(em).toMatchObject({ mode: 'standard', golden: false, fixedTier: null, voucherRequired: false, validUntil: '2026-12-31' });
  });

  it('carries each campaign’s rules: group, fixed rate, voucher, golden', () => {
    const by = (name: string) => groups.find((g) => g.name === name)!;
    expect(by('ZZ TEST School Admission Ticket')).toMatchObject({ mode: 'group', golden: false });
    expect(by('ZZ TEST Thai Kid Voucher')).toMatchObject({ mode: 'standard', fixedTier: 'thai', voucherRequired: true });
    expect(by('ZZ TEST Golden Ticket Entry')).toMatchObject({ golden: true, voucherRequired: true });
    expect(by('ZZ TEST Golden Ticket Entry').tickets).toHaveLength(2);
  });

  it('is on sale only inside its dates, both ends included', () => {
    const c = campaign({ name: 'x', validFrom: '2026-12-01', validUntil: '2026-12-31' });
    expect(campaignOnSale(c, '2026-11-30')).toBe(false);
    expect(campaignOnSale(c, '2026-12-01')).toBe(true);
    expect(campaignOnSale(c, '2026-12-31')).toBe(true);
    expect(campaignOnSale(c, '2027-01-01')).toBe(false);
    expect(campaignOnSale(campaign({ name: 'open' }), '2030-01-01')).toBe(true);
  });

  it('reads the catalogue’s campaign, and a regular package maps exactly as before', () => {
    const base: ApiTicketPackage = {
      id: 'p1', name: 'ZZ TEST 2 Hours', description: null, durationLabel: '2 Hours', hours: 2,
      prices: { tourist: { weekday: 50000, weekend: 60000 } }, tierPricing: null, adultRules: null, freebies: null,
      creditRule: null, gateAccess: true, translations: null, active: true,
    };
    expect(apiPackageToTicketType(base)).not.toHaveProperty('campaign');
    expect(apiPackageToTicketType({ ...base, campaign: null })).not.toHaveProperty('campaign');
    // A shape the typed catalogue never sends (a box serving an older catalogue), read as a regular ticket.
    expect(apiPackageToTicketType({ ...base, campaign: { name: 'broken' } as unknown as TicketCampaign })).not.toHaveProperty('campaign');
    const c = campaign({ name: 'ZZ TEST Emirates Campaign', validUntil: '2026-12-31' });
    expect(apiPackageToTicketType({ ...base, campaign: c }).campaign).toEqual(c);
    expect(readTicketCampaign(undefined)).toBeNull();
  });
});

describe('the doors', () => {
  it('Park Admission offers Redeem Booking, Birthday Sale and Campaigns at its foot, with the number on sale', () => {
    const html = markup(createElement(StepIdentify, {
      phone: '', nickname: '', member: null, onRedeemBooking: noop, onCampaigns: noop, campaignCount: 5,
    }));
    expect(html).toContain('Membership Check');
    const order = ['Redeem Booking', 'Birthday Sale', 'Campaigns'].map((label) => html.indexOf(label));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('title="5 campaigns on sale today. No phone number needed."');
    expect(html).toMatch(/data-testid="campaigns-count"[^>]*>5</);
    expect(html).not.toContain('New Sale');
  });

  it('with no campaign on sale the button stays and says so, as the start screen’s door did; without a handler it is not drawn', () => {
    const none = markup(createElement(StepIdentify, { phone: '', nickname: '', member: null, onCampaigns: noop, campaignCount: 0 }));
    expect(none).toContain('data-testid="campaigns-door"');
    expect(none).toContain('title="No campaign is on sale today."');
    expect(none).not.toContain('data-testid="campaigns-count"');
    const one = markup(createElement(StepIdentify, { phone: '', nickname: '', member: null, onCampaigns: noop, campaignCount: 1 }));
    expect(one).toContain('title="1 campaign on sale today. No phone number needed."');
    expect(markup(createElement(StepIdentify, { phone: '', nickname: '', member: null }))).not.toContain('campaigns-door');
  });

  it('a campaign goes where its rules say', () => {
    const groups = groupCampaigns(catalogue, TODAY);
    const route = (name: string) => campaignRoute(groups.find((g) => g.name === name)!);
    expect(route('ZZ TEST School Admission Ticket')).toBe('group');
    expect(route('ZZ TEST Emirates Campaign')).toBe('rate');
    expect(route('ZZ TEST Thai Kid Voucher')).toBe('tickets');
    expect(route('ZZ TEST Golden Ticket Entry')).toBe('golden');
  });

  it('the Campaigns list names each campaign, and says so when none is on sale', () => {
    const props = { onBack: noop, onStandard: noop, onGroupSale: noop, onGolden: noop, requirementForAge: () => 'none' };
    const html = markup(createElement(CampaignsDoor, { ...props, campaigns: groupCampaigns(catalogue, TODAY) }));
    expect(html).toContain('ZZ TEST Emirates Campaign');
    expect(html).toContain('Until 31 Dec 2026');
    expect(html).toContain('Campaign tickets are sold without a phone number.');
    expect(html).not.toContain('ZZ TEST Old Promo');
    expect(markup(createElement(CampaignsDoor, { ...props, campaigns: [] }))).toContain('No campaign is on sale today');
  });

  it('the till rests on Park Admission with the display on its language screen; Campaigns opens with no phone and Back returns', () => {
    const till = readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).toContain("useState<'admission' | 'campaigns'>('admission')");
    expect(till).not.toContain('<ReceptionDoors');
    expect(till).toMatch(/\{step === 1 && door === 'campaigns' && \(\s*<CampaignsDoor\s*campaigns=\{campaignsToday\}\s*onBack=\{\(\) => \{ setCampaign\(null\); setDoor\('admission'\); \}\}/);
    expect(till).toMatch(/\{step === 1 && door === 'admission' && \(\s*<StepIdentify/);
    // The button on Park Admission, offered while no number is in (as the start screen's door was).
    expect(till).toContain("onCampaigns={!customerPhone && !member ? () => { setCampaign(null); openCampaignsDoor(); } : undefined}");
    // The number counts the Golden Ticket gift's own card when no Golden Ticket Entry is on sale.
    expect(till).toContain('campaignCount={campaignCardCount}');
    expect(till).toContain('const campaignCardCount = campaignsToday.length + (goldenGift && !campaignsToday.some((group) => group.golden) ? 1 : 0);');
    // At rest the display asks for the language then the phone, as before the doors; Campaigns keeps its welcome.
    expect(till).toMatch(/else if \(step === 1 && door === 'campaigns'\) customerStage = 'welcome';\s*else if \(step === 1\) customerStage = 'identify';/);
    // Every new sale starts on Park Admission; a campaign sale goes to payment with no details step.
    expect(till).toMatch(/setStep\(1\);\s*\/\/ SCRUM-1203[^\n]*\n\s*setDoor\('admission'\);\s*setCampaign\(null\);/);
    expect(till).toMatch(/const proceedToPayment = \(\) => \{[\s\S]{0,220}if \(campaign\) \{\s*setStep\(5\);\s*return;\s*\}/);
  });
});

describe('a group sale (School, International)', () => {
  it('is the number of children at the tourist rate, no adult, sent with no phone', () => {
    const line = buildGroupLine(school, 23, 'g1');
    expect(line).toMatchObject({ tier: 'tourist', kids: 23, adults: 0, socks: 0, addOns: [], lineTotal: 23 * 250 });
    expect(line).not.toHaveProperty('voucherCollected');
    expect(isGroupLine(line)).toBe(true);
    const payload = buildCartPayload([line], [], [], identity, localQuote([line], [], []).satang!, { mode: 'weekday' });
    expect(payload.lines[0]).toMatchObject({ packageId: 't-school', tier: 'tourist', kids: 23, adults: 0 });
    expect(payload.customerPhone ?? null).toBeNull();
  });

  it('needs no adult and no drop-off form, where a regular kids-only line still does', () => {
    const group = buildGroupLine(international, 40, 'g2');
    expect(unaccompaniedKids([group])).toBe(false);
    const kidsOnly: CartLine = { id: 'r1', ticketType: regular2h, tier: 'tourist', kids: 2, adults: 0, socks: 0, addOns: [], lineTotal: 1000 };
    expect(unaccompaniedKids([kidsOnly])).toBe(true);
    expect(unaccompaniedKids([group, kidsOnly])).toBe(true);
    expect(unaccompaniedKids([{ ...kidsOnly, adults: 1 }])).toBe(false);
  });

  it('the screen confirms quantity, unit price and total, with no phone and no child form', () => {
    const groups = groupCampaigns(catalogue, TODAY);
    const html = markup(createElement(GroupSale, { group: groups[0], onBack: noop, onConfirm: noop }));
    expect(html).toContain('Number of children');
    expect(html).toContain('Confirm the price');
    expect(html).toContain('Price per child');
    // SCRUM-1203 — nobody passes the gates without a band.
    expect(html).toContain('No phone number, no child forms. Everyone gets a wristband.');
    expect(html).toContain('Accompanying adults');
    expect(html).not.toMatch(/Enter phone/i);
  });
});

describe('the voucher tick', () => {
  it('a ticket that needs a voucher is added only once ticked; any other at once', () => {
    expect(canAddCampaignTicket(thaiKid, false)).toBe(false);
    expect(canAddCampaignTicket(thaiKid, true)).toBe(true);
    expect(canAddCampaignTicket(emirates2h, false)).toBe(true);
    expect(canAddCampaignTicket(regular2h, false)).toBe(true);
  });

  it('the line carries voucherCollected to the platform, at the ticket’s fixed rate whatever the order’s', () => {
    const line = buildCampaignLine(thaiKid, 'tourist', { kids: 1, adults: 0 }, 'v1', true);
    expect(line).toMatchObject({ tier: 'thai', voucherCollected: true });
    expect(lineTierFor(thaiKid, 'expat')).toBe('thai');
    expect(lineTierFor(emirates2h, 'expat')).toBe('expat');
    const payload = buildCartPayload([line], [], [], identity, localQuote([line], [], []).satang!, { mode: 'weekday' });
    expect(payload.lines[0]).toMatchObject({ packageId: 't-thai-kid', tier: 'thai', voucherCollected: true });
    const plain = buildCampaignLine(emirates2h, 'tourist', { kids: 1, adults: 1 }, 'v2', true);
    expect(plain).not.toHaveProperty('voucherCollected');
    const plainPayload = buildCartPayload([plain], [], [], identity, localQuote([plain], [], []).satang!, { mode: 'weekday' });
    expect(plainPayload.lines[0]).not.toHaveProperty('voucherCollected');
  });
});

describe('Golden Ticket Entry', () => {
  it('Child + Adult is one child and one adult; Child + Drop-Off one child and no adult, both ticked collected', () => {
    expect(buildGoldenLine(goldenAdult, 'tourist', 'ga')).toMatchObject({ kids: 1, adults: 1, voucherCollected: true });
    const drop = buildGoldenLine(goldenDrop, 'tourist', 'gd');
    expect(drop).toMatchObject({ kids: 1, adults: 0, voucherCollected: true });
    // No adult on it: the Drop-Off form opens for that child, as for any drop-off.
    expect(unaccompaniedKids([drop])).toBe(true);
  });

  it('a child whose age needs a Nanny is told the Nanny is included, in plain words', () => {
    expect(goldenNannyNotice('nanny')).toBe(GOLDEN_NANNY_INCLUDED);
    expect(GOLDEN_NANNY_INCLUDED).toBe('A child this age is looked after by a Nanny: included.');
    expect(goldenNannyNotice('drop_off')).toBeNull();
    expect(goldenNannyNotice('none')).toBeNull();
  });

  it('the screen says the ticket is already paid, lists its benefits and the collected tick, and never says No Nanny', () => {
    const golden = groupCampaigns(catalogue, TODAY).find((g) => g.golden)!;
    const html = markup(createElement(GoldenEntry, { group: golden, onBack: noop, onConfirm: noop, requirementForAge: () => 'none', giftPriceTHB: 1500 }));
    expect(html).toContain('Golden Ticket (฿1,500): already paid when it was bought. Nothing to pay now.');
    expect(html).toContain('Child + Adult');
    expect(html).toContain('Child left with us');
    expect(html).toContain('Drop-Off or Nanny included: the form is filled next');
    expect(html).toContain('Full Day');
    expect(html).toContain('Free child socks');
    expect(html).toContain('More children need their own tickets');
    // SCRUM-1203 — the screen asks first which ticket this is; the collected tick comes with a paper ticket.
    expect(html).toContain('Which ticket is this?');
    expect(html).toContain('The ticket has a code');
    expect(html).toContain('An older paper ticket with no code');
    expect(html).not.toContain('No Nanny');
    expect(html).not.toMatch(/both free|, free</);
  });

  it('the till no longer refuses a Golden drop-off that resolves to Nanny', () => {
    const till = readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).not.toContain('GOLDEN_NO_NANNY');
    expect(till).not.toContain('goldenDropOffRefusal');
  });

  it('Child + Drop-Off once dropped off is ฿0, the drop-off included, as the platform prices it', () => {
    const pricing = resolveDropOffPricing(getDropOffPricing(), 'weekday');
    expect(pricing.oneTimeFeeTHB).toBeGreaterThan(0);
    const ci = { id: 'stay-g', registrationId: 'reg-g', childName: 'ZZ TEST Child', childAge: 6, mayOrderFood: false,
      serviceType: 'drop_off', status: 'registered' } as unknown as CheckIn;
    const [golden, regular] = normalizeDropOffFees([
      makeDropOffLine({ ci, ticket: goldenDrop, tier: 'tourist', service: 'drop_off', lengthChosen: true, pricing }),
      makeDropOffLine({ ci: { ...ci, id: 'stay-r' }, ticket: regular2h, tier: 'tourist', service: 'drop_off', lengthChosen: true, pricing }),
    ], pricing);
    expect(golden).toMatchObject({ lineTotal: 0, dropOff: { serviceFeeTHB: 0 } });
    // Any other drop-off child pays the fee as before.
    expect(regular!.dropOff!.serviceFeeTHB).toBe(pricing.oneTimeFeeTHB);
    expect(regular!.lineTotal).toBe(500 + pricing.oneTimeFeeTHB);
  });

  it('a Golden child on the Nanny Service is ฿0 too; a paying child under the same Nanny pays as if alone', () => {
    const pricing = resolveDropOffPricing(getDropOffPricing(), 'weekday');
    expect(pricing.nannyHourlyRateTHB).toBeGreaterThan(0);
    const ci = { id: 'stay-gn', registrationId: 'reg-gn', childName: 'ZZ TEST Child', childAge: 2, mayOrderFood: false,
      serviceType: 'nanny', status: 'registered' } as unknown as CheckIn;
    const nanny = { service: 'nanny' as const, lengthChosen: true, nannyId: 'nanny-zz', nannyName: 'ZZ TEST Nanny', pricing };
    const [golden, paying] = normalizeDropOffFees([
      makeDropOffLine({ ci, ticket: goldenDrop, tier: 'tourist', ...nanny }),
      makeDropOffLine({ ci: { ...ci, id: 'stay-gp' }, ticket: regular2h, tier: 'tourist', ...nanny }),
    ], pricing);
    expect(golden).toMatchObject({ lineTotal: 0, dropOff: { service: 'nanny', serviceFeeTHB: 0 } });
    // The paying child carries the Nanny fee for its own ticket, as with no Golden child there.
    const [alone] = normalizeDropOffFees([
      makeDropOffLine({ ci: { ...ci, id: 'stay-gp' }, ticket: regular2h, tier: 'tourist', ...nanny }),
    ], pricing);
    expect(paying!.dropOff!.serviceFeeTHB).toBe(alone!.dropOff!.serviceFeeTHB);
    expect(paying!.dropOff!.serviceFeeTHB).toBeGreaterThan(0);
    // On the wire: the Nanny named, no fee, as the counter box and the platform both price it.
    const payload = buildCartPayload([golden!], [], [], identity, localQuote([golden!], [], []).satang!, { mode: 'weekday' });
    const wire = (payload as unknown as { lines: Array<{ serviceFee: { label: string; amountSatang: number } | null; doorChoice?: { service: string } }> }).lines[0]!;
    expect(wire.doorChoice?.service).toBe('nanny');
    expect(wire.serviceFee).toBeNull();
    expect(localQuote([golden!], [], []).satang!.subtotal).toBe(0);
  });
});

describe('Park Admission, as before', () => {
  it('its ticket step offers the regular tickets only, the whole catalogue when nothing is a campaign', () => {
    expect(ticketsForStep(catalogue, null, false)).toEqual({ campaign: [], regular: [regular2h] });
    const plain = [regular2h, { ...regular2h, id: 't-regular-1h', name: 'ZZ TEST 1 Hour' }];
    expect(ticketsForStep(plain, null, true).regular).toEqual(plain);
    expect(regularTickets(plain)).toEqual(plain);
  });

  it('a campaign’s ticket step shows its own tickets, and regular ones once a line is on', () => {
    const em = groupCampaigns(catalogue, TODAY).find((g) => g.name === 'ZZ TEST Emirates Campaign')!;
    expect(ticketsForStep(catalogue, em, false)).toEqual({ campaign: [emirates1h, emirates2h, emiratesDay], regular: [] });
    expect(ticketsForStep(catalogue, em, true).regular).toEqual([regular2h]);
  });

  it('the ticket grid with no campaign draws every ticket of the till’s catalogue, as before', () => {
    const tickets = getTicketTypes();
    const html = markup(createElement(StepAddTicket, {
      tier: 'tourist', activeLine: null, hasLines: false, onSelectTicket: noop, onUpdateLine: noop,
      onAddDropOff: noop, onBackToGrid: noop, onDone: noop,
    }));
    expect(html).toContain('Add to Sale');
    for (const t of tickets) expect(html).toContain(t.name);
    expect(html).not.toContain('Voucher collected');
    expect(html).not.toContain('Other tickets');
  });

  it('a regular ticket’s line is built exactly as before, and keeps the order’s rate', () => {
    const till = readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).toContain("const base = { ticketType: ticket, tier, kids: ticketKidsDefault(lines, visitingChildIds), adults: 1, socks: 0, addOns: [] };");
    expect(lineTierFor(regular2h, 'expat')).toBe('expat');
  });
});
