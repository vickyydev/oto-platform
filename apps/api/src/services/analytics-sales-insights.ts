import { sql } from 'drizzle-orm';
import {
  PAID_ONLINE_TENDER_CODE,
  PARTY_DEPOSIT_TENDER,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  isStoredValueTender,
  type AnalyticsSalesInsights,
} from '@oto/shared';
import { partyFactsOf } from './analytics-parties';
import type { Exec } from './tx';

type Method = AnalyticsSalesInsights['payments'][number]['method'];

function methodOf(method: string, methodCode: string | null): Method {
  if (
    method === 'voucher' ||
    methodCode === 'voucher' ||
    isStoredValueTender({ method, methodCode })
  )
    return 'voucher';
  if (method === 'cash' || method === 'card' || method === 'qr') return method;
  return 'other';
}

/** The range as sold, on the receipt's original business date. The platform's
 * report rollups keep food tenders before refunds and only stock items. Radar
 * also needs returned quantities and the actual play packages sold. */
export async function salesInsightsOf(
  db: Exec,
  operatorId: string,
  branches: readonly { id: string; timezone: string }[],
  from: string,
  to: string,
): Promise<AnalyticsSalesInsights> {
  if (!branches.length) return { payments: [], products: [], customerTypes: [] };
  const ids = sql.join(
    branches.map((b) => sql`${b.id}::uuid`),
    sql`, `,
  );
  const receipts = sql`select s.id, s.status, s.gross_satang from pos.sale s
    where s.operator_id = ${operatorId}::uuid and s.branch_id in (${ids})
      and s.business_date between ${from}::date and ${to}::date and s.status in ('finalised','refunded')`;
  const taken = sql.join(
    PAYMENT_ATTEMPT_TAKEN_STATUSES.map((s) => sql`${s}`),
    sql`, `,
  );

  // Net the original tender even when its card/QR reversal is handed back in cash.
  // Cash-drawer movement is reported separately by electronicRefundsInCashSatang.
  // Older refunds can omit all
  // or part of the allocation: spend that remainder against the largest
  // available tender first, spilling into the next only if needed.
  // The original online booking charge and prior party deposit have no sale
  // tender on this date. Their redemption markers must not count as fresh cash.
  const tenders = await db.execute<{ method: string; code: string | null; amount: string }>(sql`
    with receipts as (${receipts}),
    refunds as (select r.* from pos.refund r join receipts s on s.id = r.sale_id),
    slices as (
      select r.sale_id, j->>'attemptId' as attempt_id, coalesce(j->>'methodCode', j->>'method') as code, j->>'method' as method,
             (j->>'amountSatang')::bigint as amount
        from refunds r cross join lateral jsonb_array_elements(r.tender_allocation) j
    ), tenders as (
      select a.sale_id, coalesce(a.method_code,a.method) as code, min(a.method) as method,
             sum(a.amount_satang) as paid
        from pos.payment_attempt a join receipts s on s.id = a.sale_id
       where a.status in (${taken}) group by a.sale_id, coalesce(a.method_code,a.method)
    ), assigned as (
      select j.sale_id, coalesce(a.method_code,a.method,match.code) as code, sum(j.amount) as amount
        from slices j left join pos.payment_attempt a on a.sale_id = j.sale_id and a.id::text = j.attempt_id
        left join lateral (select t.code from tenders t where t.sale_id = j.sale_id and (t.code = j.code or t.method = j.method)
          order by (t.code = j.code) desc, t.paid desc,t.code limit 1) match on true
       group by j.sale_id, coalesce(a.method_code,a.method,match.code)
    ), balances as (
      select t.*, least(t.paid,greatest(coalesce(a.amount,0),
               case when t.method = 'wallet' then coalesce(w.restored,0) else 0 end)) as allocated,
             case when t.code = ${PARTY_DEPOSIT_TENDER.code} then coalesce(r.retained,0) else 0 end as released,
             coalesce(r.amount,0) as returned
        from tenders t left join assigned a using (sale_id,code)
        left join (select sale_id, sum(amount_satang) as amount, sum(retained_party_deposit_satang) as retained
                     from refunds group by sale_id) r using (sale_id)
        left join (select f.sale_id,sum(e.amount_satang) as restored from refunds f
                     join pos.wallet_entry e on e.refund_id=f.id and e.kind='refund' group by f.sale_id) w using (sale_id)
    ), remaining as (
      select b.*, greatest(0,paid - allocated - released) as available,
             greatest(0,returned - sum(allocated) over (partition by sale_id)) as unallocated,
             coalesce(sum(greatest(0,paid - allocated - released)) over (partition by sale_id order by paid desc,code rows between unbounded preceding and 1 preceding),0) as earlier
        from balances b
    )
    select method, code, sum(greatest(0,available - greatest(0,unallocated - earlier)))::bigint as amount
      from remaining
     where code not in (${PAID_ONLINE_TENDER_CODE}, ${PARTY_DEPOSIT_TENDER.code})
     group by method, code`);

  // Item refunds carry their original receipt line and units. A custom amount
  // returns money with no item count: divide it by the remaining line values,
  // rounding cumulative shares so even the last satang reconciles.
  const breakdown = await db.execute<{
    metric: 'product' | 'kid' | 'adult';
    paid: string;
    name: string;
    category: string;
    quantity: string;
    amount: string;
  }>(sql`
    with receipts as (${receipts}), refunds as (
      select r.* from pos.refund r join receipts s on s.id = r.sale_id
    ), returned as (
      select r.sale_id, j->>'saleLineId' as line_id, sum((j->>'quantity')::int) as units,
             sum((j->>'grossSatang')::bigint) as amount
        from refunds r cross join lateral jsonb_array_elements(r.lines) j
       where not coalesce((j->>'restockOnly')::boolean,false)
       group by r.sale_id, j->>'saleLineId'
    ), eat_play as (
      -- A ticket grant earned by a child identifies the pass even before pooled wallets.
      -- A supervised child's included credit names the check-in used as the cart line.
      select distinct e.sale_id, coalesce(e.payload->>'cartLineId', e.payload->>'checkinId') as cart_line
        from receipts s join pos.wallet_entry e on e.sale_id = s.id
       where e.kind = 'grant' and e.source = 'ticket_sale' and
         (e.payload->>'shared' = 'true' or e.payload->>'role' = 'kid' or e.payload->>'included' = 'true')
    ), lines as (
      select l.sale_id, l.id, l.line_no,
             case when ep.cart_line is not null then 'eat_and_play'
                  else coalesce(nullif(trim(l.customer_tier),''),'unknown') end as customer_type,
             case when l.kind = 'kids' then 'kid'
                  when l.kind in ('adults_paid','adults_free') then 'adult' end as guest_role,
             l.kind <> 'adults_free' and l.gross_satang > 0 as paid,
             coalesce(p.name, case l.kind
               when 'kids' then coalesce(k.name || ' — Child','Child admission')
               when 'adults_paid' then coalesce(k.name || ' — Adult','Adult admission')
               when 'adults_free' then coalesce(k.name || ' — Included adult','Included adult')
               when 'fnb_item' then 'Food or drink' when 'merch_item' then 'Shop item'
               when 'socks' then 'Socks' when 'addon' then 'Add-on' when 'service_fee' then 'Service fee'
               when 'food_provision' then 'Food provision' when 'promo_item' then 'Promotion item' else 'Other item' end) as label,
             coalesce(l.revenue_category,l.taxable_category) as category,
             greatest(0,l.quantity-coalesce(r.units,0)) as units,
             greatest(0,l.gross_satang-coalesce(r.amount,0)) as amount,
             greatest(0,s.gross_satang-coalesce(f.amount,0)) as sale_net
        from receipts s join pos.sale_line l on l.sale_id=s.id
        left join eat_play ep on ep.sale_id=s.id and ep.cart_line=l.cart_line_id::text
        left join pos.product p on p.id = l.product_id and p.operator_id = l.operator_id
        left join pos.ticket_package k on k.id = l.ticket_package_id and k.operator_id = l.operator_id
        left join returned r on r.sale_id=s.id and r.line_id=l.id::text
        left join (select sale_id,sum(amount_satang+retained_party_deposit_satang) as amount
                     from refunds group by sale_id) f on f.sale_id=s.id
       where s.status <> 'refunded'
    ), shares as (
      select lines.*, sum(amount) over (partition by sale_id) as total,
             sum(amount) over (partition by sale_id order by line_no,id) as running from lines
    ), net_lines as (
      select *, coalesce(round(least(sale_net,total)*running/nullif(total,0))
                       - round(least(sale_net,total)*(running-amount)/nullif(total,0)),0) as net
        from shares where units > 0
    )
    select 'product' as metric, label as name, category, sum(units)::bigint as quantity,
           0::bigint as paid, sum(net)::bigint as amount
      from net_lines group by label,category
    union all
    select guest_role, customer_type, '', sum(units)::bigint,
           coalesce(sum(units) filter (where paid),0)::bigint, sum(net)::bigint
      from net_lines where guest_role is not null group by customer_type,guest_role
    order by amount desc,name,category`);

  const products: AnalyticsSalesInsights['products'] = [];
  const customers = new Map<string, NonNullable<AnalyticsSalesInsights['customerTypes']>[number]>();
  for (const row of breakdown.rows) {
    const quantity = Number(row.quantity), revenue = Number(row.amount);
    if (row.metric === 'product') {
      products.push({ name: row.name, category: row.category, quantity, revenueSatang: revenue });
      continue;
    }
    const totals = customers.get(row.name) ?? {
      type: row.name, kids: 0, adults: 0, paidKids: 0, freeKids: 0, paidAdults: 0, freeAdults: 0,
      paidGuests: 0, freeGuests: 0, kidRevenueSatang: 0, adultRevenueSatang: 0, revenueSatang: 0,
    };
    const paid = Number(row.paid), free = quantity - paid;
    if (row.metric === 'kid') {
      totals.kids = quantity;
      totals.paidKids = paid;
      totals.freeKids = free;
      totals.kidRevenueSatang = revenue;
    } else {
      totals.adults = quantity;
      totals.paidAdults = paid;
      totals.freeAdults = free;
      totals.adultRevenueSatang = revenue;
    }
    totals.paidGuests += paid;
    totals.freeGuests += free;
    totals.revenueSatang += revenue;
    customers.set(row.name, totals);
  }

  const payments = new Map<Method, number>();
  function add(method: string, code: string | null, amount: number) {
    if (!amount) return;
    const key = methodOf(method, code);
    payments.set(key, (payments.get(key) ?? 0) + amount);
  }
  for (const row of tenders.rows) add(row.method, row.code, Number(row.amount));
  for (const b of branches) {
    const party = await partyFactsOf(db, { ...b, operatorId }, from, to);
    for (const p of party.payments) add(p.method, p.methodCode, p.amountSatang);
  }
  return {
    payments: [...payments]
      .map(([method, amountSatang]) => ({ method, amountSatang }))
      .sort((a, b) => a.method.localeCompare(b.method)),
    products,
    customerTypes: [...customers.values()].sort((a, b) => a.type.localeCompare(b.type)),
  };
}
