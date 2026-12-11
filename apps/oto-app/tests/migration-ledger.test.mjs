import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMigrationLedger, verifyMigrationLedger } from '../script/migration-ledger.mjs';

const expected = [{ tag: 'current_view', hash: 'a' }, { tag: 'current_hosts', hash: 'b' }];
const row = (hash, created_at = '1') => ({ hash, created_at });
const current = [row('b'), row('a', '2')];
const cake = row('51d926743daecdd6559a92f7b0e24fd9c40a507c21ad0c71f1b209f1d5996cc8', '1796457500002');
const hosts = row('e2449f2ec0e8e02e7449dbc4b0c07fdcfbc4e2660208018a8c2610f3c2370954', '1796638959921');

test('compares current SQL content across release lines regardless of order and timestamps', () => {
  assert.deepEqual(verifyMigrationLedger(expected, current), { current: 2, historical: 0, total: 2 });
  assert.throws(() => verifyMigrationLedger(expected, [row('a')]), /Missing: current_hosts/);
  assert.throws(() => verifyMigrationLedger(expected, [row('a'), row('a')]), /Missing: current_hosts. Unexpected rows: 1/);
  assert.throws(() => verifyMigrationLedger(expected, [...current, row('unknown')]), /Unexpected rows: 1/);
});

test('recognises each exact historic staging hash and timestamp at most once, in addition to all current migrations', () => {
  for (const prior of [[cake], [hosts], [hosts, cake]]) {
    assert.deepEqual(verifyMigrationLedger(expected, [...prior, ...current]),
      { current: 2, historical: prior.length, total: current.length + prior.length });
  }
  for (const unexpected of [cake, hosts, row(cake.hash, hosts.created_at), row('unknown', cake.created_at), ...current]) {
    assert.throws(() => verifyMigrationLedger(expected, [...current, cake, hosts, unexpected]), /Unexpected rows: 1/);
  }
  for (const old of [cake, hosts]) {
    assert.throws(() => verifyMigrationLedger(expected, [row('a'), old]), /Missing: current_hosts/);
    assert.throws(() => verifyMigrationLedger(expected, [row('b'), old]), /Missing: current_view/);
    assert.throws(() => verifyMigrationLedger(expected, [...current, row(old.hash, '0')]), /Unexpected rows: 1/);
  }
});

test('only an absent first-run table is accepted, and only before the migration', async () => {
  const unreadable = code => ({ query: async () => { throw Object.assign(new Error('ledger error'), { code }); } });
  assert.deepEqual(await readMigrationLedger(unreadable('42P01'), true), []);
  await assert.rejects(readMigrationLedger(unreadable('42P01')), { code: '42P01' });
  await assert.rejects(readMigrationLedger(unreadable('42501'), true), { code: '42501' });
  const client = { query: async sql => {
    assert.match(sql, /select hash, created_at from otoapp\.__drizzle_migrations/);
    return { rows: [cake, ...current] };
  } };
  assert.deepEqual(await readMigrationLedger(client), [cake, ...current]);
});
