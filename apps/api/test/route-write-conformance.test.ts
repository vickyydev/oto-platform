import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { loadEnv } from '../src/env';
import {
  matchDelimiter,
  readFunctions,
  readRoutes,
  readSourceFiles,
  reachesText,
  splitArgs,
  type SourceRoute,
} from './route-source';

/**
 * SCRUM-291 (static half) — a mutating route writes in one transaction,
 * records what it did with that transaction, and takes an idempotency key.
 *
 * `test/transactions.test.ts` hand-drives three routes out of a hundred and
 * twelve. Every drift in this class sits in the hundred and nine nobody wrote
 * a test for: nine Sprint-1 write paths that write a change and its audit row
 * as separate statements, and one audit row
 * written on the POOL from inside its own transaction — which survives the
 * rollback and describes a child that does not exist, while `withTx` also
 * writes the failure row beside it. Two rows, both wrong, indistinguishable
 * from real ones ever after.
 *
 * This is the half that can be settled by reading. The other half — driving
 * each route with a seeded body, crashing it mid-write, and asserting that
 * nothing but the failure row survives — needs a database and a body fixture
 * per route, and is a later ticket.
 *
 * **What this cannot see.** It follows calls by name, three hops at most, and
 * a transaction opened further away than that reads as absent. That direction
 * is the safe one: it names a route for a person to look at, rather than
 * quietly passing one. Every list below is exact in both directions, so a
 * fixed entry fails too and has to be deleted.
 */

const API_SRC = fileURLToPath(new URL('../src', import.meta.url));

let app: App;
let routes: SourceRoute[];
let configs: Map<string, App['routeRegistry'][number]['config']>;
let functions: ReturnType<typeof readFunctions>;

beforeAll(async () => {
  const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: 'postgres://oto:oto@localhost:1/unused' });
  app = await buildApp({ env, db: {} as never, fileStorage: null });
  configs = new Map(app.routeRegistry.map((r) => [`${r.method} ${r.url}`, r.config]));
  routes = readRoutes();
  functions = readFunctions();
});

afterAll(async () => {
  await app.close();
});

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const SUITE_CONTROL_WRITES = [
  'PUT /console/apps/:key/maintenance',
  'POST /console/apps/:key/maintenance/clear',
  'PUT /console/flags',
  'POST /console/flags/clear',
  'POST /console/flags/approvals',
  'POST /console/flags/approvals/:id/approve',
  'POST /console/flags/approvals/:id/apply',
  'POST /console/deploy-events',
];

