/**
 * Kids and adult wristbands.
 *
 * One builder for both, because the prototype has one wristband branch
 * (`PrintTemplatePreview.tsx:34-98`) and the two types differ only in their
 * applicable fields: the adult template has no `allergyLine` at all.
 *
 * No logo and no header, ever: the OTO mark is pre-printed on the band stock
 * (`PrintTemplatePreview.tsx:46-47`), and the editor hides those controls for
 * band types (`TemplateEditor.tsx:29-32`). Footer text *is* editable for a band
 * but the preview never draws it — an inconsistency carried over rather than
 * quietly fixed, because fixing it would change what the park sees printed.
 *
 * THE LAYOUT IS THE OWNER'S OF 1 DECEMBER 2026 (SCRUM-1109), asked for at the
 * park after the first real bands printed: "K or A along with the timings and
 * QR … ticket plan, time, more details in a formatted way". Top to bottom,
 * centred so every line sits over the QR:
 *
 *   - a K or an A in a black block, readable from a metre away — not a template
 *     toggle: which band a guest is wearing is never optional;
 *   - the ticket plan, the day, and the play window on its OWN line;
 *   - the safety lines: the care badge, the allergy box, party and diet;
 *   - the QR, the short code and SCAN. The short code is the band's only
 *     reference.
 *
 * NO NAME AND NO NUMBER (the owner, the same evening, after seeing the
 * previews: "remove the name and nanny name an tel number"). No band prints
 * the child's, the member's or the party's name, a receipt number in a name's
 * place, the nanny's name or the adult's phone number, whatever a document
 * carries. That reverses SCRUM-762 (the adult's number on the kids band) on
 * his word. The care badge (DROP-OFF, NANNY) stays: he named the nanny's name,
 * not the badge. A document queued on a box's disk before this still carries
 * `holderName`, `assignedNannyName` and `guardianPhone`; nothing here reads
 * them.
 *
 * Every one-line value — the plan, the day, the time — goes through `fitLine`,
 * which shrinks it to the column and, at its smallest size, shortens it with
 * an ellipsis. It is never handed to the wrapper: the time used to be "2 hours
 * · valid until 16:05" on one 18-dot line, 222 dots on a 188-dot column, and
 * broke at a space (SCRUM-1108).
 *
 * The new lines ride the toggles a saved template already has, because the box
 * reads templates with a strict schema and would drop a row carrying a key it
 * does not know: the plan on `durationTime`, the day and the time on
 * `startEndTime`.
 *
 * The scan mark: the prototype chose a 1D barcode — "a thin band suits a
 * barcode far better than a square QR" (`components/till/Barcode.tsx:2-6`) —
 * but the signed band code is a station-prefixed ULID plus an HMAC (D4) and
 * does not fit a 1D strip at a scannable module width. So the QR is primary
 * and the short human-readable code goes underneath. On a band wide enough for
 * two dots per module that short code is also printed as Code 128; on a 25 mm
 * band it is text only, because a one-dot narrow bar will not read reliably.
 */

import type { Block, DeviceProfile, PrintDocument, TextStyle } from '../document';
import type { FontWeight } from '../fonts/stack';
import { layoutDocument } from '../layout/layout';
import { measureText } from '../fonts/shape';
import type { BandData } from './data';
import type { PrintTemplate, PrintTemplateType, TemplateFieldKey } from './model';
import { fieldOn } from './model';
import { SIZE, allergyBlock, bodyBold, space, text } from './common';

export type BandType = Extract<PrintTemplateType, 'kids_wristband' | 'adult_wristband'>;

export interface BandInput {
  template?: PrintTemplate;
  type: BandType;
  data: BandData;
  device: DeviceProfile;
}

/** Below this the Code 128 narrow bar would be one dot, which will not scan. */
const MIN_BARCODE_MODULE_DOTS = 2;

/** Side margin, each side: the 25 mm band keeps 188 of its 200 dots for content. */
const PADDING_DOTS = 6;

/** The letter in the block at the top, and the white above and below it inside the block. */
interface MarkSize {
  sizeDots: number;
  padTop: number;
  padBottom: number;
}

/**
 * 80 dots is a 7 mm capital. The compact one, 48 dots, is what a band too long
 * for its window gets once its party, diet, plan and day are gone (D6): still a
 * K or an A in a black block across the band, about 35 dots shorter.
 */
export const BAND_MARK: Record<'full' | 'compact', MarkSize> = {
  full: { sizeDots: 80, padTop: 8, padBottom: 6 },
  compact: { sizeDots: 48, padTop: 4, padBottom: 2 },
};

/** A one-line value's sizes: the size it wants, and the smallest it may shrink to. */
interface LineSize {
  from: number;
  to: number;
  weight: FontWeight;
}

