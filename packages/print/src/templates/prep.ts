/**
 * Kitchen and bar tickets.
 *
 * One builder for both, because the prototype has one shape for both: the
 * kitchen and bar templates carry identical field sets
 * (`catalogStore.ts:762-776`), the preview has one prep branch, and
 * `buildPrepTickets` (`lib/fnb.ts:213-235`) produces the same ticket with a
 * different title — `Kitchen` or `Bar` (`:204`). Splitting them here would mean
 * two copies of the same layout to keep in step.
 *
 * Routing is the caller's job and follows the effective prep station per line:
 * a per-item override, else the menu category's default; lines whose station is
 * `'none'` print nowhere and are dropped, and only stations with lines get a
 * ticket. The whole-order note prints on **both** tickets; item notes ride with
 * their own lines and so reach only the station that gets that item.
 *
 * SCRUM-1208 — THE SLIP A COOK READS FROM THE RAIL. The station as a black
 * band the width of the paper; the order's number and time large, and under
 * them the date, the till and who took it; who the order is for on a bold line
 * of its own; the allergy alert white on black right above the dishes; each
 * dish with its count in a column of its own, its name large and bold, every
 * option on a line of its own and its note aligned with the dish name; the order's note
 * in a ruled box; and at the foot how many dishes the slip carries, and Copy
 * on a reprint. Every new fact is an optional field of the document
 * (`PrepTicketData`): a document without them prints the same slip with those
 * lines left out.
 *
 * SCRUM-1208, second pass — the park's owner found the first slip too small
 * and too tight: the count of each dish is now the largest thing on the slip,
 * every part and every dish has real space around it (`PREP_GAP`), and a slip
 * is never shorter than `PREP_MIN_HEIGHT_DOTS`, so a one-drink order still
 * comes out as a slip a hand can take and a rail can hold.
 *
 * Prices never appear on a prep ticket.
 */

import type { Block, Cell, DeviceProfile, InlineRun, PrintDocument, TextStyle } from '../document';
import type { PrepLine, PrepTicketData } from './data';
import type { PrintTemplate, PrintTemplateType } from './model';
import { fieldOn } from './model';
import { fitLine } from './band';
import { measureText } from '../fonts/shape';
import { allergyText, divider, footerBlocks, headerBlocks, joinDot, space, text } from './common';

/**
 * SCRUM-1208 — the prep slip's own type, read at arm's length on the rail.
 * Sizes in dots at 203 dpi; a bold 34 is about 12 pt.
 */
export const PREP_SIZE = {
  /** KITCHEN / BAR, white on black. */
  station: 64,
  /** VOID / UPDATED, white on black (SCRUM-861). */
  variant: 44,
  /** The order's number and its time. */
  order: 52,
  /** The date, the till and who took it, under the order line. */
  meta: 24,
  /** "BIRTHDAY PARTY" on a party's slip. */
  heading: 32,
  /** A party's room and children, a void's "voided by". */
  detail: 28,
  readyBy: 44,
  /** "For ZZ TEST Child". */
  holder: 34,
  /** "Band PI1-8NJZGF", on the line under it. */
  band: 30,
  allergy: 30,
  /** How many of the dish: the largest thing on the slip. */
  qty: 76,
  /** A count of three digits or more, so it still fits its column. */
  qtyLong: 56,
  dish: 46,
  option: 32,
  note: 28,
  /** A serving group's heading (SCRUM-1051). */
  group: 28,
  orderNote: 28,
  foot: 28,
  small: 24,
} as const;

/** The slip's vertical spacing, in dots at 203 dpi (8 dots is 1 mm). */
export const PREP_GAP = {
  /** Between the slip's parts: the band, the order line, who it is for, the dishes, the notes, the foot. */
  section: 18,
  /** Above and below the rule between two dishes. */
  dish: 16,
  /** Between a dish and its first option, and between two options. */
  option: 8,
  /** Above a dish's own note. */
  note: 10,
  /** Inside a black band or strip, around its words. */
  band: 14,
  /** The paper's side margin. */
  side: 14,
} as const;

/** A slip's shortest length: 100 mm of paper before the feed to the cutter. */
export const PREP_MIN_HEIGHT_DOTS = 800;

