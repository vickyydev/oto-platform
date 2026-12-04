// The three real confirmations (each child's name replaced by an invented one, nothing else
// changed) and their faithful translations, with the model's own answer to each, recorded on
// 4 December 2026 against staging's lists for the two parks (tests/fixtures/ai-fill/lists-*.json).
// A check turns a recorded answer into the proposal exactly as the app does; no model is asked.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { foodOfSetMenus, type BeoAiCatalogueView, type BeoAiProposal, type BeoAiReadLine } from "../../../shared/beoAiFill";
import type { BeoFillAnswer } from "../../../shared/beoFillFields";
import { detailsFromFill, resolveCatalogueAnswer } from "../../../server/lib/beoCatalogueFill";
import { fillListsOf, proposalOfFill, rawOfFillAnswer, readFillAnswer, readLinesOf, renderConfirmation } from "../../../server/lib/beoFillEngine";
import { withProgrammeWording } from "../../../server/lib/beoFillWording";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => fs.readFileSync(path.join(here, file), "utf8");

export type FillPark = "chalong" | "floresta";

/** Where each park takes deposits on staging: typed at Robinson Chalong, at the POS at Central Floresta. */
export const POS_TAKES_DEPOSITS: Record<FillPark, boolean> = { chalong: false, floresta: true };

export function catalogueOf(park: FillPark): BeoAiCatalogueView {
  const lists = JSON.parse(read(`lists-${park}.json`)) as BeoAiCatalogueView;
  return { ...lists, food: foodOfSetMenus(lists.setMenus) };
}

export const messageOf = (name: string): string => read(`messages/${name}.txt`);
export const recordedAnswerOf = (name: string, park: FillPark): BeoFillAnswer => {
  const answer = readFillAnswer(read(`answers/${name}-${park}.json`));
  if (!answer) throw new Error(`the recorded answer ${name}-${park} cannot be read`);
  return answer;
};

/** A recorded answer as the app's proposal: the engine's own steps, then the review's (the title, the wording). */
export function proposalOfRecorded(name: string, park: FillPark, options: { posTakesDeposits?: boolean } = {}): { proposal: BeoAiProposal; lines: BeoAiReadLine[]; catalogue: BeoAiCatalogueView } {
  const catalogue = catalogueOf(park);
  const rendered = renderConfirmation(messageOf(name), "2026-09-06T03:00:00.000Z");
  const reading = rawOfFillAnswer(recordedAnswerOf(name, park), fillListsOf(catalogue), catalogue);
  const proposal = proposalOfFill({
    reading,
    catalogue,
    refs: rendered.refs,
    posTakesDeposits: options.posTakesDeposits ?? POS_TAKES_DEPOSITS[park],
    resolve: (raw, c, refs) => resolveCatalogueAnswer(raw, c, refs),
  });
  proposal.details = detailsFromFill(proposal, { existingData: {}, event: { eventType: "birthday" } });
  withProgrammeWording(proposal, (from) => (from.line !== null ? rendered.refs.find((r) => r.line === from.line)?.text : undefined) ?? null);
  return { proposal, lines: readLinesOf(rendered.refs, reading.beyond), catalogue };
}
