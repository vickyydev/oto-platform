import { confirmedCounterStops } from '../src/day-stop';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewPng, renderJob } from '@oto/print';
import { parseEscpos } from '@oto/print/reader';

import {
  BOX_LANE_REFUSALS,
  PRICING_ENGINE_VERSION,
  bandShortCode,
  childPickupReference,
  deriveId,
  mintBoothCode,
  saleBandDocument,
  saleReceiptDocument,
  salePrintRequests,
  verifyBandCode,
  type BridgeSaleAnswer,
} from '@oto/shared';
import { createBoxAgent, type BoxAgent } from '../src/agent';
import { memoryCredentialStore } from '../src/credentials';
import { profileFor } from '../src/printing/index';
import type { BoxCommandHandout, BoxConfigBundle } from '../src/protocol';
import { FINALISE_CRASH_POINTS, type FinaliseCrashPoint } from '../src/sale-queue';
import { uuidv7 } from '../src/signing';
import { BridgeError, type BridgeTillCaller, type StationBridge } from '../src/station-bridge';
import type { CachedBundle } from '../src/store';
import {
  BOX_ID,
  STATION_ID,
  TILL_RECEIPT_PRINTER,
  fakeBoxCloud,
  openTestStore,
  seededIndex,
  tillBundle,
  type FakeBoxCloud,
  type TestStore,
} from './_support';

/**
 * SELLING ON THE BOX LANE — offline plan Round 4 (SCRUM-269; SCRUM-206's
 * offline half).
 *
 * The real agent on a real SQLite store, with the cloud faked at the HTTP
 * boundary and nothing reachable: a till's money goes through the box's own
 * bridge into `SaleQueue.record`, which numbers the sale, mints its bands with
 * the park's key, composes its paper from the shared composer and writes all
 * of it, and the fact, in one store transaction — then opens the drawer and
 * prints from the box's own queue. What is proved here is the box's half; the
 * api suite (`offline-selling.test.ts`) proves the same sales reach the ledger
 * exactly once under the numbers printed here.
 */

const KEY = 'park-band-key-for-the-offline-selling-test';
const ACCOUNT = '018f0000-0000-7000-8000-0000000000a1';
const JTI = '018f0000-0000-7000-8000-0000000000f1';
const PACKAGE = '018f0000-0000-7000-8000-00000000aa01';
const LATTE = '018f0000-0000-7000-8000-0000000000c1';
const MILK = '018f0000-0000-7000-8000-0000000000c2';
const OAT = '018f0000-0000-7000-8000-0000000000c3';
const DRINKS = '018f0000-0000-7000-8000-0000000000c4';
const MEMBER = '018f0000-0000-7000-8000-00000000d001';
const PLOY = '018f0000-0000-7000-8000-00000000c0c1';
const TON = '018f0000-0000-7000-8000-00000000c0c2';
const CARD = '018f0000-0000-7000-8000-00000000ed01';
const ADDONS = '018f0000-0000-7000-8000-0000000007c0';
const SOCKS = '018f0000-0000-7000-8000-0000000007c1';
const LOCKER = '018f0000-0000-7000-8000-0000000007c2';
const PAX = '018f0000-0000-7000-8000-00000000ed03';

const quiet = { info() {}, warn() {}, error() {} };

function catalogueItem(kidWeekday = 35000) {
  return {
    version: 'cat-v1',
    packages: [
      {
        id: PACKAGE,
        name: '2 Hours Play',
        active: true,
        archivedAt: null,
        prices: {
          tourist: { weekday: kidWeekday, weekend: kidWeekday + 10000 },
        },
        adultRules: null,
        hours: 2,
        durationLabel: '2 Hours',
      },
    ],
    categories: [
      { id: DRINKS, parentId: null, taxableCategory: 'fnb', name: 'Drinks', defaultPrepStation: 'bar' },
      { id: ADDONS, parentId: null, taxableCategory: 'addons', name: 'Add-ons', defaultPrepStation: null },
    ],
    products: [
      {
        id: LATTE,
        kind: 'menu',
        name: 'Latte',
        priceSatang: 9000,
        priceWeekendSatang: null,
        categoryId: DRINKS,
        taxCategoryOverride: null,
        prepStationOverride: null,
        variants: [],
        active: true,
        archivedAt: null,
      },
      // SCRUM-765 — the park's socks and a locker, as ticket add-ons with their catalogue codes.
      ...[
        { id: SOCKS, code: 'AO-SOCKS', name: 'Regular Socks', priceSatang: 5000 },
        { id: LOCKER, code: 'AO-LOCKER', name: 'Locker Rental', priceSatang: 10000 },
      ].map((p) => ({
        ...p,
        kind: 'addon',
        priceWeekendSatang: null,
        categoryId: ADDONS,
        taxCategoryOverride: null,
        prepStationOverride: null,
        variants: [],
        active: true,
        archivedAt: null,
      })),
    ],
    modifierGroups: [
      {
        id: MILK,
        productId: LATTE,
        name: 'Milk',
        required: true,
        selectionType: 'single',
        minSelect: null,
        maxSelect: null,
        sortOrder: 0,
      },
    ],
    modifierOptions: [
      { id: OAT, modifierGroupId: MILK, name: 'Oat', priceSatang: 1500, priceWeekendSatang: null, sortOrder: 0 },
    ],
    modifierLinks: [],
    paymentMethods: [
      { code: 'cash', kind: 'cash', enabled: true },
      { code: 'partner_tender', kind: 'other', enabled: true },
      { code: 'disabled_partner', kind: 'other', enabled: false },
      { code: 'card_partner', kind: 'card', enabled: true },
    ],
    tiers: [{ code: 'tourist', isDefault: true, archivedAt: null }],
    holidays: [],
    taxConfig: {
      config: {
        rates: [{ id: 'vat', name: 'VAT', percent: 7 }],
        categoryRules: [
          { category: 'tickets', taxRateId: 'vat', taxMode: 'inclusive' },
          { category: 'fnb', taxRateId: 'vat', taxMode: 'inclusive' },
          { category: 'addons', taxRateId: 'vat', taxMode: 'inclusive' },
        ],
        discountPlacement: 'before_tax',
      },
    },
    overrides: [],
    receiptHeader: {
      name: 'HKT Central', address: null, country: 'TH', operatorName: 'OTO',
      legalName: 'ZZ TEST RECEIPT CO', taxBranchNumber: '00042', taxId: 'ZZ-TEST-TAX',
    },
  };
}

function terminal(id: string, role: string, protocol: string, label: string) {
  return {
    id,
    role,
    kind: 'terminal',
    label,
    transport: 'simulated',
    address: null,
    model: protocol === 'ghl_linkpos' ? 'NEXGO N5' : 'PAX A920Pro',
    protocol,
    serialNumber: null,
    terminalId: protocol === 'ghl_linkpos' ? '65703235' : null,
    merchantId: protocol === 'ghl_linkpos' ? '4648434010' : null,
    settings: {},
  };
}

interface SellingBox {
  agent: BoxAgent;
  harness: TestStore;
  cloud: FakeBoxCloud;
  bridge: StationBridge;
  caller: BridgeTillCaller;
  crash: { at: FinaliseCrashPoint | null };
  write(scope: CachedBundle['scope'], items: unknown[]): Promise<void>;
  restart(): Promise<void>;
  close(): void;
}