const bold = (sizeDots: number): TextStyle => ({ sizeDots, weight: 'bold' });
const regular = (sizeDots: number): TextStyle => ({ sizeDots, weight: 'regular' });

/** The count's column at the left of a dish: wide enough for "10×" at the count's size ("100×" prints smaller). */
const QTY_DOTS = Math.round(PREP_SIZE.qty * 1.76);

/**
 * The drop from a row's top to a smaller text's baseline, so it sits on the
 * baseline of a larger one beside it: the difference of their ascents, each
 * the layout's 0.72 of the size rounded as the layout rounds it.
 */
const dropTo = (larger: number, smaller: number) => Math.round(larger * 0.72) - Math.round(smaller * 0.72);

/** A dish's name sits on its count's baseline: the count is the taller of the two. */
const DISH_DROP_DOTS = dropTo(PREP_SIZE.qty, PREP_SIZE.dish);

/** A three-digit count, printed smaller, sits on the same baseline as a full-size one. */
const QTY_LONG_DROP_DOTS = dropTo(PREP_SIZE.qty, PREP_SIZE.qtyLong);

/**
 * SCRUM-1051 — the column a serving time ("13:00") takes at the right of its
 * row above a group or a timed dish: room for five bold digits with some to spare.
 */
const SERVING_TIME_DOTS = Math.round(PREP_SIZE.dish * 3.3);

export interface PrepInput {
  template?: PrintTemplate;
  type: Extract<PrintTemplateType, 'kitchen_ticket' | 'bar_ticket'>;
  data: PrepTicketData;
  device: DeviceProfile;
}

/** SCRUM-861 — the word a void or updated slip is banded with. */
const SLIP_WORD: Record<NonNullable<PrepTicketData['variant']>, string> = {
  void: 'VOID',
  updated: 'UPDATED',
};

/** SCRUM-1208 — the station's word on its band. */
const STATION_WORD: Record<PrepInput['type'], string> = {
  kitchen_ticket: 'KITCHEN',
  bar_ticket: 'BAR',
};

/** SCRUM-1208 — the words for an order taken on no wristband. */
export const PREP_GUEST_ORDER = 'Guest order, no wristband';

/** A white-on-black band the width of the paper, its word centred. */
function band(word: string, sizeDots: number, tracking: number, padDots: number): Block {
  return {
    k: 'invert',
    padDots,
    children: [text(word, { sizeDots, weight: 'bold', tracking }, 'center')],
  };
}

/**
 * A dish's options as lines: the line's own list, when the document carries it
 * with the plain name beside it. Without the plain name the options are
 * already in `name`, and printing them again would say them twice.
 */
function optionsOf(line: PrepLine): string[] {
  if (!line.dishName?.trim()) return [];
  return (line.options ?? []).map((o) => o.trim()).filter((o) => o.length > 0);
}

/** The dish's name: the plain name beside its options, else the name as sent (options folded in). */
function dishNameOf(line: PrepLine): string {
  return optionsOf(line).length > 0 ? line.dishName!.trim() : line.name;
}

/** A row in the dish's own column: the count's column left empty, so it lines up under the name. */
function underDish(runs: InlineRun[], style: TextStyle, hasQtyColumn: boolean, qtyWidth: number): Block {
  if (!hasQtyColumn) return { k: 'text', align: 'left', style, runs };
  return {
    k: 'columns',
    gapDots: 12,
    cells: [
      { runs: [{ text: '' }], align: 'left', style, widthDots: qtyWidth },
      { runs, align: 'left', style, flex: 1 },
    ],
  };
}

/**
 * SCRUM-1051 — a serving time's own small row: a group's name at the left (or
 * nothing, above a dish timed on its own) and the time at the right.
 */
function timeRow(name: string, time: string): Block {
  return {
    k: 'columns',
    gapDots: 8,
    cells: [
      { runs: [{ text: name }], align: 'left', style: bold(PREP_SIZE.group), flex: 1 },
      { runs: [{ text: time }], align: 'right', style: bold(PREP_SIZE.group), widthDots: SERVING_TIME_DOTS },
    ],
  };
}

