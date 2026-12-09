import { describe, expect, it } from 'vitest';
import { PREP_SIZE, renderJob, type PrepTicketData } from '../src/index';
import { PROFILES } from './fixtures';

const escpos576 = PROFILES.escpos576!;
const escpos512 = PROFILES.escpos512!;

type Placed = Extract<ReturnType<typeof renderJob>['layout']['items'][number], { k: 'text' }>;
type Inverted = { k: 'invert'; x: number; y: number; w: number; h: number };

function render(data: PrepTicketData, kind: 'kitchen_ticket' | 'bar_ticket' = 'kitchen_ticket', device = escpos576) {
  return renderJob({ kind, data }, { device, templates: [] });
}
const texts = (data: PrepTicketData, kind?: 'kitchen_ticket' | 'bar_ticket') =>
  render(data, kind).layout.items.filter((i): i is Placed => i.k === 'text');
const textOf = (data: PrepTicketData, kind?: 'kitchen_ticket' | 'bar_ticket') =>
  texts(data, kind).map((i) => i.text).join('\n');
const find = (data: PrepTicketData, needle: string) => texts(data).find((i) => i.text.startsWith(needle))!;

/** A wristband order with three dishes, options, a dish note, an allergy and an order note (invented names). */
const order: PrepTicketData = {
  title: 'Kitchen',
  orderRef: 'T1-000214',
  time: '19:42',
  date: '9 Dec',
  till: 'Till 1',
  takenBy: 'ZZ',
  holderName: 'ZZ TEST Child',
  bandCode: 'PI1-8NJZGF',
  allergiesMedical: 'Peanuts, sesame',
  lines: [
    { qty: 2, name: 'Cheeseburger (Extra cheese, No onions)', dishName: 'Cheeseburger', options: ['Extra cheese', 'No onions'] },
    { qty: 1, name: 'Margherita Pizza', note: 'Cut into 8 slices' },
    { qty: 1, name: 'Chicken Nuggets (Large)', dishName: 'Chicken Nuggets', options: ['Large'] },
  ],
  orderNote: 'Bring everything out together, please.',
};

/** The same order as a document from before SCRUM-1208 carries it: none of the new fields. */
const before: PrepTicketData = {
  title: 'Kitchen',
  orderRef: 'T1-000214',
  time: '19:42',
  holderName: 'ZZ TEST Child',
  allergiesMedical: 'Peanuts, sesame',
  lines: [
    { qty: 2, name: 'Cheeseburger (Extra cheese, No onions)' },
    { qty: 1, name: 'Margherita Pizza', note: 'Cut into 8 slices' },
    { qty: 1, name: 'Chicken Nuggets (Large)' },
  ],
  orderNote: 'Bring everything out together, please.',
};

/**
 * SCRUM-1208 — the kitchen and bar slip a cook reads from the rail: the
 * station banded, the order large, who it is for, the allergy white on black
 * above the dishes, each dish large with its count in a column, its options on
 * lines of their own and its note in a black strip, the order's note boxed,
 * and the count of dishes at the foot.
 */