const ZZ_BAR = 'zz-s1246-bar', ZZ_CHECK = 'zz-s1246-check';
async function openSellingBox(opts: { staffCheck?: boolean; mark?: number; terminals?: 'both' | 'card' | 'none'; paymentRouting?: unknown; readiness?: unknown } = {}): Promise<SellingBox> {
  const bundle: BoxConfigBundle = tillBundle();
  const which = opts.terminals ?? 'both';
  const station = bundle.stations[0]!;
  if (opts.staffCheck) {
    const printer = station.devices.find(d => d.role === 'kitchen')!;
    station.devices.push(
      { ...printer, id: ZZ_BAR, role: 'bar', address: 'bar.invalid:9100' },
      { ...printer, id: ZZ_CHECK, role: 'order_check', address: 'check.invalid:9100' },
    );
  }
  if (Object.hasOwn(opts, 'paymentRouting')) station.paymentRouting = opts.paymentRouting;
  if (Object.hasOwn(opts, 'readiness')) station.readiness = opts.readiness;
  if (which !== 'none') station.devices.push(terminal(CARD, 'card_terminal', 'ghl_linkpos', 'EDC 1') as never);
  if (which === 'both') station.devices.push(terminal(PAX, 'qr_terminal', 'digio_tlv', 'EDC 3') as never);
  const cloud = fakeBoxCloud(bundle);
  const harness = openTestStore(new Date().toISOString());
  await harness.store.init(BOX_ID);
  const crash: SellingBox['crash'] = { at: null };
  const makeAgent = async () => {
    const agent = createBoxAgent({
    apiBaseUrl: 'http://cloud.test',
    credentials: memoryCredentialStore({
      boxId: BOX_ID,
      secret: 'offline-selling-test-secret',
      syncPrivateKeyPem: harness.keys.privateKeyPem,
    }),
    fetch: cloud.fetch,
    log: quiet,
    store: harness.store,
    // Durable, as a Pi runs it: a sale's print jobs are written in its own
    // transaction, so the crash points below prove they roll back with it.
    printing: { retryDelayMs: 0, durable: true },
    terminal: { timeouts: { saleMs: 250, probeMs: 250 } },
    booth: { enabled: false },
    bands: { key: () => KEY },
    sales: {
      crashPoint: (point) => {
        if (crash.at === point) {
          crash.at = null;
          throw new Error(`the power went at ${point}`);
        }
      },
    },
    });
    await agent.ensureRegistered();
    await agent.syncConfig();
    return agent;
  };
  const agent = await makeAgent();
  const write = async (scope: CachedBundle['scope'], items: unknown[]) => {
    await harness.store.writeBundle(BOX_ID, {
      scope,
      schemaVersion: 1,
      cursorSeq: 0,
      payload: { items },
      appliedAt: new Date().toISOString(),
    });
  };
  await write('catalogue', [catalogueItem()]);
  await write('receipt_series', [{ stationId: STATION_ID, prefix: 'T1', highWaterMark: opts.mark ?? 42 }]);
  await write('members', [
    {
      id: MEMBER,
      phone: '+66811111111',
      nickname: 'Mali',
      name: null,
      tierCode: 'tourist',
      preferredChannel: null,
      childrenReviewSince: null,
      aliasIds: [],
      children: [
        { id: PLOY, name: 'Ploy', ageYears: 6, allergies: 'Peanuts', medicalNotes: null, medicalAlert: true, dietary: 'No dairy' },
        { id: TON, name: 'Ton', ageYears: 4, allergies: null, medicalNotes: null, medicalAlert: false, dietary: null },
      ],
    },
  ]);
  const bridge = agent.bridge();
  assert.ok(bridge, 'a box with a store serves the bridge');
  const caller: BridgeTillCaller = {
    kind: 'till',
    accountId: ACCOUNT,
    can: () => true,
    method: 'offline_token',
    offlineFresh: false,
    jti: JTI,
  };
  const box: SellingBox = {
    agent,
    harness,
    cloud,
    bridge,
    caller,
    crash,
    write,
    async restart() {
      box.agent.stop();
      box.agent = await makeAgent();
      const nextBridge = box.agent.bridge();
      assert.ok(nextBridge);
      box.bridge = nextBridge;
    },
    close() {
      box.agent.stop();
      harness.close();
    },
  };
  return box;
}

const intent = (type: string, payload: Record<string, unknown>) => ({
  type,
  lastSeenSequence: 0,
  payload,
  actionId: `t-${uuidv7().slice(-12)}`,
});

/** Paper the receipt printer cut — a drawer pulse rides the same printer and cuts nothing. */
const receipts = (box: SellingBox): number =>
  box.agent.printing()!.printouts(TILL_RECEIPT_PRINTER).filter((p) => !p.truncated && p.heightDots > 0).length;

async function quote(box: SellingBox, cart: Record<string, unknown>): Promise<number> {
  const answer = await box.bridge.intent(STATION_ID, box.caller, intent('cart.quote', cart));
  return (answer.result as { quote: { totals: { grossSatang: number } } }).quote.totals.grossSatang;
}

async function send(box: SellingBox, type: string, body: Record<string, unknown>): Promise<BridgeSaleAnswer> {
  const answer = await box.bridge.intent(STATION_ID, box.caller, intent(type, body));
  return answer.result as unknown as BridgeSaleAnswer;
}

/** A family's two kids and one adult on two hours, rung up at the till. */
function ticketCart(total?: number) {
  return {
    memberId: MEMBER,
    lines: [{ id: uuidv7(), packageId: PACKAGE, kids: 2, adults: 1 }],
    ...(total === undefined ? {} : { expectedTotalSatang: total }),
  };
}

async function ticketSale(box: SellingBox, over: Record<string, unknown> = {}) {
  const cart = ticketCart();
  const total = await quote(box, cart);
  return {
    total,
    body: {
      saleId: uuidv7(),
      actionId: `pay-${uuidv7().slice(-12)}`,
      staffName: 'Nok',
      visitChildIds: [PLOY, TON],
      cart: { ...cart, expectedTotalSatang: total },
      tender: {
        actionId: `cash-${uuidv7().slice(-12)}`,
        method: 'cash',
        kind: 'cash',
        amountSatang: total,
        tenderedSatang: total + 10_000,
        changeSatang: 10_000,
      },
      ...over,
    },
  };
}

for (const example of [
  { label: 'QR none', routing: { qr: 'none' }, kind: 'qr', terminals: 'both', code: 'QR_DISABLED_FOR_STATION', message: 'This counter is not set up to take QR payments' },
  { label: 'QR gateway even with a PAX assigned', routing: { qr: 'gateway' }, kind: 'qr', terminals: 'both', ...BOX_LANE_REFUSALS.qr2c2p },
  { label: 'manual card with a terminal assigned', routing: { card: 'manual' }, kind: 'card', terminals: 'both', ...BOX_LANE_REFUSALS.noTerminal },
  { label: 'manual card without a terminal', routing: { card: 'manual' }, kind: 'card', terminals: 'none', ...BOX_LANE_REFUSALS.noTerminal },
] as const) {
  test(`SCRUM-717: ${example.label} refuses before a terminal command or sale fact`, async () => {
    const box = await openSellingBox({ paymentRouting: example.routing, terminals: example.terminals });
    try {
      const { body, total } = await ticketSale(box);
      await assert.rejects(send(box, 'payment.start', { ...body, tender: {
        actionId: 'route-refusal', method: example.kind === 'qr' ? 'promptpay' : 'card', kind: example.kind, amountSatang: total,
      } }), (error: unknown) => error instanceof BridgeError && error.code === example.code && error.message === example.message);
      assert.equal(await box.harness.store.readRuntimeValue(BOX_ID, `terminal_tender:${body.saleId}`), null);
      assert.equal(await box.agent.sales()!.recorded(body.saleId), null);
      assert.equal((await box.agent.outbox()!.depth()).queued, 0);
      for (const id of [CARD, PAX]) assert.equal(box.agent.terminal()!.events(id).filter(e => e.kind === 'request').length, 0);
    } finally { box.close(); }
  });
}

for (const example of [
  { label: 'card terminal', routing: { card: 'card_terminal' }, kind: 'card', provider: 'ghl' },
  { label: 'QR terminal', routing: { qr: 'qr_terminal' }, kind: 'qr', provider: 'digio' },
  { label: 'QR unset', routing: { card: 'manual' }, kind: 'qr', provider: 'digio' },
  { label: 'card unset', routing: { qr: 'none' }, kind: 'card', provider: 'ghl' },
  { label: 'unreadable routing retains the terminal default', routing: { card: 'manual', qr: 'future_route' }, kind: 'card', provider: 'ghl' },
] as const) {
  test(`SCRUM-717: ${example.label} reaches the original terminal`, async () => {
    const box = await openSellingBox({ paymentRouting: example.routing });
    try {
      const { body, total } = await ticketSale(box);
      const answer = await send(box, 'payment.start', { ...body, tender: {
        actionId: 'routed-payment', method: example.kind === 'qr' ? 'promptpay' : 'card', kind: example.kind, amountSatang: total,
      } });
      assert.equal(answer.finalised, true);
      assert.equal(answer.attempt?.provider, example.provider);
      assert.equal((await box.agent.outbox()!.depth()).queued, 1);
    } finally { box.close(); }
  });
}

test('SCRUM-717: known not-ready facts refuse only a new lease; a ready cash till keeps selling', async () => {
  const reason = 'QR is routed to the terminal but no terminal is assigned';
  const box = await openSellingBox({ terminals: 'none', paymentRouting: { card: 'manual', qr: 'none' }, readiness: { ready: false, reasons: [reason] } });
  try {
    await assert.rejects(box.bridge.claim(STATION_ID, box.caller, 'not-ready', null), (error: unknown) => {
      assert.ok(error instanceof BridgeError);
      assert.equal(error.code, 'STATION_NOT_READY');
      assert.equal(error.message, reason);
      assert.deepEqual(error.details, { reasons: [reason] });
      return true;
    });
    box.cloud.bundle.stations[0]!.readiness = { ready: true, reasons: [] };
    await box.agent.syncConfig();
    const taken = await box.bridge.claim(STATION_ID, box.caller, 'ready', null);
    assert.ok(taken.lease.leaseId);
    const { body } = await ticketSale(box);
    assert.equal((await send(box, 'sale.finalise', body)).finalised, true);
    box.cloud.bundle.stations[0]!.readiness = { ready: false, reasons: [reason] };
    await box.agent.syncConfig();
    assert.ok((await box.bridge.renew(STATION_ID, box.caller, taken.lease.leaseId)).lease.leaseId);
  } finally { box.close(); }
});

