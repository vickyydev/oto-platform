// seed: its own — two ZZ TEST park groups, made here and removed afterwards.
// Not a Playwright file: it mounts the directory routes on a bare server and
// needs a database whose otoapp schema the app's migrator has built.
//
// SCRUM-1200 — a birthday party booked at a till (`POST
// /api/directory/party-bookings`, migration 0074) and the packages a till
// offers (`GET /api/directory/birthday-packages`):
//   - a tenant-bound directory key with `events:write` is the only way in;
//   - no phone, or one that is not E.164, is refused 422 phone_required and
//     nothing is written;
//   - the party is an Upcoming birthday at the mapped app branch with the
//     package applied (snapshot), a BEO billing row, the phone, a booking
//     number, the host's answer and who booked it; end time = start + the
//     package's hours; otoapp_v.events shows the number and the answer;
//   - the same id with the same booking is a replay, with another booking
//     id_in_use; booking numbers are unique, also when made at once;
//   - a fourth party overlapping three is refused party_slot_needs_approval
//     with the three named (a cancelled one does not count, a later one is
//     free); an approval covers it only when approvalCoversPartySlot says so
//     (both branches through a stub; the shipped function, which reads
//     approval_requests, does not recognise an unknown request);
//   - the packages: active, this park group's, for any park or this one, with
//     the day-price fallbacks; a park the app has no branch for is refused;
//   - the derived label (shared/partyBookingLabel.ts) and the Staff BEO's POS booking line.
//
// Run from apps/oto-app: DATABASE_URL=<migrated scratch> npx tsx tests/directory-party-booking.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import pg from "pg";
import { directoryPartyBookingRouter } from "../server/directory/partyBookingRoutes";
import { createPartyBooking, type PartyBookingInput } from "../server/directory/partyBookings";
import { approvalCoversPartySlot } from "../server/lib/approvalCoversPartySlot";
import { generateDirectoryKey, hashDirectoryKey } from "../server/directory/clientAuth";
import { partyBookingLabelOf, guestOrdersPaidByLineOf } from "../shared/partyBookingLabel";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("directory-party-booking.check: DATABASE_URL is not set");
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 6 });
const results: Record<string, boolean> = {};
const failures: Record<string, string> = {};
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results[name] = true;
  } catch (error) {
    results[name] = false;
    failures[name] = error instanceof Error ? error.message : String(error);
  }
}

const run = randomUUID().slice(0, 8);
const tenants = { park: randomUUID(), other: randomUUID() };
const appBranches = { park: randomUUID(), second: randomUUID(), other: randomUUID() };
const coreBranches = { park: randomUUID(), second: randomUUID(), other: randomUUID(), unmapped: randomUUID() };
const keys = { park: generateDirectoryKey(), other: generateDirectoryKey(), noScope: generateDirectoryKey() };
const templates = { party: randomUUID(), anyPark: randomUUID(), inactive: randomUUID(), secondPark: randomUUID(), otherTenant: randomUUID() };
const DAY = "2099-06-20";

let server: Server | undefined;
let base = "";