export const BAND_LINE: Record<'plan' | 'date' | 'time' | 'meta', LineSize> = {
  plan: { from: 20, to: 16, weight: 'regular' },
  date: { from: 20, to: 16, weight: 'regular' },
  time: { from: 28, to: 16, weight: 'bold' },
  /** Party and diet. */
  meta: { from: 18, to: 16, weight: 'regular' },
};

/**
 * White under the mark and between the groups — when, the safety lines, the
 * scan mark. The tight set is the last thing a band too long for its window
 * gives up (D6).
 */
export const BAND_GAP: Record<'full' | 'tight', { underMark: number; section: number }> = {
  full: { underMark: 8, section: 10 },
  tight: { underMark: 4, section: 4 },
};

/**
 * One line, never two: the largest size from `from` down to `to` (two dots a
 * step) at which `value` fits `widthDots`, and at `to`, the longest start of
 * it that fits with an ellipsis after it. Measured with the shaper the layout
 * wraps with, so a line this passes is a line the layout leaves whole.
 */
export function fitLine(
  value: string,
  size: LineSize,
  widthDots: number,
): { text: string; style: TextStyle; shortened: boolean } {
  for (let s = size.from; s >= size.to; s -= 2) {
    const style: TextStyle = { sizeDots: s, weight: size.weight };
    if (measureText(value, style) <= widthDots) return { text: value, style, shortened: false };
  }
  const style: TextStyle = { sizeDots: size.to, weight: size.weight };
  const chars = [...value];
  let lo = 0;
  let hi = chars.length;
  // The longest prefix whose "prefix…" fits; 0 characters leaves the ellipsis alone.
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const candidate = `${chars.slice(0, mid).join('').trimEnd()}…`;
    if (measureText(candidate, style) <= widthDots) lo = mid;
    else hi = mid - 1;
  }
  return { text: `${chars.slice(0, lo).join('').trimEnd()}…`, style, shortened: true };
}

/**
 * What a band too long for its window gives up, in this order (D6): party and
 * diet, the plan, the day, the mark's size, then the white between groups.
 * Never the mark itself, the time, the safety lines or the QR.
 */
interface Keep {
  partyAndDiet: boolean;
  plan: boolean;
  date: boolean;
  fullMark: boolean;
  fullGaps: boolean;
}