for (const readiness of [undefined, null, false, 'not ready', { ready: false }, { ready: false, reasons: [] }, { ready: 'false', reasons: ['No receipt prefix'] }, { ready: false, reasons: [null] }]) {
  test(`SCRUM-717: old or unreadable readiness allows the offline lease (${JSON.stringify(readiness)})`, async () => {
    const box = await openSellingBox({ terminals: 'none', readiness });
    try { assert.ok((await box.bridge.claim(STATION_ID, box.caller, 'legacy-till', null)).lease.leaseId); }
    finally { box.close(); }
  });
}

test('SCRUM-717: changing routing never abandons an uncertain terminal payment or sends it twice', async () => {
  const box = await openSellingBox();
  try {
    box.agent.terminal()!.setOutcome(CARD, 'no_response');
    const { body, total } = await ticketSale(box);
    const start = { ...body, tender: { actionId: 'card-routing-change', method: 'card', kind: 'card', amountSatang: total } };
    const held = await send(box, 'payment.start', start);
    assert.equal(held.attempt?.status, 'awaiting_staff_confirmation');
    const requests = () => box.agent.terminal()!.events(CARD).filter(e => e.kind === 'request').length;
    const before = requests();
    box.cloud.bundle.stations[0]!.paymentRouting = { card: 'manual', qr: 'none' };
    await box.agent.syncConfig();
    const repeated = await send(box, 'payment.start', start);
    assert.equal(repeated.attempt?.id, held.attempt?.id);
    assert.equal(requests(), before);
    assert.equal((await box.agent.outbox()!.depth()).queued, 0);
  } finally { box.close(); }
});

test('SCRUM-762: the number typed at the counter is the one the box keeps and carries up; since SCRUM-1109 no band prints it', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    const answer = await send(box, 'sale.finalise', { ...body, cart: { ...body.cart, customerPhone: '081 234 5678' } });
    assert.equal(answer.finalised, true);
    const logged = await box.agent.sales()!.recorded(body.saleId);
    assert.equal(logged!.snapshot!.customerPhone, '+66812345678');
    const kid = logged!.snapshot!.bands.find((b) => b.kind === 'kid')!;
    // The owner took the number off every band on 1 December 2026 (SCRUM-1109).
    assert.equal('guardianPhone' in saleBandDocument(logged!.snapshot!, kid), false);
    assert.equal(JSON.stringify(saleBandDocument(logged!.snapshot!, kid)).includes('234 5678'), false);
    // The fact carries the till's cart as sent, so the platform keeps the number too.
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 10, maxBytes: 1_000_000, now: new Date().toISOString() });
    assert.equal((batch.events[0]!.payload as { cart: { customerPhone?: string } }).cart.customerPhone, '081 234 5678');
  } finally {
    box.close();
  }
});

test('cash on the box lane: numbered from the mark, banded with the park key, printed from the box queue, one fact', async () => {
  const box = await openSellingBox();
  try {
    const { total, body } = await ticketSale(box);
    const answer = await send(box, 'sale.finalise', body);
    assert.equal(answer.finalised, true);
    assert.equal(answer.replay, false);
    assert.equal(answer.sale.status, 'finalised');
    assert.equal(answer.sale.receiptNumber, 'T1-000043', 'the next number after the mark the box pulled');
    assert.equal(answer.sale.totals.grossSatang, total);
    assert.equal(answer.attempt?.status, 'approved');
    assert.equal(answer.attempt?.offline, true);
    assert.notEqual(answer.drawer, 'not_asked', 'cash asks for the drawer');

    // The fact: one `sale.finalised`, carrying the number, the bands, the price basis.
    const depth = await box.agent.outbox()!.depth();
    assert.equal(depth.queued, 1);
    const batch = await box.harness.store.takeBatch(BOX_ID, {
      maxEvents: 10,
      maxBytes: 1_000_000,
      now: new Date().toISOString(),
    });
    const fact = batch.events[0]!;
    assert.equal(fact.type, 'sale.finalised');
    assert.equal(fact.payload.engineVersion, PRICING_ENGINE_VERSION);
    assert.equal(fact.actorAccountId, ACCOUNT);
    const payload = fact.payload as {
      saleId: string;
      receipt: { number: string };
      bands: Array<{ id: string; code: string; kind: string; childId: string | null }>;
      tenders: Array<{ amountSatang: number; changeSatang: number }>;
      catalogueVersion: string;
      priceBasis: { pricingMode: string; packages: unknown[] };
      staffTokenJti: string;
    };
    assert.equal(payload.saleId, body.saleId);
    assert.equal(payload.receipt.number, 'T1-000043');
    assert.equal(payload.staffTokenJti, JTI);
    assert.equal(payload.catalogueVersion, 'cat-v1');
    assert.equal(payload.priceBasis.packages.length, 1);
    assert.deepEqual(payload.tenders.map((t) => [t.amountSatang, t.changeSatang]), [[total, 10_000]]);

    // OD-13: three bands, minted with the park's key in the platform's format.
    assert.deepEqual(payload.bands.map((b) => b.kind), ['kid', 'kid', 'adult']);
    assert.deepEqual(payload.bands.map((b) => b.childId), [PLOY, TON, null]);
    for (const band of payload.bands) {
      assert.equal(verifyBandCode(band.code, KEY).ok, true, 'a band the gate can check with the park key');
      assert.match(band.code, /^T1/);
    }

    // Offline finding 3: the finalise answer carries the bands' SHORT codes and
    // the children they name, so the confirmation reads them on the box lane
    // where the platform's sale read cannot be reached — never the signed code.
    assert.equal(answer.bands?.length, 3);
    assert.deepEqual(answer.bands?.map((b) => b.kind), ['kid', 'kid', 'adult']);
    assert.deepEqual(answer.bands?.map((b) => b.childName), ['Ploy', 'Ton', null]);
    assert.deepEqual(answer.bands?.map((b) => b.status), ['active', 'active', 'active']);
    for (const band of answer.bands ?? []) {
      assert.ok(band.shortCode && /^T1-[0-9A-Z]+$/.test(band.shortCode), 'the short code the guest holds');
      assert.ok(!('code' in band), 'the signed code is a gate credential and never in a read');
      assert.ok(band.cartLineId, 'the cart line that places the band on its bracelet row');
    }
    assert.deepEqual(
      answer.bands?.map((b) => b.shortCode),
      payload.bands.map((b) => bandShortCode(b.code)),
      'exactly the short code derived from each minted band',
    );

    // The paper, from the box's own queue: receipt and kids bands printed; the
    // adult band has no printer at this counter and says so.
    const kinds = answer.printing.jobs.map((j) => [j.kind, j.status]);
    assert.deepEqual(kinds.filter(([k]) => k === 'receipt'), [['receipt', 'printed']]);
    assert.equal(kinds.filter(([k, s]) => k === 'kids_wristband' && s === 'printed').length, 2);
    const adult = kinds.find(([k]) => k === 'adult_wristband');
    assert.ok(adult && adult[1] !== 'printed', 'no adult band printer here');
    assert.ok(answer.printing.notes.some((n) => /adult wristband not printed/i.test(n)));
    assert.equal(receipts(box), 1);
    // The box's own jobs never go up the print-result route: the cloud has no row for them.
    assert.deepEqual(box.cloud.printResults, []);

    // The receipt it printed is the composer's, from the box's own snapshot.
    const logged = await box.agent.sales()!.recorded(body.saleId);
    const receipt = saleReceiptDocument(logged!.snapshot!);
    assert.equal(receipt.receiptNumber, 'T1-000043');
    assert.equal(receipt.staffName, 'Nok');
    assert.equal(receipt.memberNickname, 'Mali');
    assert.deepEqual(receipt.taxInvoiceLines?.slice(0, 3), [
      'ใบกำกับภาษีอย่างย่อ',
      'ABBREVIATED TAX INVOICE',
      'OTO · HKT Central',
    ]);
    assert.deepEqual(receipt.taxInvoiceLines?.slice(3, 6), ['ZZ TEST RECEIPT CO', 'Branch no. 00042', 'Tax ID ZZ-TEST-TAX']);
    assert.equal(receipt.bandCodes, undefined, 'admission codes are printed on the bands');
    assert.equal(logged!.snapshot!.bands.length, 3);
    assert.ok(receipt.tenders?.some((t) => t.label === 'Change'));

    // SCRUM-762 — the box keeps the member's own number, as the cart named no
    // other; since SCRUM-1109 (the owner, 1 December 2026) no band prints it.
    assert.equal(logged!.snapshot!.customerPhone, '+66811111111');
    const [kidBand, , adultBand] = logged!.snapshot!.bands;
    for (const band of [kidBand!, adultBand!]) {
      const doc = saleBandDocument(logged!.snapshot!, band);
      assert.equal('guardianPhone' in doc, false);
      assert.equal('holderName' in doc, false);
      assert.equal(JSON.stringify(doc).includes('111 1111'), false);
    }
  } finally {
    box.close();
  }
});

