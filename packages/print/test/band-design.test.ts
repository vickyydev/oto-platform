import { describe, expect, it } from 'vitest';
import { BAND_LINE, BAND_MARK, fitLine } from '../src/templates/band';
import { measureText, renderJob, seedPrintTemplates, tsplProfile } from '../src/index';
import type { BandData, LayoutItem, PrintTemplate } from '../src/index';
import { decodeQrMatrix } from './qr-reader';

/**
 * SCRUM-1109 — the band the owner asked for on 1 December 2026: a K or an A,
 * the ticket plan, the day and the play window, the safety lines, then the QR
 * — at the park's real stock. The same evening, after seeing the previews, he
 * took the name, the nanny's name and the phone number off every band.
 *
 * The stock, measured at the park: 25 mm wide (200 dots at 203 dpi), a white
 * window 80 mm long (640 dots), 6 dots of side margin, so 188 dots a line.
 * Every name, plan, number and code here is made up.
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

/** A long allergy and medical text, cut to the length a test needs. */
const ALLERGY =
  'Peanuts, tree nuts, sesame; EpiPen in the bag; also shellfish, kiwi, mango and latex; and penicillin, bee stings, eggs, milk, soy and wheat; carries two EpiPens';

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
  plan: '2 Hours Play',
  date: '1 Dec',
  timeRange: '14:05 – 16:05',
  // What the composer still sends for a box whose renderer predates the lines above.
  duration: '2 Hours Play · valid until 16:05',
  bandCode: CODE_K,
  shortCode: 'T1-A7K3M1',
};

/**
 * What a document composed before 1 December still carries — one queued on a
 * box's disk, or sent by a platform that has not been updated. None of it may
 * reach the paper.
 */
const before1Dec = {
  holderName: 'Mali',
  assignedNannyName: 'Fon',
  guardianPhone: '+66 81 234 5678',
  // The receipt number a band briefly printed in a name's place on this branch.
  reference: 'T1-000123',
} as BandData;

describe('SCRUM-1282 — assigned nanny nickname', () => {
  it('fits the nickname and QR inside the measured kids band window, and omits it on other bands', () => {
    const data: BandData = { ...typical, supervisionMode: 'NANNY', nannyNickname: 'Mali'.repeat(18) };
    const job = band('kids_wristband', data);
    expect(words(job).find(value => value.startsWith('Nanny: '))).toMatch(/^Nanny: .+…$/);
    expect(job.layout.heightDots).toBeLessThanOrEqual(WINDOW);
    expect(decodeQrMatrix(qrOf(job).matrix)).toBe(data.bandCode);
    expect(words(band('adult_wristband', data)).join(' ')).not.toContain('Nanny:');
    expect(words(band('kids_wristband', { ...data, supervisionMode: 'DROP-OFF' })).join(' ')).not.toContain('Nanny:');
  });
});