export function buildBand({ template, type, data, device }: BandInput): PrintDocument {
  const width = device.widthDots;
  const contentWidth = width - PADDING_DOTS * 2;
  const on = (key: TemplateFieldKey) => fieldOn(template, type, key);

  // The printable height: the white window where the stock has one — a
  // pre-printed band is white for only part of its length — and the whole band
  // otherwise. The printer still feeds `lengthMm` to the next band; the
  // emitter's `REFERENCE` puts this window where it is.
  const media = device.media;
  const heightDots = media ? Math.round((media.printLengthMm ?? media.lengthMm) * 8) : undefined;

  const line = (value: string, size: LineSize): Block => {
    const fitted = fitLine(value, size, contentWidth);
    return text(fitted.text, fitted.style, 'center');
  };

  // A document from a renderer that knows these lines carries at least one of
  // them; one queued before (on a box's disk, from an older platform) carries
  // none, and its old fields are drawn in this layout instead.
  const current = data.plan !== undefined || data.date !== undefined || data.timeRange !== undefined;
  const planLines = current
    ? data.plan?.trim()
      ? [data.plan.trim()]
      : []
    : (data.duration ?? '')
        .split(' · ')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
  const time = (data.timeRange ?? data.startEndTime)?.trim();
  const date = data.date?.trim();
  const printed = data.printedTime?.trim();
  const party = data.partyName?.trim();
  const diet = data.dietaryRequirement?.trim();
  // An event band's plan is the event's title, which is also its party line.
  const partyLine = party && !(on('durationTime') && planLines.includes(party)) ? party : undefined;

  const compose = (keep: Keep): Block[] => {
    const blocks: Block[] = [];
    const gap = keep.fullGaps ? BAND_GAP.full : BAND_GAP.tight;
    const mark = keep.fullMark ? BAND_MARK.full : BAND_MARK.compact;

    // D1 — the K or the A, white on black across the band.
    blocks.push({
      k: 'invert',
      padDots: 0,
      children: [
        space(mark.padTop),
        text(type === 'kids_wristband' ? 'K' : 'A', { sizeDots: mark.sizeDots, weight: 'bold' }, 'center'),
        space(mark.padBottom),
      ],
    });

    const when: Block[] = [];
    if (keep.plan && on('durationTime')) {
      for (const plan of planLines) when.push(line(plan, BAND_LINE.plan));
    }
    if (on('startEndTime')) {
      const stamp = (keep.date && date) || printed;
      if (stamp) when.push(line(stamp, BAND_LINE.date));
      if (time) when.push(line(time, BAND_LINE.time));
    }
    if (when.length > 0) {
      blocks.push(space(gap.underMark));
      blocks.push(...when);
    }

    const safety: Block[] = [];
    if (on('supervisionBadge') && data.supervisionMode) {
      safety.push({
        k: 'invert',
        inline: true,
        padDots: 3,
        children: [
          text(data.supervisionMode, { sizeDots: SIZE.bandBody, weight: 'bold', tracking: 2 }, 'center'),
        ],
      });
    }
    // Applicable on the kids band only; `fieldOn` returns false for the adult
    // type because the field is not in its APPLICABLE_FIELDS list.
    if (on('allergyLine') && data.allergy) {
      safety.push(allergyBlock(`ALLERGY: ${data.allergy}`));
    }
    // Each on a line of its own: joined, a long party name left its " ·" at
    // the end of one line and the diet alone on the next.
    if (keep.partyAndDiet) {
      if (on('partyName') && partyLine) safety.push(line(partyLine, BAND_LINE.meta));
      if (on('dietaryRequirement') && diet) safety.push(line(diet, BAND_LINE.meta));
    }
    if (safety.length > 0) {
      blocks.push(space(gap.section));
      blocks.push(...safety);
    }

    if (on('qr') && data.bandCode) {
      blocks.push(space(gap.section));
      blocks.push({
        k: 'qr',
        value: data.bandCode,
        // 4 dots per module is 0.5 mm, comfortably above what a phone camera or
        // the Zebra needs. Nothing on the band is worth shrinking it for: the
        // fit below gives up text and white first (D6). The layout reduces it
        // only if the band is too narrow, and says so in `overflow`.
        moduleDots: 4,
        ecc: 'M',
        align: 'center',
      });
      if (data.shortCode) {
        const moduleDots = Math.floor(width / codeWidthModules(data.shortCode));
        if (moduleDots >= MIN_BARCODE_MODULE_DOTS) {
          blocks.push({
            k: 'barcode',
            symbology: 'code128',
            value: data.shortCode,
            heightDots: 48,
            moduleDots: Math.min(3, moduleDots),
            hri: 'none',
            align: 'center',
          });
        }
        blocks.push(text(data.shortCode, { sizeDots: SIZE.bandBody, weight: 'bold' }, 'center'));
      }
      blocks.push(text('SCAN', { sizeDots: 14, weight: 'regular', tracking: 3 }, 'center'));
    }
    return blocks;
  };

  const documentOf = (blocks: Block[], notes: string[]): PrintDocument => ({
    media: { kind: 'label', widthDots: width, heightDots, dpi: 203 },
    paddingDots: PADDING_DOTS,
    blocks,
    // No cutter and no drawer on a band printer; `SET TEAR ON` does the rest.
    finish: { copies: 1, cut: 'none' },
    ...(notes.length > 0 ? { notes } : {}),
  });

  // D6 — a band too long for its window gives up one thing at a time, and
  // only as far as it has to: party and diet, the plan, the day, the mark's
  // size, then the white between groups. Never the mark itself, the time, the
  // safety lines or the QR. Whatever is still too long the layout reports, as
  // it always has.
  const fits = (blocks: Block[]) =>
    heightDots === undefined || layoutDocument(documentOf(blocks, [])).heightDots <= heightDots;
  const keep: Keep = { partyAndDiet: true, plan: true, date: true, fullMark: true, fullGaps: true };
  const steps: Array<{ applies: boolean; give: () => void; note: string }> = [
    {
      applies: (on('partyName') && !!partyLine) || (on('dietaryRequirement') && !!diet),
      give: () => (keep.partyAndDiet = false),
      note: 'the party and diet lines were left off the band so the rest fits its window',
    },
    {
      applies: on('durationTime') && planLines.length > 0,
      give: () => (keep.plan = false),
      note: 'the ticket plan was left off the band so the rest fits its window',
    },
    {
      applies: on('startEndTime') && !!date,
      give: () => (keep.date = false),
      note: 'the date was left off the band so the rest fits its window',
    },
    {
      applies: true,
      give: () => (keep.fullMark = false),
      note: 'the K or A was printed smaller so the rest fits its window',
    },
    {
      applies: true,
      give: () => (keep.fullGaps = false),
      note: 'the white between the lines was narrowed so the rest fits its window',
    },
  ];
  const notes: string[] = [];
  let blocks = compose(keep);
  for (const step of steps) {
    if (fits(blocks)) break;
    if (!step.applies) continue;
    step.give();
    blocks = compose(keep);
    notes.push(step.note);
  }
  return documentOf(blocks, notes);
}

/** Modules a Code 128 of this content needs, worst case (set B throughout). */
function codeWidthModules(value: string): number {
  return (value.length + 3) * 11 + 2;
}

/** A bold body style, exported so the test page can match the band's look. */
export const bandTextStyle = bodyBold;