test('a disconnected cashier can sell; reconnect stops new money and waits to confirm until the upload is accepted', async () => {
  const box = await openSellingBox();
  try {
    const paid = await ticketSale(box);
    const first = await send(box, 'sale.finalise', paid.body);
    const store = box.harness.store;
    const batch = await store.takeBatch(BOX_ID);
    assert.equal(batch.events.length, 1);
    const event = batch.events[0]!;
    const stop = { date: first.sale.businessDate, generation: 1, blocked: true };
    box.cloud.bundle.configVersion = 'stop-1';
    box.cloud.bundle.dayStops = [stop];
    await box.agent.syncConfig();
    const next = await ticketSale(box);
    await assert.rejects(() => send(box, 'sale.finalise', next.body), { code: 'TRADING_DAY_CLOSED' });
    assert.equal((await send(box, 'sale.finalise', paid.body)).sale.receiptNumber, first.sale.receiptNumber);
    assert.deepEqual(await confirmedCounterStops(store, BOX_ID, false), []);
    const now = new Date().toISOString();
    await store.settle(BOX_ID, [], { sent: [event.eventId], cursorSeq: event.boxSeq, now, retryAt: () => now });
    assert.deepEqual(await confirmedCounterStops(store, BOX_ID, false), [stop]);
    await box.restart();
    await assert.rejects(() => send(box, 'sale.finalise', next.body), { code: 'TRADING_DAY_CLOSED' });
    box.cloud.bundle.configVersion = 'resume-2';
    box.cloud.bundle.dayStops = [{ ...stop, generation: 2, blocked: false }];
    await box.agent.syncConfig();
    const resumed = await send(box, 'sale.finalise', next.body);
    assert.notEqual(resumed.sale.receiptNumber, first.sale.receiptNumber);
  } finally { box.close(); }
});

test('the same sale sent again is answered from the box log: one sale, one number, one fact', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    const first = await send(box, 'sale.finalise', body);
    const again = await send(box, 'sale.finalise', body);
    assert.equal(again.replay, true);
    assert.equal(again.sale.receiptNumber, first.sale.receiptNumber);
    // Offline finding 3: the replay answers the same bands from the box log, so
    // the confirmation shows its codes even after the till has moved on.
    assert.deepEqual(
      again.bands?.map((b) => b.shortCode),
      first.bands?.map((b) => b.shortCode),
    );
    assert.deepEqual(again.bands?.map((b) => b.childName), ['Ploy', 'Ton', null]);
    assert.equal(again.drawer, 'not_asked', 'a retry does not open the drawer twice');
    assert.equal((await box.agent.outbox()!.depth()).queued, 1);
    assert.equal(receipts(box), 1, 'nor print twice');
    const next = await send(box, 'sale.finalise', (await ticketSale(box)).body);
    assert.equal(next.sale.receiptNumber, 'T1-000044');
  } finally {
    box.close();
  }
});

test('Other payment stays distinct from cash through box restart and replay', async () => {
  const box = await openSellingBox();
  try {
    const { total, body } = await ticketSale(box);
    const tender = { actionId: `other-${uuidv7().slice(-12)}`, method: 'partner_tender', kind: 'other', amountSatang: total };
    const first = await send(box, 'sale.finalise', { ...body, tender });
    assert.equal(first.finalised, true);
    assert.equal(first.attempt?.method, 'other');
    assert.equal(first.attempt?.tenderedSatang, null);
    assert.equal(first.attempt?.changeSatang, null);
    assert.equal(first.drawer, 'not_asked');
    assert.equal(receipts(box), 1);
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    const [fact] = batch.events;
    assert.equal(fact?.type, 'sale.finalised');
    assert.deepEqual((fact?.payload as { tenders: unknown[] }).tenders, [{
      actionId: tender.actionId, methodCode: 'partner_tender', kind: 'other', provider: 'manual', amountSatang: total,
      paidAt: first.attempt?.paidAt,
    }]);
    await box.harness.store.releaseBatch(BOX_ID, batch.events.map((event) => event.eventId), {
      errorCode: 'TEST_PEEK', errorMessage: 'peeked', retryAt: new Date(0).toISOString(),
    });
    await box.restart();
    const again = await send(box, 'sale.finalise', { ...body, tender });
    assert.equal(again.replay, true);
    assert.equal(again.sale.receiptNumber, first.sale.receiptNumber);
    assert.equal(again.drawer, 'not_asked');
    assert.equal((await box.agent.outbox()!.depth()).queued, 1);
  } finally {
    box.close();
  }
});

test('the box refuses reserved or cash-shaped Other without numbering a sale', async () => {
  const box = await openSellingBox();
  try {
    const { total, body } = await ticketSale(box);
    for (const tender of [
      { method: 'cash', kind: 'other', amountSatang: total },
      { method: 'partner_tender', kind: 'other', amountSatang: total, tenderedSatang: total },
      { method: 'paid_online', kind: 'other', amountSatang: total },
      { method: 'unknown_partner', kind: 'other', amountSatang: total },
      { method: 'disabled_partner', kind: 'other', amountSatang: total },
      { method: 'card_partner', kind: 'other', amountSatang: total },
      { method: 'partner_tender', kind: 'unknown', amountSatang: total },
    ]) {
      await assert.rejects(
        send(box, 'sale.finalise', { ...body, tender: { actionId: `bad-${uuidv7().slice(-12)}`, ...tender } }),
        (error: unknown) => error instanceof BridgeError && ['VALIDATION', 'PAYMENT_METHOD_UNAVAILABLE'].includes(error.code),
      );
    }
    assert.equal((await box.agent.outbox()!.depth()).queued, 0);
    assert.equal(await box.agent.sales()!.recorded(body.saleId), null);
  } finally {
    box.close();
  }
});

for (const point of FINALISE_CRASH_POINTS) {
  test(`a power cut ${point.replace(/_/g, ' ')} leaves nothing half-written, and the retry takes the same number`, async () => {
    const box = await openSellingBox();
    try {
      const { body } = await ticketSale(box);
      box.crash.at = point;
      await assert.rejects(send(box, 'sale.finalise', body), /the power went/);
      assert.equal((await box.agent.outbox()!.depth()).queued, 0, 'no fact');
      assert.equal(await box.agent.sales()!.recorded(body.saleId), null, 'no log');
      assert.deepEqual(await box.harness.store.loadPendingPrintJobs(BOX_ID), [], 'no print job');
      assert.equal(receipts(box), 0, 'no paper');

      const retried = await send(box, 'sale.finalise', body);
      assert.equal(retried.sale.receiptNumber, 'T1-000043', 'the number the lost attempt never spent');
      assert.equal((await box.agent.outbox()!.depth()).queued, 1);
    } finally {
      box.close();
    }
  });
}

test('OD-4: the series continues from the higher of the pulled mark, the observed number and its own', async () => {
  const box = await openSellingBox({ mark: 42 });
  try {
    const observed = await box.bridge.intent(
      STATION_ID,
      box.caller,
      intent('receipt.observed', { receiptNumber: 'T1-000050' }),
    );
    assert.deepEqual((observed.result as { observed: unknown }).observed, { prefix: 'T1', seq: 50 });
    // A number from another series is not this station's.
    const foreign = await box.bridge.intent(
      STATION_ID,
      box.caller,
      intent('receipt.observed', { receiptNumber: 'K9-000900' }),
    );
    assert.equal((foreign.result as { observed: unknown }).observed, null);

    const first = await send(box, 'sale.finalise', (await ticketSale(box)).body);
    assert.equal(first.sale.receiptNumber, 'T1-000051');
    const second = await send(box, 'sale.finalise', (await ticketSale(box)).body);
    assert.equal(second.sale.receiptNumber, 'T1-000052');

    // The mark catches up part-way (one of the two synced) — the box does not
    // print 52 a second time.
    await box.write('receipt_series', [{ stationId: STATION_ID, prefix: 'T1', highWaterMark: 51 }]);
    const third = await send(box, 'sale.finalise', (await ticketSale(box)).body);
    assert.equal(third.sale.receiptNumber, 'T1-000053');
    // And one far ahead of everything moves it on.
    await box.write('receipt_series', [{ stationId: STATION_ID, prefix: 'T1', highWaterMark: 90 }]);
    const fourth = await send(box, 'sale.finalise', (await ticketSale(box)).body);
    assert.equal(fourth.sale.receiptNumber, 'T1-000091');
  } finally {
    box.close();
  }
});

