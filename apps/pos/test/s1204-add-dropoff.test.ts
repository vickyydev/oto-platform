import { describe, expect, it } from 'vitest';
import { SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import type { SupervisionAdditionBand, SupervisionAdditionsRead } from '@/api/history';
import { apiCheckinToCheckIn, type ApiCheckin } from '@/api/checkin';
import { checkInButtonLabel } from '@/lib/dropoff';
import {
  ADULT_BAND_DROP_OFF_REFUSAL,
  addDropOffBlocked,
  additionBandLine,
  additionFormHeading,
  initialAdditionBand,
  lookupAddDropOffRefusal,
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

describe('the wristband lookup at the till', () => {
  const supervised = { code: 'SUPERVISION_ADDITION_ALREADY_SUPERVISED', message: SUPERVISION_ADDITION_REFUSALS.alreadySupervised };

  it('refuses a child wristband already under a Drop-Off or Nanny stay, in the chooser\'s words', () => {
    expect(lookupAddDropOffRefusal(read({ bands: [band({ id: 'k', eligible: false, refusal: supervised })] }), 'k'))
      .toBe(SUPERVISION_ADDITION_REFUSALS.alreadySupervised);
  });

  it('opens on a child wristband that can take it', () => {
    expect(lookupAddDropOffRefusal(read({ bands: [band({ id: 'k' })] }), 'k')).toBeNull();
  });

  it('refuses another band of the sale only when no child wristband can take one, as History does', () => {
    const one = read({ bands: [band({ id: 'k', eligible: false, refusal: supervised })] });
    expect(lookupAddDropOffRefusal(one, null)).toBe(SUPERVISION_ADDITION_REFUSALS.alreadySupervised);
    const two = read({ bands: [band({ id: 'k', eligible: false, refusal: supervised }), band({ id: 'm' })] });
    expect(lookupAddDropOffRefusal(two, null)).toBeNull();
    expect(lookupAddDropOffRefusal(read({ bands: [] }), null)).toBe(SUPERVISION_ADDITION_REFUSALS.noKidBand);
  });

  it('SCRUM-1229: an adult wristband refused gives its own reason; the sale\'s and the no-child reasons stay', () => {
    const one = read({ bands: [band({ id: 'k', eligible: false, refusal: supervised })] });
    expect(lookupAddDropOffRefusal(one, null, true)).toBe(ADULT_BAND_DROP_OFF_REFUSAL);
    expect(ADULT_BAND_DROP_OFF_REFUSAL).toBe('Drop-Off is for a child’s wristband. Scan the child’s wristband.');
    expect(lookupAddDropOffRefusal(read({ bands: [band({ id: 'k' })] }), null, true)).toBeNull();
    expect(lookupAddDropOffRefusal(read({ bands: [] }), null, true)).toBe(SUPERVISION_ADDITION_REFUSALS.noKidBand);
    expect(lookupAddDropOffRefusal(read({ open: false, refusal: { code: 'X', message: 'Not a ticket sale.' }, bands: [] }), null, true))
      .toBe('Not a ticket sale.');
  });

  it('refuses a sale that cannot take a Drop-Off, and refuses nothing before the read answers', () => {
    expect(lookupAddDropOffRefusal(read({ open: false, refusal: { code: 'X', message: 'Not a ticket sale.' }, bands: [] }), null))
      .toBe('Not a ticket sale.');
    expect(lookupAddDropOffRefusal(null, 'k')).toBeNull();
  });
});

describe('the words of an added Drop-Off', () => {
  it('identifies the selected nanny hours on the paid-order care form', () => {
    const heading = additionFormHeading({ childName: 'ZZ TEST Child', bandShortCode: 'T1-AAAA', nannyHours: 1 });
    expect(heading.title).toBe('Add nanny care');
    expect(heading.subtitle).toContain('1h of nanny care');
  });
  it('heads the form for a parent leaving and this child staying', () => {
    const heading = additionFormHeading({ childName: 'ZZ TEST Child', bandShortCode: 'T1-AAAA' });
    expect(heading.title).toBe('A parent is leaving, this child stays');
    expect(heading.subtitle).toContain('ZZ TEST Child stays in the park and keeps wristband T1-AAAA');
    expect(heading.title).not.toContain('playing alone');
    expect(additionFormHeading({ childName: null, bandShortCode: 'T1-AAAA' }).subtitle).toMatch(/^This child stays/);
  });

  it('the booked check-in issues no band for a child who keeps theirs', () => {
    expect(checkInButtonLabel([{ keepsBand: true }])).toBe('Check in');
    expect(checkInButtonLabel([{}])).toBe('Check in & issue band');
    expect(checkInButtonLabel([{}, {}])).toBe('Check in & issue bands');
    expect(checkInButtonLabel([{ keepsBand: true }, {}])).toBe('Check in & issue band');
  });

  it('the board carries the mark only on a waiting child', () => {
    const reg = { guardianName: 'ZZ TEST Guardian', guardianPhone: null, contactChannel: 'whatsapp', createdAt: '2026-12-09T08:00:00.000Z', branchId: 'b' };
    const stay: ApiCheckin = { id: 'k', registrationId: 'r', childId: null, childName: 'ZZ TEST Child', childAgeYears: 6, dateOfBirth: null,
      allergies: null, foodRestrictions: null, mayOrderFood: true, foodProvision: null, service: 'drop_off', status: 'registered',
      scheduledFor: null, bookedMinutes: 120, nannyId: null, checkedInAt: null, saleId: 'c', bandId: 'b1', visitId: null, photoFileId: null,
      paidAtTill: { saleId: 'c', receiptNumber: 'T1-0001' }, keepsBand: true };
    expect(apiCheckinToCheckIn(stay, reg).keepsBand).toBe(true);
    expect(apiCheckinToCheckIn({ ...stay, status: 'in_park' }, reg).keepsBand).toBeUndefined();
    expect(apiCheckinToCheckIn({ ...stay, keepsBand: undefined }, reg).keepsBand).toBeUndefined();
  });
});
