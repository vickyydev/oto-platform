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
 * option on a line of its own and its note in a black strip; the order's note
 * in a ruled box; and at the foot how many dishes the slip carries, and Copy
 * on a reprint. Every new fact is an optional field of the document
 * (`PrepTicketData`): a document without them prints the same slip with those
 * lines left out.
 *
 * Prices never appear on a prep ticket.
 */

import type { Block, Cell, DeviceProfile, InlineRun, PrintDocument, TextStyle } from '../document';
import type { PrepLine, PrepTicketData } from './data';
import type { PrintTemplate, PrintTemplateType } from './model';
import { fieldOn } from './model';
import { allergyText, divider, footerBlocks, headerBlocks, joinDot, space, text } from './common';

/**
 * SCRUM-1208 — the prep slip's own type, read at arm's length on the rail.
 * Sizes in dots at 203 dpi; a bold 34 is about 12 pt.
 */
export const PREP_SIZE = {
  /** KITCHEN / BAR, white on black. */
  station: 56,
  /** VOID / UPDATED, white on black (SCRUM-861, unchanged). */
  variant: 40,
  /** The order's number and its time. */
  order: 48,
  /** The date, the till and who took it, under the order line. */
  meta: 22,
  /** "BIRTHDAY PARTY" on a party's slip. */
  heading: 30,
  /** A party's room and children, a void's "voided by". */
  detail: 26,
  readyBy: 40,
  /** "For ZZ TEST Child · band PI1-8NJZGF". */
  holder: 30,
  allergy: 28,
  qty: 44,
  dish: 34,
  option: 28,
  note: 26,
  /** A serving group's heading (SCRUM-1051). */
  group: 26,
  orderNote: 26,
  foot: 26,
  small: 22,
} as const;

const bold = (sizeDots: number): TextStyle => ({ sizeDots, weight: 'bold' });
const regular = (sizeDots: number): TextStyle => ({ sizeDots, weight: 'regular' });

/** The count's column at the left of a dish: "10×" at the count's size, with room to spare. */
const QTY_DOTS = Math.round(PREP_SIZE.qty * 2.3);