test('a ฿0 comp closes with no tender, is numbered and banded', async () => {
  const box = await openSellingBox();
  try {
    const cart = {
      ...ticketCart(),
      manualDiscounts: [{ id: uuidv7(), scope: 'order', type: 'comp', value: 0, reason: 'Staff / family' }],
    };
    const total = await quote(box, cart);
    assert.equal(total, 0);
    const body = { saleId: uuidv7(), actionId: 'pay-comp', cart: { ...cart, expectedTotalSatang: 0 }, tender: null };
    const before = receipts(box);
    await box.bridge.intent(STATION_ID, box.caller, intent('cart.quote', { ...body, confirmOrder: true }));
    assert.equal(receipts(box), before);
    const answer = await send(box, 'sale.finalise', body);
    assert.equal(answer.finalised, true);
    assert.equal(answer.attempt, null);
    assert.equal(answer.drawer, 'not_asked');
    assert.equal(answer.sale.receiptNumber, 'T1-000043');
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    const payload = batch.events[0]!.payload as { tenders: unknown[]; bands: unknown[] };
    assert.deepEqual(payload.tenders, []);
    assert.equal(payload.bands.length, 3);
  } finally {
    box.close();
  }
});

test('what the box lane will not take is refused before anything is numbered', async () => {
  const box = await openSellingBox();
  try {
    const refused = async (body: Record<string, unknown>, code: string, type = 'sale.finalise') =>
      assert.rejects(
        send(box, type, body),
        (err: unknown) => err instanceof BridgeError && err.code === code,
        code,
      );
    const { total, body } = await ticketSale(box);
    // A split: the box closes a sale with one payment.
    await refused({ ...body, tender: { ...body.tender, amountSatang: total - 100 } }, BOX_LANE_REFUSALS.split.code);
    // A total the till saw differently.
    await refused({ ...body, cart: { ...body.cart, expectedTotalSatang: total + 1 } }, 'SALE_TOTAL_MISMATCH');
    // Wallet spend (OD-14).
    await refused({ ...body, tender: { ...body.tender, method: 'wallet', kind: 'other' } }, BOX_LANE_REFUSALS.wallet.code);
    // A voucher on the cart.
    const code = mintBoothCode('B1', seededIndex(7));
    await refused({ ...body, cart: { ...body.cart, promoCodes: [code] } }, BOX_LANE_REFUSALS.voucher.code);
    // An F&B order with no pick-up code.
    const coffee = { items: [{ id: uuidv7(), productId: LATTE, quantity: 1, modifiers: [{ groupId: MILK, optionIds: [OAT] }] }] };
    const coffeeTotal = await quote(box, coffee);
    await refused(
      {
        ...body,
        cart: { ...coffee, expectedTotalSatang: coffeeTotal },
        tender: { ...body.tender, amountSatang: coffeeTotal, tenderedSatang: coffeeTotal },
      },
      'PICKUP_CODE_REQUIRED',
    );
    // SCRUM-294 — a fraction of a satang, refused by name and never rounded:
    // a fixed discount, and a promo's fixed value, at the finalise and the quote.
    const halfSatang = [{ id: uuidv7(), scope: 'order', type: 'fixed', value: 100.5, reason: 'Staff / family' }];
    await refused({ ...body, cart: { ...body.cart, manualDiscounts: halfSatang } }, 'MONEY_FRACTIONAL');
    await refused(
      { ...body, cart: { ...body.cart, promos: [{ code: 'HALF', label: 'Half', type: 'fixed', value: 0.5 }] } },
      'MONEY_FRACTIONAL',
    );
    await refused({ ...body.cart, manualDiscounts: halfSatang }, 'MONEY_FRACTIONAL', 'cart.quote');
    // A percentage may still carry a fraction — 12.5% is a percentage, not money.
    await assert.doesNotReject(
      quote(box, {
        ...body.cart,
        manualDiscounts: [{ id: uuidv7(), scope: 'order', type: 'percent', value: 12.5, reason: 'Staff / family' }],
      }),
    );
    // Nothing was numbered or queued on the way.
    assert.equal((await box.agent.outbox()!.depth()).queued, 0);
    const next = await send(box, 'sale.finalise', body);
    assert.equal(next.sale.receiptNumber, 'T1-000043');
  } finally {
    box.close();
  }
});

test('SCRUM-1246: an offline sale and its requested prep reprint each send one labelled copy to the simulated check printer', async () => {
  const box = await openSellingBox({ staffCheck: true });
  try {
    const cart = { channel: 'fnb', pickupCode: '42', items: [{ id: uuidv7(), productId: LATTE, quantity: 1, modifiers: [{ groupId: MILK, optionIds: [OAT] }] }] };
    const total = await quote(box, cart);
    const saleId = uuidv7();
    const actionId = uuidv7();
    const body = { saleId, actionId, cart: { ...cart, expectedTotalSatang: total },
      tender: { actionId, method: 'cash', kind: 'cash', amountSatang: total, tenderedSatang: total } };
    const answer = await send(box, 'sale.finalise', body);
    assert.deepEqual(answer.printing.jobs.map(j => [j.kind, j.status]), [['receipt', 'printed'], ['bar_ticket', 'printed']]);
    await send(box, 'sale.finalise', body);
    const station = box.agent.printing()!;
    const expectCopies = (count: number) => {
      const normal = station.printouts(ZZ_BAR), checked = station.printouts(ZZ_CHECK);
      assert.equal(normal.length, count);
      assert.equal(checked.length, count);
      for (const [index, paper] of checked.entries()) {
        assert.equal(paper.truncated, false);
        assert.notDeepEqual(paper.preview, normal[index]!.preview, 'the staff heading changes the actual simulated paper');
      }
    };
    expectCopies(1);
    await box.bridge.intent(STATION_ID, box.caller, intent('sale.reprint', { saleId, kind: 'prep', reason: 'ZZ TEST reprint' }));
    expectCopies(2);
    assert.deepEqual(box.cloud.printResults, [], 'local job ids stay local, including both staff copies');
  } finally {
    box.close();
  }
});

test('SCRUM-1265: an offline No Serve order keeps both flags, its receipt and no prep copies on retry', async () => {
  const box = await openSellingBox({ staffCheck: true });
  try {
    const cart = { channel: 'fnb', pickupCode: '5', takeaway: true, noServe: true,
      items: [{ id: uuidv7(), productId: LATTE, quantity: 1, modifiers: [{ groupId: MILK, optionIds: [OAT] }] }] };
    const total = await quote(box, cart);
    assert.equal(total, await quote(box, { ...cart, takeaway: false, noServe: false }));
    const saleId = uuidv7();
    const actionId = uuidv7();
    const body = { saleId, actionId, cart: { ...cart, expectedTotalSatang: total },
      tender: { actionId, method: 'cash', kind: 'cash', amountSatang: total, tenderedSatang: total } };
    const answer = await send(box, 'sale.finalise', body);
    assert.deepEqual(answer.printing.jobs.map(j => j.kind), ['receipt']);
    const saved = await box.agent.sales()!.recorded(saleId);
    const line = saved!.snapshot!.lines[0]!;
    assert.equal(line.payload?.pickupCode, '5');
    assert.equal(line.payload?.takeaway, true);
    assert.equal(line.payload?.noServe, true);
    await send(box, 'sale.finalise', body);
    await assert.rejects(box.bridge.intent(STATION_ID, box.caller, intent('sale.reprint', { saleId, kind: 'prep', reason: 'ZZ TEST no serve' })),
      { code: 'REPRINT_NOTHING_TO_REPRINT' });
    assert.equal(box.agent.printing()!.printouts(ZZ_BAR).length, 0);
    assert.equal(box.agent.printing()!.printouts(ZZ_CHECK).length, 0);
  } finally {
    box.close();
  }
});

test('order confirmation prints one pending bill before payment, including on a repeat press', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    const before = receipts(box);
    await quote(box, body.cart);
    assert.equal(receipts(box), before);
    const confirm = () => box.bridge.intent(STATION_ID, box.caller, intent('cart.quote', { ...body, confirmOrder: true }));
    await Promise.all([confirm(), confirm()]);
    assert.equal(receipts(box), before + 1);
    assert.equal(await box.agent.sales()!.recorded(body.saleId), null);
    await send(box, 'sale.finalise', body);
    assert.equal(receipts(box), before + 2);
    await confirm();
    assert.equal(receipts(box), before + 2);
  } finally {
    box.close();
  }
});

test('a delayed platform confirmation after an offline slip and box restart reports the same paper', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    await box.bridge.intent(STATION_ID, box.caller, intent('cart.quote', { ...body, confirmOrder: true }));
    const id = deriveId(body.saleId, 'pending-bill');
    assert.equal(receipts(box), 1);
    assert.equal(box.cloud.printResults.some(r => r.jobId === id), false);
    await box.restart();
    const before = receipts(box);
    const routing = { kind: 'receipt', role: 'receipt', stationId: STATION_ID };
    box.cloud.documents.set(id, { status: 200, body: {
      ...routing, printJobId: id, templateId: null, templateVersion: null, reprintOf: null,
      job: { kind: 'receipt', data: { title: 'Pending payment', amountDue: '100', total: '100', lines: [] } },
    } });
    box.cloud.commands.push({
      id, kind: 'test_print', payload: { ...routing, printJobId: id, document: 'platform', subjectType: 'station' },
      actionId: body.actionId, attempts: 1, expiresAt: null, createdAt: new Date().toISOString(),
    });
    assert.equal(await box.agent.runPendingCommands(), 1);
    assert.equal(box.cloud.printResults.find(r => r.jobId === id)?.body.status, 'printed');
    assert.equal(receipts(box), before);
  } finally {
    box.close();
  }
});

