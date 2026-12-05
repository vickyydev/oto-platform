// SCRUM-1176. Preview emits the exact reversible manifest. Store that output before applying.
// Run inside the HR service image with its database connection. On staging use an isolated
// ZZ TEST branch via REPAIR_FIXTURE_BRANCH. All modes use the same guarded record selection.
const { Client } = require("pg");
const { createHash } = require("node:crypto");

const branchName = process.env.REPAIR_FIXTURE_BRANCH || "Oto Play Park, Central Floresta";
const mode = process.argv[2] || "preview";
const manifestArg = process.argv[3];
const signature = rows => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

async function run() {
  if (!["preview", "apply", "undo"].includes(mode)) throw Error("Unknown repair mode");
  if (process.env.REPAIR_FIXTURE_BRANCH && !branchName.startsWith("ZZ TEST ")) throw Error("Expected a ZZ TEST branch");
  const fixture = branchName.startsWith("ZZ TEST ");
  const count = fixture ? Number(process.env.REPAIR_FIXTURE_COUNT) : 94;
  if (!Number.isInteger(count) || count < 1 || count > 94) throw Error("Invalid expected count");
  const manifest = mode === "preview" ? null : JSON.parse(Buffer.from(manifestArg || "", "base64").toString());
  if (manifest && (manifest.branchName !== branchName || manifest.rows.length !== count || signature(manifest.rows) !== manifest.sha256)) {
    throw Error("Manifest verification failed");
  }
  const client = new Client({ connectionString: process.env.DATABASE_URL, options: "-c search_path=otoapp" });
  await client.connect();
  try {
    await client.query(mode === "preview" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    await client.query("SET LOCAL lock_timeout='3s'");
    await client.query("SET LOCAL statement_timeout='10s'");
    if (mode !== "preview") {
      await client.query("LOCK TABLE schedule_assignments IN SHARE ROW EXCLUSIVE MODE");
      await client.query("LOCK TABLE schedule_week_plans IN SHARE MODE");
    }
    const branches = await client.query("select id,tenant_id from branches where trim(name)=$1", [branchName]);
    if (branches.rowCount !== 1) throw Error("Expected exactly one target branch");
    const branch = branches.rows[0];
    const { rows } = await client.query(`
      select a.id, src.id as old, dst.id as target, a.week_plan_id as current,
        a.shift_date::text as workdate, dst.week_start_date::text as due, md5((to_jsonb(a) - 'week_plan_id')::text) as row_hash,
        exists(select 1 from schedule_assignments x where x.id<>a.id and x.tenant_id=a.tenant_id
          and x.shift_row_id=a.shift_row_id and x.shift_date=a.shift_date and x.employee_id=a.employee_id) as duplicate
      from schedule_assignments a
      join schedule_shift_rows r on r.id=a.shift_row_id and r.tenant_id=a.tenant_id
      join shift_groups g on g.id=r.shift_group_id and g.branch_id=r.branch_id and g.tenant_id=a.tenant_id
      join schedule_week_plans src on src.branch_id=r.branch_id and src.tenant_id=a.tenant_id and src.week_start_date=case when a.shift_date < date '2026-12-07' then date '2026-12-07' else date '2026-11-30' end
      left join schedule_week_plans dst on dst.branch_id=r.branch_id and dst.tenant_id=a.tenant_id
        and dst.week_start_date=date_trunc('week',a.shift_date)::date
      where r.branch_id=$1 and a.tenant_id=$2 and trim(g.name)=$4
        and a.shift_date between date '2026-12-01' and date '2026-12-31'
        and (a.week_plan_id=src.id or a.id=any($3::varchar[]))
      order by a.id`, [branch.id, branch.tenant_id, manifest?.rows.map(r => r.id) || [], fixture ? "ZZ TEST Kitchen" : "Kitchen"]);
    if (rows.length !== count || new Set(rows.map(r => r.id)).size !== count || rows.some(r => !r.target || r.duplicate)) {
      throw Error("The target set, weekly plans or conflicts differ from the approved case");
    }
    if (!fixture) {
      const auditedWeeks = new Map([["2026-11-30", 2], ["2026-12-07", 28], ["2026-12-14", 28], ["2026-12-21", 29], ["2026-12-28", 7]]);
      const actualWeeks = new Map();
      for (const row of rows) actualWeeks.set(row.due, (actualWeeks.get(row.due) || 0) + 1);
      for (const [week, expected] of auditedWeeks) {
        if (actualWeeks.get(week) !== expected) throw Error("The weekly totals differ from the approved case");
      }
    }
    const selection = rows.map(({ id, old, target, workdate, row_hash }) => ({ id, old, target, workdate, row_hash }));
    const sha256 = signature(selection);
    if (mode === "preview") {
      const encoded = Buffer.from(JSON.stringify({ branchName, rows: selection, sha256 })).toString("base64");
      console.log("REPAIR_MANIFEST=" + encoded);
    } else {
      if (sha256 !== manifest.sha256) throw Error("The branch, shifts or destination plans changed since preview");
      const source = mode === "apply" ? "old" : "target";
      const dest = mode === "apply" ? "target" : "old";
      if (rows.every(r => r.current === r[dest])) {
        await client.query("COMMIT");
        console.log(JSON.stringify({ mode, count, changed: 0, sha256 }));
        return;
      }
      if (!rows.every(r => r.current === r[source])) throw Error("A week link changed since preview");
      const ids = rows.map(r => r.id);
      const dests = rows.map(r => r[dest]);
      const updated = await client.query(`update schedule_assignments a set week_plan_id=m.dest
        from unnest($1::varchar[],$2::varchar[]) as m(id,dest) where a.id=m.id
        returning a.id, a.week_plan_id, md5((to_jsonb(a)-'week_plan_id')::text) as row_hash`, [ids,dests]);
      const written = new Map(updated.rows.map(r => [r.id,r]));
      if (written.size !== count || !rows.every(r => written.get(r.id)?.week_plan_id === r[dest] && written.get(r.id)?.row_hash === r.row_hash)) {
        throw Error("Repair readback failed");
      }
    }
    await client.query("COMMIT");
    console.log(JSON.stringify({ mode, count, changed: mode === "preview" ? 0 : count, sha256 }));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}
run().catch(error => { console.error("Kitchen week repair failed:", error.code || error.name, error.code ? "" : error.message); process.exitCode = 1; });