export function buildPrepTicket({ template, type, data, device }: PrepInput): PrintDocument {
  // The template's own logo and header text, as before; the slip's title is
  // the station band below (a box released before SCRUM-1208 prints `title`).
  const blocks: Block[] = data.checkCopy ? [band('CHECK COPY', PREP_SIZE.variant, 4, PREP_GAP.band)] : [];
  if (!data.saleOrder) blocks.push(...headerBlocks(template));

  // SCRUM-861 — a void or updated slip wears its word as a white-on-black
  // band the width of the paper, before anything else: a cook reading the
  // ticket from the rail must see it is not an order before the dishes.
  if (data.variant) {
    blocks.push(space(4));
    blocks.push(band(SLIP_WORD[data.variant], PREP_SIZE.variant, 4, PREP_GAP.band));
    blocks.push(space(PREP_GAP.section));
  }

  // SCRUM-1208 — the station, unmissable.
  const saleOrder = data.saleOrder;
  const qtyWidth = saleOrder ? 86 : QTY_DOTS;
  blocks.push(saleOrder
    ? text(type === 'bar_ticket' ? 'Bar' : 'Kitchen', regular(PREP_SIZE.heading), 'center')
    : band(STATION_WORD[type], PREP_SIZE.station, 8, PREP_GAP.band));
  blocks.push(space(PREP_GAP.section));

  if (saleOrder?.pickupCode) {
    const cells: Cell[] = [
      { runs: [{ text: 'Pickup code:' }], align: 'left', style: regular(24), widthDots: 145, offsetDots: 10 },
    ];
    const badgeWidth = data.takeaway ? 132 : 0;
    const codeWidth = device.widthDots - 2 * PREP_GAP.side - 145 - badgeWidth - (data.takeaway ? 16 : 8);
    const codeStyle = fitLine(saleOrder.pickupCode, { from: 44, to: 12, weight: 'bold' }, codeWidth).style;
    cells.push({ runs: [{ text: saleOrder.pickupCode }], align: 'left', style: codeStyle, widthDots: Math.min(codeWidth, Math.ceil(measureText(saleOrder.pickupCode, codeStyle))) });
    if (data.takeaway) {
      cells.push({ runs: [{ text: 'TAKEAWAY' }], align: 'center', style: bold(20), widthDots: badgeWidth, invertPaddingDots: 5 });
    }
    blocks.push({ k: 'rule', style: 'solid', thicknessDots: 1 }, space(12),
      { k: 'columns', gapDots: 8, cells }, space(12), { k: 'rule', style: 'solid', thicknessDots: 1 });
  } else if (!saleOrder && data.takeaway) {
    const label = `TAKEAWAY - #${data.orderRef}`;
    const width = device.widthDots - 2 * (PREP_GAP.side + PREP_GAP.band);
    const fitted = fitLine(label, { from: PREP_SIZE.variant, to: 16, weight: 'bold' }, width);
    blocks.push({ k: 'invert', padDots: PREP_GAP.band, children: [text(label, fitted.style, 'center')] });
    blocks.push(space(PREP_GAP.section));
  }

  // SCRUM-805 — a party's slip says so first.
  if (data.heading) {
    blocks.push(text(data.heading.toUpperCase(), bold(PREP_SIZE.heading)));
    blocks.push(space(PREP_GAP.option));
  }

  // On a party's slip this row is the party's name and when it printed — the
  // slip's own header — so it prints whatever the order-ref toggle says; a
  // void or updated slip must name the order it corrects, so it prints too.
  if (saleOrder && (data.variant || fieldOn(template, type, 'orderRefTime'))) {
    blocks.push(space(PREP_GAP.option), text(`Order time: ${joinDot([data.date, data.time])}`, regular(PREP_SIZE.meta)));
    if (saleOrder.number) blocks.push(text(`Order number: ${saleOrder.number}`, regular(PREP_SIZE.meta)));
    if (data.takenBy) blocks.push(text(`Taken by: ${data.takenBy}`, regular(PREP_SIZE.meta)));
    if (data.till) blocks.push(text(data.till, regular(PREP_SIZE.meta)));
  } else if (data.heading || data.variant || fieldOn(template, type, 'orderRefTime')) {
    const orderRef = data.heading ? data.orderRef : `#${data.orderRef}`;
    const timeWidth = Math.round(PREP_SIZE.order * 3.2);
    const orderStyle = data.takeaway
      ? fitLine(orderRef, { from: PREP_SIZE.order, to: 16, weight: 'bold' }, device.widthDots - PREP_GAP.side * 2 - timeWidth - 8).style
      : bold(PREP_SIZE.order);
    blocks.push({
      k: 'columns',
      gapDots: 8,
      cells: [
        {
          // A party's slip names the party here, not an order number.
          runs: [{ text: orderRef }],
          align: 'left',
          style: orderStyle,
          flex: 1,
        },
        {
          runs: [{ text: data.time }],
          align: 'right',
          style: bold(PREP_SIZE.order),
          widthDots: timeWidth,
        },
      ],
    });
    // SCRUM-1208 — the day, the till it was rung up on and who took it.
    const meta = joinDot([data.date, data.till, data.takenBy ? `Taken by ${data.takenBy}` : undefined]);
    if (meta) {
      blocks.push(space(PREP_GAP.option));
      blocks.push(text(meta, regular(PREP_SIZE.meta)));
    }
  }

  // SCRUM-805 — the party's room and children, then READY BY (or, when the
  // kitchen plan has no kids' food time, the note in its place), before the
  // lines, so the kitchen reads when it is due before what it is.
  for (const line of data.details ?? []) {
    blocks.push(space(PREP_GAP.option));
    blocks.push(text(line, regular(PREP_SIZE.detail)));
  }
  if (data.readyBy) {
    blocks.push(space(PREP_GAP.note));
    blocks.push(text(`READY BY ${data.readyBy}`, bold(PREP_SIZE.readyBy)));
  } else if (data.readyByNote) {
    blocks.push(space(PREP_GAP.note));
    blocks.push(text(data.readyByNote, regular(PREP_SIZE.small)));
  }

  // SCRUM-1208 — who the order is for, on a bold line of its own: the guest
  // and their band's short code, or that it was taken on no wristband.
  if (fieldOn(template, type, 'holderName')) {
    const holder = data.holderName?.trim();
    const forLine = holder ? `For ${holder}` : data.guestOrder ? PREP_GUEST_ORDER : null;
    if (forLine) {
      blocks.push(space(PREP_GAP.section));
      blocks.push(text(forLine, bold(PREP_SIZE.holder)));
      // The band's code on a line of its own, so it is never broken in two.
      if (holder && data.bandCode) {
        blocks.push(space(PREP_GAP.option));
        blocks.push(text(`Band ${data.bandCode}`, bold(PREP_SIZE.band)));
      }
    }
  }

  // "Each prep ticket carries the band's allergy alert so prep staff see it
  // too. The real local print agent always includes the allergy line."
  // (`printRouting.tsx:171-172`) — white on black, right above the dishes.
  if (fieldOn(template, type, 'allergyLine') && data.allergiesMedical) {
    const alert = allergyText(data.allergiesMedical, data.holderName).replace(/^\s*⚠\s*/u, '');
    blocks.push(space(PREP_GAP.section));
    blocks.push({
      k: 'invert',
      padDots: PREP_GAP.band,
      children: [
        { k: 'warning', sizeDots: PREP_SIZE.allergy, runs: [{ text: alert }], style: bold(PREP_SIZE.allergy) },
      ],
    });
  }

  const itemized = fieldOn(template, type, 'itemizedLines') && data.lines.length > 0;
  const showNotes = fieldOn(template, type, 'orderNotes');
  if (itemized) {
    blocks.push(space(PREP_GAP.section));
    blocks.push({ k: 'rule', style: 'solid', thicknessDots: 3 });
    if (saleOrder) {
      blocks.push({ k: 'columns', gapDots: 12, cells: [
        { runs: [{ text: 'QTY' }], align: 'left', style: regular(22), widthDots: qtyWidth },
        { runs: [{ text: 'ITEM' }], align: 'left', style: regular(22), flex: 1 },
      ] }, divider());
    }
    // SCRUM-1051 — the group heading the previous line printed under, so lines
    // of one group at one time share one heading and a new group gets its own.
    let heading: string | null = null;
    data.lines.forEach((line, index) => {
      const group = line.time && line.group ? `${line.group}\u0000${line.time}` : null;
      if (index > 0 && !(group && group !== heading)) {
        blocks.push(space(PREP_GAP.dish));
        blocks.push(divider());
      }
      if (group && group !== heading) {
        if (index > 0) {
          blocks.push(space(PREP_GAP.dish));
          blocks.push({ k: 'rule', style: 'solid', thicknessDots: 1 });
        }
        blocks.push(space(PREP_GAP.note));
        blocks.push(timeRow(line.group!, line.time!));
      }
      heading = group;
      // A dish with a time of its own and no group: the time on a small row of
      // its own above the dish, drawn as a group's heading with no name, so the
      // dish keeps the full width beside its count.
      if (line.time && !line.group) {
        blocks.push(space(PREP_GAP.note));
        blocks.push(timeRow('', line.time));
      }

      const hasQty = line.qty !== undefined;
      const cells: Cell[] = [];
      if (hasQty) {
        const long = String(line.qty).length >= 3;
        cells.push({
          runs: [{ text: `${line.qty}×` }],
          align: 'left',
          style: saleOrder ? regular(long ? 26 : 36) : bold(long ? PREP_SIZE.qtyLong : PREP_SIZE.qty),
          widthDots: qtyWidth,
          offsetDots: long && !saleOrder ? QTY_LONG_DROP_DOTS : 0,
        });
      }
      const drop = hasQty && !saleOrder ? DISH_DROP_DOTS : 0;
      cells.push({ runs: [{ text: dishNameOf(line) }], align: 'left', style: saleOrder ? regular(36) : bold(PREP_SIZE.dish), flex: 1, offsetDots: drop });
      blocks.push(space(PREP_GAP.dish));
      blocks.push({ k: 'columns', gapDots: 12, cells });

      // SCRUM-1208 — every option of the dish on a line of its own, bold.
      for (const option of optionsOf(line)) {
        blocks.push(space(PREP_GAP.option));
        blocks.push(underDish([{ text: `- ${option}` }], bold(PREP_SIZE.option), hasQty, qtyWidth));
      }

      // Item instructions start under the name, including each wrapped line.
      if (line.note && showNotes) {
        const rows = line.note.split('\n').map((r) => r.trim()).filter((r) => r.length > 0);
        if (rows.length > 0) {
          blocks.push(space(PREP_GAP.note));
          rows.forEach((row, index) => {
            const label = index === 0 ? `${saleOrder ? 'Note' : 'NOTE'}: ${row}` : row;
            blocks.push(underDish([{ text: label }], saleOrder ? regular(PREP_SIZE.note) : bold(PREP_SIZE.note), hasQty, qtyWidth));
          });
        }
      }
    });
  }

  // SCRUM-1208 — the order's note in a ruled box.
  if (showNotes && data.orderNote?.trim()) {
    blocks.push(space(PREP_GAP.section));
    blocks.push({
      k: 'frame',
      border: 'box',
      padDots: 12,
      children: [
        {
          k: 'text',
          align: 'left',
          style: bold(PREP_SIZE.orderNote),
          runs: [{ text: `ORDER NOTE: ${data.orderNote.trim()}` }],
        },
      ],
    });
  }

  // SCRUM-1208 — the foot: how many dishes this slip carries, and Copy on a reprint.
  if (itemized || data.copy) {
    const count = data.lines.reduce((sum, l) => sum + (l.qty ?? 1), 0);
    blocks.push(space(PREP_GAP.section));
    blocks.push({ k: 'rule', style: 'solid', thicknessDots: 3 });
    blocks.push(space(PREP_GAP.note));
    blocks.push({
      k: 'columns',
      gapDots: 8,
      cells: [
        {
          runs: [{ text: itemized ? `${count} ${count === 1 ? 'item' : 'items'}` : '' }],
          align: 'left',
          style: bold(PREP_SIZE.foot),
          flex: 1,
        },
        { runs: [{ text: data.copy ? 'COPY' : '' }], align: 'right', style: bold(PREP_SIZE.foot), flex: 1 },
      ],
    });
  }

  blocks.push(...footerBlocks(template));

  return {
    media: { kind: 'receipt', widthDots: device.widthDots, dpi: 203, minHeightDots: PREP_MIN_HEIGHT_DOTS },
    paddingDots: PREP_GAP.side,
    blocks,
    finish: { feedDots: 96, cut: 'partial' },
  };
}