test('an F&B order prints its prep ticket at its station with the pick-up code', async () => {
  const box = await openSellingBox();
  try {
    const coffee = {
      pickupCode: '42',
      items: [{ id: uuidv7(), productId: LATTE, quantity: 2, modifiers: [{ groupId: MILK, optionIds: [OAT] }], note: 'extra hot' }],
      channel: 'fnb',
    };
    const total = await quote(box, coffee);
    const answer = await send(box, 'sale.finalise', {
      saleId: uuidv7(),
      actionId: 'pay-coffee',
      cart: { ...coffee, expectedTotalSatang: total },
      tender: { actionId: 'cash-coffee', method: 'cash', kind: 'cash', amountSatang: total, tenderedSatang: total },
    });
    assert.deepEqual(
      answer.printing.jobs.map((j) => j.kind),
      ['receipt', 'bar_ticket'],
      'the drink prints at the bar, where its category sends it',
    );
    const logged = await box.agent.sales()!.recorded(answer.sale.id);
    const line = logged!.snapshot!.lines[0]!;
    assert.equal(line.kind, 'fnb_item');
    assert.deepEqual(line.payload?.modifiers?.map((m) => m.optionName), ['Oat']);
    assert.equal(line.payload?.pickupCode, '42');
    assert.equal(line.payload?.prepStation, 'bar');
  } finally {
    box.close();
  }
});

test('SCRUM-765: socks picked from the add-ons print on the receipt only; another add-on keeps its slip', async () => {
  const box = await openSellingBox();
  try {
    const cart = {
      memberId: MEMBER,
      lines: [
        {
          id: uuidv7(),
          packageId: PACKAGE,
          kids: 2,
          adults: 1,
          addOns: [
            { id: SOCKS, quantity: 2 },
            { id: LOCKER, quantity: 1 },
          ],
        },
      ],
    };
    const total = await quote(box, cart);
    const { body } = await ticketSale(box);
    const answer = await send(box, 'sale.finalise', {
      ...body,
      cart: { ...cart, expectedTotalSatang: total },
      tender: { actionId: `cash-${uuidv7().slice(-12)}`, method: 'cash', kind: 'cash', amountSatang: total, tenderedSatang: total },
    });
    assert.equal(answer.finalised, true);
    const kinds = answer.printing.jobs.map((j) => j.kind);
    assert.equal(kinds.filter((k) => k === 'receipt').length, 1);
    assert.equal(kinds.filter((k) => k === 'item_voucher').length, 1, 'the locker slip only: no socks slip');
    const logged = await box.agent.sales()!.recorded(answer.sale.id);
    const lines = logged!.snapshot!.lines;
    assert.equal(lines.find((l) => l.label === 'Regular Socks')?.productCode, 'AO-SOCKS');
    const slips = salePrintRequests(logged!.snapshot!).filter((r) => r.kind === 'item_voucher');
    assert.deepEqual(slips.map((r) => lines.find((l) => l.id === r.subjectId)?.label), ['Locker Rental']);
    const receipt = saleReceiptDocument(logged!.snapshot!);
    assert.deepEqual(receipt.creditGrants, ['2× Regular Socks to collect', '1× Locker Rental to collect']);
  } finally {
    box.close();
  }
});

test('a late first print of a sale this box printed is refused; a copy asked for is printed', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    await send(box, 'sale.finalise', body);
    const late = uuidv7();
    const copy = uuidv7();
    const command = (jobId: string, extra: Record<string, unknown>): BoxCommandHandout => ({
      id: `cmd-${jobId.slice(-6)}`,
      kind: 'test_print',
      payload: {
        printJobId: jobId,
        kind: 'receipt',
        role: 'receipt',
        stationId: STATION_ID,
        copies: 1,
        document: 'platform',
        subjectType: 'sale',
        saleId: body.saleId,
        ...extra,
      },
      actionId: 'platform-finalise',
      attempts: 1,
      expiresAt: null,
      createdAt: new Date().toISOString(),
    });
    box.cloud.documents.set(copy, {
      status: 200,
      body: {
        printJobId: copy,
        kind: 'receipt',
        role: 'receipt',
        stationId: STATION_ID,
        templateId: null,
        templateVersion: null,
        reprintOf: null,
        job: { kind: 'receipt', data: { title: 'Receipt (copy)', lines: [], total: '฿0' } },
      },
    });
    box.cloud.commands.push(command(late, {}), command(copy, { reprint: true }));
    const before = receipts(box);
    assert.equal(await box.agent.runPendingCommands(), 2);
    assert.deepEqual(box.cloud.documentsAsked, [copy], 'the late first print is not even fetched');
    const lateResult = box.cloud.printResults.find((r) => r.jobId === late);
    assert.equal(lateResult?.body.status, 'skipped');
    assert.equal(lateResult?.body.errorCode, 'PRINTED_ON_BOX');
    assert.equal(box.cloud.printResults.find((r) => r.jobId === copy)?.body.status, 'printed');
    assert.equal(receipts(box), before + 1);
  } finally {
    box.close();
  }
});

test('a family receipt reprinted at the box includes the later nanny booking for one child', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    await send(box, 'sale.finalise', body);
    const snapshot = (await box.agent.sales()!.recorded(body.saleId))?.snapshot;
    assert.ok(snapshot);
    assert.equal(saleReceiptDocument(snapshot).childPickupReference, undefined);
    const childBands = snapshot.bands.filter(band => band.kind === 'kid');
    assert.equal(childBands.length, 2);

    await box.write('checkin', [{ families: [{ registrationId: uuidv7(), children: [{
      id: uuidv7(), saleId: uuidv7(), bandId: childBands[1]!.id, service: 'nanny', status: 'in_park',
      bookedMinutes: 60, checkedInAt: '2026-12-11T07:14:00.000Z', scheduledFor: null,
    }] }] }]);
    await box.bridge.intent(STATION_ID, box.caller, intent('sale.reprint', { saleId: body.saleId, kind: 'receipt' }));
    const copy = box.agent.printing()!.printouts(TILL_RECEIPT_PRINTER, 1)[0];
    assert.ok(copy && !copy.truncated);
    assert.equal(receipts(box), 2);

    const reference = childPickupReference(body.saleId);
    assert.ok(reference);
    const device = profileFor(tillBundle().stations[0]!.devices.find(d => d.id === TILL_RECEIPT_PRINTER)!);
    const expected = renderJob({ kind: 'receipt', data: {
      ...saleReceiptDocument(snapshot, true), childPickupReference: reference, childPickupTimes: ['15:14 (11 Dec)'],
    } }, { device });
    const paper = previewPng(parseEscpos(expected.bytes, device.widthDots).bitmap);
    assert.ok(Buffer.from(copy.preview).equals(paper), 'the printed copy carries the admission pickup QR and the one-hour care deadline');
  } finally {
    box.close();
  }
});

test('Reprint: today’s sale from the box’s own log; a sale it did not take is not its to reprint', async () => {
  const box = await openSellingBox();
  try {
    const { body } = await ticketSale(box);
    await send(box, 'sale.finalise', body);
    const before = receipts(box);
    const copy = await box.bridge.intent(
      STATION_ID,
      box.caller,
      intent('sale.reprint', { saleId: body.saleId, kind: 'receipt', reason: 'Guest asked' }),
    );
    const jobs = (copy.result as { jobs: Array<{ kind: string; status: string }> }).jobs;
    assert.deepEqual(jobs.map((j) => [j.kind, j.status]), [['receipt', 'printed']]);
    assert.equal(receipts(box), before + 1);
    const logged = await box.agent.sales()!.recorded(body.saleId);
    assert.equal(logged!.jobs.filter((j) => j.copy).length, 1, 'the copy is in the print log');
    await assert.rejects(
      box.bridge.intent(STATION_ID, box.caller, intent('sale.reprint', { saleId: uuidv7(), kind: 'receipt' })),
      (err: unknown) => err instanceof BridgeError && err.code === 'REPRINT_NOT_ON_THIS_BOX',
    );
  } finally {
    box.close();
  }
});

test('a card on the counter’s own terminal closes the sale with what the terminal said', async () => {
  const box = await openSellingBox();
  try {
    const { total, body } = await ticketSale(box);
    const answer = await send(box, 'payment.start', {
      ...body,
      tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total },
    });
    assert.equal(answer.finalised, true);
    assert.equal(answer.attempt?.status, 'approved');
    assert.equal(answer.attempt?.provider, 'ghl');
    assert.ok(answer.attempt?.approvalCode, 'the approval code the terminal printed');
    assert.equal(answer.drawer, 'not_asked', 'a card leaves the drawer shut');
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    const tender = (batch.events[0]!.payload as { tenders: Array<Record<string, unknown>> }).tenders[0]!;
    assert.equal(tender.kind, 'card');
    assert.equal(tender.deviceId, CARD);
    assert.equal(tender.status, 'approved');
    assert.ok(tender.approvalCode);
  } finally {
    box.close();
  }
});

