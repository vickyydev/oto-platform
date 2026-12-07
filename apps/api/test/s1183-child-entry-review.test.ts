import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decideGate } from '@oto/box-agent/gate';
import { mintBandCode, ulidFromUuid } from '@oto/shared';

describe('SCRUM-1183 Central child entry review', () => {
  const id = randomUUID();
  const key = randomBytes(32).toString('hex');
  const code = mintBandCode('PI1', ulidFromUuid(id), key);
  const lookup = () => ({ state: 'active' as const, kind: 'kid' as const, gateAccess: false,
    details: { childEntryAllowed: true, validUntil: 2000 } });
  const admit = { key, code, lookup, inside: () => false, unknownMeans: 'not_found' as const, now: 1000 };

  it('keeps an older box configuration closed and a permitted child entry outside the adult count', () => {
    expect(decideGate({ ...admit, direction: 'entry' }).open).toBe(false);
    expect(decideGate({ ...admit, allowChildEntry: true, direction: 'entry' })).toMatchObject({ open: true, childEntry: true });
  });

  it('never converts a pickup reference or a child already inside into an Exit permission', () => {
    expect(decideGate({ ...admit, code: 'OTO-PICKUP:' + id, allowChildEntry: true, direction: 'entry' }).open).toBe(false);
    expect(decideGate({ ...admit, inside: () => true, allowChildEntry: true, direction: 'exit' })).toMatchObject({ open: false, reason: 'KID_BAND' });
  });
});
