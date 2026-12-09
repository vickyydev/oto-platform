/**
 * SCRUM-1203 — A GOLDEN TICKET REDEEMED BY ITS CODE LANDS ONLY ON THE SALE IT
 * WAS PRESSED ON. The redeem asks the platform twice (what the code is, then
 * hold it), and staff may move on before it answers: back to Park Admission,
 * a phone identified, tickets added, another campaign opened, the sale
 * cancelled. The answer then lands only when the till is still where the
 * press left it: the same sale, on the Campaigns door at its first step, with
 * no line, member or campaign taken since. Otherwise the hold is let go and
 * nothing is added to whatever sale is on screen now.
 */
export interface GoldenLandingView {
  /** The till's sale counter (`saleEpochRef`): moves when a sale is reset. */
  sale: number;
  door: string;
  step: number;
  lines: number;
  member: unknown;
  campaign: unknown;
}

export function goldenAnswerLands(pressed: GoldenLandingView, now: GoldenLandingView): boolean {
  return now.sale === pressed.sale && now.door === 'campaigns' && now.step === 1
    && now.lines === pressed.lines && now.member === pressed.member && now.campaign === pressed.campaign;
}
