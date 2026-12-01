import { describe, expect, it } from 'vitest';
import { fitLine, BAND_LINE } from '../src/templates/band';
import { measureText, renderJob, seedPrintTemplates, tsplProfile } from '../src/index';
import type { BandData, LayoutItem, PrintTemplate } from '../src/index';
import { decodeQrMatrix } from './qr-reader';

/**
 * SCRUM-1109 — the band the owner asked for on 1 December 2026: a K or an A,
 * a name (or the receipt number), the ticket plan, the day and the play
 * window, the safety lines, then the QR — at the park's real stock.
 *
 * The stock, measured at the park: 25 mm wide (200 dots at 203 dpi), a white
 * window 80 mm long (640 dots), 6 dots of side margin, so 188 dots a line.
 * Every name, plan and code here is made up.
 */
const PARK = tsplProfile({
  id: 'band-kids',
  label: 'Kids band printer',
  model: '4B-2082A',
  widthDots: 200,
  media: { widthMm: 25, lengthMm: 246, gapMm: 4, sensing: 'bline', printOffsetMm: 50, printLengthMm: 80 },
});
const WINDOW = 640;
const LINE_WIDTH = 188;

const CODE_K = 'T1229E98P2DRXHTB6MKV5J2A7K3M1.Q4W8E2R6T0YP';
const CODE_A = 'T1229E98P2DRXHTB6MKV5J2B8N4P2.H3J5K7M9N1PQ';
/** The longest there can be — a six-character station prefix. Shape only. */
const CODE_LONGEST = 'HKTC01229E98P2DRXHTB6MKV5J2D4DQD2.AJRVQ9V6FDME';

type TextItem = Extract<LayoutItem, { k: 'text' }>;
type QrItem = Extract<LayoutItem, { k: 'qr' }>;

function band(kind: 'kids_wristband' | 'adult_wristband', data: BandData, templates: readonly PrintTemplate[] = seedPrintTemplates) {
  return renderJob({ kind, data } as never, { device: PARK, templates });
}
const texts = (job: ReturnType<typeof band>): TextItem[] =>
  job.layout.items.filter((i): i is TextItem => i.k === 'text');
const words = (job: ReturnType<typeof band>): string[] => texts(job).map((t) => t.text);
const qrOf = (job: ReturnType<typeof band>): QrItem => job.layout.items.find((i): i is QrItem => i.k === 'qr')!;

const typical: BandData = {
  holderName: 'Mali',
  plan: '2 Hours Play',
  date: '1 Dec',
  timeRange: '14:05 – 16:05',
  reference: 'T1-000123',
  // What the composer still sends for a box whose renderer predates the lines above.
  duration: '2 Hours Play · valid until 16:05',
  guardianPhone: '+66 81 234 5678',
  bandCode: CODE_K,
  shortCode: 'T1-A7K3M1',
};

describe('the order on the band (D1, D5)', () => {
  it('mark, name, plan, day, time, safety lines, then the QR, the short code and SCAN', () => {
    const job = band('kids_wristband', typical);
    expect(words(job)).toEqual([
      'K',
      'Mali',
      '2 Hours Play',
      '1 Dec',
      '14:05 – 16:05',
      'Tel +66 81 234 5678',
      'T1-A7K3M1',
      'SCAN',
    ]);
    // The old one-line duration is not drawn when the lines that replace it are there.
    expect(words(job).join('\n')).not.toContain('valid until');
    expect(job.overflow).toEqual([]);
  });

  it('a K in a black block across the top of a kids band, an A on an adult band', () => {
    for (const [kind, letter] of [['kids_wristband', 'K'], ['adult_wristband', 'A']] as const) {
      const job = band(kind, { ...typical, bandCode: CODE_A });
      const mark = texts(job)[0]!;
      expect(mark.text).toBe(letter);
      expect(mark.style.sizeDots).toBeGreaterThanOrEqual(80);
      const block = job.layout.items.find((i) => i.k === 'invert')!;
      expect(block.k === 'invert' && block.y).toBe(6);
      // Across the band, not a badge hugging the letter.
      expect(block.k === 'invert' && block.w).toBe(LINE_WIDTH);
      expect(mark.baselineY).toBeLessThan((block.k === 'invert' ? block.y + block.h : 0));
      // The letter sits in the middle of its block.
      expect(Math.abs(mark.x + mark.widthDots / 2 - 100)).toBeLessThanOrEqual(2);
    }
  });

  it('the mark is not a template toggle: a template with every field off still prints it', () => {
    const off = seedPrintTemplates.map((t) => ({ ...t, fields: {} }));
    expect(words(band('kids_wristband', typical, off))).toEqual(['K', 'Tel +66 81 234 5678']);
    expect(words(band('adult_wristband', typical, off))).toEqual(['A']);
  });
});

