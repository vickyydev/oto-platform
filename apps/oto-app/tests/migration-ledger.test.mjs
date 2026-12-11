import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMigrationLedger, verifyMigrationLedger } from '../script/migration-ledger.mjs';

const expected = [{ tag: 'first', hash: 'a' }, { tag: 'second', hash: 'b' }];

test('compares SQL content across release lines regardless of order and timestamps', () => {
  verifyMigrationLedger(expected, ['b', 'a']);
  assert.throws(() => verifyMigrationLedger(expected, ['a']), /Missing: second/);
  assert.throws(() => verifyMigrationLedger(expected, ['a', 'a']), /Missing: second. Unexpected rows: 1/);
  assert.throws(() => verifyMigrationLedger(expected, ['a', 'b', 'unknown']), /Unexpected rows: 1/);
});

test('only an absent first-run table is accepted, and only before the migration', async () => {
  const unreadable = code => ({ query: async () => { throw Object.assign(new Error('ledger error'), { code }); } });
  assert.deepEqual(await readMigrationLedger(unreadable('42P01'), true), []);
  await assert.rejects(readMigrationLedger(unreadable('42P01')), { code: '42P01' });
  await assert.rejects(readMigrationLedger(unreadable('42501'), true), { code: '42501' });
  assert.deepEqual(await readMigrationLedger({ query: async () => ({ rows: [{ hash: 'b' }, { hash: 'a' }] }) }), ['b', 'a']);
});
