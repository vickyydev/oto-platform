/**
 * The sale receipt.
 *
 * Section order follows the prototype's preview
 * (`PrintTemplatePreview.tsx:151-281`) with the S2-11 additions slotted where
 * they belong: the abbreviated tax-invoice block and the receipt number under
 * the header, tenders and band codes after the totals. SCRUM-527 adds the
 * discount rows between the subtotal and the service charge, where History's
 * money card shows them.
 *
 * The sale's F&B credit closes the receipt: one credit voucher section per
 * wallet the sale granted (`creditVoucherSection`, the same blocks the
 * voucher slip draws), above the footer and before the one cut. A sale is one
 * slip; the credit used to follow it as slips of its own, each with its own
 * cut. The section obeys the branch's `credit_voucher` template, as the slip
 * did, so its two toggles mean the same wherever the credit prints.
 *
 * Drawn in `RECEIPT_TYPE` — every line bold and larger than the other
 * printouts — which is where the receipt's darkness comes from: the text is
 * raster, so there is no printer-side bold to switch on (`common.ts`).
 *
 * One rule that looks like a bug and is not: on a receipt an item's note prints
 * whether or not `orderNotes` is on (`:215`) — `orderNotes` is not even an
 * applicable field for the receipt type. Only prep tickets gate notes.
 */

import type { Block, DeviceProfile, PrintDocument } from '../document';
import { measureText } from '../fonts/shape';
import type { ReceiptData } from './data';
import type { PrintTemplate } from './model';
import { fieldOn } from './model';
import {
  RECEIPT_TYPE,
  divider,
  footerBlocks,
  headerBlocks,
  moneyRow,
  space,
  text,
  valueColumnDots,
} from './common';
import { creditVoucherSection } from './voucher';

export interface ReceiptInput {
  template?: PrintTemplate;
  /** The branch's `credit_voucher` template, which governs the credit sections. */
  creditTemplate?: PrintTemplate;
  data: ReceiptData;
  device: DeviceProfile;
}

const PADDING_DOTS = 8;
const COLUMN_GAP_DOTS = 8;

/**
 * The receipt number and the time, on one row when both fit the head and on
 * two lines when they do not — never with the time wrapped under its own date.
 *
 * Measured rather than guessed because the two are text of any length: the
 * platform stamps "2026-09-30 14:05" (258 dots at 32), and a 512-dot head
 * leaves 496 for the pair. The date's cell is exactly as wide as the date, so
 * the number keeps everything else.
 */
function receiptNumberRow(data: ReceiptData, widthDots: number): Block[] {
  const T = RECEIPT_TYPE;
  const number = data.receiptNumber ?? '';
  const when = data.dateTime ?? '';
  const room = widthDots - PADDING_DOTS * 2;
  const numberDots = Math.ceil(measureText(number, T.body));
  const whenDots = Math.ceil(measureText(when, T.body));
  if (!number || !when || numberDots + COLUMN_GAP_DOTS + whenDots > room) {
    return [number, when].filter((v) => v.length > 0).map((v) => text(v, T.body));
  }
  return [
    {
      k: 'columns',
      gapDots: COLUMN_GAP_DOTS,
      cells: [
        { runs: [{ text: number }], align: 'left', style: T.body, flex: 1 },
        { runs: [{ text: when }], align: 'right', style: T.body, widthDots: whenDots },
      ],
    },
  ];
}

const guestType = {
  small: { sizeDots: 22, weight: 'regular' },
  body: { sizeDots: 26, weight: 'regular' },
  title: { sizeDots: 32, weight: 'bold' },
  heading: { sizeDots: 44, weight: 'bold' },
  total: { sizeDots: 40, weight: 'bold' },
  ruleDots: 1,
} as const;

const solidRule = (): Block => ({ k: 'rule', style: 'solid', thicknessDots: 1 });

function guestAmount(value: string, currency = false): string {
  const parts = /^([−-]?)฿([\d,]+)(\.\d{1,2})?$/.exec(value);
  return parts ? `${parts[1]}${currency ? '฿' : ''}${parts[2]}${(parts[3] ?? '.').padEnd(3, '0')}` : value;
}