describe('the order on the band (D1, D5)', () => {
  it.each(['kids_wristband', 'adult_wristband'] as const)('fits the print stamp and next-day estimate on a 25 mm %s', kind => {
    const page = band(kind, {
      ...typical, date: 'Printed 23:15 · 11 Dec', printedTime: 'Printed 23:15', timeRange: 'Est. end 01:45 · 12 Dec',
    });
    expect(words(page)).toContain('Printed 23:15 · 11 Dec');
    expect(words(page)).toContain('Est. end 01:45 · 12 Dec');
    expect(decodeQrMatrix(qrOf(page).matrix)).toBe(typical.bandCode);
    expect(page.overflow).toEqual([]);
  });

  it('mark, plan, day, time, then the QR, the short code and SCAN', () => {
    const job = band('kids_wristband', typical);
    expect(words(job)).toEqual(['K', '2 Hours Play', '1 Dec', '14:05 – 16:05', 'T1-A7K3M1', 'SCAN']);
    // The old one-line duration is not drawn when the lines that replace it are there.
    expect(words(job).join('\n')).not.toContain('valid until');
    expect(job.overflow).toEqual([]);
  });

  it('a K in a black block across the top of a kids band, an A on an adult band', () => {
    for (const [kind, letter] of [['kids_wristband', 'K'], ['adult_wristband', 'A']] as const) {
      const job = band(kind, { ...typical, bandCode: CODE_A });
      const mark = texts(job)[0]!;
      expect(mark.text).toBe(letter);
      expect(mark.style.sizeDots).toBe(BAND_MARK.full.sizeDots);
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
    expect(words(band('kids_wristband', { ...typical, ...before1Dec }, off))).toEqual(['K']);
    expect(words(band('adult_wristband', { ...typical, ...before1Dec }, off))).toEqual(['A']);
  });
});

describe('no name, no nanny’s name, no phone number (the owner, 1 December 2026)', () => {
  /** Every template a band could be printed with: the seed, none at all, and a row saved with the old toggles on. */
  const savedOn = seedPrintTemplates.map((t) =>
    t.type === 'kids_wristband' || t.type === 'adult_wristband'
      ? { ...t, fields: { ...t.fields, holderName: true, assignedNannyName: true } }
      : t,
  );
  const templateSets: Array<[string, readonly PrintTemplate[]]> = [
    ['the seed', seedPrintTemplates],
    ['no template', []],
    ['a row saved with "Holder name" and "Assigned nanny name" on', savedOn],
  ];

  it.each(templateSets)('a document carrying them prints none of them, kids or adult (%s)', (_label, templates) => {
    for (const kind of ['kids_wristband', 'adult_wristband'] as const) {
      const job = band(kind, { ...typical, ...before1Dec, supervisionMode: 'NANNY' }, templates);
      const all = words(job).join('\n');
      for (const gone of ['Mali', 'Fon', 'Nanny:', 'Tel', '+66', '234 5678', 'Ref ', 'T1-000123']) {
        expect(all, `${kind}: "${gone}" printed`).not.toContain(gone);
      }
      // The plan follows the mark directly.
      expect(words(job).slice(1, 2)).toEqual(['2 Hours Play']);
      expect(job.overflow).toEqual([]);
    }
  });

  it('the care badge stays: he named the nanny’s name, not the badge', () => {
    for (const mode of ['NANNY', 'DROP-OFF'] as const) {
      const job = band('kids_wristband', { ...typical, ...before1Dec, supervisionMode: mode });
      expect(words(job)).toContain(mode);
      expect(words(job).join('\n')).not.toContain('Fon');
    }
  });

  it('the short code under the QR is the band’s only reference', () => {
    const job = band('adult_wristband', { ...typical, ...before1Dec, bandCode: CODE_A, shortCode: 'T1-B8N4P2' });
    expect(words(job)).toEqual(['A', '2 Hours Play', '1 Dec', '14:05 – 16:05', 'T1-B8N4P2', 'SCAN']);
  });

  it('the seeds offer no name or nanny toggle on a band', () => {
    for (const type of ['kids_wristband', 'adult_wristband'] as const) {
      const seeded = seedPrintTemplates.find((t) => t.type === type)!;
      expect(seeded.fields).not.toHaveProperty('holderName');
      expect(seeded.fields).not.toHaveProperty('assignedNannyName');
    }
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

  it('a long plan stays on one line, shrunk and then shortened with an ellipsis, never wrapped', () => {
    const plan = 'Ultimate All-Day Adventure Pass with Unlimited Re-entry';
    const job = band('kids_wristband', { ...typical, plan });
    const line = texts(job)[1]!;
    expect(line.text.endsWith('…')).toBe(true);
    expect(plan.startsWith(line.text.slice(0, -1).trimEnd())).toBe(true);
    expect(line.widthDots).toBeLessThanOrEqual(LINE_WIDTH);
    expect(line.style.sizeDots).toBe(BAND_LINE.plan.to);
    // The next line is the day: no second line of plan.
    expect(texts(job)[2]!.text).toBe('1 Dec');
    expect(job.overflow).toEqual([]);
  });

  it('a document from before (no plan, day or window) splits its duration onto lines of its own', () => {
    const old: BandData = {
      holderName: 'Mali',
      duration: '2 Hours Play · valid until 16:05',
      bandCode: CODE_K,
      shortCode: 'T1-A7K3M1',
    };
    const job = band('kids_wristband', old);
    expect(words(job)).toEqual(['K', '2 Hours Play', 'valid until 16:05', 'T1-A7K3M1', 'SCAN']);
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
    expect(words(job)).not.toContain('Mali');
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
      plan: 'Art Camp',
      date: '1 Dec',
      timeRange: '09:00 – 15:00',
      startEndTime: '09:00 – 15:00',
      duration: '2026-12-01',
      partyName: 'Art Camp',
      bandCode: CODE_K,
      shortCode: 'T1-A7K3M1',
    });
    expect(words(job)).toEqual(['K', 'Art Camp', '1 Dec', '09:00 – 15:00', 'T1-A7K3M1', 'SCAN']);
  });
});

describe('the fullest kids band still fits the window with the QR intact (D5, D6)', () => {
  const fullest: BandData = {
    supervisionMode: 'NANNY',
    plan: 'Ultimate All-Day Adventure Pass + 1 hour',
    date: '1 Dec',
    timeRange: '09:30 – 18:30',
    partyName: 'Maximilian and Charlotte’s Enchanted Jungle Birthday Party',
    dietaryRequirement: 'Strict vegetarian, no egg',
    allergy: 'Peanuts, tree nuts, sesame; EpiPen in the bag',
    bandCode: CODE_LONGEST,
    shortCode: 'HKTC01-D4DQD2',
  };

  it('every part prints, inside 640 dots, and the QR reads back at 4 dots a module', () => {
    const job = band('kids_wristband', fullest);
    expect(job.overflow).toEqual([]);
    expect(job.layout.heightDots).toBeLessThanOrEqual(WINDOW);
    const all = words(job).join('\n');
    for (const part of ['K', 'NANNY', 'ALLERGY:', '09:30 – 18:30', '1 Dec', 'Strict vegetarian, no egg', 'HKTC01-D4DQD2', 'SCAN']) {
      expect(all).toContain(part);
    }
    const qr = qrOf(job);
    expect(qr.moduleDots).toBe(4);
    expect(decodeQrMatrix(qr.matrix)).toBe(CODE_LONGEST);
    // Nothing above the QR runs into it.
    const above = texts(job).filter((t) => t.text !== 'HKTC01-D4DQD2' && t.text !== 'SCAN');
    for (const t of above) expect(t.baselineY).toBeLessThan(qr.y);
    for (const t of texts(job)) expect(t.widthDots, t.text).toBeLessThanOrEqual(LINE_WIDTH);
  });

  const PARTY = 'the party and diet lines were left off the band so the rest fits its window';
  const PLAN = 'the ticket plan was left off the band so the rest fits its window';
  const DATE = 'the date was left off the band so the rest fits its window';
  const MARK = 'the K or A was printed smaller so the rest fits its window';
  const GAPS = 'the white between the lines was narrowed so the rest fits its window';

  const steps: Array<[number, string[]]> = [
    [80, []],
    [95, [PARTY]],
    [103, [PARTY, PLAN]],
    [110, [PARTY, PLAN, DATE]],
    [120, [PARTY, PLAN, DATE, MARK]],
    [132, [PARTY, PLAN, DATE, MARK, GAPS]],
  ];
  it.each(steps)(
    'too long for the window with %i characters of allergy: gives up only what it must, in order, and says so',
    (length, given) => {
      const job = band('kids_wristband', { ...fullest, allergy: ALLERGY.slice(0, length) });
      expect(job.overflow).toEqual(given);
      expect(job.layout.heightDots).toBeLessThanOrEqual(WINDOW);
      const all = words(job);
      // Never the mark, the time, the badge, the allergy or the QR.
      expect(all[0]).toBe('K');
      expect(all).toContain('09:30 – 18:30');
      expect(all).toContain('NANNY');
      expect(all).toContain('ALLERGY:');
      expect(qrOf(job).moduleDots).toBe(4);
      expect(decodeQrMatrix(qrOf(job).matrix)).toBe(CODE_LONGEST);
      // Each step is what it says.
      expect(all.includes('Strict vegetarian, no egg')).toBe(!given.includes(PARTY));
      expect(all.some((w) => w.startsWith('Ultimate'))).toBe(!given.includes(PLAN));
      expect(all.includes('1 Dec')).toBe(!given.includes(DATE));
      expect(texts(job)[0]!.style.sizeDots).toBe(given.includes(MARK) ? BAND_MARK.compact.sizeDots : BAND_MARK.full.sizeDots);
    },
  );

  it('the compact mark is still a K in a black block across the band', () => {
    const job = band('kids_wristband', { ...fullest, allergy: ALLERGY.slice(0, 120) });
    const mark = texts(job)[0]!;
    const block = job.layout.items.find((i) => i.k === 'invert')!;
    expect(mark.text).toBe('K');
    expect(mark.style.sizeDots).toBe(48);
    expect(block.k === 'invert' && block.w).toBe(LINE_WIDTH);
    expect(mark.baselineY).toBeLessThan(block.k === 'invert' ? block.y + block.h : 0);
  });

  it('longer still: nothing else is given up, and the layout says the band is too long', () => {
    const job = band('kids_wristband', { ...fullest, allergy: ALLERGY });
    expect(job.overflow.slice(0, 5)).toEqual([PARTY, PLAN, DATE, MARK, GAPS]);
    expect(job.overflow[5]).toMatch(/^content is \d+ dots tall but the label is 640/);
    expect(words(job)[0]).toBe('K');
    expect(words(job)).toContain('09:30 – 18:30');
    expect(words(job)).toContain('ALLERGY:');
    expect(qrOf(job).moduleDots).toBe(4);
  });
});

/**
 * The review of 1 December: the new header cost a kids band about 40
 * characters of allergy text, so a child whose allergy and medical notes fit
 * today's band would have run off the window. The fit steps above bring that
 * headroom back; these hold it at the park's stock.
 */
describe('a long allergy still fits the park’s 200 × 640 window (D6)', () => {
  it('140 characters of allergy on a kids band whose document carries the adult’s number', () => {
    const job = band('kids_wristband', { ...typical, guardianPhone: '+66 81 234 5678', allergy: ALLERGY.slice(0, 140) });
    expect(job.layout.heightDots).toBeLessThanOrEqual(WINDOW);
    expect(job.overflow.some((note) => note.startsWith('content is'))).toBe(false);
    expect(qrOf(job).moduleDots).toBe(4);
    expect(decodeQrMatrix(qrOf(job).matrix)).toBe(CODE_K);
    expect(words(job)).toContain('14:05 – 16:05');
  });

  it('130 characters of allergy on a dropped-off child’s band', () => {
    const job = band('kids_wristband', { ...typical, supervisionMode: 'DROP-OFF', allergy: ALLERGY.slice(0, 130) });
    expect(job.layout.heightDots).toBeLessThanOrEqual(WINDOW);
    expect(job.overflow.some((note) => note.startsWith('content is'))).toBe(false);
    expect(words(job)).toContain('DROP-OFF');
    expect(qrOf(job).moduleDots).toBe(4);
    expect(decodeQrMatrix(qrOf(job).matrix)).toBe(CODE_K);
  });
});

describe('saved templates keep working (D8)', () => {
  /** A kids row as the db seed wrote it before SCRUM-1109: no key for any new line, the old toggles on. */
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
    const data = { ...typical, ...before1Dec };
    expect(words(band('kids_wristband', data, [savedKids]))).toEqual(words(band('kids_wristband', data, [])));
  });

  it('"Date and start–end time" off leaves out the day and the window; "Ticket plan" off leaves out the plan', () => {
    const noTime = { ...savedKids, fields: { ...savedKids.fields, startEndTime: false } };
    expect(words(band('kids_wristband', typical, [noTime]))).not.toContain('14:05 – 16:05');
    expect(words(band('kids_wristband', typical, [noTime]))).not.toContain('1 Dec');
    const noPlan = { ...savedKids, fields: { ...savedKids.fields, durationTime: false } };
    expect(words(band('kids_wristband', typical, [noPlan]))).not.toContain('2 Hours Play');
  });
});
