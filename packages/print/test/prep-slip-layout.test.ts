import { describe, expect, it } from 'vitest';
import {
  PREP_GAP,
  PREP_MIN_HEIGHT_DOTS,
  PREP_SIZE,
  layoutDocument,
  renderJob,
  type PrepTicketData,
  type PrintDocument,
} from '../src/index';
import { FIXTURES, PROFILES, SLIP_FIXTURES, TEMPLATES } from './fixtures';
import { fixtureJob } from './render-fixture';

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
 * lines of their own and its note under the dish name, the order's note boxed,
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
      // The second pass (SCRUM-1208): the band's code on its own line under the holder.
      'For ZZ TEST Child',
      'Band PI1-8NJZGF',
      // At the second pass's allergy size the alert wraps after the holder's name.
      'ALLERGY (ZZ TEST Child):',
      'Peanuts, sesame',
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
        (b) => b.w === escpos576.widthDots - 2 * PREP_GAP.side,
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

  it("highlights the allergy and aligns the plain item note with its dish", () => {
    const job = render(order);
    const inverts = job.layout.items.filter((i) => i.k === 'invert') as Inverted[];
    const inside = (label: Placed) => inverts.some((b) => label.baselineY > b.y && label.baselineY < b.y + b.h && label.x >= b.x);
    expect(inside(find(order, 'ALLERGY'))).toBe(true);
    const itemNote = find(order, 'NOTE: Cut into 8 slices');
    expect(inside(itemNote)).toBe(false);
    expect(itemNote.x).toBe(find(order, 'Margherita Pizza').x);
    // The order's note is in a ruled box, not inverted.
    const box = job.layout.items.filter((i) => i.k === 'stroke') as { y: number; h: number }[];
    const note = find(order, 'ORDER NOTE');
    expect(box.some((b) => note.baselineY > b.y && note.baselineY < b.y + b.h)).toBe(true);
  });

  for (const kind of ['kitchen_ticket', 'bar_ticket'] as const) {
    for (const device of [escpos512, escpos576]) {
      it(`keeps the top margin and every note line aligned on ${kind} at ${device.widthDots} dots`, () => {
        const data = { ...order, lines: [{ name: 'Rice', qty: 1, note: 'Less salt\nPlease serve the sauce separately in a small cup' }] };
        const ordinary = render(data, kind, device);
        const takeaway = render({ ...data, takeaway: true }, kind, device);
        const firstBand = (job: typeof ordinary) => job.layout.items.find(i => i.k === 'invert')!;
        expect(firstBand(takeaway)).toEqual(firstBand(ordinary));
        expect(firstBand(takeaway).y).toBe(PREP_GAP.side);
        const labels = takeaway.layout.items.filter((i): i is Placed => i.k === 'text');
        const start = labels.findIndex(i => i.text === 'NOTE: Less salt');
        const end = labels.findIndex(i => i.text.startsWith('ORDER NOTE'));
        expect(start).toBeGreaterThan(0);
        expect(end - start).toBeGreaterThan(2);
        const name = labels.find(i => i.text === 'Rice')!;
        for (const row of labels.slice(start, end)) expect(row.x).toBe(name.x);
        expect(takeaway.overflow).toEqual([]);
      });
    }
  }

  it('says a guest order with no wristband, and the band under a holder only when the document carries it', () => {
    const guest: PrepTicketData = { ...order, holderName: undefined, bandCode: undefined, allergiesMedical: undefined, guestOrder: true };
    expect(textOf(guest)).toContain('Guest order, no wristband');
    expect(textOf(order)).toContain('Band PI1-8NJZGF');
    expect(textOf({ ...order, bandCode: undefined })).toContain('For ZZ TEST Child');
    expect(textOf({ ...order, bandCode: undefined })).not.toMatch(/band /i);
    // A band code with no holder prints no band line: the guest line stands alone.
    expect(textOf({ ...guest, bandCode: 'PI1-8NJZGF' })).not.toMatch(/band /i);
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
    for (const part of ['KITCHEN', '#T1-000214', '19:42', 'For ZZ TEST Child', 'ALLERGY', 'NOTE: Cut into 8 slices', 'ORDER NOTE', '4 items']) {
      expect(text).toContain(part);
    }
    // Each name as sent, options folded in, in full: at the second pass's dish
    // size it wraps over rows of the dish's own column, so read the rows together.
    const dishRows = texts(before)
      .filter((i) => i.style.sizeDots === PREP_SIZE.dish)
      .map((i) => i.text.trim())
      .join(' ');
    for (const name of ['Cheeseburger (Extra cheese, No onions)', 'Margherita Pizza', 'Chicken Nuggets (Large)']) {
      expect(dishRows).toContain(name);
    }
    expect(text).not.toMatch(/Taken by|Till 1|Band PI1|Guest order|COPY|- Extra cheese/i);
    expect(render(before).overflow).toEqual([]);
  });

  it('a line with options but no plain name prints its name as sent', () => {
    const text = textOf({ ...before, lines: [{ qty: 1, name: 'Latte (Large)', options: ['Large'] }] });
    expect(text).toContain('Latte (Large)');
    expect(text).not.toContain('- Large');
  });
});

