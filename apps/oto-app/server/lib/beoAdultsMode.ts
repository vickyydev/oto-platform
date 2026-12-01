import { eq } from "drizzle-orm";
import { coreEvents } from "@shared/schema";
import { withAdultsModeStored, type AdultsMode, type AdultsModeParty } from "@shared/kitchenAdults";
import type { DbExecutor } from "./packageSnapshot";

/**
 * SCRUM-1093 (BEO redesign M5): every server writer of a party's kitchen menus
 * stores the adults' mode beside the switch it already writes
 * (shared/kitchenAdults.ts `withAdultsModeStored`), reading the one fact of the
 * party the mode needs, whether its new-party steps were finished, in the
 * writer's own transaction.
 */
export async function adultsModePartyOf(tx: DbExecutor, eventId: string): Promise<AdultsModeParty> {
  const [row] = await tx.select({ beoStepsDoneAt: coreEvents.beoStepsDoneAt }).from(coreEvents).where(eq(coreEvents.id, eventId));
  return row ? { beoStepsDoneAt: row.beoStepsDoneAt ?? null } : {};
}

/** The menus a writer stores: as written, with its switch and the adults' mode that agrees with it. */
export async function menusWithAdultsMode(
  tx: DbExecutor,
  eventId: string,
  written: unknown,
  stored: unknown,
): Promise<Record<string, unknown> & { adultsDiffer: boolean; adultsMode: AdultsMode }> {
  return withAdultsModeStored(written, stored, await adultsModePartyOf(tx, eventId));
}
