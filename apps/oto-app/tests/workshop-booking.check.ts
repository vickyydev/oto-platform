import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTestDatabase, stopTestServer } from "../../../packages/db/src/testing";
import { caller, database, makeGroup, serve, signIn, stopServers } from "./payroll-harness";

const scratch = await createTestDatabase({ otoapp: true });
process.env.DATABASE_URL = scratch.url;
const { pool, q } = database();
try {
  const group = await makeGroup(q, "workshop-booking", ["ZZ TEST workshop branch"]);
  const event = randomUUID();
  await q(`insert into core_events(id, tenant_id, branch_id, event_type, title, event_date, start_time)
    values ($1,$2,$3,'workshop','ZZ TEST workshop','2026-12-03','09:00')`, [event, group.tenant, group.branches[0]]);
  const origin = await serve();
  await signIn(origin, group);
  const api = caller(origin);
  const form = { bookingName: "ZZ TEST family", adultsCount: 1, kidsCount: 0, sourceChannel: "walkin", paymentMethod: "", amountTotal: 0, amountPaid: 0 };
  const book = (body: typeof form) => api(group, "manager", "POST", "/api/events/" + event + "/bookings", body);
  const free = await book(form);
  assert.equal(free.status, 201);
  assert.equal(free.body.paymentMethod, null);
  const deposit = { ...form, amountTotal: 500, amountPaid: 100 };
  assert.equal((await book(deposit)).status, 400);
  const received = await book({ ...deposit, paymentMethod: "cash" });
  assert.equal(received.status, 201);
  assert.equal(received.body.amountPaid, 100);
  const path = "/api/bookings/" + received.body.id;
  assert.equal((await api(group, "manager", "PATCH", path, { amountPaid: 500 })).status, 200);
  const invalid = await api(group, "manager", "PATCH", path, { paymentMethod: "" });
  assert.equal(invalid.status, 400, invalid.body.message);
  assert.equal((await api(group, "manager", "PATCH", path, { arrived: true })).status, 200);
  console.log("Passed workshop booking checks for free entry, deposit, full payment and arrival.");
} finally {
  stopServers();
  await pool.end();
  await scratch.drop();
  await stopTestServer();
}
