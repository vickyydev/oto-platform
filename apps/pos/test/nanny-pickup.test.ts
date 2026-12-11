import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSale, readSupervisionAdditions, type ApiSaleDetail, type ApiSaleLine, type SupervisionAddition } from '@/api/history';
import { pickupChildren } from '@/components/till/ChildPickupLookup';

vi.mock('@/api/history', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/history')>(), getSale: vi.fn(), readSupervisionAdditions: vi.fn(),
}));

const desk = 'test-branch';
function line(id: string, kind: string, service?: 'nanny' | 'drop_off') {
  return { id, kind, quantity: 1, cartLineId: id, ticketPackageId: kind === 'service_fee' ? null : 'ticket',
    ...(service && { pickupStay: { service, status: 'in_park', bookedMinutes: 60 } }) } as ApiSaleLine;
}
function sale(id: string, lines: ApiSaleLine[], branchId = desk) {
  return { sale: { id, branchId, status: 'finalised' }, lines, bands: [
    { id: 'child-band', kind: 'kid', status: 'active', saleLineId: 'kid' },
    { id: 'second-band', kind: 'kid', status: 'active', saleLineId: 'sibling' },
  ] } as ApiSaleDetail;
}
const adult = line('adult', 'adults_paid');
const fee = line('registered-stay', 'service_fee', 'nanny');
const link = { chargeSaleId: 'addition', bandId: 'child-band', checkinId: fee.cartLineId, service: 'nanny', status: 'applied' } as SupervisionAddition;
const links = (additions: SupervisionAddition[]) => vi.mocked(readSupervisionAdditions).mockResolvedValue({ additions, open: true, refusal: null, bands: [] });
beforeEach(() => vi.resetAllMocks());

describe('staff pickup scan', () => {
  it('opens nanny bookings with an accompanying adult and keeps the child-only drop-off rule', async () => {
    const nanny = line('kid', 'kids', 'nanny');
    const drop = line('kid', 'kids', 'drop_off');
    expect(await pickupChildren(sale('ticket', [nanny, adult]), desk)).toEqual([{ line: nanny, bands: [expect.objectContaining({ id: 'child-band' })] }]);
    expect(await pickupChildren(sale('ticket', [drop, adult]), desk)).toEqual([]);
    expect(await pickupChildren(sale('ticket', [drop]), desk)).toHaveLength(1);
    expect(await pickupChildren(sale('addition', [fee]), desk)).toEqual([{ line: fee, bands: [] }]);
    expect(await pickupChildren(sale('backfill', [line('charge', 'service_fee')]), desk)).toEqual([]);
    expect(readSupervisionAdditions).not.toHaveBeenCalled();
  });

  it('matches an applied addition to the correct sibling and reads the same stay on both receipts', async () => {
    const admission = sale('admission', [line('kid', 'kids'), line('sibling', 'kids'), adult]);
    links([link, { ...link, status: 'pending' }, { ...link, status: 'voided' }, { ...link, bandId: 'another-family' }]);
    vi.mocked(getSale).mockResolvedValue(sale('addition', [fee]));
    expect(await pickupChildren(admission, desk)).toEqual([{ line: fee, bands: [expect.objectContaining({ id: 'child-band' })] }]);
    expect(readSupervisionAdditions).toHaveBeenCalledWith('admission');
    expect(getSale).toHaveBeenCalledTimes(1);
    expect(getSale).toHaveBeenCalledWith('addition');
  });

  it('refuses a different branch or a linked charge without the matching care registration', async () => {
    const admission = sale('admission', [line('kid', 'kids'), adult]);
    expect(await pickupChildren(admission, 'other-branch')).toEqual([]);
    expect(readSupervisionAdditions).not.toHaveBeenCalled();
    links([link]);
    vi.mocked(getSale).mockResolvedValue(sale('addition', [fee], 'other-branch'));
    expect(await pickupChildren(admission, desk)).toEqual([]);
    vi.mocked(getSale).mockResolvedValue(sale('addition', [line('different', 'service_fee', 'nanny')]));
    expect(await pickupChildren(admission, desk)).toEqual([]);
  });
});