describe('Suite controls registration (SCRUM-643)', () => {
  it('every suite-control write is keyed before replay, typed, and reaches the audited transaction without an exemption', () => {
    const registered = routes.filter(r => MUTATING.has(r.method) && (r.path.startsWith('/console/apps') || r.path.startsWith('/console/flags')
      || r.path === '/console/deploy-events')).map(r => `${r.method} ${r.path}`).sort();
    expect(registered).toEqual([...SUITE_CONTROL_WRITES].sort());
    for (const key of SUITE_CONTROL_WRITES) {
      const route = routes.find(r => `${r.method} ${r.path}` === key)!;
      expect(route.optionsText, key).toContain('preValidation');
      expect(route.optionsText, key).toContain('requirePlatformHolder(req');
      expect(route.optionsText, key).toContain('idempotencyKeyRequired(req)');
      expect(route.optionsText, key).toContain('body:');
      expect(route.optionsText, key).toContain('response:');
      expect(reachesText(route.handlerText, text => /\bwithTx\s*\(/.test(text), functions, 3), key).toBe(true);
      expect(reachesText(route.handlerText, text => /\baudit\.record\s*\(/.test(text), functions, 3), key).toBe(true);
      const config = configs.get(key);
      expect(config?.secretResponse, key).not.toBe(true); expect(config?.replaysByOwnId, key).not.toBe(true);
      expect(config?.credential, key).toBeUndefined(); expect(config?.public, key).not.toBe(true);
    }
  });

  it('the launcher read, the catalogue and the preview write nothing and run nothing', () => {
    for (const path of ['/suite/apps', '/console/flags', '/console/flags/preview']) {
      const route = routes.find(r => r.method === 'GET' && r.path === path)!;
      expect(route, path).toBeDefined();
      expect(route.optionsText, path).toContain('querystring:');
      expect(reachesText(route.handlerText, text => /\b(?:withTx|raiseAlert|deliverAlert|recordRun)\s*\(/.test(text), functions), path).toBe(false);
    }
  });
});

describe('Inbox access limits registration (SCRUM-993)', () => {
  it('keeps preview read-only and saves through current authorization, version-CAS and an audited transaction', () => {
    const keys = ['GET /accounts/:id/inbox-access', 'POST /accounts/:id/inbox-access/preview', 'PUT /accounts/:id/inbox-access'];
    expect(routes.filter(route => route.file === 'routes/account-inbox-access.ts').map(route => `${route.method} ${route.path}`).sort())
      .toEqual([...keys].sort());
    for (const key of keys) {
      const config = configs.get(key);
      expect(config, key).toBeDefined(); expect(config?.public, key).not.toBe(true);
      expect(config?.credential, key).toBeUndefined(); expect(config?.secretResponse, key).not.toBe(true);
      expect(config?.permission, key).toBe(key.startsWith('GET') ? 'admin:role:read' : 'admin:role:assign');
      if (!key.startsWith('GET')) { expect(config?.target, key).toEqual({ operator: true }); expect(config?.replaysByOwnId, key).toBe(true); }
    }
    const preview = routes.find(route => `${route.method} ${route.path}` === keys[1])!;
    const save = routes.find(route => `${route.method} ${route.path}` === keys[2])!;
    expect(writesToTheDatabase(preview)).toBe(false);
    expect(reachesText(preview.handlerText, text => /current\.version !== input\.expectedVersion/.test(text), functions)).toBe(true);
    expect(save.handlerText.indexOf('authorizeInboxAccess(')).toBeLessThan(save.handlerText.indexOf('withTx('));
    expect(reachesText(save.handlerText, text => /\bwithTx\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(save.handlerText, text => /\baudit\.record\s*\(\s*tx\b/.test(text), functions)).toBe(true);
    expect(reachesText(save.handlerText, text => /current\.version !== input\.expectedVersion/.test(text), functions)).toBe(true);
  });
});

const SUPPORT_WRITES = [
  'POST /console/support/impersonations',
  'POST /console/support/impersonations/approvals',
  'POST /console/support/impersonations/approvals/:id/approve',
  'POST /console/support/impersonations/:id/end',
];

describe('Support tools registration (SCRUM-648)', () => {
  it('every impersonation write is platform-held before replay, typed, and reaches the audited transaction', () => {
    const registered = routes.filter(r => MUTATING.has(r.method) && r.path.startsWith('/console/support'))
      .map(r => `${r.method} ${r.path}`).sort();
    expect(registered).toEqual([...SUPPORT_WRITES].sort());
    for (const key of SUPPORT_WRITES) {
      const route = routes.find(r => `${r.method} ${r.path}` === key)!;
      expect(route.optionsText, key).toContain("requirePlatformHolder(req, 'console:support:impersonate')");
      expect(route.optionsText, key).toContain('body:');
      expect(route.optionsText, key).toContain('response:');
      expect(reachesText(route.handlerText, text => /\bwithTx\s*\(/.test(text), functions, 3), key).toBe(true);
      expect(reachesText(route.handlerText, text => /\baudit\.record\s*\(/.test(text), functions, 3), key).toBe(true);
      const config = configs.get(key);
      expect(config?.credential, key).toBeUndefined(); expect(config?.public, key).not.toBe(true);
      // Only the window itself answers a credential; every other write takes a key.
      if (key === 'POST /console/support/impersonations') expect(config?.secretResponse, key).toBe(true);
      else expect(route.optionsText, key).toContain('idempotencyKeyRequired(req)');
    }
  });

  it('the lookup and the trace are reads that write only their data_access row', () => {
    for (const path of ['/console/support/lookup', '/console/support/trace']) {
      const route = routes.find(r => r.method === 'GET' && r.path === path)!;
      expect(route, path).toBeDefined();
      expect(route.optionsText, path).toContain('querystring:');
      expect(reachesText(route.handlerText, text => /\brecordSupportRead\s*\(/.test(text), functions, 1), path).toBe(true);
      expect(reachesText(route.handlerText, text => /\b(?:raiseAlert|deliverAlert|recordRun|createJobRunner)\s*\(/.test(text), functions, 1), path).toBe(false);
    }
  });
});

describe('Operator selection write registration (SCRUM-640)', () => {
  it('uses the verified session service and its transaction/audit without a write or replay exemption', () => {
    const route = routes.find(r => r.method === 'PUT' && r.path === '/me/session/operator');
    expect(route).toBeDefined();
    expect(reachesText(route!.handlerText, text => /\bswitchSessionOperator\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(route!.handlerText, text => /\bwithTx\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(route!.handlerText, text => /\baudit\.record\s*\(/.test(text), functions)).toBe(true);
    const config = configs.get('PUT /me/session/operator');
    expect(config?.secretResponse).not.toBe(true); expect(config?.replaysByOwnId).not.toBe(true);
    expect(config?.credential).toBeUndefined();
  });
});

describe('Book Date write registration (SCRUM-775)', () => {
  it('validates both ways, keys the event by the caller, and commits the link with its audit row', () => {
    const key = 'POST /inbox/conversations/:id/book-date';
    const route = routes.find((r) => `${r.method} ${r.path}` === key);
    expect(route).toBeDefined();
    expect(route!.optionsText).toContain('body: InboxBookDateBodySchema');
    expect(route!.optionsText).toContain('200: InboxBookDateResultSchema');
    expect(reachesText(route!.handlerText, (text) => /\bbookConversationDate\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\bclaimClientId\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\bwithTx\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\baudit\.record\s*\(\s*tx\b/.test(text), functions, 2)).toBe(true);
    const config = configs.get(key);
    expect(config?.dynamicPermission).toBe(true);
    expect(config?.secretResponse).not.toBe(true);
    expect(config?.replaysByOwnId).not.toBe(true);
    expect(config?.credential).toBeUndefined();
    expect(config?.public).not.toBe(true);
  });
});

describe('Create BEO registration (SCRUM-775)', () => {
  it('mints through the audited hand-off at the conversation, answers in its schema, and keeps no replay', () => {
    const key = 'POST /inbox/conversations/:id/open-beo';
    const route = routes.find((r) => `${r.method} ${r.path}` === key);
    expect(route).toBeDefined();
    expect(route!.optionsText).toContain('200: InboxOpenBeoResultSchema');
    expect(reachesText(route!.handlerText, (text) => /\bopenConversationBeo\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\bissueHandoffAudited\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\bloadVisibleConversation\s*\(/.test(text), functions, 2)).toBe(true);
    const config = configs.get(key);
    expect(config?.dynamicPermission).toBe(true);
    expect(config?.secretResponse).toBe(true);
    expect(config?.replaysByOwnId).not.toBe(true);
    expect(config?.credential).toBeUndefined();
    expect(config?.public).not.toBe(true);
  });

  it("validates Create BEO's AI Fill flag, and nothing else rides the body (SCRUM-660)", () => {
    const key = 'POST /inbox/conversations/:id/open-beo';
    const route = routes.find((r) => `${r.method} ${r.path}` === key);
    expect(route!.optionsText).toContain('body: InboxOpenBeoBodySchema');
    expect(route!.handlerText).toContain('aiFill: req.body?.aiFill === true');
  });
});

describe("The BEO confirmation read (SCRUM-660)", () => {
  it('is a read with its schema, loading the conversation inside the caller’s operator, and writes nothing', () => {
    const key = 'GET /inbox/conversations/:id/beo-confirmation';
    const route = routes.find((r) => `${r.method} ${r.path}` === key);
    expect(route).toBeDefined();
    expect(MUTATING.has(route!.method)).toBe(false);
    expect(route!.optionsText).toContain('200: InboxBeoConfirmationSchema');
    expect(reachesText(route!.handlerText, (text) => /\bbeoConfirmationOf\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\bloadVisibleConversation\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, (text) => /\bwithTx\s*\(/.test(text), functions, 2)).toBe(false);
    expect(configs.get(key)?.dynamicPermission).toBe(true);
  });
});

describe('Platform read registration (SCRUM-639)', () => {
  it('adds exactly three reads without a mutation exemption or a control runner', () => {
    const paths = ['/platform/alerts', '/platform/jobs', '/platform/environment'];
    const reads = routes.filter(r => r.path.startsWith('/platform/'));
    expect(reads.map(r => `${r.method} ${r.path}`).sort()).toEqual(paths.map(path => `GET ${path}`).sort());
    for (const route of reads) {
      expect(MUTATING.has(route.method), route.path).toBe(false);
      expect(route.optionsText, route.path).toContain('querystring:');
      expect(reachesText(route.handlerText, text => /\b(?:createJobRunner|recordRun|deliverAlert|raiseAlert)\s*\(/.test(text), functions), route.path).toBe(false);
    }
  });
});

describe('Console analytics sources writes (SCRUM-646 Q27 Stage 1)', () => {
  it('switches through the existing audited service and re-runs by marks only, both keyed and transacted', () => {
    const write = (method: string, path: string) => {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route, path).toBeDefined();
      // The key and the permission are checked in preValidation, before the replay store can answer.
      expect(route!.optionsText).toContain('preValidation: keyedWrite(');
      expect(reachesText(route!.optionsText, text => text.includes("req.headers['idempotency-key']")
        && text.includes('An Idempotency-Key is required') && /req\.requirePermission\(/.test(text), functions)).toBe(true);
      expect(reachesText(route!.handlerText, text => /\bwithTx\s*\(/.test(text), functions)).toBe(true);
      const config = configs.get(`${method} ${path}`);
      expect(config?.secretResponse).not.toBe(true); expect(config?.replaysByOwnId).not.toBe(true);
      return route!;
    };
    const switcher = write('PUT', '/console/analytics/sources/:branchId');
    expect(reachesText(switcher.handlerText, text => /\bswitchBranchSource\s*\(/.test(text), functions)).toBe(true);
    const rerun = write('POST', '/console/analytics/rerun');
    expect(reachesText(rerun.handlerText, text => /analytics\.mark_dirty_date\(/.test(text), functions)).toBe(true);
    expect(reachesText(rerun.handlerText, text => /\baudit\.record\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(rerun.handlerText, text => /\b(?:rollupDailyBranchDay|runDailyRollupJob|createJobRunner)\s*\(|insert\(dailySummary\)|update\(dailySummary\)/.test(text), functions)).toBe(false);
    expect(routes.some(r => /unfreeze/i.test(r.path))).toBe(false);
  });
});

describe('Assistant settings atomic replacement (SCRUM-638)', () => {
  it('registers one typed keyed write that reaches the audited transaction, without an exemption', () => {
    const settings = routes.filter(r => r.path === '/assistant-settings');
    expect(settings.map(r => r.method).sort()).toEqual(['GET', 'PUT']);
    const write = settings.find(r => r.method === 'PUT')!;
    expect(write.optionsText).toContain("req.headers['idempotency-key']");
    expect(write.optionsText).toContain('An Idempotency-Key is required');
    expect(write.optionsText).toContain('body:');
    expect(write.optionsText).toContain('response:');
    expect(reachesText(write.handlerText, text => /\bwithTx\s*\(/.test(text), functions)).toBe(true);
    expect(reachesText(write.handlerText, text => /\baudit\.record\s*\(/.test(text), functions)).toBe(true);
  });
});

describe('Aggregate read registration (SCRUM-636)', () => {
  it('registers exactly five read-only facades without a mutation exemption', () => {
    const expected = [
      ['/aggregates/members', 'membersSnapshotOf'],
      ['/aggregates/bookings', 'bookingsSnapshotOf'],
      ['/aggregates/assistant-usage', 'assistantUsageSnapshotOf'],
      ['/aggregates/inbox-ai-usage', 'inboxAiUsageSnapshotOf'],
      ['/aggregates/fleet', 'fleetSnapshotOf'],
    ] as const;
    const aggregateRoutes = routes.filter(r => r.path.startsWith('/aggregates/'));
    expect(aggregateRoutes.map(r => `${r.method} ${r.path}`).sort())
      .toEqual(expected.map(([path]) => `GET ${path}`).sort());
    for (const [path, facade] of expected) {
      const route = aggregateRoutes.find(r => r.path === path)!;
      expect(MUTATING.has(route.method), path).toBe(false);
      expect(configs.get(`GET ${path}`)?.dynamicPermission, path).toBe(true);
      expect(reachesText(route.handlerText, text => new RegExp(`\\b${facade}\\s*\\(`).test(text), functions), path).toBe(true);
    }
  });
});

const MONEY_READS = [
  '/console/money/sales', '/console/money/refunds', '/console/money/discounts', '/console/money/cash',
  '/console/money/settlement', '/console/money/wallets', '/console/money/costs', '/console/money/integrity',
];

describe('Money oversight read registration (SCRUM-647)', () => {
  it('registers exactly eight reads, each through the audited read-only door, with no route that writes money', () => {
    const money = routes.filter(r => r.path.startsWith('/console/money'));
    expect(money.map(r => `${r.method} ${r.path}`).sort()).toEqual(MONEY_READS.map(path => `GET ${path}`).sort());
    const writers = /\b(?:refundSale|closeEndOfDay|recordMovement|import2c2pFixture|startTerminalSettlement|recordTerminalSettlement|reactivateWallet|writeWalletLiabilityFact|recoverMissingTerminalResult|pollPendingAttempts|flagPendingPayments|settleAttempt|openAttempt|resolveStranded|reprintEndOfDayReceipt)\s*\(/;
    for (const route of money) {
      expect(MUTATING.has(route.method), route.path).toBe(false);
      expect(route.optionsText, route.path).not.toContain('body:');
      expect(configs.get(`GET ${route.path}`)?.dynamicPermission, route.path).toBe(true);
      expect(reachesText(route.handlerText, text => /\bauditedMoneyRead\s*\(/.test(text), functions), route.path).toBe(true);
      expect(reachesText(route.handlerText, text => text.includes("accessMode: 'read only'"), functions), route.path).toBe(true);
      expect(reachesText(route.handlerText, text => writers.test(text), functions), route.path).toBe(false);
    }
  });
});

describe('Staff summary read registration (SCRUM-634)', () => {
  it('keeps business reads separate from the audited temporary handoff', () => {
    const route = routes.find(r => r.method === 'GET' && r.path === '/staff/summary');
    expect(route).toBeDefined();
    expect(MUTATING.has(route!.method)).toBe(false);
    expect(configs.get('GET /staff/summary')?.dynamicPermission).toBe(true);
    expect(reachesText(route!.handlerText, text => /\bstaffSummaryOf\s*\(/.test(text), functions)).toBe(true);
  });
});

function expectKnownFailures(actual: string[], known: string[], label: string, ticket: string): void {
  const seen = new Set(actual);
  const expected = new Set(known);
  expect(
    actual.filter((v) => !expected.has(v)).sort(),
    `NEW ${label}. Fix it, or add it to the list in this file with the ticket that will.`,
  ).toEqual([]);
  expect(
    known.filter((v) => !seen.has(v)).sort(),
    `FIXED ${label} — ${ticket} landed for these. Delete them from the list in this file.`,
  ).toEqual([]);
}

// --- 1 · The audit row commits with the change, or not at all ---------------

/**
 * Every `audit.record(…)` that sits lexically inside a `withTx(…)` call, with
 * the first argument it was given.
 *
 * `services/tx.ts` states the rule this looks for: the SUCCESS row is written
 * inside the transaction with the `tx` handle, so it cannot survive a
 * rollback; the FAILURE row is written after the rollback on a separate
 * connection, because it has to outlive the transaction that failed. An
 * `app.db` inside the callback is the first rule broken with the second rule's
 * mechanism.
 */
function auditCallsInsideTransactions(): Array<{ where: string; exec: string }> {
  const found: Array<{ where: string; exec: string }> = [];
  {
    /**
     * `readSourceFiles` walks SUBDIRECTORIES, which this scan did not until
     * S2-10a. `services/payments/` — the attempt ledger, the cash drawer and
     * the QR gateway — was outside it, and between them those are every write
     * that moves money. The walk failed safe in the other check (a route whose
     * transaction it cannot see is NAMED, not passed), but this one would have
     * read a pool-handle audit row in there as absent.
     */
    for (const { file, src } of readSourceFiles()) {
      let at = 0;
      while ((at = src.indexOf('withTx(', at)) >= 0) {
        const open = at + 'withTx'.length;
        let end: number;
        try {
          end = matchDelimiter(src, open);
        } catch {
          at = open + 1;
          continue;
        }
        const span = src.slice(open, end);
        let inner = 0;
        while ((inner = span.indexOf('audit.record(', inner)) >= 0) {
          const auditOpen = inner + 'audit.record'.length;
          let args: string[];
          try {
            args = splitArgs(span, auditOpen);
          } catch {
            inner = auditOpen + 1;
            continue;
          }
          const line = src.slice(0, open + inner).split('\n').length;
          found.push({ where: `${file}:${line}`, exec: (args[0] ?? '').trim() });
          inner = auditOpen + 1;
        }
        at = end;
      }
    }
  }
  return found;
}

/** The handle a transaction hands its callback. Anything else is the pool. */
const IS_TRANSACTION = /^(tx|trx|sp)$/;

describe('the audit row commits with the change (SCRUM-291)', () => {
  it('no audit.record inside a transaction is written on the pool', () => {
    const calls = auditCallsInsideTransactions();
    // The walk has to be finding them, or the assertion under it is empty.
    expect(calls.length).toBeGreaterThan(50);
    const onThePool = calls
      .filter((c) => !IS_TRANSACTION.test(c.exec))
      .map((c) => `${c.where}  audit.record(${c.exec}, …)`);
    expectKnownFailures(
      onThePool,
      // Empty, and that is the point of keeping the list: SCRUM-283 was one
      // character — `app.db` for `tx` in `child.create` — and it was live long
      // enough to reach staging. The next one fails here on the day it is
      // written.
      [],
      'audit row written on the pool from inside its own transaction',
      'SCRUM-283',
    );
  });

  /**
   * The scan, run against the call it was written for.
   *
   * `routes/members.ts` at `91f5d8b`, inside the `child.create` transaction.
   * It is fixed, so the live scan can no longer demonstrate that this works —
   * which is exactly when a check quietly stops meaning anything.
   */
  it('catches the child.create call as it stood before SCRUM-283', () => {
    const before = `
      await withTx(app.db, opCtx(req), 'child.create', async (tx) => {
        const [created] = await tx.insert(child).values({ id, name: req.body.name }).returning();
        await audit.record(app.db, {
          actorAccountId: auth.accountId,
          action: 'child.create',
          entityType: 'child',
          entityId: id,
        });
      });`;
    const open = before.indexOf('withTx(') + 'withTx'.length;
    const span = before.slice(open, matchDelimiter(before, open));
    const auditOpen = span.indexOf('audit.record(') + 'audit.record'.length;
    const exec = splitArgs(span, auditOpen)[0]!.trim();
    expect(exec).toBe('app.db');
    expect(IS_TRANSACTION.test(exec), 'app.db must not read as a transaction handle').toBe(false);
  });

  it('accepts the same call with the transaction handle', () => {
    const after = `
      await withTx(app.db, opCtx(req), 'child.create', async (tx) => {
        await audit.record(tx, { action: 'child.create', entityId: id });
      });`;
    const open = after.indexOf('withTx(') + 'withTx'.length;
    const span = after.slice(open, matchDelimiter(after, open));
    const auditOpen = span.indexOf('audit.record(') + 'audit.record'.length;
    expect(IS_TRANSACTION.test(splitArgs(span, auditOpen)[0]!.trim())).toBe(true);
  });
});

// --- 2 · One operation, one transaction --------------------------------------

/**
 * Mutating routes that reach no database write of their own.
 *
 * Measured, not asserted: the assertion below re-derives it, so a route cannot
 * be parked here to excuse a write. What it means precisely is that neither
 * the handler nor anything within three calls of it contains a Drizzle
 * `insert`, `update` or `delete`. Two different reasons for that:
 *
 *   - it computes an answer and keeps nothing — a cart quote, a rendered
 *     preview;
 *   - the write belongs to the BOX. A spin, a lease, a scan, an intent and a
 *     booth sign-in all cross into the agent, and what happens on that side is
 *     the box's own machinery. This says nothing about whether that side is
 *     transactional; it says the route does not write here.
 */
const NO_DIRECT_WRITE = [
  // SCRUM-993: a fresh current-policy/version preview writes no policy,
  // grant, audit or replay payload. The actual save owns version-CAS.
  'POST /accounts/:id/inbox-access/preview',
  'POST /auth/badge',
  'POST /booth/print',
  'POST /booth/reprint',
  'POST /booth/spin',
  // SCRUM-232: the import's first step parses, validates and diffs a workbook
  // and writes nothing at all — that is the whole point of a preview. The
  // second step, `POST /branches/:branchId/menu/import`, does the writing and
  // is transacted.
  'POST /branches/:branchId/menu/import/preview',
  // SCRUM-1266: lookup keeps the scanned credential out of the URL and only reads the tab.
  'POST /branches/:branchId/fnb-tabs/lookup',
  'POST /print-templates/:id/preview.png',
  // SCRUM-471: the booth voucher slip's live preview draws a sample and saves nothing.
  'POST /booths/:id/voucher-preview.png',
  /**
   * S2-12 (SCRUM-209) — THE INVARIANT OF ARRIVAL ROUND 1, measured.
   *
   * The payment gateway's hosted page sends the guest's browser back here with
   * a signed `paymentResponse`. It is verified and read as a display hint, and
   * the browser is redirected to the booking site's waiting page — and that is
   * all: a booking is paid only by the backend notification plus an inquiry,
   * or by the poller. A write reached from this handler fails the re-measure
   * below, which is the point of listing it.
   */
  'POST /public/bookings/return',
  /**
   * SCRUM-825 — the same return for a party deposit's hosted page
   * (`/public/parties/deposit/return`): the signed `paymentResponse` is read
   * as a display hint for a plain page in the family's words, and nothing is
   * written — a deposit is paid only by the backend notification plus an
   * inquiry, or by the poller, exactly as a booking is.
   */
  'POST /public/parties/deposit/return',
  /**
   * S2-10a — what a SIMULATED card terminal will do with the next tender.
   *
   * It writes nothing on purpose. The state belongs to the simulator inside
   * the agent in this process, and the value it carries can be the approval
   * code that terminal will print — which is precisely why it may not ride the
   * command queue, whose payload is a stored jsonb column the Console renders
   * (`SIMULATOR_ACTIONS_WITH_SECRETS`). Same shape, same reason, as the badge
   * and scan-simulate routes above it.
   */
  'POST /payments/terminal-simulator',
  /**
   * Offline plan Round 3 — the station bridge's virtual-box mount. Every one of
   * these crosses into the box: a lease and an intent are the box's session
   * manager, a member, child or visit record is a fact sealed into the box's
   * own outbox with its overlay row in ONE store transaction
   * (`@oto/box-agent` `station-bridge.ts`, `produce`), and ending a box
   * session forgets a hash held in memory. The unlock beside them does write
   * here — the platform session's lock and its audit row — and does it in
   * `withTx`, so it is not on this list.
   */
  'POST /box/v1/station/:stationId/intents',
  'POST /box/v1/station/:stationId/lease',
  'POST /box/v1/station/:stationId/lease/release',
  'POST /box/v1/station/:stationId/lease/renew',
  'POST /box/v1/station/:stationId/lock',
  'POST /sales/quote',
  /**
   * SCRUM-804 / SCRUM-822 — a party's settlement priced by the sale engine as
   * the settlement will be, and kept nowhere: the till's preview. Before
   * SCRUM-822 the walk found a `withTx` by name within three calls of it, in
   * the engine's own callees; it now prices through `quotePartySettlement`,
   * which the OTO App's read of the party's money shares, one call further
   * from them, and the walk measures what it is — a cart quote that writes
   * nothing (re-derived below like every line).
   */
  'POST /parties/:id/settle/preview',
  /**
   * (`POST /benefits/resolve` was here: a scanned staff benefit QR, resolved,
   * keeping nothing. From S2-17b round 2 a refused QR naming an employee the
   * platform does not have files an `otoapp:employee.sync` case on Failures —
   * an operational record, written in a transaction of its own
   * (`raiseEmployeeSync`). The person's benefit, quota and cards are still
   * untouched by any scan: what a benefit uses up is claimed inside the
   * sale's own transaction.)
   */
  /**
   * S2-21 round 3 — a staff benefit previewed on a cart: the four amounts the
   * platform would give it today. It claims nothing — the quota is claimed by
   * the commit, inside the sale's own transaction (H1, H2).
   */
  'POST /sales/:id/benefit/preview',
  /**
   * SCRUM-494: POST /files already records the file and audit together. This
   * signed-in PUT sends only its photo bytes to private object storage; it
   * does not change a database row or its audit trail.
   */
  'PUT /files/:id/content',
  'POST /stations/:id/button',
  'POST /stations/:id/intents',
  'POST /stations/:id/lease',
  'POST /stations/:id/lease/release',
  'POST /stations/:id/lease/renew',
  'POST /stations/:id/scan',
  'POST /stations/:id/scan/simulate',
];

/**
 * Known failures — SCRUM-287 for the pending-lookup pair, and the two routes
 * that send a verification code.
 *
 * Each writes a row and a second statement that belongs with it as unrelated
 * statements. The code-issuing pair mints the code and clears the guess budget
 * that goes with it; stopping between them leaves a fresh code carrying the
 * previous one's spent attempts.
 *
 * SCRUM-296 took the five that were here before: the two code-CONSUMING routes
 * and the password change, where a crash between spending a single-use code
 * and setting the password left an invited member of staff locked out holding
 * a code that had been burnt; the hand-off exchange, whose claim is now one
 * transaction with the record of it; and `POST /files`. None of those was a
 * plain wrap — see the ticket, and the comments at each.
 */
const UNTRANSACTED = [
  'POST /auth/password-reset/request',
  'POST /auth/setup/start',
];

const opensTransaction = (route: SourceRoute): boolean =>
  reachesText(route.handlerText, (body) => /\bwithTx\s*\(/.test(body), functions, 3);

const writesToTheDatabase = (route: SourceRoute): boolean =>
  reachesText(route.handlerText, (body) => /\.(insert|update|delete)\s*\(/.test(body), functions, 3);

/**
 * The box surface is out of scope here, and pinned in `routes-guarded.test.ts`
 * rather than restated: its principal is a machine, and a batch of facts from
 * a box goes through the sync ledger — cursors, epochs, quarantine — which is
 * its own transaction discipline and its own ticket.
 */
const mutatingCloudRoutes = (): SourceRoute[] =>
  routes.filter(
    (r) => MUTATING.has(r.method) && !configs.get(`${r.method} ${r.path}`)?.credential,
  );

describe('one operation, one transaction (SCRUM-291)', () => {
  it('Teams and routing mutations retain one transaction and the normal replay store (SCRUM-626)', () => {
    const managed = routes.filter(r => /^\/inbox\/(teams|routing-rules)(\/|$)/.test(r.path) && MUTATING.has(r.method));
    expect(managed.map(r => `${r.method} ${r.path}`).sort()).toEqual([
      'DELETE /inbox/routing-rules/:id', 'DELETE /inbox/teams/:id', 'PATCH /inbox/routing-rules/:id',
      'PATCH /inbox/teams/:id', 'POST /inbox/routing-rules', 'POST /inbox/teams',
    ]);
    for (const route of managed) {
      expect(opensTransaction(route), route.path).toBe(true);
      const config = configs.get(`${route.method} ${route.path}`);
      expect(config?.secretResponse).not.toBe(true);
      expect(config?.replaysByOwnId).not.toBe(true);
      expect(config?.credential).toBeUndefined();
      expect(route.optionsText, route.path).toContain('preValidation');
      expect(route.optionsText, route.path).toContain('response:');
    }
  });

  it('the Roles catalogue, reverse lookup and effective diff are reads (SCRUM-612)', () => {
    const roleRoutes = routes.filter((r) => r.path.startsWith('/roles'));
    expect(roleRoutes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
      'GET /roles', 'GET /roles/holders', 'GET /roles/preview',
    ]);
    expect(roleRoutes.some((r) => MUTATING.has(r.method))).toBe(false);
  });

  it('the source walk found every route the app registered', () => {
    const live = new Set(
      app.routeRegistry
        .filter(
          (r) =>
            r.method !== 'HEAD' &&
            r.method !== 'OPTIONS' &&
            r.url !== '/docs/json' &&
            r.url !== '/*',
        )
        .map((r) => `${r.method} ${r.url}`),
    );
    const parsed = new Set(routes.map((r) => `${r.method} ${r.path}`));
    expect([...live].filter((k) => !parsed.has(k)).sort()).toEqual([]);
    expect([...parsed].filter((k) => !live.has(k)).sort()).toEqual([]);
  });

  it('every mutating route opens a transaction, or writes nothing of its own', () => {
    const considered = mutatingCloudRoutes();
    expect(considered.length).toBeGreaterThan(95);
    const untransacted = considered
      .filter((r) => !opensTransaction(r))
      .filter((r) => !NO_DIRECT_WRITE.includes(`${r.method} ${r.path}`))
      .map((r) => `${r.method} ${r.path}`);
    expectKnownFailures(
      untransacted,
      UNTRANSACTED,
      'mutating route whose write is not inside a transaction',
      'SCRUM-284',
    );
  });

  it('nothing on the no-write list actually writes', () => {
    // The list is a measurement, so it is re-measured. Without this it would
    // be a place to put a route that had become inconvenient.
    const writing = routes
      .filter((r) => NO_DIRECT_WRITE.includes(`${r.method} ${r.path}`))
      .filter((r) => writesToTheDatabase(r))
      .map((r) => `${r.method} ${r.path}`);
    expect(
      writing.sort(),
      'listed as writing nothing, but it reaches an insert, update or delete',
    ).toEqual([]);
  });

  it('every route on either list is still registered', () => {
    const live = new Set(routes.map((r) => `${r.method} ${r.path}`));
    expect(
      [...NO_DIRECT_WRITE, ...UNTRANSACTED].filter((key) => !live.has(key)).sort(),
      'named in this file but no longer a route — delete the line',
    ).toEqual([]);
  });

  it('every route on the known-failure list does write, so the debt is real', () => {
    const notWriting = routes
      .filter((r) => UNTRANSACTED.includes(`${r.method} ${r.path}`))
      .filter((r) => !writesToTheDatabase(r))
      .map((r) => `${r.method} ${r.path}`);
    expect(
      notWriting.sort(),
      'listed as an untransacted write but it reaches no write — it belongs on the other list',
    ).toEqual([]);
  });
});

// --- 3 · The idempotency key -------------------------------------------------

/**
 * The mutating routes whose answer never enters the replay store.
 *
 * The store keeps a response body verbatim for a day and hands it back to
 * anybody holding the key, so a route that mints a credential must be
 * incapable of entering it — `secretResponse` says the answer IS a credential,
 * and `credential` says the principal is a machine with its own replay
 * protection. Every other mutating route WITH A SESSION takes a key, because
 * the plugin is a global preHandler and not a decoration each route
 * remembers — but the plugin returns before the store when there is no
 * session (`plugins/idempotency.ts`, `if (!req.auth) return`), so the
 * sessionless mutating routes never enter it: the `/auth/*` paths, the
 * booth's `/booth/*` paths and `POST /public/bookings`. Those are pinned
 * below in `OPEN_WITHOUT_A_KEY`, each with the thing that protects it instead
 * (SCRUM-298); a comment that said "every other" without that qualification
 * was found by review to be papering over a live gap.
 *
 * Pinned, because these declarations — and `replaysByOwnId`, for a route that
 * replays by the id in its body (S2-20 E5) — are the only way out of the
 * safeguard for a route that has a session: a route quietly acquiring one is
 * a route that stopped being idempotent, and this is where that becomes a
 * line in a diff.
 */
const OUTSIDE_THE_REPLAY_STORE = [
  // SCRUM-993: preview is always a fresh read; save serializes on the target
  // account and its expectedVersion. Both reauthorize the actor/target on
  // every retry; the whole HTTP review pins stale/concurrent/revoked cases.
  'POST /accounts/:id/inbox-access/preview [replaysByOwnId]',
  'PUT /accounts/:id/inbox-access [replaysByOwnId]',
  // SCRUM-733: the configured sender has one park binding, protected by a lock.
  // A cashier retry resolves current guardian consent and scoped Inbox access again.
  // pos-inbox-context-review covers both through the authenticated HTTP routes.
  'POST /inbox/customer-senders [replaysByOwnId]',
  'POST /inbox/pos-context [replaysByOwnId]',
  'POST /accounts/:id/temp-password [secretResponse]',
  // SCRUM-990: the existing app-provision credential guards the linked-bill
  // service door; its payload's durable bill id owns retries.
  'POST /otoapp/parties/:eventId/beo-additions [credential:otoapp-provision]',
  // SCRUM-633: the app-owned event is settled with account eviction and audit
  // in one transaction. Concurrent delivery and late replay use that durable row.
  'POST /admin/apps/oto_app/lifecycle-deactivations [credential:otoapp-provision]',
  // SCRUM-769: the same seam for a login the app limited to My pay, settled the same way.
  'POST /admin/apps/oto_app/lifecycle-restrictions [credential:otoapp-provision]',
  /**
   * SCRUM-539 — the OTO App's SERVER giving an app-born person a suite
   * sign-in. Its answer is a one-time temporary password and its principal is
   * a service key, not a session. Its own replay is the action id the app
   * mints per press: the identity row is created under that id, and the same
   * id again answers with the account and no password.
   */
  'POST /admin/apps/oto_app/suite-sign-ins [secretResponse,credential:otoapp-provision]',
  /**
   * SCRUM-591 (internal assistant, round I2) — an ask is named by the id the
   * launcher mints, and its row is written before any model call; a resend of
   * the id is answered from that row as it stands (a running ask is 409
   * ASK_IN_FLIGHT), so the replay store has nothing to add. It is kept out on
   * purpose: the store would keep a second copy of the answer — personal data
   * the asker was shown — for a day, outside the ask-log and its retention
   * (plan §E.1). `assistant-engine.test.ts` pins the resend.
   */
  'POST /assistant/asks [replaysByOwnId]',
  'POST /auth/handoff [secretResponse]',
  /**
   * S2-21 round 3 (from the round 2 review) — a scanned staff benefit QR
   * resolved, and a benefit previewed on a cart. Both write nothing and both
   * answer from a scanned credential, a refusal echoing what was read short of
   * its signature: a retry is the same question asked again, so nothing is
   * kept for one to replay.
   */
  'POST /benefits/resolve [secretResponse]',
  'POST /sales/:id/benefit/preview [secretResponse]',
  /**
   * SCRUM-255(c) / SCRUM-327 — the three fleet routes that mint a one-time
   * code, which reached this list late.
   *
   * They were minting credentials all along and declaring nothing. What kept
   * the code out of the store was that each service returns a code-free value
   * from inside `withTx`, which stores THAT and marks the key stored — right,
   * but right by a convention held in three services rather than by anything
   * this list could see. The plugin's `carriesSecret` backstop never fired on
   * them and could not: `onSend` returns before the check once the claim is
   * marked stored.
   *
   * What makes a retry safe on each is different and is written at the route:
   * the register is refused by `box_slot_unique`, the re-issue overwrites the
   * box's claim-code hash, and the station pairing leaves a second credential
   * row that is visible and revocable.
   */
  'POST /boxes/:id/claim-code [secretResponse]',
  'POST /branches/:branchId/boxes [secretResponse]',
  /**
   * SCRUM-648 — opening a view-as window answers the hand-off into it, a
   * credential. A retry opens a NEW window (its own audit row, its own short
   * session) rather than replaying a token; the old one expires unused.
   */
  'POST /console/support/impersonations [secretResponse]',
  /**
   * SCRUM-244 — the booth's television surface and its pairing pair.
   *
   * The four `/booth/*` writes moved here from `OPEN_WITHOUT_A_KEY` the day
   * they stopped being open: their principal is now a paired screen with a
   * credential, and the replay protection that matters for a press is the
   * BOX's — the television mints a key per press and the box refuses the
   * second bump of the same one (`packages/box-agent/src/booth.ts`).
   *
   * The two that mint something are here because their answers ARE
   * credentials: six digits somebody types at a booth, and the 256-bit secret
   * those digits buy. Neither may sit in a store that replays a body for a day
   * to anyone holding a key. What makes a repeated press of "Pair a screen"
   * safe instead is that minting revokes the booth's previous unredeemed code.
   */
  'POST /booth/pair [secretResponse]',
  'POST /booth/print [credential:booth]',
  'POST /booth/reprint [credential:booth]',
  'POST /booth/spin [credential:booth]',
  'POST /booths/:id/pairing-codes [secretResponse]',
  'POST /box/v1/commands/:commandId/result [credential:box]',
  'POST /box/v1/commands/poll [credential:box]',
  'POST /box/v1/heartbeat [credential:box]',
  /**
   * S2-13 round 4 — a box's photo upload. A machine's own replay protection,
   * as the print-job result: the photo id IS the file's id, so asking for an
   * upload URL again is the same file, and linking again is a replay that
   * writes nothing (`linkBoxPhoto`).
   */
  'POST /box/v1/photos/:id/link [credential:box]',
  'POST /box/v1/photos/:id/upload-url [credential:box]',
  'POST /box/v1/print-jobs/:id/result [credential:box]',
  'POST /box/v1/register [secretResponse,credential:box-claim]',
  // SCRUM-736: an ephemeral box-authenticated scan is not a business write.
  // Its scanId deduplicates live delivery; its code never enters the replay store.
  'POST /box/v1/scans [credential:box]',
  'POST /box/v1/sync/key [credential:box]',
  'POST /box/v1/sync/push [credential:box]',
  /**
   * Offline plan Round 3 — the station bridge. The unlock's answer IS a
   * credential (the box session), and a retried unlock is a second attempt
   * that counts as one, exactly as a second `POST /auth/unlock` does. A
   * display's intent through the bridge is the display's own credential and
   * fencing, as `POST /display/intents` is.
   */
  'POST /box/v1/station/:stationId/display/intents [credential:display]',
  /**
   * S2-20 K1 — the self-service kiosk's redemption. Its principal is a paired
   * device, not an account, so the replay store has nothing to own a key with;
   * the press is idempotent by its own action id instead, kept on the session
   * row (`kiosk_session_action_unique`), and a replayed press issues nothing.
   */
  'POST /box/v1/station/:stationId/kiosk/redeem [credential:kiosk]',
  /**
   * S2-20 K2 — the kiosk's own screen: a guest's session is opened under the
   * id the kiosk minted (a resent start is the same session), and abandoning
   * one ends it only while it is open with nothing pressed — a second
   * abandon finds it ended and writes nothing.
   */
  'POST /box/v1/station/:stationId/kiosk/sessions [credential:kiosk]',
  'POST /box/v1/station/:stationId/kiosk/sessions/:sessionId/abandon [credential:kiosk]',
  'POST /box/v1/station/:stationId/unlock [secretResponse]',
  // Independent display credentials have no staff account replay key. Minting
  // rotates the pending single-use hash and must never store its secret reply;
  // expiry is idempotent. Typed answers keep their action/request id and use
  // box sequence fencing with first-answer-wins (fleet and station tests).
  'POST /display/pairing [secretResponse,credential:display-pairing]',
  'POST /display/pairing/expire [credential:display-pairing]',
  'POST /display/intents [credential:display]',
  // A paired display answers the current photo generation. The same answer replays under its row lock.
  'POST /display/guest-photo/choice [credential:display]',
  // SCRUM-857 — the family's photo from the paired display: the display mints
  // the file id per picture, and the same id again is the same file, stored
  // once (`storeDisplayConsentPhoto`), as a box's photo id is.
  'POST /display/consent-photos [credential:display]',
  /**
   * S2-20 E5 (review E5R-1) — an event check-in. The till retries a press
   * under one key with one check-in id, and the route answers that id again
   * itself (`replayOf`, read before anything else, under the child-day's
   * locks), decided against what is true now: a check-in the OTO App took
   * back since is refused EVENT_CHECKIN_TAKEN_BACK. A stored "checked in"
   * would have named bands revoked since, for a day, before the route ran.
   */
  'POST /events/:id/attendees/:attendeeId/checkin [replaysByOwnId]',
  /**
   * SCRUM-775 — the inbox's Create BEO: a one-use suite hand-off into the OTO
   * App landing on a birthday's BEO form, minted as `POST /auth/handoff` mints
   * one (and recorded naming the conversation and the event). The answer IS
   * a credential; a second press mints a second hand-off and writes nothing
   * to the conversation.
   */
  'POST /inbox/conversations/:id/open-beo [secretResponse]',
  /**
   * SCRUM-834 — a reply dictated into the composer: the answer is the words
   * the person spoke, which the inbox keeps nowhere until they press Send
   * (the reply route then writes the message under its own key). The store
   * would hold a day's dictations outside the message table and its erasure,
   * so no key is claimed: a retry asks the provider again, and the route
   * writes only its audit row (ids, length, language — never the words).
   */
  'POST /inbox/conversations/:id/dictation [secretResponse]',
  /**
   * S2-20 K2 — a kiosk pairs as a display does, from its own browser secret:
   * the code is a single-use credential that never enters the store, and
   * minting again rotates it; expiring is idempotent.
   */
  'POST /kiosk/pairing [secretResponse,credential:kiosk-pairing]',
  'POST /kiosk/pairing/expire [credential:kiosk-pairing]',
  'POST /me/staff-token [secretResponse]',
  /**
   * SCRUM-828 — the OTO App's SERVER making a BEO-only till product for a new
   * item added from the BEO. Its principal is a service key, not a session,
   * so the replay store cannot own its key; the service honours the
   * Idempotency-Key itself: the product's id is derived from the operator and
   * the key, so the same press is the same product, and a different body under
   * the key is refused 409 against the digest its creation's audit row holds.
   */
  'POST /otoapp/party-menu/products [credential:otoapp-provision]',
  /**
   * SCRUM-825 — the OTO App's SERVER asking a party's deposit of the family
   * from the BEO, resending or cancelling it, and posting the parent's menu
   * link and the confirmation of their choices. The principal is the same
   * service key, so the store cannot own its Idempotency-Key; the service
   * honours it: the request's id is derived from the operator and the key
   * (the same press is the same request, a different amount under it 409),
   * and each line the assistant posts is named by the key or by the request
   * and its state, so a retry posts nothing twice (`party-deposit.test.ts`).
   */
  'POST /otoapp/parties/:eventId/deposit-request [credential:otoapp-provision]',
  'POST /otoapp/parties/:eventId/deposit-request/:requestId/cancel [credential:otoapp-provision]',
  'POST /otoapp/parties/:eventId/deposit-request/:requestId/resend [credential:otoapp-provision]',
  'POST /otoapp/parties/:eventId/menu-link [credential:otoapp-provision]',
  'POST /otoapp/parties/:eventId/menu-received [credential:otoapp-provision]',
  /**
   * SCRUM-1116 — the previews of two of those sends, posted so the parent's
   * link and the amount travel as the sends carry them, never in an address.
   * They read and write nothing (no row, no line, no lock), so there is
   * nothing a replay could repeat: a retry asks the same question again
   * (`party-send-preview.test.ts` holds that they write nothing).
   */
  'POST /otoapp/parties/:eventId/deposit-request/preview [credential:otoapp-provision]',
  'POST /otoapp/parties/:eventId/menu-link/preview [credential:otoapp-provision]',
  /**
   * S2-10a — what the card terminal did, reported by the box that drove it.
   *
   * On this list for the same reason `POST /box/v1/print-jobs/:id/result` is:
   * the principal is a machine with its own replay protection, and the replay
   * store cannot hold a key for a caller with no account. What makes a retry
   * safe here is stronger than a stored body — the service refuses to move an
   * attempt that has already reached a state nothing can move it out of, so a
   * second `approved` for one tender writes nothing and is answered as a
   * replay. `payments-terminal.test.ts` plants exactly that.
   */
  'POST /payments/attempts/:id/result [credential:box]',
  // The authenticated owning box completes a locked batch once; repeated
  // callbacks return its saved result. eod-r3-settlement tests pin replay.
  'POST /settlements/batches/:batchId/terminal-result [credential:box]',
  'POST /stations/:id/credentials [secretResponse]',
  'PUT /me/session/station [secretResponse]',
];

/**
 * The mutating routes that can be called with no session at all, and what
 * stands in for the replay store on each (SCRUM-298).
 *
 * A row in that store is owned by an account — `core.idempotency_key` has a
 * not-null `account_id` referencing `core.account` — so a caller without a
 * session cannot hold one, and the plugin returns before claiming anything.
 * That is not a judgement about these routes; it is the store's shape. Each of
 * them therefore has to say what makes a retry safe, and the three answers are
 * genuinely different:
 *
 *   - **self-idempotent by construction** — `/auth/*`. A second identical
 *     sign-in IS a second attempt and has to count as one; a second
 *     `setup/complete` with the same code has to find that code spent; a
 *     second `sign-out` has nothing left to end. Replaying a stored answer
 *     here would be the defect, not the safeguard. `setup/start` and
 *     `password-reset/request` send a second SMS on purpose and are bounded by
 *     `rl:setup:<phone>` and `rl:reset:<phone>` instead;
 *   - **single-use by construction** — `POST /booth/pair` (SCRUM-244). The six
 *     digits are spent by the UPDATE that redeems them, conditional on the
 *     hash still being on the row, so a second send of the same code updates
 *     nothing and is refused. Replaying a stored answer here would be the
 *     defect: it would hand the same device secret to a second screen;
 *   - **a client-minted id** — `POST /public/bookings`. The site mints the
 *     booking id, the primary key is the unique constraint, and the second
 *     submit is answered with the first one's row. `public.test.ts` pins it.
 *
 * Pinned as a list because the gap is invisible from a route declaration: a
 * new open mutating route inherits none of this and looks exactly like the
 * guarded ones above.
 */
const OPEN_WITHOUT_A_KEY = [
  'POST /auth/handoff/exchange',
  'POST /auth/password-reset/complete',
  'POST /auth/password-reset/request',
  'POST /auth/setup/complete',
  'POST /auth/setup/start',
  'POST /auth/sign-in',
  'POST /auth/sign-out',
  'POST /booth/pair',
  'POST /public/bookings',
  /**
   *   - **one attempt per booking** — `POST /public/bookings/:id/checkout`
   *     (S2-12). The booking's row is locked and it links to ONE gateway
   *     attempt, so a second press finds that attempt and is answered with
   *     the same page; a new invoice is never minted for a booking that
   *     already has one.
   *   - **it writes nothing** — `POST /public/bookings/return`, the hosted
   *     page's browser return (on the no-write list above).
   *   - **the notification's own key** — `POST /webhooks/2c2p/hosted/:attemptId`,
   *     the simulated page's press: it moves the simulator's in-memory record
   *     and sends a signed notification through the webhook below, whose
   *     unique indexes make a second press of the same payment a duplicate.
   */
  'POST /public/bookings/:id/checkout',
  'POST /public/bookings/return',
  /**
   *   - **it writes nothing** — `POST /public/parties/deposit/return`
   *     (SCRUM-825), the hosted page's browser return for a party deposit,
   *     on the no-write list above like the booking's.
   */
  'POST /public/parties/deposit/return',
  /**
   *   - **bounded and single-use, as the staff code pair is** —
   *     `POST /public/saved-children/code` sends a second SMS on purpose and is
   *     bounded by `rl:saved-children:<phone>`; `POST /public/saved-children/verify`
   *     spends the code by the DELETE that finds it, so a second send of the
   *     same code deletes nothing and is refused (SCRUM-357).
   */
  'POST /public/saved-children/code',
  /**
   *   - **its own values and the site's own ids** —
   *     `POST /public/saved-children/save` (SCRUM-1011): a saved child already
   *     holding what was sent is not touched, a new child is created under the
   *     id the booking site minted (a second send finds it on the family and
   *     changes nothing), a removed child is already archived, and an
   *     unchanged contact app is not written; nothing at all without the
   *     family pass. `s1011-family-record-online.test.ts` pins the replay.
   */
  'POST /public/saved-children/save',
  'POST /public/saved-children/verify',
  'POST /webhooks/2c2p/checkout/:attemptId/:key/:method',
  'POST /webhooks/2c2p/hosted/:attemptId',
  /**
   *   - **the delivery is its own unique key** — `POST /webhooks/2c2p/payment`
   *     (S2-10a). The caller is 2C2P's server and has no account, so the
   *     replay store cannot hold a key for it; what makes a redelivery safe is
   *     `pos.payment_notification`, whose two partial unique indexes are
   *     `(invoice_no, tran_ref)` and `(invoice_no, payment_id)` — the key the
   *     gateway document names. A second delivery of one payment loses the
   *     insert and answers 200 having done nothing, and a delivery carrying
   *     neither reference is refused before the insert rather than written as
   *     often as it arrives. Redelivery is expected here rather than
   *     exceptional: 2C2P publishes no retry schedule.
   */
  'POST /webhooks/2c2p/payment',
  /**
   *   - **the provider event id is its own key** — `POST /webhooks/inbox/:channelAccountId`
   *     (S2-19 I2d). Meta's server has no account either. The delivery is
   *     recorded as `inbox.webhook_receipt`, unique on `(channel_account_id,
   *     provider_event_id)` with the delivery's SHA-256 as that id, so a
   *     byte-for-byte redelivery stops at the receipt; and each message is
   *     unique on `(channel_account_id, external_message_id)`, so one that
   *     arrives again inside a different delivery is skipped before it
   *     touches a contact or a thread (`inbox-ingest.test.ts`).
   */
  'POST /webhooks/inbox/:channelAccountId',
  /**
   *   - **the same two keys** — `POST /webhooks/inbox/twilio/:channelAccountId`
   *     (SCRUM-908), Twilio's posts for the WhatsApp test line: the receipt
   *     keyed on the delivery's SHA-256, and each message on Twilio's message
   *     SID as its `external_message_id`, through the same ingest
   *     (`inbox-twilio-test-line.test.ts`).
   */
  'POST /webhooks/inbox/twilio/:channelAccountId',
];

describe('the idempotency key (SCRUM-291)', () => {
  it('lifecycle delivery commits its durable event receipt, account change and audit together (SCRUM-633)', () => {
    const route = routes.find(r => r.method === 'POST' && r.path === '/admin/apps/oto_app/lifecycle-deactivations');
    expect(route).toBeDefined();
    expect(configs.get('POST /admin/apps/oto_app/lifecycle-deactivations')?.credential).toBe('otoapp-provision');
    expect(reachesText(route!.handlerText, text => /withTx\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, text => /settleOtoAppLifecycleEvent\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, text => /audit\.record\s*\(/.test(text), functions, 2)).toBe(true);
  });

  it('lifecycle restriction commits its durable event receipt, role withdrawal and audit together (SCRUM-769)', () => {
    const route = routes.find(r => r.method === 'POST' && r.path === '/admin/apps/oto_app/lifecycle-restrictions');
    expect(route).toBeDefined();
    expect(configs.get('POST /admin/apps/oto_app/lifecycle-restrictions')?.credential).toBe('otoapp-provision');
    expect(reachesText(route!.handlerText, text => /withTx\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, text => /settleOtoAppLifecycleEvent\s*\(/.test(text), functions, 2)).toBe(true);
    expect(reachesText(route!.handlerText, text => /audit\.record\s*\(/.test(text), functions, 2)).toBe(true);
  });

  it('only these mutating routes are outside the replay store', () => {
    const outside = app.routeRegistry
      .filter((r) => MUTATING.has(r.method))
      .filter((r) => r.config.secretResponse || r.config.credential || r.config.replaysByOwnId)
      .map((r) => {
        const why = [
          r.config.secretResponse ? 'secretResponse' : '',
          r.config.credential ? `credential:${r.config.credential}` : '',
          r.config.replaysByOwnId ? 'replaysByOwnId' : '',
        ].filter(Boolean);
        return `${r.method} ${r.url} [${why.join(',')}]`;
      })
      .sort();
    expect(
      outside,
      'a mutating route declared secretResponse, credential or replaysByOwnId — it no longer takes an Idempotency-Key, so say so here on purpose',
    ).toEqual(OUTSIDE_THE_REPLAY_STORE.slice().sort());
  });

  it('only these mutating routes can be called without a session (SCRUM-298)', () => {
    const open = app.routeRegistry
      .filter((r) => MUTATING.has(r.method))
      .filter((r) => r.config.public)
      .map((r) => `${r.method} ${r.url}`)
      .sort();
    expect(
      open,
      'a mutating route became open — the replay store cannot hold a key for it, so say in OPEN_WITHOUT_A_KEY what makes a retry safe',
    ).toEqual(OPEN_WITHOUT_A_KEY.slice().sort());
  });

  it('the plugin still claims a key on all four mutating verbs', () => {
    // Every route above depends on this: the plugin decides by METHOD, so a
    // verb dropped from its set silently un-protects every route using it,
    // and no route declaration anywhere would change.
    const plugin = readFileSync(join(API_SRC, 'plugins', 'idempotency.ts'), 'utf8');
    for (const verb of MUTATING) {
      expect(plugin, `plugins/idempotency.ts no longer claims a key on ${verb}`).toContain(
        `'${verb}'`,
      );
    }
  });

  it('every other mutating route that has a session is therefore covered', () => {
    const outside = new Set(
      OUTSIDE_THE_REPLAY_STORE.map((entry) => entry.slice(0, entry.indexOf(' ['))),
    );
    const covered = app.routeRegistry
      .filter((r) => MUTATING.has(r.method))
      .filter((r) => !outside.has(`${r.method} ${r.url}`));
    expect(covered.length).toBeGreaterThan(95);
    // Nothing in `covered` can opt out: the declarations that would are what
    // put a route on the other list.
    expect(
      covered
        .filter((r) => r.config.secretResponse || r.config.credential || r.config.replaysByOwnId)
        .map((r) => r.url),
    ).toEqual([]);
  });
});
