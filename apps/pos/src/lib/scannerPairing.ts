/**
 * The set-up barcode that puts a cordless Zebra DS2278 scanner into Bluetooth
 * pairing as a keyboard ("HID Bluetooth Classic" in the scanner's Quick Start
 * Guide, Pairing). Staff scan it from the till's Settings; the tablet then
 * pairs with the scanner in its own Bluetooth settings, and the scanner types
 * what it reads. The till itself has nothing to set up.
 *
 * It is a Code 128 symbol: start B, FNC3 (Zebra's mark for a set-up barcode),
 * "N017F11", check symbol 79, stop. It is kept as the widths of its bars and
 * spaces in modules, bar first, exactly as printed in the guide, because the
 * receipt printer's Code 128 writer has no FNC3.
 */
export const SCANNER_PAIRING_WIDTHS =
  '211214' + // start B
  '114311' + // FNC3
  '113321' + // N
  '123122' + // 0
  '123221' + // 1
  '312131' + // 7
  '132311' + // F
  '123221' + // 1
  '123221' + // 1
  '134111' + // check symbol 79
  '2331112'; // stop

/** Clear space each side of the bars, in modules (Code 128 asks for ten). */
export const SCANNER_PAIRING_QUIET = 10;

export interface PairingBar {
  /** Left edge in modules, counted from the start of the quiet zone. */
  x: number;
  /** Width in modules. */
  w: number;
}

/** The bars to draw, and the whole symbol's width with its quiet zones, in modules. */
export function scannerPairingBars(widths: string = SCANNER_PAIRING_WIDTHS): { bars: PairingBar[]; modules: number } {
  const bars: PairingBar[] = [];
  let x = SCANNER_PAIRING_QUIET;
  [...widths].forEach((digit, i) => {
    const w = Number(digit);
    if (i % 2 === 0) bars.push({ x, w });
    x += w;
  });
  return { bars, modules: x + SCANNER_PAIRING_QUIET };
}