/**
 * SCRUM-1208, second pass — the park's owner on the first slip: "the receipts
 * are too small, make them at least a minimum length receipt and add some good
 * margins between the texts, make the fonts for item numbers more bigger".
 */
describe('the second pass: a slip of a minimum length, real gaps and the count largest', () => {
  const WIDTHS = [escpos576, escpos512] as const;
  const placed = (job: ReturnType<typeof render>) => job.layout.items.filter((i): i is Placed => i.k === 'text');
  const top = (i: Placed) => i.baselineY - i.shaped.inkAbove;
  const bottom = (i: Placed) => i.baselineY + i.shaped.inkBelow;
  /** The document as it would be with no shortest length: its content's own height. */
  const unpadded = (doc: PrintDocument) => {
    const { minHeightDots: _ignored, ...media } = doc.media;
    return layoutDocument({ ...doc, media });
  };

  /** A one-drink order: the slip the owner found too short to take and hang. */
  const oneDrink: PrepTicketData = {
    title: 'Bar',
    orderRef: 'T2-000031',
    time: '11:05',
    date: '10 Dec',
    till: 'Till 2',
    takenBy: 'ZZ',
    guestOrder: true,
    lines: [{ qty: 1, name: 'Coke' }],
  };

  it('a one-dish slip is exactly PREP_MIN_HEIGHT_DOTS (100 mm) long on both paper widths, blank below its words', () => {
    expect(PREP_MIN_HEIGHT_DOTS).toBe(800);
    for (const device of WIDTHS) {
      const job = render(oneDrink, 'bar_ticket', device);
      expect(job.overflow).toEqual([]);
      expect(job.layout.heightDots).toBe(PREP_MIN_HEIGHT_DOTS);
      expect(job.bitmap.height).toBe(PREP_MIN_HEIGHT_DOTS);
      // Its words end well short of that: the rest is blank paper, not stretched content.
      expect(unpadded(job.document).heightDots).toBeLessThan(PREP_MIN_HEIGHT_DOTS - 100);
      expect(Math.max(...placed(job).map(bottom))).toBeLessThan(PREP_MIN_HEIGHT_DOTS - 100);
    }
  });

  it('a long slip is its own content height, never padded', () => {
    const long: PrepTicketData = { ...order, lines: [...order.lines, ...order.lines, ...order.lines] };
    for (const device of WIDTHS) {
      const job = render(long, 'kitchen_ticket', device);
      expect(job.overflow).toEqual([]);
      expect(job.layout.heightDots).toBeGreaterThan(PREP_MIN_HEIGHT_DOTS);
      expect(job.layout.heightDots).toBe(unpadded(job.document).heightDots);
      expect(job.bitmap.height).toBe(job.layout.heightDots);
    }
  });

  it('a shortest length changes nothing on a wristband label or on a receipt that names none', () => {
    // A band is a fixed die-cut: a minimum on its media is ignored.
    const kids = FIXTURES.find((f) => f.name === 'kids-band')!;
    const band = renderJob(fixtureJob(kids, 'tspl200'), { device: PROFILES.tspl200!, templates: TEMPLATES });
    expect(band.document.media.kind).toBe('label');
    const stretched = layoutDocument({ ...band.document, media: { ...band.document.media, minHeightDots: 5000 } });
    expect(stretched.heightDots).toBe(band.layout.heightDots);
    expect(stretched.overflow).toEqual(band.layout.overflow);

    // A receipt with no minimum is the height of its content, however short.
    const tiny: PrintDocument = {
      media: { kind: 'receipt', widthDots: escpos576.widthDots, dpi: 203 },
      paddingDots: 8,
      blocks: [{ k: 'text', align: 'left', style: { sizeDots: 24, weight: 'regular' }, runs: [{ text: 'ZZ TEST' }] }],
      finish: { feedDots: 96, cut: 'partial' },
    };
    expect(layoutDocument(tiny).heightDots).toBeLessThan(60);
    expect(layoutDocument({ ...tiny, media: { ...tiny.media, minHeightDots: 300 } }).heightDots).toBe(300);

    // Only the kitchen and bar slips name a minimum: every other printout's document carries none.
    for (const fixture of [...FIXTURES, ...SLIP_FIXTURES]) {
      const prep = fixture.job.kind === 'kitchen_ticket' || fixture.job.kind === 'bar_ticket';
      for (const profile of fixture.profiles) {
        const job = renderJob(fixtureJob(fixture, profile), { device: PROFILES[profile]!, templates: TEMPLATES });
        expect(job.document.media.minHeightDots, `${fixture.name}.${profile}`).toBe(prep ? PREP_MIN_HEIGHT_DOTS : undefined);
      }
    }
  });

  it('the count is the largest text on the slip', () => {
    for (const [key, size] of Object.entries(PREP_SIZE)) {
      if (key !== 'qty') expect(size, key).toBeLessThan(PREP_SIZE.qty);
    }
    const party: PrepTicketData = { ...order, heading: 'Birthday party', details: ['Room: Party room 1'], readyBy: '13:40', copy: true };
    for (const data of [order, party]) {
      for (const device of WIDTHS) {
        const all = placed(render(data, 'kitchen_ticket', device));
        const counts = all.filter((i) => /^\d+×$/.test(i.text));
        expect(counts).toHaveLength(data.lines.length);
        for (const count of counts) expect(count.style).toMatchObject({ sizeDots: PREP_SIZE.qty, weight: 'bold' });
        expect(Math.max(...all.map((i) => i.style.sizeDots))).toBe(PREP_SIZE.qty);
      }
    }
  });

  it('"10×" fits its column on both widths and the dish sits on its baseline', () => {
    const tens: PrepTicketData = { ...order, lines: [{ qty: 10, name: 'Chicken nuggets' }] };
    for (const device of WIDTHS) {
      const job = render(tens, 'kitchen_ticket', device);
      expect(job.overflow).toEqual([]);
      const all = placed(job);
      const count = all.find((i) => i.text === '10×')!;
      const dish = all.find((i) => i.text.startsWith('Chicken'))!;
      expect(count.style.sizeDots).toBe(PREP_SIZE.qty);
      // The count's advance (its ink and the space after it) ends before the dish's column starts.
      expect(count.x + count.widthDots).toBeLessThan(dish.x);
      expect(Math.abs(dish.baselineY - count.baselineY)).toBeLessThanOrEqual(2);
    }
  });

  it('a count of three digits prints at the smaller qtyLong size, still fits its column and keeps the dish on its baseline', () => {
    expect(PREP_SIZE.qtyLong).toBeLessThan(PREP_SIZE.qty);
    const hundreds: PrepTicketData = { ...order, lines: [{ qty: 120, name: 'Mini waffles' }, { qty: 10, name: 'Water' }] };
    for (const device of WIDTHS) {
      const job = render(hundreds, 'kitchen_ticket', device);
      expect(job.overflow).toEqual([]);
      const all = placed(job);
      const long = all.find((i) => i.text === '120×')!;
      const dish = all.find((i) => i.text.startsWith('Mini waffles'))!;
      expect(long.style).toMatchObject({ sizeDots: PREP_SIZE.qtyLong, weight: 'bold' });
      expect(long.x + long.widthDots).toBeLessThan(dish.x);
      expect(Math.abs(dish.baselineY - long.baselineY)).toBeLessThanOrEqual(2);
      // A two-digit count beside it keeps the full size.
      expect(all.find((i) => i.text === '10×')!.style.sizeDots).toBe(PREP_SIZE.qty);
    }
  });

  it('keeps the gaps the template asks for between the parts and between two dishes', () => {
    for (const device of WIDTHS) {
      const job = render(order, 'kitchen_ticket', device);
      const all = placed(job);
      const station = (job.layout.items.filter((i) => i.k === 'invert') as Inverted[]).find(
        (b) => b.w === device.widthDots - 2 * PREP_GAP.side,
      )!;
      const orderNo = all.find((i) => i.text === '#T1-000214')!;
      const holder = all.find((i) => i.text === 'For ZZ TEST Child')!;
      const bandLine = all.find((i) => i.text === 'Band PI1-8NJZGF')!;
      // The station's band to the order line: a section's gap.
      expect(top(orderNo) - (station.y + station.h)).toBeGreaterThanOrEqual(PREP_GAP.section);
      // Who it is for to the band's code under it: an option's gap.
      expect(top(bandLine) - bottom(holder)).toBeGreaterThanOrEqual(PREP_GAP.option);
      // The first dish's last option to the next dish's count: a dish's gap above
      // the dashed rule between them and another below it.
      const lastOption = all.find((i) => i.text === '- No onions')!;
      const nextCount = all.filter((i) => i.text === '1×').sort((a, b) => a.baselineY - b.baselineY)[0]!;
      const rule = (job.layout.items.filter((i) => i.k === 'dashes') as { y: number; thickness: number }[]).find(
        (r) => r.y > bottom(lastOption) && r.y < top(nextCount),
      )!;
      expect(rule).toBeDefined();
      expect(rule.y - bottom(lastOption)).toBeGreaterThanOrEqual(PREP_GAP.dish);
      expect(top(nextCount) - (rule.y + rule.thickness)).toBeGreaterThanOrEqual(PREP_GAP.dish);
    }
  });

  it("prints the band's code on a line of its own, whole, under a long holder name that wraps", () => {
    const longName: PrepTicketData = { ...order, holderName: 'ZZ TEST Child With A Very Long Family Name For The Rail' };
    for (const device of WIDTHS) {
      const job = render(longName, 'kitchen_ticket', device);
      expect(job.overflow).toEqual([]);
      const all = placed(job);
      const holderRows = all.filter((i) => i.style.sizeDots === PREP_SIZE.holder);
      expect(holderRows.length).toBeGreaterThan(1);
      const withCode = all.filter((i) => i.text.includes('PI1') || i.text.includes('8NJZGF'));
      expect(withCode.map((i) => i.text)).toEqual(['Band PI1-8NJZGF']);
      const code = withCode[0]!;
      expect(code.style).toMatchObject({ sizeDots: PREP_SIZE.band, weight: 'bold' });
      // On its own line, below every row of the name.
      for (const row of holderRows) expect(top(code)).toBeGreaterThan(bottom(row));
      expect(all.filter((i) => Math.abs(i.baselineY - code.baselineY) <= 1)).toEqual([code]);
    }
  });

  it('no kitchen or bar fixture overflows on either paper width', () => {
    const prep = [...FIXTURES, ...SLIP_FIXTURES].filter((f) => f.job.kind === 'kitchen_ticket' || f.job.kind === 'bar_ticket');
    expect(prep.map((f) => f.name)).toEqual(['kitchen', 'bar', 'void-kitchen', 'updated-bar', 'party-kitchen-times']);
    for (const fixture of prep) {
      for (const device of WIDTHS) {
        const job = renderJob(fixture.job, { device, templates: TEMPLATES });
        expect(job.overflow, `${fixture.name} on ${device.widthDots} dots`).toEqual([]);
      }
    }
  });
});
