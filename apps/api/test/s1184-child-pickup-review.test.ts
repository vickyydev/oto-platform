import { randomBytes, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { childOnlyAdmission, childPickupReference, childPickupSaleId } from '@oto/shared';
import { decideGate } from '@oto/box-agent/gate';

it('a staff pickup reference never opens a gate in either direction', () => {
  const saleId = randomUUID();
  const code = childPickupReference(saleId)!;
  expect(childPickupSaleId(code)).toBe(saleId);
  const key = randomBytes(32).toString('hex');
  for (const direction of ['entry', 'exit'] as const) {
    const decision = decideGate({ key, code, direction, unknownMeans: 'not_found', now: Date.now(),
      inside: () => false, lookup: () => { throw new Error('A pickup reference is not a signed wristband'); } });
    expect(decision.open).toBe(false);
  }
});

it('includes siblings with no adult admission and excludes an accompanying free adult', () => {
  const children = [{ kind: 'kids', quantity: 2 }, { kind: 'fnb_item', quantity: 1 }];
  expect(childOnlyAdmission(children)).toBe(true);
  expect(childOnlyAdmission([...children, { kind: 'adults_free', quantity: 1 }])).toBe(false);
});