/**
 * SCRUM-1051 — the column a serving time ("13:00") takes at the right of a
 * dish or a group heading: wide enough for five bold digits at the dish's
 * size, so a long dish name wraps inside its own column and never under the time.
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
function underDish(runs: InlineRun[], style: TextStyle, hasQtyColumn: boolean): Block {
  if (!hasQtyColumn) return { k: 'text', align: 'left', style, runs };
  return {
    k: 'columns',
    gapDots: 8,
    cells: [
      { runs: [{ text: '' }], align: 'left', style, widthDots: QTY_DOTS },
      { runs, align: 'left', style, flex: 1 },
    ],
  };
}

export function buildPrepTicket({ template, type, data, device }: PrepInput): PrintDocument {
  // The template's own logo and header text, as before; the slip's title is
  // the station band below (a box released before SCRUM-1208 prints `title`).
  const blocks: Block[] = [...headerBlocks(template)];

  // SCRUM-861 — a void or updated slip wears its word as a white-on-black
  // band the width of the paper, before anything else: a cook reading the
  // ticket from the rail must see it is not an order before the dishes.
  if (data.variant) {
    blocks.push(space(4));
    blocks.push(band(SLIP_WORD[data.variant], PREP_SIZE.variant, 4, 8));
    blocks.push(space(10));
  }

  // SCRUM-1208 — the station, unmissable.
  blocks.push(band(STATION_WORD[type], PREP_SIZE.station, 8, 10));
  blocks.push(space(4));

  // SCRUM-805 — a party's slip says so first.
  if (data.heading) {
    blocks.push(space(4));
    blocks.push(text(data.heading.toUpperCase(), bold(PREP_SIZE.heading)));
  }

  // On a party's slip this row is the party's name and when it printed — the
  // slip's own header — so it prints whatever the order-ref toggle says; a
  // void or updated slip must name the order it corrects, so it prints too.
  if (data.heading || data.variant || fieldOn(template, type, 'orderRefTime')) {
    blocks.push(space(4));
    blocks.push({
      k: 'columns',
      gapDots: 8,
      cells: [
        {
          // A party's slip names the party here, not an order number.
          runs: [{ text: data.heading ? data.orderRef : `#${data.orderRef}` }],
          align: 'left',
          style: bold(PREP_SIZE.order),
          flex: 1,
        },
        {
          runs: [{ text: data.time }],
          align: 'right',
          style: bold(PREP_SIZE.order),
          widthDots: Math.round(PREP_SIZE.order * 3.2),
        },
      ],
    });
    // SCRUM-1208 — the day, the till it was rung up on and who took it.
    const meta = joinDot([data.date, data.till, data.takenBy ? `Taken by ${data.takenBy}` : undefined]);
    if (meta) blocks.push(text(meta, regular(PREP_SIZE.meta)));
  }

  // SCRUM-805 — the party's room and children, then READY BY (or, when the
  // kitchen plan has no kids' food time, the note in its place), before the
  // lines, so the kitchen reads when it is due before what it is.
  for (const line of data.details ?? []) blocks.push(text(line, regular(PREP_SIZE.detail)));
  if (data.readyBy) {
    blocks.push(space(2));
    blocks.push(text(`READY BY ${data.readyBy}`, bold(PREP_SIZE.readyBy)));
  } else if (data.readyByNote) {
    blocks.push(space(2));
    blocks.push(text(data.readyByNote, regular(PREP_SIZE.small)));
  }

  // SCRUM-1208 — who the order is for, on a bold line of its own: the guest
  // and their band's short code, or that it was taken on no wristband.
  if (fieldOn(template, type, 'holderName')) {
    const holder = data.holderName?.trim();
    const forLine = holder
      ? `For ${holder}${data.bandCode ? ` · band ${data.bandCode}` : ''}`
      : data.guestOrder
        ? PREP_GUEST_ORDER
        : null;
    if (forLine) {
      blocks.push(space(4));
      blocks.push(text(forLine, bold(PREP_SIZE.holder)));
    }
  }

  // "Each prep ticket carries the band's allergy alert so prep staff see it
  // too. The real local print agent always includes the allergy line."
  // (`printRouting.tsx:171-172`) — white on black, right above the dishes.
  if (fieldOn(template, type, 'allergyLine') && data.allergiesMedical) {
    const alert = allergyText(data.allergiesMedical, data.holderName).replace(/^\s*⚠\s*/u, '');
    blocks.push(space(4));
    blocks.push({
      k: 'invert',
      padDots: 8,
      children: [
        { k: 'warning', sizeDots: PREP_SIZE.allergy, runs: [{ text: alert }], style: bold(PREP_SIZE.allergy) },
      ],
    });
  }

  const itemized = fieldOn(template, type, 'itemizedLines') && data.lines.length > 0;
  const showNotes = fieldOn(template, type, 'orderNotes');
  if (itemized) {
    blocks.push(space(2));
    blocks.push({ k: 'rule', style: 'solid', thicknessDots: 2 });
    // SCRUM-1051 — the group heading the previous line printed under, so lines
    // of one group at one time share one heading and a new group gets its own.
    let heading: string | null = null;
    data.lines.forEach((line, index) => {
      const group = line.time && line.group ? `${line.group}\u0000${line.time}` : null;
      if (index > 0 && !(group && group !== heading)) {
        blocks.push(space(2));
        blocks.push(divider());
      }
      if (group && group !== heading) {
        if (index > 0) blocks.push({ k: 'rule', style: 'solid', thicknessDots: 1 });
        blocks.push({
          k: 'columns',
          gapDots: 8,
          cells: [
            { runs: [{ text: line.group! }], align: 'left', style: bold(PREP_SIZE.group), flex: 1 },
            { runs: [{ text: line.time! }], align: 'right', style: bold(PREP_SIZE.group), widthDots: SERVING_TIME_DOTS },
          ],
        });
      }
      heading = group;

      const hasQty = line.qty !== undefined;
      const cells: Cell[] = [];
      if (hasQty) {
        cells.push({ runs: [{ text: `${line.qty}×` }], align: 'left', style: bold(PREP_SIZE.qty), widthDots: QTY_DOTS });
      }
      cells.push({ runs: [{ text: dishNameOf(line) }], align: 'left', style: bold(PREP_SIZE.dish), flex: 1 });
      // A dish with a time of its own and no group: the time beside it.
      if (line.time && !line.group) {
        cells.push({ runs: [{ text: line.time }], align: 'right', style: bold(PREP_SIZE.dish), widthDots: SERVING_TIME_DOTS });
      }
      blocks.push(space(4));
      blocks.push({ k: 'columns', gapDots: 8, cells });

      // SCRUM-1208 — every option of the dish on a line of its own, bold.
      for (const option of optionsOf(line)) {
        blocks.push(underDish([{ text: `- ${option}` }], bold(PREP_SIZE.option), hasQty));
      }

      // The dish's own note in a black strip, so it cannot be missed.
      if (line.note && showNotes) {
        const rows = line.note.split('\n').map((r) => r.trim()).filter((r) => r.length > 0);
        if (rows.length > 0) {
          blocks.push(space(2));
          blocks.push({
            k: 'invert',
            inline: true,
            padDots: 4,
            children: rows.map((row, i) => text(i === 0 ? `NOTE: ${row}` : row, bold(PREP_SIZE.note))),
          });
        }
      }
    });
  }

  // SCRUM-1208 — the order's note in a ruled box.
  if (showNotes && data.orderNote?.trim()) {
    blocks.push(space(4));
    blocks.push({
      k: 'frame',
      border: 'box',
      padDots: 8,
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
    blocks.push({ k: 'rule', style: 'solid', thicknessDots: 2 });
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
    media: { kind: 'receipt', widthDots: device.widthDots, dpi: 203 },
    paddingDots: 8,
    blocks,
    finish: { feedDots: 96, cut: 'partial' },
  };
}