describe('a name on every band (D2)', () => {
  it('the adult band prints the family name: on by default since 1 December', () => {
    const job = band('adult_wristband', { ...typical, holderName: 'Khun Ploy', bandCode: CODE_A });
    expect(words(job).slice(0, 3)).toEqual(['A', 'Khun Ploy', '2 Hours Play']);
  });

  it('a walk-in with no name prints the receipt number instead, kids and adult alike', () => {
    const { holderName: _none, ...walkIn } = typical;
    for (const kind of ['kids_wristband', 'adult_wristband'] as const) {
      const job = band(kind, { ...walkIn, reference: 'PI1-000039' });
      expect(words(job)[1]).toBe('Ref PI1-000039');
    }
  });

  it('never an empty name line: with no name and no receipt number the plan follows the mark', () => {
    const { holderName: _n, reference: _r, ...nothing } = typical;
    const job = band('adult_wristband', nothing);
    expect(words(job).slice(0, 2)).toEqual(['A', '2 Hours Play']);
    expect(words(job)).not.toContain('');
  });

  it('a long name stays on one line, shrunk and then shortened with an ellipsis, never wrapped', () => {
    const name = 'Maximilian Alexander Worthington-Smythe the Third';
    const job = band('kids_wristband', { ...typical, holderName: name });
    const line = texts(job)[1]!;
    expect(line.text.endsWith('…')).toBe(true);
    expect(name.startsWith(line.text.slice(0, -1).trimEnd())).toBe(true);
    expect(line.widthDots).toBeLessThanOrEqual(LINE_WIDTH);
    expect(line.style.sizeDots).toBe(BAND_LINE.name.to);
    // The next line is the plan: no second line of name.
    expect(texts(job)[2]!.text).toBe('2 Hours Play');
    expect(job.overflow).toEqual([]);
  });

  it('a name that fits at a smaller size is shrunk rather than shortened', () => {
    const job = band('kids_wristband', { ...typical, holderName: 'Charlotte Ploy' });
    const line = texts(job)[1]!;
    expect(line.text).toBe('Charlotte Ploy');
    expect(line.style.sizeDots).toBeLessThan(BAND_LINE.name.from);
    expect(line.widthDots).toBeLessThanOrEqual(LINE_WIDTH);
  });

  it('the template still governs it: holderName off prints neither the name nor the reference', () => {
    const off = seedPrintTemplates.map((t) =>
      t.type === 'kids_wristband' ? { ...t, fields: { ...t.fields, holderName: false } } : t,
    );
    const job = band('kids_wristband', typical, off);
    expect(words(job)).not.toContain('Mali');
    expect(words(job).some((w) => w.startsWith('Ref '))).toBe(false);
  });
});

