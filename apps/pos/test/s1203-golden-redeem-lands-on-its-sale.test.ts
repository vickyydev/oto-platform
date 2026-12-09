import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { goldenAnswerLands, type GoldenLandingView } from '@/lib/goldenLanding';

/**
 * SCRUM-1203 — A GOLDEN TICKET REDEEMED BY ITS CODE LANDS ONLY ON ITS SALE.
 *
 * "Ring up the Golden Ticket" with a checked code asks the platform twice
 * (look up, then hold). On a slow connection staff went back to Park
 * Admission and started the next family; when the hold answered, the next
 * family's cart was replaced by the Golden line and the voucher was held for
 * it. Now the answer lands only when the till is where the press left it;
 * otherwise the hold is let go and nothing is added.
 */
const pressed: GoldenLandingView = { sale: 4, door: 'campaigns', step: 1, lines: 0, member: null, campaign: null };

describe('a Golden redeem answer that comes late', () => {
  it('lands when the till is still on the Golden press: same sale, Campaigns door, nothing taken since', () => {
    expect(goldenAnswerLands(pressed, { ...pressed })).toBe(true);
  });

  it('is dropped when staff went back to Park Admission', () => {
    expect(goldenAnswerLands(pressed, { ...pressed, door: 'admission' })).toBe(false);
  });

  it('is dropped when the next family was identified or tickets were added', () => {
    expect(goldenAnswerLands(pressed, { ...pressed, member: { id: 'member-zz-test' } })).toBe(false);
    expect(goldenAnswerLands(pressed, { ...pressed, lines: 1 })).toBe(false);
  });

  it('is dropped when another campaign (a School group sale) was opened, or the sale was reset', () => {
    expect(goldenAnswerLands(pressed, { ...pressed, campaign: { id: 'school-group' }, step: 5 })).toBe(false);
    expect(goldenAnswerLands(pressed, { ...pressed, sale: 5 })).toBe(false);
  });

  it("the till checks the answer before it rings anything up, and lets the hold go when it is dropped", () => {
    const till = readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    const press = till.slice(till.indexOf('if (code && !soldNow && !heldCode) {'));
    const block = press.slice(0, press.indexOf('return;\n    }') + 20);
    expect(block).toContain('const pressed = goldenViewRef.current!;');
    expect(block).toContain('if (!goldenAnswerLands(pressed, now)) {');
    expect(block).toContain('void voucher.release();');
    expect(block.indexOf('goldenAnswerLands')).toBeLessThan(block.indexOf('handleCampaignGolden(group, ticket'));
  });
});