describe('the kitchen and bar slip', () => {
  it('prints station, order, for-line, allergy, dishes, order note and foot in that order', () => {
    const text = textOf(order);
    const at = (s: string) => {
      const i = text.indexOf(s);
      expect(i, s).toBeGreaterThanOrEqual(0);
      return i;
    };
    const sequence = [
      'KITCHEN',
      '#T1-000214',
      '19:42',
      '9 Dec · Till 1 · Taken by ZZ',
      'For ZZ TEST Child · band PI1-8NJZGF',
      'ALLERGY (ZZ TEST Child): Peanuts',
      '2×',
      'Cheeseburger',
      '- Extra cheese',
      '- No onions',
      'Margherita Pizza',
      'NOTE: Cut into 8 slices',
      'Chicken Nuggets',
      '- Large',
      'ORDER NOTE: Bring everything',
      '4 items',
    ];
    for (let i = 1; i < sequence.length; i++) expect(at(sequence[i - 1]!)).toBeLessThan(at(sequence[i]!));
    expect(text).not.toContain('฿');
    expect(text).not.toContain('COPY');
  });

  it('bands the station white on black the width of the paper: KITCHEN on a kitchen slip, BAR on a bar slip', () => {
    for (const [kind, word] of [['kitchen_ticket', 'KITCHEN'], ['bar_ticket', 'BAR']] as const) {
      const job = render({ ...order, title: word === 'BAR' ? 'Bar' : 'Kitchen' }, kind);
      const bands = (job.layout.items.filter((i) => i.k === 'invert') as Inverted[]).filter(
        (b) => b.w === escpos576.widthDots - 2 * 8,
      );
      const label = job.layout.items.find((i): i is Placed => i.k === 'text' && i.text === word)!;
      expect(label.style.sizeDots).toBe(PREP_SIZE.station);
      expect(bands.some((b) => label.baselineY > b.y && label.baselineY < b.y + b.h)).toBe(true);
    }
  });

  it('draws the order number, the time and the dishes large, the count larger, and the options at body size or more, bold', () => {
    expect(find(order, '#T1-000214').style).toMatchObject({ sizeDots: PREP_SIZE.order, weight: 'bold' });
    expect(find(order, '19:42').style.sizeDots).toBe(PREP_SIZE.order);
    expect(find(order, 'Cheeseburger').style).toMatchObject({ sizeDots: PREP_SIZE.dish, weight: 'bold' });
    expect(PREP_SIZE.dish).toBeGreaterThanOrEqual(34);
    expect(find(order, '2×').style.sizeDots).toBeGreaterThan(PREP_SIZE.dish);
    expect(find(order, '- Extra cheese').style).toMatchObject({ sizeDots: PREP_SIZE.option, weight: 'bold' });
    expect(PREP_SIZE.option).toBeGreaterThanOrEqual(22);
    expect(find(order, 'For ZZ TEST Child').style.weight).toBe('bold');
    // The allergy alert is at least as large as the 22-dot alert it replaces.
    expect(find(order, 'ALLERGY').style.sizeDots).toBeGreaterThanOrEqual(22);
  });

  it('puts the count in its own column at the left and the name and options in the column beside it', () => {
    const qty = find(order, '2×');
    const name = find(order, 'Cheeseburger');
    const option = find(order, '- Extra cheese');
    expect(qty.x).toBeLessThan(name.x);
    expect(Math.abs(option.x - name.x)).toBeLessThanOrEqual(1);
    // A long name wraps inside its own column.
    const long: PrepTicketData = {
      ...order,
      lines: [{ qty: 10, name: 'Mini waffles with whipped cream and strawberries and chocolate sauce' }],
    };
    const rows = texts(long).filter((i) => i.style.sizeDots === PREP_SIZE.dish);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(row.x).toBeGreaterThan(find(long, '10×').x);
    expect(render(long).overflow).toEqual([]);
  });

  it("draws the allergy alert and a dish's note white on black", () => {
    const job = render(order);
    const inverts = job.layout.items.filter((i) => i.k === 'invert') as Inverted[];
    const inside = (label: Placed) => inverts.some((b) => label.baselineY > b.y && label.baselineY < b.y + b.h && label.x >= b.x);
    expect(inside(find(order, 'ALLERGY'))).toBe(true);
    expect(inside(find(order, 'NOTE: Cut into 8 slices'))).toBe(true);
    // The order's note is in a ruled box, not inverted.
    const box = job.layout.items.filter((i) => i.k === 'stroke') as { y: number; h: number }[];
    const note = find(order, 'ORDER NOTE');
    expect(box.some((b) => note.baselineY > b.y && note.baselineY < b.y + b.h)).toBe(true);
  });

  it('says a guest order with no wristband, and the band beside a holder only when the document carries it', () => {
    const guest: PrepTicketData = { ...order, holderName: undefined, bandCode: undefined, allergiesMedical: undefined, guestOrder: true };
    expect(textOf(guest)).toContain('Guest order, no wristband');
    expect(textOf({ ...order, bandCode: undefined })).toContain('For ZZ TEST Child');
    expect(textOf({ ...order, bandCode: undefined })).not.toContain('band ');
    // A holder's name wins over the guest flag; no name and no flag prints no line at all.
    expect(textOf({ ...order, guestOrder: true })).not.toContain('Guest order');
    expect(textOf({ ...guest, guestOrder: undefined })).not.toMatch(/Guest order|For /);
  });

  it('marks a reprint COPY at the foot, beside the count', () => {
    const copy = find({ ...order, copy: true }, 'COPY');
    const count = find({ ...order, copy: true }, '4 items');
    expect(Math.abs(copy.baselineY - count.baselineY)).toBeLessThanOrEqual(1);
    expect(copy.x).toBeGreaterThan(count.x);
  });

  it('a dish with no count prints by its name, and counts as one at the foot', () => {
    const text = textOf({ ...order, lines: [{ name: 'Hawaiian' }, { qty: 2, name: 'Fries' }] });
    expect(text).toContain('Hawaiian');
    expect(text).toContain('3 items');
    expect(text).not.toMatch(/undefined/);
    expect(textOf({ ...order, lines: [{ qty: 1, name: 'Fries' }] })).toContain('1 item');
  });

  it('a template that switches the lines off prints no dishes and no count', () => {
    const job = renderJob(
      { kind: 'kitchen_ticket', data: order },
      {
        device: escpos576,
        templates: [
          {
            id: 'tpl-kitchen-1208',
            type: 'kitchen_ticket',
            name: 'Kitchen ticket',
            showLogo: false,
            fields: { orderRefTime: true, holderName: false, allergyLine: true, itemizedLines: false, orderNotes: false },
          },
        ],
      },
    );
    const text = job.layout.items.filter((i): i is Placed => i.k === 'text').map((i) => i.text).join('\n');
    expect(text).toContain('#T1-000214');
    expect(text).toContain('ALLERGY');
    expect(text).not.toMatch(/Cheeseburger|items|ORDER NOTE|For ZZ/);
  });

  it('fits a 512-dot head with nothing cut', () => {
    expect(render(order, 'kitchen_ticket', escpos512).overflow).toEqual([]);
  });
});

/**
 * SCRUM-1208 — compatibility. A document from before the change (one a box
 * composed offline, or kept on its disk) prints on the new slip with the new
 * lines left out; and the new document still carries, unchanged, every field
 * an un-updated box's renderer reads (`title`, `name` with its options folded
 * in, `holderName`, `note`), which the platform's tests pin.
 */
describe('a document from before SCRUM-1208', () => {
  it('prints the new slip with the new lines left out', () => {
    const text = textOf(before);
    for (const part of ['KITCHEN', '#T1-000214', '19:42', 'For ZZ TEST Child', 'ALLERGY', 'Cheeseburger (Extra', 'No onions)', 'NOTE: Cut into 8 slices', 'ORDER NOTE', '4 items']) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/Taken by|Till 1|band PI1|Guest order|COPY|- Extra cheese/);
    expect(render(before).overflow).toEqual([]);
  });

  it('a line with options but no plain name prints its name as sent', () => {
    const text = textOf({ ...before, lines: [{ qty: 1, name: 'Latte (Large)', options: ['Large'] }] });
    expect(text).toContain('Latte (Large)');
    expect(text).not.toContain('- Large');
  });
});
