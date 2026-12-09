import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1205 — "Allow exit" on the band lookup: shown on an adult band to an
 * account holding the permission, a reason required, one idempotency key per
 * form, the platform's route. The lookup's other buttons are unchanged.
 */
const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/components/till/WristbandLookup.tsx'),
  'utf8',
);

describe('Allow exit on the band lookup', () => {
  it('is offered only on an adult band, to an account holding pos:gate:allow_exit', () => {
    expect(source).toContain("holder.kind === 'adult' && can('pos:gate:allow_exit') && <AllowExit");
  });

  it('asks for a reason and cannot be sent without one', () => {
    expect(source).toContain('placeholder="Reason (required)"');
    expect(source).toContain('disabled={busy || !reason.trim()}');
  });

  it('calls the exit pass route once per form, replay-safe', () => {
    expect(source).toContain("'/sales/band-exit-pass'");
    expect(source).toContain('const [key] = useState(() => idemKey());');
    expect(source).toContain('{ idempotencyKey: key }');
  });

  it('says when the play ends and what the exit gate does after the grace', () => {
    expect(source).toContain('The guest can still leave by the exit gate until {clock(exitGraceUntil)}.');
    expect(source).toContain('The exit gate asks for the extra time to be paid, or staff can allow the exit.');
  });

  it('keeps the lookup’s existing buttons', () => {
    expect(source).toContain("onClick={() => onOpen('/order-station')}>F&amp;B</Button>");
    expect(source).toContain("onClick={() => onOpen('/merch-station')}>Shop</Button>");
    expect(source).toContain("onClick={() => onOpen('/history')}>History</Button>");
  });
});
