/** A staff lookup reference. The printed value contains no child or guardian details. */
const pickupPrefix = 'OTO-PICKUP:';
const saleIdShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function childPickupSaleId(scan: string): string | null {
  const value = scan.trim();
  if (!value.startsWith(pickupPrefix)) return null;
  const id = value.slice(pickupPrefix.length);
  return saleIdShape.test(id) ? id.toLowerCase() : null;
}

export function childPickupReference(saleId: string): string | null {
  return saleIdShape.test(saleId) ? pickupPrefix + saleId.toLowerCase() : null;
}

/** A free accompanying adult is still an adult on the order. */
export function childOnlyAdmission(lines: readonly { kind: string; quantity: number }[]): boolean {
  return lines.some(line => line.kind === 'kids' && line.quantity > 0)
    && !lines.some(line => (line.kind === 'adults_free' || line.kind === 'adults_paid') && line.quantity > 0);
}
