import { SCANNER_PAIRING_WIDTHS, scannerPairingBars } from '@/lib/scannerPairing';

/**
 * Settings → Barcode scanner: the set-up barcode a cordless Zebra scanner
 * reads to start Bluetooth pairing, and the three steps on the tablet. The
 * bars are always black on white, whatever the till's theme, with the clear
 * space a scanner needs each side.
 */
export function ScannerPairing() {
  const { bars, modules } = scannerPairingBars(SCANNER_PAIRING_WIDTHS);
  return (
    <div className="space-y-3" data-testid="scanner-pairing">
      <p className="text-sm text-muted-foreground">
        Pair a cordless Zebra scanner with this tablet over Bluetooth. The tablet&rsquo;s charging port stays free, and
        the cradle only charges the scanner.
      </p>
      <div className="rounded-xl border bg-white px-2 py-4">
        <svg
          viewBox={`0 0 ${modules} 30`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          role="img"
          aria-label="Scanner pairing barcode: HID Bluetooth Classic"
          className="mx-auto block h-24 w-full max-w-[572px]"
          data-testid="scanner-pairing-barcode"
        >
          <rect x={0} y={0} width={modules} height={30} fill="#ffffff" />
          {bars.map((bar) => (
            <rect key={bar.x} x={bar.x} y={0} width={bar.w} height={30} fill="#000000" />
          ))}
        </svg>
        <p className="mt-2 text-center text-xs font-semibold text-neutral-700">HID Bluetooth Classic</p>
      </div>
      <ol className="space-y-2 text-sm">
        <li className="flex gap-3 rounded-xl border bg-muted/30 px-4 py-3">
          <span className="font-bold">1</span>
          <span>Scan the barcode above with the scanner. It starts looking for a tablet.</span>
        </li>
        <li className="flex gap-3 rounded-xl border bg-muted/30 px-4 py-3">
          <span className="font-bold">2</span>
          <span>
            On this tablet open Settings, then Bluetooth, and tap the scanner in the list. It shows as DS2278 and a
            number.
          </span>
        </li>
        <li className="flex gap-3 rounded-xl border bg-muted/30 px-4 py-3">
          <span className="font-bold">3</span>
          <span>Come back to the till and scan a wristband to check it.</span>
        </li>
      </ol>
      <p className="text-sm text-muted-foreground">
        The scanner then types what it reads, like a keyboard. To use it through its cradle again, scan the barcode
        printed on the cradle.
      </p>
    </div>
  );
}
