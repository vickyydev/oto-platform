import { describe, expect, it } from 'vitest';
import { PREP_GAP, PREP_SIZE, renderJob, type PrepTicketData } from '../src/index';
import { PROFILES } from './fixtures';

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
 * SCRUM-805 — a party's kitchen and bar slips are the prep ticket with the
 * party's heading, its room and children, and READY BY; a sale's ticket
 * carries none of them and prints exactly as it did.
 */
describe('a party slip on the prep ticket', () => {
  const slip: PrepTicketData = {
    title: 'Kitchen',
    heading: 'Birthday party',
    orderRef: "Mali's 6th",
    time: '11:00',
    details: ['Room: Party room 1', 'Children: 10'],
    readyBy: '13:40',
    lines: [
      { qty: 3, name: 'Margherita' },
      { qty: 2, name: 'French fries' },
      { name: 'Hawaiian' },
    ],
  };

  it('prints the heading, the party by name, its details and READY BY before the dishes', () => {
    const text = textOf(slip);
    for (const part of ['BIRTHDAY PARTY', "Mali's 6th", 'Room: Party room 1', 'Children: 10', 'READY BY 13:40']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("#Mali's 6th");
    expect(text.indexOf('READY BY 13:40')).toBeLessThan(text.indexOf('Margherita'));
    expect(text).toMatch(/3×\s*\n?Margherita/);
  });

  it('a dish the plan gives no count prints by name alone', () => {
    const text = textOf(slip);
    expect(text).toContain('Hawaiian');
    expect(text).not.toMatch(/undefined/);
  });

  it('prints no READY BY time when the kitchen plan has no kids’ food time, only the note in its place', () => {
    const noTime: PrepTicketData = { ...slip, readyBy: undefined, readyByNote: "No kids' food time in the OTO App" };
    const text = textOf(noTime, 'bar_ticket');
    expect(text).not.toContain('READY BY');
    expect(text).toContain("No kids' food time in the OTO App");
    expect(text.indexOf("No kids' food time in the OTO App")).toBeLessThan(text.indexOf('Margherita'));
  });

  it('names the party even where the branch switched the order line off its kitchen template', () => {
    const job = renderJob(
      { kind: 'kitchen_ticket', data: slip },
      {
        device: escpos576,
        templates: [
          {
            id: 'tpl-kitchen-805',
            type: 'kitchen_ticket',
            name: 'Kitchen ticket',
            showLogo: false,
            fields: { holderName: true, allergyLine: true, itemizedLines: true, orderNotes: true },
          },
        ],
      },
    );
    const text = job.layout.items
      .filter((i) => i.k === 'text')
      .map((i) => (i as { text: string }).text)
      .join('\n');
    expect(text).toContain("Mali's 6th");
    expect(text).toContain('READY BY 13:40');
  });

  it('a sale’s ticket keeps its order number and prints no party lines', () => {
    const text = textOf({ title: 'Kitchen', orderRef: 'A12', time: '14:05', lines: [{ qty: 1, name: 'Pad Thai' }] });
    expect(text).toContain('#A12');
    expect(text).not.toContain('READY BY');
    expect(text).not.toContain('BIRTHDAY PARTY');
  });
});

/**
 * SCRUM-1051 — a dish's or group's serving time on the slip: lines sharing a
 * group and time print together under a small heading of the group's name and
 * time; a dish with a time and no group prints the time on a small row of its
 * own above it, drawn as that heading with no name (SCRUM-1208, second pass:
 * at the larger dish size a time beside the dish left its name too narrow a
 * column); a line with no time prints exactly as before.
 */
describe('serving times on a party slip', () => {
  const timed: PrepTicketData = {
    title: 'Kitchen',
    heading: 'Birthday party',
    orderRef: "Mali's 6th",
    time: '11:00',
    details: ['Room: Party room 1', 'Children: 10'],
    readyBy: '13:40',
    lines: [
      { qty: 3, name: 'Margherita' },
      { qty: 10, name: 'Chicken nuggets', time: '12:30' },
      { qty: 2, name: 'Fruit skewers', time: '13:00', group: 'ZZ Dessert' },
      { qty: 10, name: 'Mini waffles', time: '13:00', group: 'ZZ Dessert' },
      { qty: 1, name: 'Our Cake', note: 'Cake time 15:00', time: '15:00', group: 'ของหวาน' },
    ],
  };
  type Placed = Extract<ReturnType<typeof renderJob>['layout']['items'][number], { k: 'text' }>;
  const items = (data: PrepTicketData) =>
    renderJob({ kind: 'kitchen_ticket', data }, { device: escpos576, templates: [] }).layout.items.filter(
      (i): i is Placed => i.k === 'text',
    );

  it('a group prints one small heading of its name and time, before its lines, and a second group gets its own', () => {
    const text = textOf(timed);
    expect(text.match(/ZZ Dessert/g)).toHaveLength(1);
    expect(text.indexOf('ZZ Dessert')).toBeLessThan(text.indexOf('Fruit skewers'));
    expect(text.indexOf('Fruit skewers')).toBeLessThan(text.indexOf('Mini waffles'));
    expect(text.indexOf('Mini waffles')).toBeLessThan(text.indexOf('ของหวาน'));
    expect(text.indexOf('ของหวาน')).toBeLessThan(text.indexOf('Our Cake'));
    const heading = items(timed).find((i) => i.text === 'ZZ Dessert')!;
    const dish = items(timed).find((i) => i.text.startsWith('Fruit skewers'))!;
    expect(heading.style.sizeDots).toBeLessThan(dish.style.sizeDots);
    // The group's time sits on the heading's own row, at the right (each cell
    // measures its own ink, so the two baselines may differ by a dot).
    const headingTime = items(timed).find((i) => i.text === '13:00' && Math.abs(i.baselineY - heading.baselineY) <= 1)!;
    expect(headingTime).toBeDefined();
    expect(headingTime.x).toBeGreaterThan(heading.x);
  });

  it('a dish with its own time and no group prints the time on a row of its own above the dish, at the right, as a group heading prints it', () => {
    const all = items(timed);
    const dish = all.find((i) => i.text.startsWith('Chicken nuggets'))!;
    const count = all.find((i) => i.text === '10×' && Math.abs(i.baselineY - dish.baselineY) <= 2)!;
    const time = all.find((i) => i.text === '12:30')!;
    expect(time).toBeDefined();
    // Above the dish's row: its ink ends before the count's (the row's tallest) begins.
    expect(time.baselineY + time.shaped.inkBelow).toBeLessThan(count.baselineY - count.shaped.inkAbove);
    // At the right, as the group heading's time: same style, same right edge, nothing beside it.
    const groupTime = all.find((i) => i.text === '13:00')!;
    expect(time.style).toEqual(groupTime.style);
    expect(time.style).toMatchObject({ sizeDots: PREP_SIZE.group, weight: 'bold' });
    expect(Math.abs(time.x + time.widthDots - (groupTime.x + groupTime.widthDots))).toBeLessThanOrEqual(1);
    expect(time.x).toBeGreaterThan(dish.x);
    expect(all.filter((i) => Math.abs(i.baselineY - time.baselineY) <= 1)).toEqual([time]);
    // Printed once, and the dish's own row carries no time.
    expect(all.filter((i) => i.text === '12:30')).toHaveLength(1);
    expect(all.filter((i) => Math.abs(i.baselineY - dish.baselineY) <= 2).map((i) => i.text)).toEqual(['10×', dish.text]);
  });

  it('two timed dishes in a row each get their own time row, and a group heading after them is unchanged', () => {
    const two: PrepTicketData = {
      ...timed,
      lines: [
        { qty: 2, name: 'Chicken nuggets', time: '12:30' },
        { qty: 3, name: 'French fries', time: '12:45' },
        { qty: 2, name: 'Fruit skewers', time: '13:00', group: 'ZZ Dessert' },
      ],
    };
    const all = items(two);
    const at = (t: string) => all.find((i) => i.text === t)!;
    const nuggets = all.find((i) => i.text.startsWith('Chicken nuggets'))!;
    const fries = all.find((i) => i.text.startsWith('French fries'))!;
    const skewers = all.find((i) => i.text.startsWith('Fruit skewers'))!;
    // Each time sits above its own dish and below the dish before it.
    expect(at('12:30').baselineY).toBeLessThan(nuggets.baselineY);
    expect(nuggets.baselineY).toBeLessThan(at('12:45').baselineY);
    expect(at('12:45').baselineY).toBeLessThan(fries.baselineY);
    for (const t of ['12:30', '12:45']) {
      expect(all.filter((i) => Math.abs(i.baselineY - at(t).baselineY) <= 1)).toEqual([at(t)]);
    }
    // The group's heading still prints its name beside its time, on one row.
    const heading = at('ZZ Dessert');
    expect(heading.baselineY).toBeGreaterThan(fries.baselineY);
    expect(heading.baselineY).toBeLessThan(skewers.baselineY);
    expect(Math.abs(at('13:00').baselineY - heading.baselineY)).toBeLessThanOrEqual(1);
    expect(renderJob({ kind: 'kitchen_ticket', data: two }, { device: escpos576, templates: [] }).overflow).toEqual([]);
  });

  it('a line with no time prints exactly as before, and a note under a timed line prints as any note', () => {
    const without: PrepTicketData = { ...timed, lines: timed.lines.map(({ time: _t, group: _g, ...rest }) => rest) };
    const before = textOf(without);
    expect(before).not.toContain('12:30');
    expect(before).not.toContain('ZZ Dessert');
    expect(textOf({ ...timed, lines: [timed.lines[0]!] })).toBe(textOf({ ...without, lines: [without.lines[0]!] }));
    expect(textOf(timed)).toContain('Cake time 15:00');
  });

  it('a long timed dish name wraps in the full width beside its count, every row under its time, on 80 and 72 mm paper', () => {
    const long: PrepTicketData = {
      ...timed,
      lines: [{ qty: 10, name: 'Mini waffles with whipped cream and strawberries and chocolate sauce', time: '13:00' }],
    };
    const name = long.lines[0]!.name;
    for (const device of [escpos576, PROFILES.escpos512!]) {
      const job = renderJob({ kind: 'kitchen_ticket', data: long }, { device, templates: [] });
      expect(job.overflow).toEqual([]);
      const all = job.layout.items.filter((i): i is Placed => i.k === 'text');
      const time = all.find((i) => i.text === '13:00')!;
      const count = all.find((i) => i.text === '10×')!;
      const nameRows = all.filter((i) => i.style.sizeDots === PREP_SIZE.dish);
      expect(nameRows.length).toBeGreaterThan(1);
      expect(nameRows.map((r) => r.text.trim()).join(' ')).toBe(name);
      for (const row of nameRows) {
        // Never beside or under the time: every row is below the time's row,
        // in the column beside the count, inside the paper's margin.
        expect(row.baselineY - row.shaped.inkAbove).toBeGreaterThan(time.baselineY + time.shaped.inkBelow);
        expect(row.x).toBeGreaterThan(count.x + count.widthDots);
        expect(row.x + row.widthDots).toBeLessThanOrEqual(device.widthDots - PREP_GAP.side);
      }
      // The name has the time's old column too: a row reaches past where the time begins.
      expect(Math.max(...nameRows.map((r) => r.x + r.widthDots))).toBeGreaterThan(time.x);
    }
  });
});
