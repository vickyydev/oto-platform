import { and, eq, inArray } from 'drizzle-orm';
import { partyCancellation } from '@oto/db';
import type { PartyCancellationView, RefundAllocationEntry } from '@oto/shared';
import { accountNames } from './refund-slices';
import type { Exec } from './tx';

/**
 * SCRUM-1200 — the cancellation of some parties at the till, as the party page,
 * History and the Console read it: what went back (slice by slice), what was
 * kept, who cancelled, who decided and when. One read for all of them.
 */
export async function partyCancellationsOf(
  db: Exec,
  q: { branchId: string; eventIds: readonly string[] },
): Promise<Map<string, PartyCancellationView>> {
  const out = new Map<string, PartyCancellationView>();
  if (q.eventIds.length === 0) return out;
  const rows = await db
    .select()
    .from(partyCancellation)
    .where(and(eq(partyCancellation.branchId, q.branchId), inArray(partyCancellation.otoappEventId, [...q.eventIds])));
  if (rows.length === 0) return out;
  const nameOf = await accountNames(
    db,
    rows.flatMap((r) => [r.createdByAccountId, r.decidedByAccountId].filter((id): id is string => !!id)),
  );
  for (const r of rows) out.set(r.otoappEventId, cancellationViewOf(r, nameOf));
  return out;
}

export function cancellationViewOf(
  r: typeof partyCancellation.$inferSelect,
  nameOf: (id: string) => string | null,
): PartyCancellationView {
  return {
    id: r.id,
    reason: r.reason,
    businessDate: r.businessDate,
    cancelledAt: r.createdAt.toISOString(),
    cancelledBy: nameOf(r.createdByAccountId),
    decidedBy: r.decidedByAccountId ? nameOf(r.decidedByAccountId) : (r.decidedByName ?? null),
    depositSatang: r.depositSatang,
    handedBackSatang: r.handedBackSatang,
    keptSatang: r.keptSatang,
    slices: (r.tenderAllocation ?? []).map((s: RefundAllocationEntry) => ({
      attemptId: s.attemptId,
      method: s.method,
      methodCode: s.methodCode,
      route: s.route,
      amountSatang: s.amountSatang,
      status: s.status,
      fallback: s.fallback ?? null,
      detail: s.detail ?? null,
    })),
  };
}