describe('the time never breaks across two lines (D4, SCRUM-1108)', () => {
  /**
   * What wrapped on 1 December: "2 Hours Play · valid until 16:05" on one
   * 18-dot bold line is 222 dots on a 188-dot line, so the layout broke it.
   */
  it('measures what wrapped before, so the reason stays on record', () => {
    expect(measureText('2 Hours Play · valid until 16:05', { sizeDots: 18, weight: 'bold' })).toBeGreaterThan(
      LINE_WIDTH,
    );
  });

  it.each([
    '14:05 – 16:05',
    '09:30 – 18:30',
    '23:55 – 01:55',
    '10:00 – 12:00',
    'From 14:05',
  ])('"%s" prints whole, as one line, at the real width', (timeRange) => {
    const job = band('kids_wristband', { ...typical, timeRange });
    const line = texts(job).find((t) => t.text === timeRange);
    expect(line, `the time ${timeRange} was broken: ${JSON.stringify(words(job))}`).toBeDefined();
    expect(line!.widthDots).toBeLessThanOrEqual(LINE_WIDTH);
    expect(line!.style.weight).toBe('bold');
    expect(job.overflow).toEqual([]);
  });

  it('a start–end prints at the full time size: 28 dots bold', () => {
    const line = texts(band('kids_wristband', typical)).find((t) => t.text === '14:05 – 16:05')!;
    expect(line.style.sizeDots).toBe(BAND_LINE.time.from);
  });

  it('a document from before (no plan, day or window) splits its duration onto lines of its own', () => {
    const old: BandData = {
      holderName: 'Mali',
      duration: '2 Hours Play · valid until 16:05',
      bandCode: CODE_K,
      shortCode: 'T1-A7K3M1',
    };
    const job = band('kids_wristband', old);
    expect(words(job)).toEqual(['K', 'Mali', '2 Hours Play', 'valid until 16:05', 'T1-A7K3M1', 'SCAN']);
    expect(job.overflow).toEqual([]);
  });

  it('an event document from before keeps its window on a line of its own', () => {
    const job = band('kids_wristband', {
      holderName: 'Mali',
      startEndTime: '09:00 – 15:00',
      duration: '2026-12-01',
      partyName: 'Art Camp',
      bandCode: CODE_K,
      shortCode: 'T1-A7K3M1',
    });
    expect(words(job)).toContain('09:00 – 15:00');
    expect(words(job)).toContain('2026-12-01');
  });

  it('the fitter never hands back a line wider than it was given', () => {
    for (const value of ['14:05 – 16:05', 'W'.repeat(40), 'สวัสดี OTO Park สวัสดี OTO Park', '']) {
      for (const size of Object.values(BAND_LINE)) {
        const fitted = fitLine(value, size, LINE_WIDTH);
        expect(measureText(fitted.text, fitted.style)).toBeLessThanOrEqual(LINE_WIDTH);
      }
    }
  });
});

describe('an event band (D7)', () => {
  it('the event is the plan, and is not printed a second time as the party line', () => {
    const job = band('kids_wristband', {
      holderName: 'Mali',
      plan: 'Art Camp',
      date: '1 Dec',
      timeRange: '09:00 – 15:00',
      startEndTime: '09:00 – 15:00',
      duration: '2026-12-01',
      partyName: 'Art Camp',
      bandCode: CODE_K,
      shortCode: 'T1-A7K3M1',
    });
    expect(words(job)).toEqual(['K', 'Mali', 'Art Camp', '1 Dec', '09:00 – 15:00', 'T1-A7K3M1', 'SCAN']);
  });
});