test('the PAX QR closes the sale flagged awaiting settlement; with no terminal QR, a QR is the 2C2P one and is refused', async () => {
  const box = await openSellingBox();
  try {
    const { total, body } = await ticketSale(box);
    const answer = await send(box, 'payment.start', {
      ...body,
      tender: { actionId: 'qr-press', method: 'promptpay', kind: 'qr', amountSatang: total },
    });
    assert.equal(answer.finalised, true);
    assert.equal(answer.attempt?.status, 'awaiting_settlement');
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    const tender = (batch.events[0]!.payload as { tenders: Array<Record<string, unknown>> }).tenders[0]!;
    assert.equal(tender.status, 'awaiting_settlement');
    assert.equal(tender.provider, 'digio');
  } finally {
    box.close();
  }
  const bare = await openSellingBox({ terminals: 'card' });
  try {
    const { total, body } = await ticketSale(bare);
    await assert.rejects(
      send(bare, 'payment.start', { ...body, tender: { actionId: 'qr', method: 'promptpay', kind: 'qr', amountSatang: total } }),
      (err: unknown) => err instanceof BridgeError && err.code === BOX_LANE_REFUSALS.qr2c2p.code,
    );
  } finally {
    bare.close();
  }
});

test('OD-3: a GHL card with no answer is held, never charged twice, and closed by staff with the typed approval code', async () => {
  const box = await openSellingBox();
  try {
    box.agent.terminal()!.setOutcome(CARD, 'no_response');
    const { total, body } = await ticketSale(box);
    const start = { ...body, tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total } };
    const held = await send(box, 'payment.start', start);
    assert.equal(held.finalised, false);
    assert.equal(held.attempt?.status, 'awaiting_staff_confirmation');
    assert.equal(held.attempt?.inquirySupported, false);
    const requests = () =>
      box.agent.terminal()!.events(CARD).filter((e) => e.kind === 'request').length;
    const sent = requests();

    // Asking again sends nothing to the terminal: no replacement charge after an unknown outcome.
    const again = await send(box, 'payment.start', start);
    assert.equal(again.attempt?.id, held.attempt?.id);
    assert.equal(requests(), sent);
    const status = await send(box, 'payment.status', { saleId: body.saleId, attemptId: held.attempt!.id });
    assert.equal(status.attempt?.status, 'awaiting_staff_confirmation');

    // A confirmation without the code is refused.
    await assert.rejects(
      send(box, 'payment.confirm', { saleId: body.saleId, attemptId: held.attempt!.id, took: true }),
      (err: unknown) => err instanceof BridgeError && err.code === 'VALIDATION',
    );
    const confirmed = await send(box, 'payment.confirm', {
      saleId: body.saleId,
      attemptId: held.attempt!.id,
      took: true,
      approvalCode: '654321',
      last4: '4242',
    });
    assert.equal(confirmed.finalised, true);
    assert.equal(confirmed.sale.receiptNumber, 'T1-000043');
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    const tender = (batch.events[0]!.payload as { tenders: Array<Record<string, unknown>> }).tenders[0]!;
    assert.equal(tender.approvalCode, '654321');
    assert.deepEqual(
      { accountId: (tender.staffConfirmation as { accountId: string }).accountId, code: (tender.staffConfirmation as { approvalCode: string }).approvalCode },
      { accountId: ACCOUNT, code: '654321' },
    );
  } finally {
    box.close();
  }
});

/** The tender the box wrote down for a sale, as it sits on disk. */
async function heldOnDisk(box: SellingBox, saleId: string): Promise<{ attemptId: string; status: string; terminalRef: string | null }> {
  const raw = await box.harness.store.readRuntimeValue(BOX_ID, `terminal_tender:${saleId}`);
  assert.ok(raw, 'the terminal write-ahead is on disk');
  return JSON.parse(raw) as { attemptId: string; status: string; terminalRef: string | null };
}

/**
 * The power going mid-exchange, as the bridge sees it: the write-ahead is on
 * disk and the terminal's answer never comes back. A process that restarts
 * holds no exchange for the sale, which is what the next call finds.
 */
function powerCutOn(box: SellingBox, mode: 'sale' | 'inquire'): () => void {
  const terminals = box.agent.terminal()!;
  const real = terminals.runCommand.bind(terminals);
  terminals.runCommand = async (payload, opts) => {
    if (payload.mode === mode) throw new Error(`the power went mid-${mode}`);
    return real(payload, opts);
  };
  return () => {
    terminals.runCommand = real;
  };
}

test('a tender left at sent_to_terminal by a power cut is set down for a person to confirm, and the terminal is sent nothing again', async () => {
  const box = await openSellingBox();
  try {
    const { total, body } = await ticketSale(box);
    const start = { ...body, tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total } };
    const restore = powerCutOn(box, 'sale');
    await assert.rejects(send(box, 'payment.start', start), /the power went mid-sale/);
    restore();
    const left = await heldOnDisk(box, body.saleId);
    assert.equal(left.status, 'sent_to_terminal', 'the write-ahead is all that is left');
    const requests = () =>
      box.agent.terminal()!.events(CARD).filter((e) => e.kind === 'request').length;
    const sent = requests();

    // Every call that used to echo `sent_to_terminal` now reads a tender a person can resolve.
    const status = await send(box, 'payment.status', { saleId: body.saleId, attemptId: left.attemptId });
    assert.equal(status.attempt?.status, 'awaiting_staff_confirmation');
    assert.equal(status.attempt?.inquirySupported, false);
    assert.equal((await heldOnDisk(box, body.saleId)).status, 'awaiting_staff_confirmation', 'and it is written down');
    const again = await send(box, 'payment.start', start);
    assert.equal(again.attempt?.id, left.attemptId, 'the same tender, not a second charge');
    assert.equal(again.finalised, false);
    const inquired = await send(box, 'payment.inquire', { saleId: body.saleId, attemptId: left.attemptId });
    assert.equal(inquired.attempt?.status, 'awaiting_staff_confirmation', 'a GHL card cannot be asked');
    // Cash on top is refused while the card may have taken the money, as online.
    await assert.rejects(
      send(box, 'sale.finalise', body),
      (err: unknown) => err instanceof BridgeError && err.code === 'PAYMENT_IN_FLIGHT',
    );

    const confirmed = await send(box, 'payment.confirm', {
      saleId: body.saleId,
      attemptId: left.attemptId,
      took: true,
      approvalCode: '112233',
    });
    assert.equal(confirmed.finalised, true);
    assert.equal(confirmed.sale.receiptNumber, 'T1-000043');
    assert.equal(requests(), sent, 'nothing more went to the terminal');
    assert.equal((await box.agent.outbox()!.depth()).queued, 1);
  } finally {
    box.close();
  }
});

test('a live exchange is not set down: the till asking while the terminal works is told where it stands, and one charge is sent', async () => {
  const box = await openSellingBox();
  try {
    const terminals = box.agent.terminal()!;
    const real = terminals.runCommand.bind(terminals);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    terminals.runCommand = async (payload, opts) => {
      await gate; // the guest is still tapping the card
      return real(payload, opts);
    };
    const requests = () => terminals.events(CARD).filter((e) => e.kind === 'request').length;
    const { total, body } = await ticketSale(box);
    const start = { ...body, tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total } };
    const first = send(box, 'payment.start', start);
    let left: { attemptId: string; status: string } | null = null;
    for (let i = 0; i < 200 && !left; i++) {
      const raw = await box.harness.store.readRuntimeValue(BOX_ID, `terminal_tender:${body.saleId}`);
      if (raw) left = JSON.parse(raw) as { attemptId: string; status: string };
      else await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(left?.status, 'sent_to_terminal');

    const pressedAgain = await send(box, 'payment.start', start);
    assert.equal(pressedAgain.finalised, false);
    assert.equal(pressedAgain.attempt?.status, 'sent_to_terminal', 'read, never set down');
    const polled = await send(box, 'payment.status', { saleId: body.saleId, attemptId: left!.attemptId });
    assert.equal(polled.attempt?.status, 'sent_to_terminal');
    await assert.rejects(
      send(box, 'sale.finalise', body),
      (err: unknown) => err instanceof BridgeError && err.code === 'PAYMENT_IN_FLIGHT',
    );

    open();
    const answered = await first;
    terminals.runCommand = real;
    assert.equal(answered.finalised, true);
    assert.equal(answered.attempt?.status, 'approved');
    assert.equal(requests(), 1, 'one charge went to the terminal');
    const after = await send(box, 'payment.status', { saleId: body.saleId, attemptId: left!.attemptId });
    assert.equal(after.finalised, true);
    assert.equal(after.sale.receiptNumber, answered.sale.receiptNumber);
    assert.equal((await box.agent.outbox()!.depth()).queued, 1);
  } finally {
    box.close();
  }
});

