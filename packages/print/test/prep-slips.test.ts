import { describe, expect, it } from 'vitest';
import { PREP_GAP, renderJob, type PrepTicketData } from '../src/index';
import { PROFILES, SLIP_FIXTURES, TEMPLATES } from './fixtures';

const escpos576 = PROFILES.escpos576!;

/** Every string a printout put on the page, in order. */
function textOf(data: PrepTicketData, kind: 'kitchen_ticket' | 'bar_ticket' = 'kitchen_ticket'): string {
  const job = renderJob({ kind, data }, { device: escpos576, templates: [] });
  return job.layout.items
    .filter((i) => i.k === 'text')
    .map((i) => (i as { text: string }).text)
    .join('\n');
}

/**
 * The inverted bands the width of the paper a printout drew: the VOID or
 * UPDATED banner, and since SCRUM-1208 the station's own (KITCHEN, BAR) under
 * it. Takeaway orders have one further band under the station.
 */
function bandsOf(data: PrepTicketData, kind: 'kitchen_ticket' | 'bar_ticket' = 'kitchen_ticket') {
  const job = renderJob({ kind, data }, { device: escpos576, templates: [] });
  return (job.layout.items.filter((i) => i.k === 'invert') as { x: number; y: number; w: number; h: number }[]).filter(
    (b) => b.w === escpos576.widthDots - 2 * PREP_GAP.side,
  );
}

/**
 * SCRUM-861 — a void slip and an updated-items slip are the prep ticket with
 * the word banded under the header, the order line forced on, and the "voided
 * by" lines; a plain ticket carries none of them and prints exactly as it did.
 */
