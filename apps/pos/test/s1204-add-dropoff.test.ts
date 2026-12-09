import { describe, expect, it } from 'vitest';
import { SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import type { SupervisionAdditionBand, SupervisionAdditionsRead } from '@/api/history';
import {
  addDropOffBlocked,
  additionBandLine,
  initialAdditionBand,
  setSupervisionAdditionHandoff,
  takeSupervisionAdditionHandoff,
} from '@/lib/supervisionAddition';

/** SCRUM-1204 — the Add Drop-Off action's own checks on the till's screens. */

function band(over: Partial<SupervisionAdditionBand> = {}): SupervisionAdditionBand {
  return { id: 'b1', shortCode: 'T1-AAAA', status: 'active', childId: null, childName: 'ZZ TEST Child', ticketLabel: '2 Hours Play',
    stayHours: 2, enteredAt: null, endsAt: null, eligible: true, refusal: null, ...over };
}

function read(over: Partial<SupervisionAdditionsRead> = {}): SupervisionAdditionsRead {
  return { open: true, refusal: null, bands: [band()], additions: [], ...over };
}

describe('when Add Drop-Off can be pressed', () => {
  const ready = { online: true, mayCharge: true, hasStation: true };

  it('is online only, and says so', () => {
    expect(addDropOffBlocked({ ...ready, online: false, read: read() })).toBe(SUPERVISION_ADDITION_REFUSALS.offline);
  });

  it('needs the sale permission and a counter', () => {
    expect(addDropOffBlocked({ ...ready, mayCharge: false, read: read() })).toContain('permission');
    expect(addDropOffBlocked({ ...ready, hasStation: false, read: read() })).toContain('counter');
  });

  it('needs a paid ticket sale with a child wristband', () => {
    expect(addDropOffBlocked({ ...ready, read: read({ open: false, refusal: { code: 'X', message: 'Not a ticket sale.' }, bands: [] }) }))
      .toBe('Not a ticket sale.');
    expect(addDropOffBlocked({ ...ready, read: read({ bands: [] }) })).toBe(SUPERVISION_ADDITION_REFUSALS.noKidBand);
  });

  it('waits for an unfinished Drop-Off payment', () => {
    const pending = { id: 'a', chargeSaleId: 'c', bandId: 'b1', checkinId: 'k', registrationId: 'r', service: 'drop_off' as const,
      hours: 2, feeSatang: 22_500, foodSatang: 0, amountSatang: 22_500, status: 'pending' as const, createdAt: '2026-12-09T08:00:00.000Z',
      createdByName: null, appliedAt: null, voidedAt: null, childName: null, stayStatus: 'registered', paymentMethods: [] };
    expect(addDropOffBlocked({ ...ready, read: read({ additions: [pending] }) })).toContain('unfinished');
  });

  it('is open on a ready sale', () => {
    expect(addDropOffBlocked({ ...ready, read: read() })).toBeNull();
  });
});

describe('the chooser', () => {
  it('starts on the scanned child wristband', () => {
    expect(initialAdditionBand([band({ id: 'a' }), band({ id: 'b' })], 'b')).toBe('b');
  });

  it('starts on the only child who can take it, else on nobody', () => {
    expect(initialAdditionBand([band({ id: 'a', eligible: false }), band({ id: 'b' })])).toBe('b');
    expect(initialAdditionBand([band({ id: 'a' }), band({ id: 'b' })])).toBeNull();
    expect(initialAdditionBand([band({ id: 'a' })], 'adult-band')).toBe('a');
  });

  it('says why a wristband cannot take a Drop-Off', () => {
    expect(additionBandLine(band({ eligible: false, refusal: { code: 'SUPERVISION_ADDITION_TIME_ENDED', message: SUPERVISION_ADDITION_REFUSALS.timeEnded } })))
      .toEqual({ title: 'ZZ TEST Child · T1-AAAA', note: SUPERVISION_ADDITION_REFUSALS.timeEnded });
    expect(additionBandLine(band({ childName: null }))).toEqual({ title: 'T1-AAAA', note: null });
  });
});

describe('the hand-off to the till', () => {
  it('is read once', () => {
    setSupervisionAdditionHandoff({ sourceSaleId: 's', receiptNumber: null, branchId: 'b', bandId: 'b1', bandShortCode: 'T1-AAAA',
      childName: null, stayHours: 2, tier: 'tourist', memberId: null, customerPhone: null });
    expect(takeSupervisionAdditionHandoff()?.bandId).toBe('b1');
    expect(takeSupervisionAdditionHandoff()).toBeNull();
  });
});
