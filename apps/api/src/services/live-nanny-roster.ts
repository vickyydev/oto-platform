import type { Db } from '@oto/db';
import type { Pool, PoolClient } from 'pg';
import { nannyRosterOf } from './checkin';
import { syncNannyDuty } from './nanny-duty';

const channel = 'oto_nanny_roster_changed';
const recoveryMs = 30_000;

interface Watch {
  operatorId: string;
  branchId: string;
  subscribers: Set<() => void>;
  snapshot?: string;
  pending: boolean;
  running: boolean;
}

/** One database listener per API process and one schedule read per watched branch. */
export function liveNannyRosters(db: Db, reportError: (error: unknown) => void, now = () => new Date()) {
  const watches = new Map<string, Watch>();
  const pool = (db as Db & { $client?: Pool }).$client;
  let client: PoolClient | undefined;
  let connecting = false;
  let stopped = false;
  let clock: ReturnType<typeof setInterval> | undefined;

  async function refresh(watch: Watch) {
    watch.pending = true;
    if (watch.running) return;
    watch.running = true;
    try {
      while (watch.pending && watch.subscribers.size > 0 && !stopped) {
        watch.pending = false;
        const { operatorId, branchId } = watch;
        const at = now();
        await syncNannyDuty(db, { operatorId, branchId, actorAccountId: null },
          { operatorId, branchId, actorAccountId: null, now: at });
        const roster = await nannyRosterOf(db, branchId, at);
        const snapshot = JSON.stringify(roster.sort((a, b) => a.id.localeCompare(b.id)));
        if (snapshot !== watch.snapshot) {
          watch.snapshot = snapshot;
          for (const changed of watch.subscribers) changed();
        }
      }
    } catch (error) { reportError(error); }
    finally { watch.running = false; }
  }

  function refreshAll() {
    for (const watch of watches.values()) void refresh(watch);
  }

  function disconnect() {
    const previous = client;
    client = undefined;
    if (previous) {
      previous.removeListener('notification', refreshAll);
      previous.removeListener('error', lost);
      previous.release(true);
    }
  }

  function lost(error: Error) {
    reportError(error);
    disconnect();
    void connect();
  }

  async function connect() {
    if (client || connecting || !pool || stopped || watches.size === 0) return;
    connecting = true;
    let next: PoolClient | undefined;
    try {
      next = await pool.connect();
      if (stopped || !watches.size) { next.release(true); return; }
      client = next;
      next.on('error', lost);
      next.on('notification', refreshAll);
      await next.query('LISTEN ' + channel);
      // A commit while LISTEN was reconnecting is covered by this read.
      refreshAll();
    } catch (error) {
      if (next && client === next) disconnect();
      reportError(error);
    } finally { connecting = false; }
  }

  return {
    subscribe(operatorId: string, branchId: string, changed: () => void) {
      const key = operatorId + '/' + branchId;
      const watch: Watch = watches.get(key) ?? { operatorId, branchId, subscribers: new Set<() => void>(), running: false, pending: false };
      watches.set(key, watch);
      watch.subscribers.add(changed);
      if (watch.snapshot !== undefined) changed();
      void refresh(watch);
      void connect();
      // Shift boundaries, manual roster edits and a temporarily unavailable schedule feed.
      clock ??= setInterval(() => { void connect(); refreshAll(); }, recoveryMs);
      clock.unref();
      return () => {
        watch.subscribers.delete(changed);
        if (!watch.subscribers.size) watches.delete(key);
        if (!watches.size) {
          clearInterval(clock);
          clock = undefined;
          disconnect();
        }
      };
    },
    close() {
      stopped = true;
      clearInterval(clock);
      for (const watch of watches.values()) watch.subscribers.clear();
      watches.clear();
      disconnect();
    },
  };
}
