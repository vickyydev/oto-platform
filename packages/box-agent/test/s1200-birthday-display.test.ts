import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIRTHDAY_DISPLAY_STAGE, BIRTHDAY_FORM_INTENT, type DisplayBirthdayCart } from '@oto/shared';

import { StationSessionManager } from '../src/station-session';
import { BOX_ID, BRANCH_ID, OPERATOR_ID, openTestStore, STATION_ID } from './_support';

/**
 * SCRUM-1200 — THE STATION CARRIES A BIRTHDAY BOOKING TO THE DISPLAY.
 *
 * While staff book a party at the till, the till publishes the booking as a
 * `birthday` cart; on its host step it opens a form the family fills on the
 * display, and the display sends what they entered back as
 * `display.birthday_form`. The station takes only that booking's own shape:
 * no member, no totals, no staff note, a payment only while its deposit is
 * taken, and the family's entries only for the form that is open.
 */

const AT = '2026-12-09T12:00:00.000Z';
const KEY = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e6f';

function cart(step: DisplayBirthdayCart['step'], overrides: Partial<DisplayBirthdayCart> = {}): DisplayBirthdayCart {
  const later = step === 'summary' || step === 'deposit' || step === 'booked';
  return {
    kind: 'birthday', supported: true, bookingKey: KEY, step,
    date: '2026-12-19', startTime: '14:00', endTime: '17:00', rateMode: 'weekend',
    package: { name: 'ZZ TEST package', priceSatang: 1_200_000 }, kids: 10, adults: 8,
    form: { hostName: '', phone: '', childName: '', guestOrdersPaidBy: null },
    summary: later ? { lines: [{ label: 'ZZ TEST package', amountSatang: 1_200_000 }],
      totalSatang: 1_200_000, paidSatang: 0, balanceSatang: 1_200_000 } : null,
    deposit: step === 'deposit' ? { amountSatang: 500_000, methodKind: 'qr', methodLabel: 'QR', status: 'collecting' } : null,
    booked: step === 'booked' ? { bookingNumber: 'ZZ-0001', label: 'pending_deposit' } : null,
    ...overrides,
  };
}

const QR = { saleId: null, amountSatang: 500_000, qrPayload: 'ZZ TEST qr payload', qrImageUrl: null,
  expiresAt: null, status: 'pending', offline: false, online: true };

async function open() {
  const store = openTestStore(AT);
  await store.store.init(BOX_ID);
  const manager = new StationSessionManager({
    store: store.store,
    boxId: BOX_ID,
    resolveStation: (stationId) =>
      stationId === STATION_ID ? { stationId, boxId: BOX_ID, operatorId: OPERATOR_ID, branchId: BRANCH_ID } : null,
    queueFact: async () => undefined,
    now: () => store.now(),
  });
  const claim = await manager.claim({ stationId: STATION_ID, holder: 'birthday-till', holderKind: 'till' });
  assert.ok(claim.ok);
  const publish = async (payload: Record<string, unknown>) => {
    const current = await manager.open(STATION_ID);
    return manager.applyIntent(STATION_ID, { type: 'session.publish_display', leaseId: claim.lease.leaseId,
      lastSeenSequence: current.sequence, payload: { step: null, member: null, totals: null, payment: null, prompt: null, ...payload } },
    { source: 'till' });
  };
  const publishStep = (step: DisplayBirthdayCart['step'], extra: Record<string, unknown> = {}, overrides: Partial<DisplayBirthdayCart> = {}) =>
    publish({ stage: BIRTHDAY_DISPLAY_STAGE[step], cart: cart(step, overrides), ...extra });
  const send = async (payload: Record<string, unknown>, actionId: string, type = BIRTHDAY_FORM_INTENT) => {
    const current = await manager.open(STATION_ID);
    return manager.applyIntent(STATION_ID, { type, actionId, lastSeenSequence: current.sequence, payload },
      { source: 'display', deviceId: 'family-screen' });
  };
  const customer = async () => manager.snapshotFor(await manager.open(STATION_ID), 'customer', null).document;
  return { manager, publish, publishStep, send, customer, close: store.close };
}

test('SCRUM-1200: every step of the booking reaches the display as it was published', async () => {
  const h = await open();
  try {
    for (const step of ['when', 'package', 'summary', 'booked'] as const) {
      const published = await h.publishStep(step);
      assert.ok(published.ok, step);
      const shown = await h.customer();
      assert.equal(shown.stage, BIRTHDAY_DISPLAY_STAGE[step]);
      assert.deepEqual(shown.cart, cart(step));
      assert.equal(shown.member, null);
      assert.equal(shown.totals, null);
      assert.equal(shown.prompt, null);
    }
    assert.ok((await h.publishStep('deposit', { payment: QR })).ok);
    const deposit = await h.customer();
    assert.equal(deposit.stage, 'payment');
    assert.deepEqual(deposit.payment, QR);
    assert.deepEqual(deposit.cart, cart('deposit'));
  } finally { h.close(); }
});

