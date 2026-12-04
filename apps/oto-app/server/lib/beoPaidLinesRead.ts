import { paidQuantitiesOf } from "@shared/beoPaidLines";
import { posTakesDepositsAt } from "../beo-pos-deposits-routes";
import { readingFor } from "../party-billing-routes";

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
