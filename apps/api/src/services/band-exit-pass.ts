import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { bandEvent } from '@oto/db';
import { GATE_EXIT_PASS_MINUTES, newId } from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { findBandsByCode } from './bands';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-1205 — "ALLOW EXIT": a staff override at the till for one band.
 *
 * Recorded as a `band_event` of kind `exit_pass` with its end in `detail`
 * (never the band's code, a credential), plus an audit row. The pass lets
 * that band out by the exit gate ONCE within `GATE_EXIT_PASS_MINUTES`,
 * whatever its play time; it never opens the entrance (`decideGate` on the
 * box). It reaches the box on the band's row in the `bands` scope
 * (`exitPassesOf` below, through `withBandGateDetails`); the box asks for the
 * scope again when it refuses an exit on time, so the next scan opens.
 *
 * Any adult band of this branch: a timed ticket, an adults-only order and a
 * Full Day pass alike. A kid's band never opens the gate, so it is refused
 * here with the reason rather than given a pass that would do nothing.
 */
export async function grantBandExitPass(
  tx: Tx,
  actor: { accountId: string; operatorId: string; stationId: string | null; requestId: string },
  input: { branchId: string; band: string; reason: string },
) {
  const matches = await findBandsByCode(tx, actor.operatorId, input.band, input.branchId);
  if (matches.length === 0) throw errors.notFound('No matching wristband at this branch.');
  if (matches.length > 1) {
    throw errors.conflict('BAND_AMBIGUOUS', 'Multiple bands match. Scan the printed QR.');
  }
  const row = matches[0]!;
  if (row.kind !== 'adult') {
    throw errors.conflict(
      'EXIT_PASS_ADULT_ONLY',
      'A kid’s wristband never opens the gate. Allow exit on the adult’s wristband.',
    );
  }
  const reason = input.reason.trim();
  const now = new Date();
  const validUntil = new Date(now.getTime() + GATE_EXIT_PASS_MINUTES * 60_000);
  const id = newId();
  const detail = { validUntil: validUntil.toISOString(), reason, accountId: actor.accountId };
  await tx.insert(bandEvent).values({
    id,
    bandId: row.id,
    kind: 'exit_pass',
    stationId: actor.stationId,
    boxId: null,
    detail,
    createdAt: now,
  });
  await audit.record(tx, {
    actorAccountId: actor.accountId,
    operatorId: actor.operatorId,
    branchId: row.branchId,
    requestId: actor.requestId,
    action: 'band.exit_pass.create',
    entityType: 'band',
    entityId: row.id,
    after: { bandEventId: id, kind: row.kind, status: row.status, validFrom: now.toISOString(), ...detail },
  });
  return {
    bandId: row.id,
    passId: id,
    validFrom: now.toISOString(),
    validUntil: validUntil.toISOString(),
  };
}

/**
 * The still-valid exit pass of each band, for the gate: the newest
 * `exit_pass` whose end has not passed and after which no exit has been
 * recorded for the band (one pass, one exit). Bands without one are absent.
 */
export async function exitPassesOf(
  db: Exec,
  bandIds: readonly string[],
): Promise<Map<string, { from: Date; until: Date }>> {
  const out = new Map<string, { from: Date; until: Date }>();
  if (bandIds.length === 0) return out;
  const rows = await db
    .select({ bandId: bandEvent.bandId, createdAt: bandEvent.createdAt, detail: bandEvent.detail })
    .from(bandEvent)
    .where(
      and(
        inArray(bandEvent.bandId, [...bandIds]),
        eq(bandEvent.kind, 'exit_pass'),
        sql`${bandEvent.createdAt} > now() - make_interval(mins => ${GATE_EXIT_PASS_MINUTES + 1})`,
        sql`not exists (select 1 from pos.band_event x where x.band_id = ${bandEvent.bandId}
          and x.kind = 'exit' and x.created_at >= ${bandEvent.createdAt})`,
      ),
    )
    .orderBy(desc(bandEvent.createdAt));
  const now = Date.now();
  for (const row of rows) {
    if (out.has(row.bandId)) continue;
    const until = Date.parse(String((row.detail as { validUntil?: unknown }).validUntil ?? ''));
    if (!Number.isFinite(until) || until <= now) continue;
    out.set(row.bandId, { from: row.createdAt, until: new Date(until) });
  }
  return out;
}
