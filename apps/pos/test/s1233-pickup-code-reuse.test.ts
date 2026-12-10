import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, NetworkError } from '@/api/client';
import { confirmPickupCode } from '@/components/fnb/PickupCodeModal';

/**
 * SCRUM-1233 — A PICK-UP NUMBER MAY BE USED AGAIN AT ONCE.
 *
 * The owner's ruling of 10 December: a number an earlier order still holds is
 * given to the next order straight away, with no notice and no confirmation.
 * The till takes the number as keyed, and an unreachable pickup list lets the
 * order go on with the number alone.
 */

const CLAIM = '01a0fbf8-25d9-7800-be56-0000000000d1';
const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '../src/components/fnb/PickupCodeModal.tsx'), 'utf8');

afterEach(() => { vi.restoreAllMocks(); });

describe('SCRUM-1233: the pick-up number is taken at once', () => {
  it('asks the server to take the number as keyed, and passes the claim on', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ reserved: true, other: null });
    await expect(confirmPickupCode('12', CLAIM)).resolves.toEqual({ go: true, claimId: CLAIM });
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body] = post.mock.calls[0]!;
    expect(path).toBe('/sales/food-pickups/claim');
    expect(body).toEqual({ id: CLAIM, code: '12', useAnyway: true });
  });

  it('goes on with the number alone when the answer holds no claim', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ reserved: false, other: { station: 'ZZ TEST counter', receipt: null } });
    await expect(confirmPickupCode('12', CLAIM)).resolves.toEqual({ go: true });
  });

  it('goes on with the number alone when the pickup list cannot be reached', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new NetworkError('offline'));
    await expect(confirmPickupCode('7', CLAIM)).resolves.toEqual({ go: true });
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'The service is restarting.'));
    await expect(confirmPickupCode('7', CLAIM)).resolves.toEqual({ go: true });
  });

  it('shows a refusal that is not about the number being in use', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(409, 'PICKUP_ALREADY_USED', 'Start a new pickup for this order.'));
    await expect(confirmPickupCode('7', CLAIM)).resolves.toEqual({ go: false, message: 'Start a new pickup for this order.' });
  });

  it('draws no "already in use" stop and no second confirmation', () => {
    expect(source).not.toContain('is already in use at');
    expect(source).not.toContain('Use this number anyway');
    expect(source).not.toContain('Choose another number');
    expect(source).not.toContain('Continue after checking');
    expect(source).toContain('Continue to Payment');
  });
});
