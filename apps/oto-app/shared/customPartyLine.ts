/**
 * SCRUM-1200 (Custom Party at the POS; CUSTOM_PARTY_CONTRACT.md D6.2): the
 * words the BEO shows, read-only, under a Custom Party line whose price was
 * agreed or given free. A catalogue-priced line, and every line of any other
 * party, shows nothing.
 */
export function customLineBasisWords(row: { priceBasis?: string | null; priceSetByName?: string | null }): string | null {
  if (row.priceBasis === "free") return "Free as agreed";
  if (row.priceBasis === "agreed") {
    const by = row.priceSetByName?.trim();
    return by ? `Agreed price, set by ${by}` : "Agreed price";
  }
  return null;
}
