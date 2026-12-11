import { describe, expect, it } from 'vitest';
import {
  additionServiceHours,
  bookedCareMinutes,
  maxNannyCareHours,
  nannyHoursAllowed,
  additionServiceRefusal,
  additionStayClock,
  supervisionAdditionCharge,
  SUPERVISION_ADDITION_REFUSALS,
  type DropOffPricing,
} from '../src';

/** SCRUM-1204 — the pure rules of a Drop-Off or Nanny added to a visit already inside. */

const pricing: DropOffPricing = {
  oneTimeFee: 22_500,
  nannyHourly: 33_000,
  extraHour: 30_000,
  fullDayHours: 8,
  nannyRatioSoftMax: 3,
  prepaidFoodUnused: 'refund',
};

describe('the charge is the fresh flow’s service fee, with no second ticket', () => {
  it('drop-off is the flat fee whatever the ticket length', () => {
    expect(supervisionAdditionCharge({ service: 'drop_off', stayHours: 2, pricing })).toEqual({
      service: 'drop_off', hours: 2, feeSatang: 22_500, foodSatang: 0, totalSatang: 22_500,
    });
  });

  it('a nanny is the hourly rate × the child’s ticket hours', () => {
    expect(supervisionAdditionCharge({ service: 'nanny', stayHours: 2, pricing }).feeSatang).toBe(66_000);
  });

  it('limits the nanny choice to the admission and keeps the care clock separate from play', () => {
    expect(maxNannyCareHours(null, 8)).toBe(8);
    expect(nannyHoursAllowed('nanny', 3, 2)).toBe(false);
    expect(nannyHoursAllowed('nanny', 3, 8)).toBe(true);
    expect(nannyHoursAllowed('drop_off', 2, 8)).toBe(false);
    for (const invalid of [0, 1.5, 9]) expect(nannyHoursAllowed('nanny', invalid, 8)).toBe(false);
    expect(supervisionAdditionCharge({ service: 'nanny', stayHours: 8, nannyHours: 3, pricing }).feeSatang).toBe(99_000);
    expect(bookedCareMinutes({ service: 'nanny', nannyHours: 3 }, 8, null)).toBe(180);
    expect(bookedCareMinutes({ service: 'drop_off' }, 8, null)).toBe(480);
    expect(bookedCareMinutes(undefined, null, null)).toBeNull();
  });

  it('a Full Day ticket charges a nanny for the park’s full-day hours', () => {
    expect(additionServiceHours(null, 8)).toBe(8);
    expect(supervisionAdditionCharge({ service: 'nanny', stayHours: null, pricing }).feeSatang).toBe(264_000);
  });

  it('prepaid food chosen on the form is added to the charge', () => {
    expect(supervisionAdditionCharge({ service: 'drop_off', stayHours: 1, pricing, foodPaidSatang: 15_000 }))
      .toMatchObject({ feeSatang: 22_500, foodSatang: 15_000, totalSatang: 37_500 });
  });

  it('an age that needs no service is told so and stopped', () => {
    expect(additionServiceRefusal('none')).toBe(SUPERVISION_ADDITION_REFUSALS.noService);
    expect(additionServiceRefusal('drop_off')).toBeNull();
    expect(additionServiceRefusal('nanny')).toBeNull();
  });
});

describe('the stay’s clock follows the band’s own time', () => {
  const now = new Date('2026-12-09T08:00:00.000Z');

  it('a band already inside starts the stay now, booked until the band’s end', () => {
    const entryAt = new Date('2026-12-09T07:30:00.000Z');
    expect(additionStayClock({ entryAt, stayHours: 2, extraMinutes: 0, now })).toEqual({
      ok: true, startNow: true, bookedMinutes: 90, endsAt: new Date('2026-12-09T09:30:00.000Z'),
    });
  });

  it('time already added moves the end', () => {
    const entryAt = new Date('2026-12-09T07:30:00.000Z');
    expect(additionStayClock({ entryAt, stayHours: 1, extraMinutes: 60, now })).toMatchObject({ bookedMinutes: 90 });
  });

  it('a band whose time has ended is refused until time is added', () => {
    const entryAt = new Date('2026-12-09T05:00:00.000Z');
    expect(additionStayClock({ entryAt, stayHours: 2, extraMinutes: 0, now })).toEqual({
      ok: false, code: 'SUPERVISION_ADDITION_TIME_ENDED', message: SUPERVISION_ADDITION_REFUSALS.timeEnded,
    });
    expect(additionStayClock({ entryAt, stayHours: 2, extraMinutes: 120, now }).ok).toBe(true);
  });

  it('a band not yet through the entrance waits for its first scan, booked for its full time', () => {
    expect(additionStayClock({ entryAt: null, stayHours: 2, extraMinutes: 60, now })).toEqual({
      ok: true, startNow: false, bookedMinutes: 180, endsAt: null,
    });
  });

  it('a Full Day band has no booked end', () => {
    expect(additionStayClock({ entryAt: new Date('2026-12-09T02:00:00.000Z'), stayHours: null, extraMinutes: 0, now }))
      .toEqual({ ok: true, startNow: true, bookedMinutes: null, endsAt: null });
  });
});