test('SCRUM-1200: a booking out of its shape is refused, and nothing else of the family is shown', async () => {
  const h = await open();
  try {
    const refused = [
      { stage: 'input', cart: cart('when') },
      { stage: 'order', cart: cart('summary', { summary: null }) },
      { stage: 'order', cart: { ...cart('when'), note: 'ZZ TEST staff note' } },
      { stage: 'order', cart: cart('when'), member: { nickname: 'ZZ TEST member' } },
      { stage: 'order', cart: cart('when'), totals: { subtotal: 1, discount: 0, total: 1 } },
      { stage: 'order', cart: cart('when'), payment: QR },
      { stage: 'order', cart: cart('when'), prompt: { kind: 'birthday_form', requestId: 'form-1' } },
      { stage: 'input', cart: cart('host'), prompt: { kind: 'contact', requestId: 'form-1' } },
      { stage: 'input', cart: cart('host'), prompt: { kind: 'birthday_form', requestId: 'form-1', phone: '0800000000' } },
      { stage: 'payment', cart: cart('deposit'), payment: { ...QR, amountSatang: -1 } },
      { stage: 'input', step: 7, cart: null, prompt: { kind: 'birthday_form', requestId: 'form-1' } },
    ];
    for (const payload of refused) {
      const result = await h.publish(payload);
      assert.equal(result.ok, false, JSON.stringify(payload));
    }
  } finally { h.close(); }
});

test('SCRUM-1200: the family’s entries on the host form reach the till, the newest kept', async () => {
  const h = await open();
  try {
    const prompt = { kind: 'birthday_form', requestId: 'form-1' };
    assert.ok((await h.publishStep('host', { prompt })).ok);
    assert.deepEqual((await h.customer()).prompt, prompt);
    const first = { requestId: 'form-1', entries: { hostName: 'ZZ TEST host' } };
    assert.ok((await h.send(first, 'entry-1')).ok);
    // A lost reply sends the same answer again: it is answered, not refused.
    assert.ok((await h.send(first, 'entry-1')).ok);
    assert.equal((await h.send({ requestId: 'form-1', entries: { hostName: 'ZZ TEST other' } }, 'entry-1')).ok, false);
    const second = { requestId: 'form-1', entries: { hostName: 'ZZ TEST host', phone: '+66800000000', guestOrdersPaidBy: 'host_pays' } };
    assert.ok((await h.send(second, 'entry-2')).ok);
    const held = (await h.manager.open(STATION_ID)).prompt as { answer?: { actionId: string; payload: unknown } };
    assert.equal(held.answer?.actionId, 'entry-2');
    assert.deepEqual(held.answer?.payload, second);
    // The till republishes with what it took: the answer stays with its form.
    assert.ok((await h.publishStep('host', { prompt }, { form: { hostName: 'ZZ TEST host', phone: '+66800000000', childName: '', guestOrdersPaidBy: 'host_pays' } })).ok);
    const kept = (await h.manager.open(STATION_ID)).prompt as { answer?: { actionId: string } };
    assert.equal(kept.answer?.actionId, 'entry-2');
    assert.deepEqual(((await h.customer()).prompt as { answer?: { payload: unknown } }).answer?.payload, second);
  } finally { h.close(); }
});

test('SCRUM-1200: entries for another form, another step or with other fields are refused', async () => {
  const h = await open();
  try {
    assert.ok((await h.publishStep('host', { prompt: { kind: 'birthday_form', requestId: 'form-1' } })).ok);
    assert.equal((await h.send({ requestId: 'form-2', entries: { hostName: 'ZZ TEST' } }, 'a')).ok, false);
    assert.equal((await h.send({ requestId: 'form-1', entries: { note: 'ZZ TEST' } }, 'b')).ok, false);
    assert.equal((await h.send({ requestId: 'form-1', entries: {}, extra: true }, 'c')).ok, false);
    assert.equal((await h.send({ requestId: 'form-1', entries: { guestOrdersPaidBy: 'nobody' } }, 'd')).ok, false);
    // The generic prompt answer is no way around the form's own rules.
    assert.equal((await h.send({ value: 'ZZ TEST' }, 'e', 'display.answer_prompt')).ok, false);
    assert.ok((await h.publishStep('summary')).ok);
    assert.equal((await h.send({ requestId: 'form-1', entries: { hostName: 'ZZ TEST' } }, 'f')).ok, false);
  } finally { h.close(); }
});

test('SCRUM-1200: the booking ends and the display gets no booking value afterwards', async () => {
  const h = await open();
  try {
    assert.ok((await h.publishStep('booked')).ok);
    assert.ok((await h.publish({ stage: 'identify', cart: null })).ok);
    const shown = await h.customer();
    assert.equal(shown.cart, null);
    assert.equal(JSON.stringify(shown).includes('ZZ TEST package'), false);
  } finally { h.close(); }
});
