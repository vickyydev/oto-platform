import { describe, expect, it } from 'vitest';
import {
  AdmissionDoorChoiceSchema, DEFAULT_DROP_OFF_PRICING, bookedCareMinutes,
  nannyHoursAllowed, resolveDropOffPricing, supervisionAdditionCharge,
} from '@oto/shared';

describe('the nanny booking sent by a till', () => {
  it('refuses fractional and out-of-range hours before a charge can be prepared', () => {
    for (const hours of [0, 1.5, 9]) {
      expect(AdmissionDoorChoiceSchema.safeParse({ service: 'nanny', nannyHours: hours }).success).toBe(false);
    }
    expect(nannyHoursAllowed('drop_off', 3, 8)).toBe(false);
    expect(nannyHoursAllowed('nanny', 3, 2)).toBe(false);
  });

  it('uses each branch rate for the selected hours and records minutes separately from admission', () => {
    const config = { ...DEFAULT_DROP_OFF_PRICING, nannyHourly: { weekday: 33_000, weekend: 42_000 } };
    const choice = AdmissionDoorChoiceSchema.parse({ service: 'nanny', nannyHours: 3 });
    for (const mode of ['weekday', 'weekend'] as const) {
      const pricing = resolveDropOffPricing(config, mode);
      expect(supervisionAdditionCharge({ service: 'nanny', nannyHours: choice.nannyHours, stayHours: 8, pricing }))
        .toMatchObject({ hours: 3, feeSatang: 3 * config.nannyHourly[mode] });
    }
    expect(bookedCareMinutes(choice, 8, null)).toBe(180);
    expect(bookedCareMinutes({ service: 'nanny' }, 8, null)).toBe(480);
  });
});