test('a Digio tender cut off mid-exchange: with no reference a person confirms it; cut off mid-inquiry it is asked again', async () => {
  const box = await openSellingBox();
  try {
    // The QR request went and its reference never came back: nothing to ask the terminal by.
    const first = await ticketSale(box);
    const qr = { actionId: 'qr-press', method: 'promptpay', kind: 'qr', amountSatang: first.total };
    let restore = powerCutOn(box, 'sale');
    await assert.rejects(send(box, 'payment.start', { ...first.body, tender: qr }), /the power went mid-sale/);
    restore();
    const noRef = await heldOnDisk(box, first.body.saleId);
    assert.equal(noRef.terminalRef, null);
    const read = await send(box, 'payment.status', { saleId: first.body.saleId, attemptId: noRef.attemptId });
    assert.equal(read.attempt?.status, 'awaiting_staff_confirmation');
    const declined = await send(box, 'payment.confirm', {
      saleId: first.body.saleId,
      attemptId: noRef.attemptId,
      took: false,
    });
    assert.equal(declined.attempt?.status, 'declined');

    // No answer to the QR, then the power goes while the terminal is being asked about it.
    const second = await ticketSale(box);
    box.agent.terminal()!.setOutcome(PAX, 'no_response');
    const held = await send(box, 'payment.start', {
      ...second.body,
      tender: { ...qr, amountSatang: second.total },
    });
    assert.equal(held.attempt?.status, 'unknown');
    assert.equal(held.attempt?.inquirySupported, true);
    box.agent.terminal()!.setOutcome(PAX, 'approved');
    restore = powerCutOn(box, 'inquire');
    await assert.rejects(
      send(box, 'payment.inquire', { saleId: second.body.saleId, attemptId: held.attempt!.id }),
      /the power went mid-inquire/,
    );
    restore();
    assert.equal((await heldOnDisk(box, second.body.saleId)).status, 'inquiring');
    const status = await send(box, 'payment.status', { saleId: second.body.saleId, attemptId: held.attempt!.id });
    assert.equal(status.attempt?.status, 'unknown', 'askable again');
    const asked = await send(box, 'payment.inquire', { saleId: second.body.saleId, attemptId: held.attempt!.id });
    assert.equal(asked.attempt?.status, 'not_found', 'the terminal never took it');
    assert.equal(asked.finalised, false);
    assert.equal((await box.agent.outbox()!.depth()).queued, 0, 'nothing recorded');
  } finally {
    box.close();
  }
});

test('a card the terminal approved is never charged again when its sale was not written: the retry closes it with that tender', async () => {
  const box = await openSellingBox();
  try {
    const requests = () =>
      box.agent.terminal()!.events(CARD).filter((e) => e.kind === 'request').length;
    const { total, body } = await ticketSale(box);
    const start = { ...body, tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total } };
    box.crash.at = 'after_receipt';
    await assert.rejects(send(box, 'payment.start', start), /the power went at after_receipt/);
    assert.equal(requests(), 1);
    const approved = await heldOnDisk(box, body.saleId);
    assert.equal(approved.status, 'approved');
    assert.equal((await box.agent.outbox()!.depth()).queued, 0, 'no sale was written');

    const retried = await send(box, 'payment.start', start);
    assert.equal(requests(), 1, 'the terminal was not asked to charge the card again');
    assert.equal(retried.finalised, true);
    assert.equal(retried.attempt?.id, approved.attemptId);
    assert.equal(retried.attempt?.status, 'approved');
    assert.equal(retried.sale.receiptNumber, 'T1-000043', 'the number the lost attempt never spent');
    assert.equal(retried.drawer, 'not_asked');
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    assert.equal(batch.events.length, 1, 'one sale, one tender');
    const tenders = (batch.events[0]!.payload as { tenders: Array<Record<string, unknown>> }).tenders;
    assert.equal(tenders.length, 1);
    assert.equal(tenders[0]!.kind, 'card');
    assert.equal(tenders[0]!.deviceId, CARD);

    // The same, answered by a status read, and by cash pressed on top: both close with the card.
    for (const via of ['payment.status', 'sale.finalise'] as const) {
      const next = await ticketSale(box);
      const press = { ...next.body, tender: { actionId: `card-${via}`, method: 'card', kind: 'card', amountSatang: next.total } };
      box.crash.at = 'after_fact';
      await assert.rejects(send(box, 'payment.start', press), /the power went/);
      const before = requests();
      const held = await heldOnDisk(box, next.body.saleId);
      const closed =
        via === 'payment.status'
          ? await send(box, via, { saleId: next.body.saleId, attemptId: held.attemptId })
          : await send(box, via, next.body);
      assert.equal(closed.finalised, true, via);
      assert.equal(closed.attempt?.id, held.attemptId, via);
      assert.equal(closed.attempt?.provider, 'ghl', `${via} closes with the card, not cash`);
      assert.equal(closed.drawer, 'not_asked', `${via} opens no drawer`);
      assert.equal(requests(), before, `${via} sends the terminal nothing`);
    }
  } finally {
    box.close();
  }
});

test('a staff-confirmed card whose sale was not written closes on the retry, still named on who confirmed it', async () => {
  const box = await openSellingBox();
  try {
    box.agent.terminal()!.setOutcome(CARD, 'no_response');
    const { total, body } = await ticketSale(box);
    const held = await send(box, 'payment.start', {
      ...body,
      tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total },
    });
    const confirm = {
      saleId: body.saleId,
      attemptId: held.attempt!.id,
      took: true,
      approvalCode: '654321',
      note: 'read off the terminal',
    };
    box.crash.at = 'after_log';
    await assert.rejects(send(box, 'payment.confirm', confirm), /the power went at after_log/);
    const confirmed = await send(box, 'payment.confirm', confirm);
    assert.equal(confirmed.finalised, true);
    assert.equal(confirmed.sale.receiptNumber, 'T1-000043');
    const batch = await box.harness.store.takeBatch(BOX_ID, { maxEvents: 5, maxBytes: 1_000_000, now: new Date().toISOString() });
    assert.equal(batch.events.length, 1);
    const tender = (batch.events[0]!.payload as { tenders: Array<Record<string, unknown>> }).tenders[0]!;
    const staff = tender.staffConfirmation as { accountId: string; approvalCode: string; note?: string };
    assert.deepEqual(
      { accountId: staff.accountId, code: staff.approvalCode, note: staff.note, approvalCode: tender.approvalCode },
      { accountId: ACCOUNT, code: '654321', note: 'read off the terminal', approvalCode: '654321' },
    );
  } finally {
    box.close();
  }
});

test('a card declined on the terminal leaves the sale open and nothing numbered', async () => {
  const box = await openSellingBox();
  try {
    box.agent.terminal()!.setOutcome(CARD, 'declined');
    const { total, body } = await ticketSale(box);
    const answer = await send(box, 'payment.start', {
      ...body,
      tender: { actionId: 'card-press', method: 'card', kind: 'card', amountSatang: total },
    });
    assert.equal(answer.finalised, false);
    assert.equal(answer.attempt?.status, 'declined');
    assert.equal(answer.sale.receiptNumber, null);
    assert.equal((await box.agent.outbox()!.depth()).queued, 0);
    // Cash then closes it, under the number the decline never spent.
    const cash = await send(box, 'sale.finalise', body);
    assert.equal(cash.sale.receiptNumber, 'T1-000043');
  } finally {
    box.close();
  }
});

test('the paper in the sale log is kept for the trading day it is for, and a late print of an older sale is still refused', async () => {
  const box = await openSellingBox();
  try {
    const first = await ticketSale(box);
    await send(box, 'sale.finalise', first.body);
    // Put the first sale on an earlier trading day, as a box running overnight finds it.
    await box.harness.store.writeRuntimeValue(
      BOX_ID,
      'sale_log_index',
      JSON.stringify([{ saleId: first.body.saleId, businessDate: '2000-01-01' }]),
    );
    await send(box, 'sale.finalise', (await ticketSale(box)).body);
    const retired = await box.agent.sales()!.recorded(first.body.saleId);
    assert.equal(retired!.snapshot, null, 'names and allergy lines are gone');
    assert.ok(retired!.bands.every((b) => b.code === ''), 'and so are the bands’ signed codes');
    assert.equal(retired!.receipt.number, 'T1-000043', 'the number it printed is kept');
    await assert.rejects(
      box.bridge.intent(STATION_ID, box.caller, intent('sale.reprint', { saleId: first.body.saleId, kind: 'receipt' })),
      (err: unknown) => err instanceof BridgeError && err.code === 'REPRINT_NOT_TODAY',
    );
  } finally {
    box.close();
  }
});
