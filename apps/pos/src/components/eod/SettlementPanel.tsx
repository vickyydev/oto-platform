import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTHB } from '@oto/shared';
import { ApiError, idemKey } from '@/api/client';
import { settlementsApi, settlementWord, type SettlementSummary } from '@/api/settlements';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/** Settlement stays separate from the count: it never rewrites a locked End of Day. */
export function SettlementPanel({
  branchId,
  date,
  canSettle,
  look,
}: {
  branchId: string;
  date: string;
  canSettle: boolean;
  /**
   * SCRUM-1236 — the iPad's End of Day as the owner's design draws it: the
   * words beside the title, the fields and buttons a finger's height. The
   * phone keeps its own.
   */
  look?: 'till';
}) {
  const till = look === 'till';
  const select = till
    ? 'h-11 rounded-[10px] bg-card border border-border px-3 text-sm text-foreground w-full'
    : 'h-10 rounded-lg bg-muted border border-border px-2 text-sm text-foreground w-full';
  const action = till ? 'h-11 min-w-[140px]' : undefined;
  const [data, setData] = useState<SettlementSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [tid, setTid] = useState('');
  const current = useRef(`${branchId}:${date}`);
  const scope = `${branchId}:${date}`;
  current.current = scope;
  // A lost answer is retried with the same identity; never silently settle twice.
  const runKeys = useRef(new Map<string, string>());
  const load = useCallback(async () => {
    try {
      const result = await settlementsApi.read(branchId, date);
      if (current.current === scope) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (current.current === scope)
        setError(err instanceof Error ? err.message : 'Could not read settlement.');
    }
  }, [branchId, date, scope]);
  useEffect(() => {
    setData(null);
    setError(null);
    setNotice(null);
    setDeviceId('');
    setTid('');
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function run() {
    if (running || !deviceId) return;
    const key = `${scope}:${deviceId}`;
    const idempotencyKey = runKeys.current.get(key) ?? idemKey();
    runKeys.current.set(key, idempotencyKey);
    setRunning(key);
    setError(null);
    setNotice(null);
    try {
      await settlementsApi.run(branchId, date, deviceId, idempotencyKey);
      runKeys.current.delete(key);
      if (current.current === scope) {
        setNotice('Settlement requested. The batch status below updates automatically.');
        await load();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT') runKeys.current.delete(key);
      if (current.current === scope)
        setError(err instanceof Error ? err.message : 'Could not request settlement.');
    } finally {
      setRunning(null);
    }
  }

  async function download() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await settlementsApi.export(branchId, date, tid || undefined);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `settlement-${date}-${tid ? tid.replace(/[^a-zA-Z0-9_-]/g, '_') : 'all'}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      if (current.current === scope)
        setError(err instanceof Error ? err.message : 'Could not download settlement.');
    } finally {
      setBusy(false);
    }
  }

  const tids = [
    ...new Set(
      [...(data?.devices ?? []), ...(data?.batches ?? []), ...(data?.unmatchedAttempts ?? [])]
        .map((row) => row.tid)
        .filter((value): value is string => !!value),
    ),
  ];
  const waiting = data?.batches.some(
    (batch) => batch.deviceId === deviceId && batch.state === 'pending',
  );
  return (
    <Card className={till ? 'rounded-[14px] bg-card shadow-none px-4 pt-3 pb-3.5 space-y-2.5' : 'p-4 sm:p-5 bg-card/50 space-y-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={till ? 'min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5' : 'contents'}>
          <h3 className={till ? 'text-sm font-bold' : 'text-sm font-semibold'}>Payment settlement</h3>
          {till && <SettlementNote />}
        </div>
        <Button variant="outline" size="sm" className={till ? 'h-11 shrink-0' : undefined} onClick={() => void load()}>
          Refresh settlement
        </Button>
      </div>
      {!till && <SettlementNote />}
      {error && (
        <p role="alert" className="text-sm text-amber-600">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {!data && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading settlement…
        </p>
      )}
      {data && (
        <>
          {canSettle && (
            <div className="flex flex-wrap gap-2 items-end">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground flex-1 min-w-0">
                Terminal
                <select
                  aria-label="Settlement terminal"
                  className={select}
                  value={deviceId}
                  onChange={(event) => setDeviceId(event.target.value)}
                  disabled={!!running}
                >
                  <option value="">Choose terminal</option>
                  {data.devices.map((device) => (
                    <option key={device.id} value={device.id}>
                      {device.label} · {device.tid ?? 'No TID'}
                      {device.provider === 'simulator' ? ' (simulator)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="outline"
                className={action}
                disabled={!deviceId || !!running || waiting}
                onClick={() => void run()}
              >
                {running || waiting ? 'Waiting for terminal…' : 'Run settlement'}
              </Button>
            </div>
          )}
          {canSettle && data.devices.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No active payment terminal is configured for this park.
            </p>
          )}
          <SettlementResults data={data} />
          <div className="flex flex-wrap gap-2 items-end">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground flex-1 min-w-0">
              Export payments
              <select
                aria-label="Export payment scope"
                className={select}
                value={tid}
                onChange={(event) => setTid(event.target.value)}
              >
                <option value="">All card and QR payments</option>
                {tids.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <Button variant="outline" className={action} disabled={busy} onClick={() => void download()}>
              {busy ? 'Downloading…' : 'Download CSV'}
            </Button>
          </div>
          <p className={cn('text-muted-foreground', till ? 'text-[11px]' : 'text-xs')}>
            Payments without a terminal ID have a blank TID in the all-payments CSV.
          </p>
        </>
      )}
    </Card>
  );
}

function SettlementNote() {
  return (
    <p className="text-xs text-muted-foreground">
      Compare terminal and 2C2P batches with recorded payments. A closed day's cash count stays
      unchanged.
    </p>
  );
}

export function SettlementResults({ data }: { data: SettlementSummary }) {
  return (
    <div className="space-y-3 text-sm">
      {data.batches.length === 0 && (
        <p className="text-muted-foreground">No settlement batches for this day.</p>
      )}
      {data.batches.map((batch) => (
        <div key={batch.id} className="rounded-xl border border-border p-3 space-y-1">
          <div className="flex flex-wrap justify-between gap-2">
            <strong>
              {batch.source === '2c2p' ? '2C2P import' : `Terminal ${batch.tid ?? 'without TID'}`}
            </strong>
            <span className={batch.state === 'matched' ? 'text-emerald-600' : 'text-amber-600'}>
              {settlementWord(batch.state)}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {batch.matched} matched · {batch.unmatched} unmatched · {batch.mismatched} differ
          </p>
          {batch.state === 'unsupported' && (
            <p className="text-xs">
              This terminal cannot provide settlement through the box. No payments were marked
              settled.
            </p>
          )}
        </div>
      ))}
      {data.lines.length > 0 && (
        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer font-medium">
            Batch lines ({data.lines.length})
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {data.lines.map((line) => (
              <li key={line.id} className="py-2 break-words">
                <div className="flex flex-wrap justify-between gap-1">
                  <span>
                    {line.method === 'card' ? 'Card' : 'QR'} · {line.tid ?? 'No TID'} · {line.transactionType ?? 'payment'}
                  </span>
                  <strong>{formatTHB(line.amountSatang)}</strong>
                </div>
                <p>{settlementWord(line.match)}</p>
                <p className="text-xs text-muted-foreground break-all">
                  Invoice: {line.invoiceNo ?? '—'} · Approval: {line.approvalCode ?? '—'} ·
                  Reference: {line.tranRef ?? line.terminalRef ?? '—'}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {data.unmatchedAttempts.length > 0 && (
        <details className="rounded-xl border border-amber-500/30 p-3">
          <summary className="cursor-pointer font-medium">
            Payments without a matched settlement ({data.unmatchedAttempts.length})
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {data.unmatchedAttempts.map((attempt) => (
              <li key={attempt.id} className="py-2 break-words">
                <div className="flex flex-wrap justify-between gap-1">
                  <span>
                    {attempt.method === 'card' ? 'Card' : 'QR'} · {attempt.tid ?? 'No TID'}
                  </span>
                  <strong>{formatTHB(attempt.amountSatang)}</strong>
                </div>
                <p className="text-xs text-muted-foreground break-all">
                  {attempt.invoiceNo ?? 'No invoice'} ·{' '}
                  {attempt.status === 'awaiting_settlement'
                    ? 'Awaiting settlement'
                    : 'Approved payment'}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
