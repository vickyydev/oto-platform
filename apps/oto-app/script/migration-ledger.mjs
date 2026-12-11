/** Fresh databases have no ledger until Drizzle applies the first migration. */
export async function readMigrationLedger(client, allowMissing = false) {
  try {
    const result = await client.query('select hash, created_at from otoapp.__drizzle_migrations order by id');
    return result.rows;
  } catch (error) {
    if (allowMissing && error.code === '42P01') return [];
    throw error;
  }
}

// Two staging-only steps were applied before the HR release lines joined.
// da4a165b0: 0071_otoapp_v_event_packages_approved_park_cake. The current 0077 replaces that view.
// d56d2d80f: 0072_beo_supporting_hosts. The current 0073 adds the column if it is absent.
// Each SQL hash and timestamp is from its own committed journal. Neither counts toward the current journal.
const historicalRows = [
  '51d926743daecdd6559a92f7b0e24fd9c40a507c21ad0c71f1b209f1d5996cc8:1796457500002',
  'e2449f2ec0e8e02e7449dbc4b0c07fdcfbc4e2660208018a8c2610f3c2370954:1796638959921',
];

/** Both joined release lines applied some current SQL files at different timestamps. */
export function verifyMigrationLedger(expected, applied) {
  const historical = new Set(historicalRows);
  const unmatched = new Map();
  for (const row of applied) {
    if (historical.delete(`${row.hash}:${row.created_at}`)) continue;
    unmatched.set(row.hash, (unmatched.get(row.hash) ?? 0) + 1);
  }
  const missing = [];
  for (const { hash, tag } of expected) {
    const copies = unmatched.get(hash) ?? 0;
    if (copies) unmatched.set(hash, copies - 1);
    else missing.push(tag);
  }
  const extra = [...unmatched.values()].reduce((total, count) => total + count, 0);
  if (missing.length || extra) {
    throw new Error(`HR migration ledger mismatch: ${applied.length} recorded, ${expected.length} expected. Missing: ${missing.join(', ') || 'none'}. Unexpected rows: ${extra}.`);
  }
  return { current: expected.length, historical: historicalRows.length - historical.size, total: applied.length };
}