function guestFooter(template: PrintTemplate | undefined): Block[] {
  const lines = (template?.footerText ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const content = lines.flatMap(line => {
    if (/^guest copy$/i.test(line)) return [];
    if (!/^wi[ -]?fi\s*:/i.test(line)) return [line];
    const password = line.match(/\bpassword\s*:.+$/i);
    return password ? [password[0]] : [];
  });
  const blocks: Block[] = [solidRule(), space(8), text('Wi-Fi: @otoplaypark', { ...guestType.small, weight: 'bold' }, 'center')];
  for (const line of content) {
    blocks.push(text(line, /^password\s*:/i.test(line) ? { ...guestType.small, weight: 'bold' } : guestType.small, 'center'));
  }
  if (!content.some(line => /thank you/i.test(line))) blocks.push(text('Thank you for visiting!', guestType.small, 'center'));
  blocks.push(text('Guest Copy', guestType.small, 'center'));
  return blocks;
}

export function buildReceipt({ template, creditTemplate, data, device }: ReceiptInput): PrintDocument {
  const guest = data.guestReceipt || data.amountDue !== undefined;
  const T = guest ? guestType : RECEIPT_TYPE;
  const amount = (value: string, currency = false) => guest ? guestAmount(value, currency) : value;
  const headerLines = template?.headerText?.split(/\r?\n/) ?? [];
  const isRegisterTax = (line: string) => /^POS Tax ID\s*:/i.test(line.trim());
  const registerTax = headerLines.find(isRegisterTax);
  const headerText = headerLines.filter(line => !isRegisterTax(line)).join('\n');
  const blocks: Block[] = guest
    ? [text('oto', T.heading, 'center'), space(8), ...headerBlocks(template ? { ...template, headerText, showLogo: false } : undefined, data.amountDue !== undefined ? 'Receipt' : data.title, T)]
    : headerBlocks(template, data.title, T);

  if (data.taxInvoiceLines?.length) {
    blocks.push(space(4));
    for (const line of data.taxInvoiceLines) {
      if (data.amountDue !== undefined && /ABBREVIATED TAX INVOICE|ใบกำกับภาษีอย่างย่อ/i.test(line)) continue;
      blocks.push(text(line, T.small, 'center'));
    }
  }

  if (data.receiptNumber || data.dateTime) {
    blocks.push(...(guest ? [space(10), solidRule(), space(10)] : [divider(T.ruleDots)]));
    if (guest) {
      if (registerTax) blocks.push(text(registerTax, T.small));
      if (data.dateTime) blocks.push(text(`Order time: ${data.dateTime}`, T.small));
      if (data.receiptNumber) blocks.push(text(`Order number: ${data.receiptNumber}`, T.small));
    } else blocks.push(...receiptNumberRow(data, device.widthDots));
  }
  if (data.foodPickupLabel) blocks.push(text(data.foodPickupLabel, T.heading, 'center'));
  if (data.staffName) blocks.push(text(guest ? `Taken by: ${data.staffName}` : `Served by ${data.staffName}`, T.small));
  if (data.memberNickname) blocks.push(text(`Member: ${data.memberNickname}`, T.small));

  if (fieldOn(template, 'receipt', 'itemizedLines') && data.lines.length > 0) {
    blocks.push(...(guest ? [space(10), solidRule(), space(10), moneyRow('DESCRIPTION', 'THB', false, T), space(6)] : [divider(T.ruleDots)]));
    for (const line of data.lines) {
      blocks.push({
        k: 'columns',
        gapDots: 8,
        cells: [
          {
            runs: [{ text: `${line.qty}× ` }, { text: line.name }],
            align: 'left',
            style: T.body,
            flex: 1,
          },
          {
            runs: [{ text: amount(line.price ?? '') }],
            align: 'right',
            style: T.body,
            widthDots: valueColumnDots(T.body.sizeDots),
          },
        ],
      });
      if (guest) {
        for (const discount of line.discounts ?? []) {
          blocks.push(moneyRow(`  ${discount.label}`, amount(discount.amount), false, { ...T, body: T.small }));
        }
      }
      if (guest && line.unitPrice) blocks.push(text(`  ${line.qty} × ${amount(line.unitPrice, true)}`, T.small));
      // Item notes ride with their line and are not gated on a receipt.
      if (line.note) blocks.push(text(`  ${line.note}`, T.small));
      if (guest) blocks.push(space(5));
    }
  }

  if (fieldOn(template, 'receipt', 'taxServiceBreakdown')) {
    blocks.push(divider(T.ruleDots));
    if (data.subtotal && (!guest || data.discounts?.length || data.subtotal !== data.total)) blocks.push(moneyRow('Subtotal', amount(data.subtotal), false, T));
    // SCRUM-527 — each discount under the subtotal it came off, as History's
    // money card lists them, with its reason line in the small size.
    for (const discount of data.discounts ?? []) {
      blocks.push(moneyRow(discount.label, amount(discount.amount), false, T));
      if (discount.detail) blocks.push(text(`  ${discount.detail}`, T.small));
    }
    if (!guest && data.service) blocks.push(moneyRow('Service', data.service, false, T));
    if (!guest && data.vat) blocks.push(moneyRow('VAT (incl.)', data.vat, false, T));
    blocks.push({ k: 'rule', style: 'solid', thicknessDots: T.ruleDots });
    if (guest) blocks.push(space(6));
    blocks.push(moneyRow('TOTAL', amount(data.total, true), true, T));
    if (guest) {
      const rows = data.taxRows ?? [
        ...(data.service ? [{ label: 'Service charge', amount: data.service }] : []),
        ...(data.vat ? [{ label: 'VAT included', amount: data.vat }] : []),
      ];
      for (const row of rows) blocks.push(text(`(${row.label}: ${amount(row.amount, true)})`, T.small));
    }
  }

  if (data.amountDue !== undefined) {
    blocks.push(solidRule(), space(14), text('PENDING PAYMENT', T.title, 'center'), space(8),
      text('Amount to pay', T.body, 'center'), text(amount(data.amountDue, true), T.total, 'center'), space(14), solidRule(),
      text('Thank you for visiting!', T.small, 'center'));
    return {
      media: { kind: 'receipt', widthDots: device.widthDots, dpi: 203 }, paddingDots: 24,
      blocks, finish: { feedDots: 96, cut: 'partial' },
    };
  }
  if (data.tenders?.length) {
    blocks.push(space(4));
    for (const tender of data.tenders) {
      const payment = !/^(Cash tendered|Change|Deposit carried)/i.test(tender.label);
      const label = guest && payment ? `Paid · ${tender.label}` : tender.label;
      blocks.push(moneyRow(label, amount(tender.amount), false, guest ? { ...T, body: { ...T.body, weight: 'bold' } } : T));
    }
  }

  // SCRUM-1021 — what each band the sale was paid from still holds.
  if (data.creditLeft?.length) {
    blocks.push(space(4));
    for (const left of data.creditLeft) {
      blocks.push(moneyRow(left.label, left.amount, false, T));
      if (left.detail) blocks.push(text(`  ${left.detail}`, T.small));
    }
  }

  if (fieldOn(template, 'receipt', 'voucherInfo') && data.creditGrants?.length) {
    blocks.push(divider(T.ruleDots));
    blocks.push(text('Credit issued', { ...T.small, tracking: 1 }));
    for (const grant of data.creditGrants) blocks.push(text(`• ${grant}`, T.small));
  }

  if (data.orderNote) {
    blocks.push(divider(T.ruleDots));
    blocks.push(text(data.orderNote, T.small));
  }

  const credits = data.creditVouchers ?? [];
  for (const credit of credits) {
    if (credit.bandCode) {
      if (credit.balance && fieldOn(creditTemplate, 'credit_voucher', 'creditVoucherBalance')) {
        blocks.push(moneyRow('Wristband credit', credit.balance, false, T));
      }
      continue;
    }
    blocks.push(space(8));
    blocks.push(divider(T.ruleDots));
    if (guest) {
      blocks.push(text('FOOD CREDIT', T.body, 'center'));
      if (fieldOn(creditTemplate, 'credit_voucher', 'creditVoucherBalance') && credit.balance) {
        blocks.push(text(amount(credit.balance, true), T.total, 'center'));
      }
      if (credit.holderName) blocks.push(text(`For ${credit.holderName}`, T.small, 'center'));
      if (fieldOn(creditTemplate, 'credit_voucher', 'creditVoucherQr') && credit.qrCode) {
        blocks.push({ k: 'qr', value: credit.qrCode, moduleDots: 6, ecc: 'M', align: 'center' });
        blocks.push(text('Scan to use your food credit', T.small, 'center'));
      }
    } else {
      blocks.push(text('CREDIT VOUCHER', T.title, 'center'));
      blocks.push(...creditVoucherSection(creditTemplate, credit, T));
    }
  }
  // The voucher's own footer said it once per slip; on one receipt, once.
  if (credits.some(credit => !credit.bandCode) && creditTemplate?.footerText) {
    blocks.push(text(creditTemplate.footerText, T.small, 'center'));
  }

  if (!guest) blocks.push(...footerBlocks(template, T));
  if (data.receiptNumber && data.childPickupReference && device.language !== 'tspl2') {
    blocks.push(
      divider(T.ruleDots),
      text('Child pickup', T.heading, 'center'),
      text('Show this QR to reception when collecting your child.', T.small, 'center'),
      space(12),
      { k: 'qr', value: data.childPickupReference, moduleDots: 6, ecc: 'M', align: 'center' },
    );
    if (data.childPickupTimes?.length) {
      blocks.push(space(8), text('Pickup time', T.heading, 'center'));
      for (const time of data.childPickupTimes) blocks.push(text(time, T.body, 'center'));
    }
  }

  if (guest) blocks.push(space(8), ...guestFooter(template));

  return {
    media: { kind: 'receipt', widthDots: device.widthDots, dpi: 203 },
    paddingDots: guest ? 24 : PADDING_DOTS,
    blocks,
    finish: { feedDots: 96, cut: 'partial' },
  };
}