async function post(body: unknown, key: string | null = keys.park) {
  const response = await fetch(`${base}/api/directory/party-bookings`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}

async function packages(coreBranchId: string, key: string = keys.park) {
  const response = await fetch(`${base}/api/directory/birthday-packages?coreBranchId=${coreBranchId}`, {
    headers: { authorization: `Bearer ${key}` },
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}

const count = async (sql: string, params: unknown[]) =>
  Number((await pool.query<{ n: string }>(`select count(*) as n from ${sql}`, params)).rows[0]!.n);

const booking = (over: Partial<PartyBookingInput> & Record<string, unknown> = {}) => ({
  id: randomUUID(),
  coreBranchId: coreBranches.park,
  eventDate: DAY,
  startTime: "14:00",
  packageTemplateId: templates.party,
  contactPhone: "+66800000001",
  hostName: "ZZ TEST Host",
  childName: "ZZ TEST Nok",
  kids: 10,
  adults: 8,
  note: "ZZ TEST note",
  guestOrdersPaidBy: "host_pays",
  createdByName: "ZZ TEST Reception",
  ...over,
});

try {
  await pool.query(`insert into tenants (id, name, slug) values ($1, $3, $5), ($2, $4, $6)`, [
    tenants.park, tenants.other, `ZZ TEST 1200 park ${run}`, `ZZ TEST 1200 other ${run}`, `zz-1200-park-${run}`, `zz-1200-other-${run}`,
  ]);
  await pool.query(
    `insert into branches (id, tenant_id, name, address, core_branch_id)
     values ($1, $2, 'ZZ TEST 1200 park', 'Phuket', $3), ($4, $2, 'ZZ TEST 1200 second', 'Phuket', $5),
            ($6, $7, 'ZZ TEST 1200 other', 'Phuket', $8)`,
    [appBranches.park, tenants.park, coreBranches.park, appBranches.second, coreBranches.second, appBranches.other, tenants.other, coreBranches.other],
  );
  await pool.query(
    `insert into birthday_package_templates
       (id, tenant_id, name, is_active, base_price, hours, kids_included, adults_included, price_weekday, price_weekend,
        extra_child_weekday, extra_child_weekend, sort_order, branch_id)
     values ($1, $6, 'ZZ TEST Party 10', true, 1000000, 3, 10, 10, 1200000, 1500000, 50000, 60000, 1, $7),
            ($2, $6, 'ZZ TEST Any park', true, 800000, null, null, null, null, null, null, null, 0, null),
            ($3, $6, 'ZZ TEST Old', false, 500000, 2, null, null, null, null, null, null, 2, null),
            ($4, $6, 'ZZ TEST Second park', true, 900000, 2, null, null, 900000, null, null, null, 3, $8),
            ($5, $9, 'ZZ TEST Other group', true, 900000, 2, null, null, null, null, null, null, 0, null)`,
    [templates.party, templates.anyPark, templates.inactive, templates.secondPark, templates.otherTenant, tenants.park, appBranches.park, appBranches.second, tenants.other],
  );
  await pool.query(
    `insert into package_line_item_templates (package_template_id, category, label, qty_default, included, sort_order)
     values ($1, 'food', 'ZZ TEST pizza', 1, true, 0)`,
    [templates.party],
  ).catch(() => undefined);
  const client = (key: string, tenant: string, scopes: string[]) =>
    pool.query(`insert into directory_clients (tenant_id, name, key_hash, scopes, is_active) values ($1, $2, $3, $4, true)`, [
      tenant, `ZZ TEST 1200 ${run}`, hashDirectoryKey(key), scopes,
    ]);
  await client(keys.park, tenants.park, ["events:write"]);
  await client(keys.other, tenants.other, ["events:write"]);
  await client(keys.noScope, tenants.park, []);

  const app = express();
  app.use(express.json());
  app.use(directoryPartyBookingRouter(pool));
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: "Internal server error", message: err.message });
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await check("keyOnly", async () => {
    assert.equal((await post(booking(), null)).status, 401, "no key");
    assert.equal((await post(booking(), keys.noScope)).status, 403, "a key without events:write");
    assert.equal((await post({ ...booking(), extra: true })).status, 400, "a body it does not take");
    assert.equal((await post(booking({ guestOrdersPaidBy: "nobody" as never }))).status, 400, "the answer is one of two");
    const { guestOrdersPaidBy: _left, ...noAnswer } = booking();
    assert.equal((await post(noAnswer)).status, 400, "the answer is required");
    assert.equal(await count("core_events where tenant_id = $1", [tenants.park]), 0);
  });

  await check("missingPhone", async () => {
    for (const contactPhone of [undefined, null, "", "0812345678", "+66 81 234"]) {
      const res = await post(booking({ contactPhone: contactPhone as never }));
      assert.equal(res.status, 422, `${String(contactPhone)}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error, "phone_required");
    }
    assert.equal(await count("core_events where tenant_id = $1", [tenants.park]), 0, "nothing written");
    assert.equal(await count("event_statuses where tenant_id = $1", [tenants.park]), 0, "no status for a refusal");
  });

  await check("unmappedBranchAndPackage", async () => {
    const unmapped = await post(booking({ coreBranchId: coreBranches.unmapped }));
    assert.equal(unmapped.status, 409);
    assert.equal(unmapped.body.error, "branch_not_mapped");
    for (const packageTemplateId of [templates.inactive, templates.secondPark, templates.otherTenant, randomUUID()]) {
      const res = await post(booking({ packageTemplateId }));
      assert.equal(res.status, 404, packageTemplateId);
      assert.equal(res.body.error, "package_not_found");
    }
    assert.equal(await count("core_events where tenant_id = $1", [tenants.park]), 0);
  });

  const first = booking();
  let firstNumber = "";
  await check("happyPath", async () => {
    const res = await post(first);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const event = res.body.event;
    assert.equal(res.body.replayed, false);
    assert.equal(res.body.overlapCount, 0);
    assert.equal(event.id, first.id);
    assert.match(event.bookingNumber, /^B-\d+$/);
    firstNumber = event.bookingNumber;
    assert.equal(event.branchId, appBranches.park);
    assert.equal(event.coreBranchId, coreBranches.park);
    assert.equal(event.status, "upcoming");
    assert.equal(event.statusName, "Upcoming");
    assert.equal(event.eventDate, DAY);
    assert.equal(event.startTime, "14:00");
    assert.equal(event.endTime, "17:00", "start + the package's 3 hours");
    assert.equal(event.packageTemplateId, templates.party);
    assert.equal(event.packageName, "ZZ TEST Party 10");
    assert.equal(event.guestOrdersPaidBy, "host_pays");
    assert.ok(!Number.isNaN(Date.parse(event.createdAt)));
    const row = (await pool.query(`select * from core_events where id = $1`, [first.id])).rows[0];
    assert.equal(row.event_type, "birthday");
    assert.equal(row.tenant_id, tenants.park);
    assert.equal(row.title, "ZZ TEST Nok's birthday");
    assert.equal(row.num_children, 10);
    assert.equal(row.num_adults, 8);
    assert.equal(row.child_name, "ZZ TEST Nok");
    assert.equal(row.booking_name, "ZZ TEST Host");
    assert.equal(row.parent_name, "ZZ TEST Host");
    assert.equal(row.whatsapp_phone_raw, "+66800000001");
    assert.equal(row.whatsapp_phone_e164, "+66800000001");
    assert.equal(row.whatsapp_parse_valid, true);
    assert.equal(row.internal_staff_notes, "ZZ TEST note");
    assert.equal(row.guest_orders_paid_by, "host_pays");
    assert.equal(row.pos_created_by_name, "ZZ TEST Reception");
    assert.equal(row.prepayment_amount, null, "no deposit at booking");
    assert.equal(await count("event_statuses where tenant_id = $1", [tenants.park]), 4, "the board's four defaults");
    assert.equal(await count("beo_event_billing where event_id = $1", [first.id]), 1, "the BEO billing row");
    const snap = (await pool.query(`select template_id, price_weekday, price_weekend, hours from beo_package_snapshots where event_id = $1`, [first.id])).rows;
    assert.equal(snap.length, 1, "the package snapshot");
    assert.equal(snap[0].template_id, templates.party);
    assert.equal(snap[0].price_weekday, 1200000);
    assert.equal(snap[0].price_weekend, 1500000);
    const view = (await pool.query(`select booking_number, guest_orders_paid_by, type, deposit_satang from otoapp_v.events where id = $1`, [first.id])).rows[0];
    assert.equal(view.booking_number, firstNumber, "the view shows the booking number");
    assert.equal(view.guest_orders_paid_by, "host_pays", "and the host's answer");
    assert.equal(view.type, "party");
    assert.equal(Number(view.deposit_satang), 0);
  });

  await check("replay", async () => {
    const again = await post(first);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.replayed, true);
    assert.equal(again.body.event.bookingNumber, firstNumber);
    const other = await post({ ...first, startTime: "15:00" });
    assert.equal(other.status, 409);
    assert.equal(other.body.error, "id_in_use");
    const otherGroup = await post({ ...first, coreBranchId: coreBranches.other }, keys.other);
    assert.equal(otherGroup.status, 409);
    assert.equal(otherGroup.body.error, "id_in_use");
    assert.equal(await count("core_events where id = $1", [first.id]), 1);
  });

  const numbers = new Set<string>();
  await check("bookingNumbersUnique", async () => {
    numbers.add(firstNumber);
    // Three at once, at times apart from the 14:00 party, in another park.
    const made = await Promise.all(
      ["09:00", "12:00", "18:00"].map((startTime) => post(booking({ startTime, coreBranchId: coreBranches.second, packageTemplateId: templates.anyPark }))),
    );
    for (const res of made) {
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.event.endTime, `${String(Number(res.body.event.startTime.slice(0, 2)) + 2).padStart(2, "0")}:00`, "2 hours when the package names none");
      numbers.add(res.body.event.bookingNumber);
    }
    assert.equal(numbers.size, 4, [...numbers].join(", "));
    const dup = await pool
      .query(`update core_events set booking_number = $1 where id = $2`, [firstNumber, made[0]!.body.event.id])
      .then(() => "written", (error: { code?: string }) => error.code);
    assert.equal(dup, "23505", "the index refuses a second B-number in a park group");
  });

  const second = booking({ startTime: "15:00" });
  const third = booking({ startTime: "13:00" });
  const cancelled = booking({ startTime: "14:30" });
  await check("fourthRefused", async () => {
    assert.equal((await post(second)).status, 201);
    assert.equal((await post(third)).body.overlapCount, 2, "13:00-16:00 overlaps 14:00 and 15:00");
    // A cancelled party at the same time does not count; an archived one neither.
    assert.equal((await post(cancelled)).status, 409, "a fourth before it is cancelled");
    await pool.query(
      `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, status)
       values ($1, $2, $3, 'birthday', 'ZZ TEST cancelled', $4, '14:00', '16:00', 'cancelled'),
              ($5, $2, $3, 'private_event', 'ZZ TEST archived', $4, '14:00', '16:00', 'upcoming')`,
      [randomUUID(), tenants.park, appBranches.park, DAY, cancelled.id],
    );
    await pool.query(`update core_events set is_archived = true where id = $1`, [cancelled.id]);
    const fourth = booking({ startTime: "15:30" });
    const res = await post(fourth);
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.error, "party_slot_needs_approval");
    assert.equal(res.body.details.overlapCount, 3);
    assert.deepEqual(
      res.body.details.overlapping.map((p: { id: string }) => p.id).sort(),
      [first.id, second.id, third.id].sort(),
    );
    assert.deepEqual(Object.keys(res.body.details.overlapping[0]).sort(), ["endTime", "id", "startTime", "status", "title"]);
    assert.equal(await count("core_events where id = $1", [fourth.id]), 0, "nothing written");
    // An approval the shipped function does not recognise does not cover it.
    const withApproval = await post({ ...fourth, approvalRequestId: randomUUID() });
    assert.equal(withApproval.status, 409);
    assert.equal(withApproval.body.error, "party_slot_needs_approval");
    // A party after the others end is free, and a private event counts as a party.
    const later = await post(booking({ startTime: "18:00" }));
    assert.equal(later.status, 201, JSON.stringify(later.body));
    assert.equal(later.body.overlapCount, 0);
  });

  await check("approvalStubBothBranches", async () => {
    const probe = await pool.connect();
    try {
      const unknown = {
        tenantId: tenants.park,
        branchId: appBranches.park,
        approvalRequestId: randomUUID(),
        eventDate: DAY,
        startTime: "14:00",
        eventId: randomUUID(),
      };
      assert.equal(await approvalCoversPartySlot(probe, unknown), false, "the shipped function: an unknown request covers nothing");
    } finally {
      probe.release();
    }
    const asked: unknown[] = [];
    const refused = booking({ startTime: "15:30", approvalRequestId: randomUUID() });
    const no = await createPartyBooking(pool, tenants.park, refused as PartyBookingInput, {
      covers: async (_tx, query) => {
        asked.push(query);
        return false;
      },
    });
    assert.equal(no.ok, false);
    assert.equal(!no.ok && no.error, "party_slot_needs_approval");
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0], {
      tenantId: tenants.park,
      branchId: appBranches.park,
      approvalRequestId: refused.approvalRequestId,
      eventDate: DAY,
      startTime: "15:30",
      eventId: refused.id,
    });
    const approved = booking({ startTime: "15:30", approvalRequestId: randomUUID() });
    const yes = await createPartyBooking(pool, tenants.park, approved as PartyBookingInput, { covers: async () => true });
    assert.equal(yes.ok, true, JSON.stringify(yes));
    assert.equal(yes.ok && yes.status, 201);
    assert.equal(yes.ok && yes.body.overlapCount, 4, "15:30-18:30 overlaps 13:00, 14:00, 15:00 and 18:00");
    // Without an approval id the stub is never asked.
    const notAsked: unknown[] = [];
    const none = await createPartyBooking(pool, tenants.park, booking({ startTime: "15:45" }) as PartyBookingInput, {
      covers: async (_tx, q) => {
        notAsked.push(q);
        return true;
      },
    });
    assert.equal(none.ok, false);
    assert.equal(notAsked.length, 0);
  });

  await check("packages", async () => {
    const res = await packages(coreBranches.park);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.packages.map((p: { name: string }) => p.name), ["ZZ TEST Any park", "ZZ TEST Party 10"], "active, any park or this one, in order");
    const [anyPark, party] = res.body.packages;
    assert.equal(anyPark.priceWeekdaySatang, 800000, "weekday falls back to the base price");
    assert.equal(anyPark.priceWeekendSatang, 800000, "weekend falls back to the weekday");
    assert.equal(anyPark.hours, null);
    assert.deepEqual(party, {
      templateId: templates.party,
      name: "ZZ TEST Party 10",
      description: null,
      includedSummary: null,
      kidsIncluded: 10,
      adultsIncluded: 10,
      hours: 3,
      priceWeekdaySatang: 1200000,
      priceWeekendSatang: 1500000,
      extraChildWeekdaySatang: 50000,
      extraChildWeekendSatang: 60000,
      extraAdultWeekdaySatang: null,
      extraAdultWeekendSatang: null,
      sortOrder: 1,
      // SCRUM-1200 (CUSTOM_PARTY_CONTRACT.md 7.1): a fixed package, with no add-on lines.
      pricingMode: "fixed",
      addOns: [],
    });
    const second = await packages(coreBranches.second);
    assert.deepEqual(second.body.packages.map((p: { name: string }) => p.name), ["ZZ TEST Any park", "ZZ TEST Second park"]);
    const unmapped = await packages(coreBranches.unmapped);
    assert.equal(unmapped.status, 409);
    assert.equal(unmapped.body.error, "branch_not_mapped");
    assert.equal((await packages(coreBranches.park, keys.other)).status, 409, "another park group's park is not mapped for this key");
    const bad = await fetch(`${base}/api/directory/birthday-packages?coreBranchId=nope`, { headers: { authorization: `Bearer ${keys.park}` } });
    assert.equal(bad.status, 400);
  });

  await check("label", () => {
    const of = (eventType: string | null, status: string | null, depositThb: number | null) => partyBookingLabelOf({ eventType, status, depositThb });
    assert.equal(of("birthday", "upcoming", 0), "pending_deposit");
    assert.equal(of("birthday", "upcoming", null), "pending_deposit");
    assert.equal(of("birthday", "upcoming", 1), "confirmed");
    assert.equal(of("birthday", "tentative", 3000), "confirmed", "any status but the three");
    assert.equal(of("birthday", "status_7", 0), "pending_deposit");
    assert.equal(of("birthday", null, 0), "pending_deposit");
    for (const status of ["cancelled", "completed", "in_progress", " Cancelled "]) {
      assert.equal(of("birthday", status, 0), null, status);
      assert.equal(of("birthday", status, 500), null, status);
    }
    for (const eventType of ["private_event", "school_group", "camp", null]) {
      assert.equal(of(eventType, "upcoming", 0), null, String(eventType));
    }
    assert.equal(of("birthday", "upcoming", Number.NaN), "pending_deposit");
    assert.equal(guestOrdersPaidByLineOf("host_pays"), "Who pays for what guests order during the party? The host (on the party bill)");
    assert.equal(guestOrdersPaidByLineOf("guests_pay"), "Who pays for what guests order during the party? Each guest pays their own order");
    assert.equal(guestOrdersPaidByLineOf(null), null);
    assert.equal(guestOrdersPaidByLineOf("other"), null);
  });

  await check("print", async () => {
    // The Staff BEO's print module reads the app's config; nothing here stores a file.
    process.env.APP_ENV ??= "dev";
    process.env.STORAGE_ENV_PREFIX ??= "zz-test-1200";
    process.env.OBJECT_STORAGE ??= "local";
    process.env.DEPLOY_ENV ??= "local";
    process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
    const { beoPdfHtml } = await import("../server/pdf");
    const party = { eventTitle: "ZZ TEST print", eventDate: "2099-12-05", startTime: "11:00", status: "upcoming", eventType: "birthday" };
    const booked = await beoPdfHtml({ ...party, bookingNumber: "B-1001", guestOrdersPaidBy: "host_pays" });
    const line = /data-fact="pos-booking"><span class="info-label">([^<]*)<\/span><span class="info-value">([^<]*)<\/span>/.exec(booked);
    assert.ok(line, "the Party block's POS booking line");
    assert.deepEqual([line![1], line![2]], ["Booked at the POS:", "B-1001 · Who pays for what guests order during the party? The host (on the party bill)"]);
    assert.equal((await beoPdfHtml(party)).includes('data-fact="pos-booking"'), false, "a party not booked at a till prints no line");
  });
} finally {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  const all = Object.values(tenants);
  await pool
    .query(`delete from beo_package_snapshot_items where snapshot_id in (select s.id from beo_package_snapshots s join core_events e on e.id = s.event_id where e.tenant_id = any($1::uuid[]))`, [all])
    .catch(() => undefined);
  await pool.query(`delete from beo_package_snapshots where event_id in (select id from core_events where tenant_id = any($1::uuid[]))`, [all]).catch(() => undefined);
  await pool.query(`delete from beo_kitchen_plans where event_id in (select id from core_events where tenant_id = any($1::uuid[]))`, [all]).catch(() => undefined);
  await pool.query(`delete from beo_event_billing where event_id in (select id from core_events where tenant_id = any($1::uuid[]))`, [all]).catch(() => undefined);
  await pool.query(`delete from core_events where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from package_line_item_templates where package_template_id in (select id from birthday_package_templates where tenant_id = any($1::uuid[]))`, [all]).catch(() => undefined);
  await pool.query(`delete from birthday_package_templates where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from event_statuses where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from directory_clients where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from branches where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from tenants where id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.end();
}

console.log(JSON.stringify({ results, failures }, null, 2));
if (Object.values(results).some((ok) => !ok) || Object.keys(results).length !== 11) process.exit(1);