describe('the fullest kids band still fits the window with the QR intact (D5, D6)', () => {
  const fullest: BandData = {
    holderName: 'Maximilian Alexander Worthington-Smythe',
    supervisionMode: 'NANNY',
    plan: 'Ultimate All-Day Adventure Pass + 1 hour',
    date: '1 Dec',
    timeRange: '09:30 – 18:30',
    reference: 'T1-000124',
    partyName: 'Maximilian and Charlotte’s Enchanted Jungle Birthday Party',
    dietaryRequirement: 'Strict vegetarian, no egg',
    assignedNannyName: 'Kanokwan Phromsuwan',
    guardianPhone: '+66 81 234 5678',
    allergy: 'Peanuts, tree nuts, sesame; EpiPen in the bag',
    bandCode: CODE_LONGEST,
    shortCode: 'HKTC01-D4DQD2',
  };

  it('every part prints, inside 640 dots, and the QR reads back at 4 dots a module', () => {
    const job = band('kids_wristband', fullest);
    expect(job.overflow).toEqual([]);
    expect(job.layout.heightDots).toBeLessThanOrEqual(WINDOW);
    const all = words(job).join('\n');
    for (const part of ['K', 'NANNY', 'ALLERGY:', 'Tel +66 81 234 5678', '09:30 – 18:30', '1 Dec', 'HKTC01-D4DQD2', 'SCAN']) {
      expect(all).toContain(part);
    }
    expect(all).toContain('Nanny: ');
    const qr = qrOf(job);
    expect(qr.moduleDots).toBe(4);
    expect(decodeQrMatrix(qr.matrix)).toBe(CODE_LONGEST);
    // Nothing above the QR runs into it.
    const above = texts(job).filter((t) => t.text !== 'HKTC01-D4DQD2' && t.text !== 'SCAN');
    for (const t of above) expect(t.baselineY).toBeLessThan(qr.y);
    for (const t of texts(job)) expect(t.widthDots, t.text).toBeLessThanOrEqual(LINE_WIDTH);
  });

  it('too long for the window: party and diet go first, then the plan, and the job says so', () => {
    const allergy = 'Peanuts, tree nuts, sesame; EpiPen in the bag; also shellfish, kiwi, mango and latex';
    const first = band('kids_wristband', { ...fullest, allergy: allergy.slice(0, 66) });
    expect(first.overflow).toEqual(['the party and diet lines were left off the band so the rest fits its window']);
    expect(words(first)).not.toContain('Strict vegetarian, no egg');
    expect(words(first).some((w) => w.startsWith('Ultimate'))).toBe(true);
    expect(first.layout.heightDots).toBeLessThanOrEqual(WINDOW);

    const second = band('kids_wristband', { ...fullest, allergy });
    expect(second.overflow).toEqual([
      'the party and diet lines were left off the band so the rest fits its window',
      'the ticket plan was left off the band so the rest fits its window',
    ]);
    expect(words(second).some((w) => w.startsWith('Ultimate'))).toBe(false);
    expect(second.layout.heightDots).toBeLessThanOrEqual(WINDOW);

    // Longer still: nothing else is dropped, and the layout says the band is too long.
    const third = band('kids_wristband', { ...fullest, allergy: `${allergy}, ${allergy}` });
    expect(third.overflow.slice(0, 2)).toEqual(second.overflow);
    expect(third.overflow[2]).toMatch(/^content is \d+ dots tall but the label is 640/);
    // Never the mark, the name, the time, the allergy or the QR.
    for (const job of [first, second, third]) {
      expect(words(job)[0]).toBe('K');
      expect(words(job)[1]!.startsWith('Maximilian')).toBe(true);
      expect(words(job)).toContain('09:30 – 18:30');
      expect(words(job)).toContain('ALLERGY:');
      expect(qrOf(job).moduleDots).toBe(4);
    }
  });
});

describe('saved templates keep working (D8)', () => {
  /** A kids row as the db seed wrote it before SCRUM-1109: no key for any new line. */
  const savedKids: PrintTemplate = {
    id: 'saved-kids',
    type: 'kids_wristband',
    name: 'Kids wristband',
    showLogo: false,
    fields: {
      holderName: true,
      durationTime: true,
      qr: true,
      allergyLine: true,
      startEndTime: true,
      partyName: true,
      dietaryRequirement: true,
      supervisionBadge: true,
      assignedNannyName: true,
    },
  };

  it('a row with no key for the new lines prints them, because they ride the toggles it has', () => {
    expect(words(band('kids_wristband', typical, [savedKids]))).toEqual(words(band('kids_wristband', typical, [])));
  });

  it('"Start–end time" off leaves out the day and the window; "Play duration" off leaves out the plan', () => {
    const noTime = { ...savedKids, fields: { ...savedKids.fields, startEndTime: false } };
    expect(words(band('kids_wristband', typical, [noTime]))).not.toContain('14:05 – 16:05');
    expect(words(band('kids_wristband', typical, [noTime]))).not.toContain('1 Dec');
    const noPlan = { ...savedKids, fields: { ...savedKids.fields, durationTime: false } };
    expect(words(band('kids_wristband', typical, [noPlan]))).not.toContain('2 Hours Play');
  });

  it('the seed turns the adult name on', () => {
    const adult = seedPrintTemplates.find((t) => t.type === 'adult_wristband')!;
    expect(adult.fields.holderName).toBe(true);
  });
});
