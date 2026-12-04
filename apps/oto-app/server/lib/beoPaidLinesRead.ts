import { paidQuantitiesOf } from "@shared/beoPaidLines";
import { storage } from "../storage";
import { readingFor } from "../party-billing-routes";

/** This release predates the settings screen. Read the same park group's own switch. */
async function posTakesDepositsAt(event: { tenantId: string; branchId: string | null }): Promise<boolean> {
  if (!event.branchId || !event.tenantId) return false;
  const setting = await storage.getSetting("beo_pos_deposits", event.tenantId);
  // This release's reader can fall back to a shared row. Only the party's own row applies.
  if (!setting || setting.tenantId !== event.tenantId) return false;
  let value: unknown;
  try {
    value = JSON.parse(setting.value);
  } catch {
    return false;
  }
  if (!value || typeof value !== "object" || !("parks" in value) || !Array.isArray(value.parks)) return false;
  return value.parks.some((park: unknown) => typeof park === "string" && park.trim() === event.branchId);
}

/** Only an unreachable live till leaves the paid quantities unknown. */
export async function paidBeoQuantitiesOf(
  event: { id: string; tenantId: string; branchId: string | null; eventType: string },
  requestId: string | undefined,
): Promise<ReadonlyMap<string, number> | null> {
  const reading = await readingFor(event, requestId);
  if (reading.status === "ok") return paidQuantitiesOf(reading.billing.beoLines);
  if (reading.status === "not_reachable" && await posTakesDepositsAt(event)) return null;
  return new Map();
}
