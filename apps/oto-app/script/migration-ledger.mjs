/** Fresh databases have no ledger until Drizzle applies the first migration. */
export async function readMigrationLedger(client, allowMissing = false) {
  try {
    const result = await client.query('select hash from otoapp.__drizzle_migrations order by id');
    return result.rows.map(row => row.hash);
  } catch (error) {
    if (allowMissing && error.code === '42P01') return [];
    throw error;
  }
}

/** Both joined release lines applied some identical files at different timestamps. */
export function verifyMigrationLedger(expected, applied) {
  const unmatched = new Map();
  for (const hash of applied) unmatched.set(hash, (unmatched.get(hash) ?? 0) + 1);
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
}
