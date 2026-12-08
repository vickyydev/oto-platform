import { sql } from 'drizzle-orm';
import { GATE_DETAIL_UUID_SHAPE } from './occupancy';
import type { Exec } from './tx';

/** First credited Entrance at the issuing park. Read the durable journal so late and repeated
 * uploads converge on the same start. An untrusted clock leaves the start pending. */
export async function firstBandEntries(db: Exec, bandIds: readonly string[]): Promise<Map<string, Date>> {
  if (!bandIds.length) return new Map();
  const ids = sql.join(bandIds.map(id => sql`${id}::uuid`), sql`, `);
  const result = await db.execute(sql`
    select be.band_id, min(be.created_at) as started_at
    from pos.band_event be
    join pos.band b on b.id = be.band_id
    join core.station s on s.id = be.station_id and s.branch_id = b.branch_id
    left join edge.sync_event se on se.event_id = case when be.detail->>'sourceEventId' ~* ${GATE_DETAIL_UUID_SHAPE}
      then (be.detail->>'sourceEventId')::uuid end
    where be.band_id in (${ids}) and be.kind = 'entry' and be.detail->>'direction' = 'entry'
      and be.detail->>'revoked' is distinct from 'true'
      and coalesce(be.detail->>'clockTrusted' = 'true', se.clock_trust = 'trusted', be.detail->>'sourceEventId' is null)
    group by be.band_id`);
  return new Map(result.rows.map(row => [String(row.band_id), new Date(row.started_at as string | Date)]));
}
