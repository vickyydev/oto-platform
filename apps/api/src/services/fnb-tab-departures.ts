import { sql } from 'drizzle-orm';
import { GATE_DETAIL_UUID_SHAPE } from './occupancy';
import type { Exec } from './tx';

/** Read confirmed passage for only the admissions with open bills. The gate can work independently.
 * An adult's exit is a family departure when everyone who entered on a gate band has left.
 * A later entrance or round supersedes the observation. A staff-recorded departure is permanent. */
export async function tabGateDepartures(db: Exec, ids: string[]): Promise<Map<string, Date>> {
  if (!ids.length) return new Map();
  const eligible = sql.join(ids.map(id => sql`${id}::uuid`), sql`, `);
  const records = await db.execute(sql`
    with candidates as (
      select t.id, t.branch_id, t.admission_sale_id, greatest(t.opened_at, max(o.added_at)) as ordered_at
      from pos.fnb_guest_tab t join pos.fnb_tab_order o on o.tab_id = t.id and o.cancelled_at is null
      where t.id in (${eligible}) and t.admission_sale_id is not null
      group by t.id
    ), admissions as (
      select distinct branch_id, admission_sale_id from candidates
    ), passages as (
      select b.sale_id, b.id as band_id, e.id, e.kind, e.created_at, s.box_id, s.journal_epoch, s.box_seq
      from admissions a join pos.band b on b.sale_id = a.admission_sale_id and b.branch_id = a.branch_id
      join pos.band_event e on e.band_id = b.id and e.kind in ('entry', 'exit')
      join core.station counter on counter.id = e.station_id and counter.branch_id = b.branch_id
      left join edge.sync_event s on s.event_id = case when e.detail->>'sourceEventId' ~* ${GATE_DETAIL_UUID_SHAPE}
        then (e.detail->>'sourceEventId')::uuid end
      where b.gate_access and b.status = 'active' and e.detail->>'direction' = e.kind
        and e.detail->>'revoked' is distinct from 'true' and e.detail->>'inferred' is distinct from 'true'
        and coalesce(e.detail->>'clockTrusted' = 'true', s.clock_trust = 'trusted', e.detail->>'sourceEventId' is null)
    ), lanes as (
      select distinct on (band_id, box_id, journal_epoch) * from passages
      order by band_id, box_id, journal_epoch, box_seq desc nulls last, created_at desc, id desc
    ), latest as (
      select distinct on (band_id) * from lanes order by band_id, created_at desc, id desc
    ), departed as (
      select sale_id, max(created_at) as left_at from latest group by sale_id
      having bool_and(kind = 'exit') and exists (select 1 from passages p where p.sale_id = latest.sale_id and p.kind = 'entry')
    )
    select c.id, d.left_at from candidates c join departed d on d.sale_id = c.admission_sale_id
    where d.left_at >= c.ordered_at`);
  return new Map(records.rows.map(r => [String(r.id), new Date(r.left_at as Date | string)]));
}
