// What a fill placed, as a list a check can compare: every field, every line with its
// section, the park's code, count and prices, the charges, the notes by box, the totals and the
// lines of the text nothing came from. It holds no words of the text (a dish is its POS code,
// a show the park's own name), so the same expected fill stands for a message in any language.
import type { BeoAiCatalogueView, BeoAiProposal, BeoAiReadLine } from "../../../shared/beoAiFill";

export interface FillSummary {
  event: Record<string, string | number | null>;
  adultsFood: string | null;
  package: string | null;
  packageNotOffered: string | null;
  setMenu: string | null;
  setChoices: number;
  /** [the POS code or "typed", how many, the price of one or null] */
  kids: Array<[string, number, number | null]>;
  adults: Array<[string, number, number | null]>;
  /** [the POS code or "typed", how many, the price of one or null, the table] */
  bar: Array<[string, number, number | null, string]>;
  /** [the park's own name or "typed", how many, the price of one, the text's total, the time, "outside" or "park"] */
  shows: Array<[string, number, number | null, number | null, string | null, string]>;
  /** [how many, the price of one, the line's total] */
  extras: Array<[number, number | null, number | null]>;
  otherLines: number;
  cake: { mode: string | null; time: string | null; included: boolean | null; notes: boolean } | null;
  deposit: { amount: number | null; date: string | null; paid: boolean; at: string; typed: boolean; notice: string | null } | null;
  notes: { allergy: number; decoration: number; team: number; kitchen: boolean; setup: boolean };
  activities: Array<[string, string]>;
  stepWords: string[];
  /** [which total, the text's amount, the sum of the lines filled or null, "differs" or "same"] */
  totals: Array<[string, number, number | null, string]>;
  /** The numbers of the text's lines that nothing came from and the read called nothing. */
  notPlaced: number[];
}

const byLine = <T extends { from: { line: number | null } }>(list: T[]): T[] => [...list].sort((a, b) => (a.from.line ?? 0) - (b.from.line ?? 0));

export function fillSummaryOf(proposal: BeoAiProposal, lines: BeoAiReadLine[], catalogue: BeoAiCatalogueView): FillSummary {
  const e = proposal.event;
  const menu = (which: "kids" | "adults") =>
    byLine(proposal.menuLines.filter((l) => l.menu === which)).map((l): [string, number, number | null] => [l.productCode ?? "typed", l.quantity, l.chatPrice]);
  return {
    event: {
      childName: e.childName?.value ?? null,
      childAge: e.childAge?.value ?? null,
      eventDate: e.eventDate?.value ?? null,
      startTime: e.startTime?.value ?? null,
      endTime: e.endTime?.value ?? null,
      kids: e.numChildren?.value ?? null,
      adults: e.numAdults?.value ?? null,
      kidsFoodTime: e.kidsFoodTime?.value ?? null,
      adultsFoodTime: e.adultsFoodTime?.value ?? null,
      barTime: e.barServiceTime?.value ?? null,
      title: proposal.details.title?.value ?? null,
    },
    adultsFood: proposal.adultsMode?.value ?? null,
    package: proposal.package ? (catalogue.packages.find((p) => p.id === proposal.package!.templateId)?.name ?? "?") : null,
    packageNotOffered: proposal.packageNotOffered?.words ?? null,
    setMenu: proposal.setMenu ? (catalogue.setMenus.find((m) => m.id === proposal.setMenu!.templateId)?.name ?? "?") : null,
    setChoices: proposal.setMenu?.choices.length ?? 0,
    kids: menu("kids"),
    adults: menu("adults"),
    bar: byLine(proposal.menuLines.filter((l) => l.menu === "bar")).map((l) => [l.productCode ?? "typed", l.quantity, l.chatPrice, l.audience ?? "none"]),
    shows: byLine(proposal.entertainment).map((s) => [
      s.templateId ? (catalogue.entertainment.find((t) => t.id === s.templateId)?.name ?? "?") : "typed",
      s.quantity,
      s.chatPrice,
      s.chatTotal?.amount ?? null,
      s.time ?? null,
      s.outsideCompany ? "outside" : "park",
    ]),
    extras: [...(proposal.extras ?? [])].sort((a, b) => a.line - b.line).map((x) => [x.quantity, x.unitPrice, x.total]),
    otherLines: proposal.otherLines.length,
    cake: proposal.cake ? { mode: proposal.cake.mode, time: proposal.cake.time, included: proposal.cake.included ?? null, notes: !!proposal.cake.notes } : null,
    deposit: proposal.depositRead
      ? { amount: proposal.depositRead.amount, date: proposal.depositRead.date, paid: proposal.depositRead.paid, at: proposal.depositRead.at, typed: proposal.depositRead.typed, notice: proposal.depositRead.notice }
      : null,
    notes: {
      allergy: proposal.details.requests.filter((r) => r.kind === "allergy").length,
      decoration: proposal.details.requests.filter((r) => r.kind === "decoration").length,
      team: proposal.details.requests.filter((r) => r.kind === "special_request").length,
      kitchen: !!proposal.details.kitchenNotes?.value,
      setup: !!proposal.details.setup.notes?.value,
    },
    activities: (proposal.details.activities ?? []).map((a) => [a.time, a.name]),
    stepWords: (proposal.details.stepWords ?? []).map((w) => w.key),
    totals: [...(proposal.totals ?? [])].sort((a, b) => a.line - b.line).map((t) => [t.of, t.amount, t.filled, t.differs ? "differs" : "same"]),
    notPlaced: lines.filter((l) => !l.placed && !l.rest).map((l) => l.n),
  };
}