describe('a void or updated slip on the prep ticket', () => {
  const voided: PrepTicketData = {
    title: 'VOID — Kitchen',
    variant: 'void',
    orderRef: '42',
    time: '14:52',
    holderName: 'Mali',
    details: ['Voided by Nok', 'Refund T1-R-000003'],
    lines: [{ qty: 1, name: 'Hot dog', note: 'no onions' }],
    orderNote: 'Birthday table',
  };

  it('bands the pickup number immediately below each station on original, staff, void and updated takeaway slips', () => {
    for (const kind of ['kitchen_ticket', 'bar_ticket'] as const) {
      const station = kind === 'kitchen_ticket' ? 'KITCHEN' : 'BAR';
      for (const variant of [undefined, 'void', 'updated'] as const) {
        for (const checkCopy of [false, true]) {
          const paper = { ...voided, variant, orderRef: '5', takeaway: true, checkCopy };
          const words = textOf(paper, kind);
          const takeaway = words.indexOf('TAKEAWAY - #5');
          expect(takeaway).toBeGreaterThanOrEqual(0);
          expect(words.split('\n')).toContain(station);
          expect(words).toContain(`${station}\nTAKEAWAY - #5`);
          if (variant) expect(words.indexOf(variant.toUpperCase())).toBeLessThan(takeaway);
          if (checkCopy) expect(words.indexOf('CHECK COPY')).toBeLessThan(takeaway);
          expect(bandsOf(paper, kind)).toHaveLength(2 + Number(checkCopy) + Number(Boolean(variant)));
          expect(textOf({ ...paper, takeaway: false }, kind)).not.toContain('TAKEAWAY');
        }
      }
    }
  });

  it('keeps six-digit keypad numbers and twelve-character legacy numbers whole on both receipt widths', () => {
    for (const device of [PROFILES.escpos512!, PROFILES.escpos576!]) {
      for (const orderRef of ['123456', 'WWWWWWWWWWWW']) {
        const data = { ...voided, orderRef, takeaway: true, checkCopy: true };
        const rendered = renderJob({ kind: 'bar_ticket', data }, { device, templates: [] });
        expect(rendered.overflow).toEqual([]);
        const words = rendered.layout.items.flatMap(item => item.k === 'text' ? [item.text] : []);
        expect(words).toContain(`TAKEAWAY - #${orderRef}`);
        expect(words).toContain(`#${orderRef}`);
      }
    }
  });

  it('puts CHECK COPY above the station and any void or update only on staff copies', () => {
    for (const kind of ['kitchen_ticket', 'bar_ticket'] as const) {
      for (const variant of [undefined, 'void', 'updated'] as const) {
        const original = textOf({ ...voided, variant }, kind);
        const copy = textOf({ ...voided, variant, checkCopy: true }, kind);
        expect(original).not.toContain('CHECK COPY');
        expect(copy.split('\n')[0]).toBe('CHECK COPY');
        expect(copy.slice('CHECK COPY\n'.length)).toBe(original);
      }
    }
  });

  it('bands the word the width of the paper, first, then the station, before the order line and the dishes', () => {
    const bands = bandsOf(voided);
    // SCRUM-1208 — the VOID band first, the station's band under it.
    expect(bands).toHaveLength(2);
    expect(bands[0]!.y).toBeLessThan(bands[1]!.y);
    const text = textOf(voided);
    expect(text).toContain('VOID');
    expect(text.indexOf('VOID')).toBeLessThan(text.indexOf('KITCHEN'));
    expect(text.indexOf('KITCHEN')).toBeLessThan(text.indexOf('#42'));
    expect(text.indexOf('#42')).toBeLessThan(text.indexOf('Hot dog'));
    for (const part of ['VOID', 'KITCHEN', '#42', '14:52', 'Voided by Nok', 'Refund T1-R-000003', 'Mali', 'Hot dog', 'NOTE: no onions', 'Birthday table']) {
      expect(text).toContain(part);
    }
  });

  it('names the order even where the branch switched the order line off its kitchen template', () => {
    const template = { ...TEMPLATES.find((t) => t.type === 'kitchen_ticket')!, fields: { itemizedLines: true, orderRefTime: false } };
    const job = renderJob({ kind: 'kitchen_ticket', data: voided }, { device: escpos576, templates: [template] });
    const text = job.layout.items.filter((i) => i.k === 'text').map((i) => (i as { text: string }).text).join('\n');
    expect(text).toContain('#42');
  });

  it("an updated party slip keeps the party's heading and name, its details and READY BY, under the UPDATED band", () => {
    const updated: PrepTicketData = {
      title: 'UPDATED — Bar',
      variant: 'updated',
      heading: 'Birthday party',
      orderRef: "Mali's 6th",
      time: '11:32',
      details: ['Plan changed in the OTO App', 'Room: Party room 1'],
      readyBy: '13:40',
      lines: [{ qty: 1, name: 'Juice pitcher' }],
    };
    const text = textOf(updated, 'bar_ticket');
    expect(bandsOf(updated, 'bar_ticket')).toHaveLength(2);
    expect(text.indexOf('UPDATED')).toBeLessThan(text.indexOf('BAR'));
    expect(text.indexOf('BAR')).toBeLessThan(text.indexOf('BIRTHDAY PARTY'));
    expect(text).toContain("Mali's 6th");
    expect(text).not.toContain("#Mali's 6th");
    expect(text.indexOf('Plan changed in the OTO App')).toBeLessThan(text.indexOf('READY BY 13:40'));
    expect(text.indexOf('READY BY 13:40')).toBeLessThan(text.indexOf('Juice pitcher'));
  });

  it('a plain ticket draws the station band alone and no VOID or UPDATED word', () => {
    const plain: PrepTicketData = { title: 'Kitchen', orderRef: '42', time: '14:41', lines: [{ qty: 1, name: 'Hot dog' }] };
    expect(bandsOf(plain)).toHaveLength(1);
    expect(textOf(plain)).toContain('KITCHEN');
    expect(textOf(plain)).not.toMatch(/VOID|UPDATED/);
  });

  it('the committed fixtures are a void kitchen slip, an updated bar slip and a party kitchen slip with serving times', () => {
    expect(SLIP_FIXTURES.map((f) => [f.name, f.job.kind, (f.job.data as PrepTicketData).variant])).toEqual([
      ['void-kitchen', 'kitchen_ticket', 'void'],
      ['updated-bar', 'bar_ticket', 'updated'],
      // SCRUM-1051 — a plain party slip whose lines carry serving times and groups.
      ['party-kitchen-times', 'kitchen_ticket', undefined],
    ]);
  });
});
