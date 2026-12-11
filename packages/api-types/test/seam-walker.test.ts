/**
 * The seam walker (SCRUM-293): every call a front end makes to the platform
 * matches a route the api describes, and every route has a caller or a reason
 * not to — checked on every test run, so a drift fails the day it is written
 * rather than in front of someone at the till.
 *
 * Before this, the one seam a test pinned was a single route pair in
 * apps/api/test/sales.test.ts, written by hand, because no front end has a
 * test runner that could see both halves. This walks both: the front ends'
 * source (`seams.ts` says exactly what it reads as a call) and the api's own
 * OpenAPI description in `openapi.json`, which `pnpm api-types:check` holds to
 * what the api's route schemas actually declare.
 *
 * WHAT IT CHECKS, per call: the path reaches a route and the route answers
 * the call's method; each query parameter written in the path is one the
 * route reads; each key of an object-literal body is one the route's body
 * schema reads (zod strips an unknown key without a word, so a renamed field
 * is otherwise a value the server silently never sees); and a generated type
 * named at the call (`ApiResponse<'/x', 'get'>`) names the route the call
 * actually reaches. Per route: something calls it, a machine outside the
 * front ends does (named below), or it is in NOT_YET_CALLED. And the
 * hand-typed response types may not regrow (`migration-list.ts`).
 *
 * WHAT IT DOES NOT CHECK: the shape of a hand-typed response — that is what
 * moving a file onto `@oto/api-types` buys, and the typecheck then does it —
 * nor a body built in a variable rather than written at the call.
 *
 * **Hashed on what it reads.** `turbo.json` gives this package's `test` task
 * explicit inputs covering the front ends it walks, as `@oto/print#test` has,
 * so a change in apps/pos is a cache miss here and not a replayed pass.
 */
import { describe, expect, it } from 'vitest';
import { HAND_TYPED } from './migration-list';
import {
  bodyKeys,
  collectCalls,
  FRONT_ENDS,
  readFrontEnds,
  readRoutes,
  resolvePath,
  routeKey,
  trimSlash,
  type Call,
  type Route,
} from './seams';

const routes = readRoutes();
const files = readFrontEnds();
const calls = files.flatMap(collectCalls);

const where = (c: Call) => `${c.file}:${c.line} ${c.method} ${c.shown}`;

/** The routes a readable call reaches with its own method. */
function reached(c: Call): Route[] {
  return c.path ? resolvePath(c.path, routes).filter((r) => r.method === c.method) : [];
}

/**
 * Calls whose path the walker cannot read from the source, each with what
 * reaches the route instead. A new one fails until it is named here.
 */
const DYNAMIC = new Map<string, string>([
  ...['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].map((method): [string, string] => [
    `apps/pos/src/api/admin-screen-api.ts ${method} path`,
    'Typed POS forwarding adapter; endpoint literals remain in package factories and the exact forwarding surface is pinned below.',
  ]),
  [
    'apps/console/src/components/devices/PrintPanel.tsx GET printout.previewUrl',
    // GET /devices/{id}/printouts/{seq}/preview.png — the api mints the URL.
    'the printout preview the api names in its own answer',
  ],
]);

/**
 * Routes called by a machine rather than a screen, by path prefix. Each names
 * its caller; none of them is in a front end the walker reads.
 */
const MACHINE_CALLERS: Array<{ prefix: string; exact?: boolean; except?: string; caller: string }> = [
  {
    prefix: '/box/v1/',
    except: '/box/v1/station/',
    caller: 'the box agent (packages/box-agent), with its own credential',
  },
  // ABOVE the generic /webhooks/ entry: `find` takes the first match, and below
  // it this route would be filed under 2C2P (S2-19 I2d, plan §6).
  {
    prefix: '/webhooks/inbox/',
    caller: 'Meta (WhatsApp Cloud), or the inbox simulator in-process — signed by either',
  },
  { prefix: '/webhooks/', caller: 'the payment gateway (2C2P), signed by it' },
  {
    prefix: '/public/bookings/return',
    caller: "the payment gateway's redirect back to the booking site",
  },
  {
    prefix: '/public/parties/deposit/return',
    caller: "the payment gateway's redirect of a family's browser after a party deposit's hosted page (SCRUM-825): a plain page, nothing written",
  },
  // SCRUM-1207 (a1fd8ae08): the party booking page a guest's SMS link opens. Exact, so the
  // short form's '/{code}' never swallows another path.
  {
    prefix: '/b/{code}',
    exact: true,
    caller: "a family's browser opening the party booking link in their SMS (SCRUM-1207): a plain server-rendered page, nothing written",
  },
  {
    prefix: '/{code}',
    exact: true,
    caller:
      "a family's browser opening the same booking page at the root of the link's own host, PARTY_LINK_BASE only (SCRUM-1207): a plain page, nothing written",
  },
  { prefix: '/health', caller: "the host's health check" },
  {
    prefix: '/admin/apps/oto_app/suite-sign-ins',
    caller:
      "the OTO App's server (SCRUM-539), with the operator-bound provision key whose digest the api holds",
  },
  {
    prefix: '/inbox/ai/examples/import',
    exact: true,
    caller:
      'the chat-history tool (scripts/inbox/whatsapp-history.mjs load, SCRUM-220), signed in as a person who reviews the examples queue',
  },
  {
    prefix: '/admin/apps/oto_app/lifecycle-deactivations',
    exact: true,
    caller:
      "the OTO App outbox pump (server/lib/platformLifecycle.ts, SCRUM-633), posting only an event ID with the operator-bound provision credential",
  },
  {
    prefix: '/admin/apps/oto_app/lifecycle-restrictions',
    exact: true,
    caller:
      "the OTO App outbox pump (server/lib/platformLifecycle.ts, SCRUM-769), posting a restrict event's ID the same way when a leaver's login goes to pay only",
  },
  {
    prefix: '/otoapp/payroll/booth-vouchers',
    exact: true,
    caller: "the HR payroll reader (apps/oto-app/server/payroll/booth-bonus.ts, SCRUM-1076) reads paid voucher records using the operator's provision credential",
  },
  {
    prefix: '/otoapp/party-menu/products',
    exact: true,
    caller:
      "the OTO App's server (server/lib/partyMenuItem.ts, SCRUM-828), when staff add a new item from the BEO's food lines, with the operator-bound provision key and the press's Idempotency-Key",
  },
  {
    prefix: '/otoapp/party-menu/catalogue',
    exact: true,
    caller:
      "the OTO App's server (server/lib/tillMenu.ts, SCRUM-905), reading the till's food and drink for the BEO's kitchen and bar plan pickers and the set menu templates' codes, with the operator-bound provision key",
  },
  {
    prefix: '/otoapp/parties/{eventId}/billing',
    exact: true,
    caller:
      "the OTO App's server (server/lib/tillBilling.ts, SCRUM-822), reading a party's money from the till for the BEO's Billing section, Party Details, Day-of view and Quote PDF, with the operator-bound provision key",
  },
  {
    prefix: '/otoapp/bands/scan',
    exact: true,
    caller:
      "the OTO App's server (server/lib/bandScan.ts, SCRUM-1221), reading a wristband scanned in Check-ins as the till shows it, with the operator-bound provision key; read only",
  },
  {
    prefix: '/otoapp/parties/{eventId}/beo-additions',
    exact: true,
    caller:
      "the OTO App's server (server/lib/beoAdditionalBilling.ts, SCRUM-990), forwarding reviewed source lines and the acting app user to the party's additional bill with the operator-bound provision key; durable source identities own retries",
  },
  {
    prefix: '/otoapp/parties/{eventId}/deposit-request',
    caller:
      "the OTO App's server (server/lib/partyDepositRequest.ts, SCRUM-825), when staff ask, resend or cancel a party's deposit from the BEO's Billing section, with the operator-bound provision key and the press's Idempotency-Key; and their previews (server/lib/partySendPreview.ts, SCRUM-1116), read before a press with no press at all",
  },
  {
    prefix: '/otoapp/parties/{eventId}/menu-link',
    exact: true,
    caller:
      "the OTO App's server (server/lib/partyDepositRequest.ts, SCRUM-825), when staff press \"Send the menu choice link\" in the BEO, with the operator-bound provision key and the press's Idempotency-Key",
  },
  {
    prefix: '/otoapp/parties/{eventId}/menu-link/preview',
    exact: true,
    caller:
      "the OTO App's server (server/lib/partySendPreview.ts, SCRUM-1116), showing a manager the menu link's recipient and words in the BEO's window before Send, and checking at the press that it still sends what was shown, with the operator-bound provision key and no press",
  },
  {
    prefix: '/otoapp/parties/{eventId}/menu-received',
    exact: true,
    caller:
      "the OTO App's server (server/party-deposit-routes.ts, SCRUM-825), after a parent's set-menu choices landed on the public link, with the operator-bound provision key and the submission as the Idempotency-Key",
  },
  {
    prefix: '/console/deploy-events',
    exact: true,
    caller:
      'a platform administrator or a deploy step recording a release fact the feed cannot see (SCRUM-643); finished Render deployments arrive through job:release.feed (SCRUM-672), not this route',
  },
  {
    prefix: '/inbox/conversations/{id}/beo-confirmation',
    exact: true,
    caller:
      "the OTO App's server (server/ai-routes.ts, SCRUM-660), as the signed-in person through their platform session, when Create BEO opens the BEO form with its AI Fill",
  },
];

/**
 * Routes no front end calls today, each with why, dated. A route that gains a
 * caller fails until its line is removed, so the list stays the truth.
 */
const NOT_YET_CALLED = new Map<string, string>([
  [
    'PUT /branches/{branchId}/fnb-tabs/settings',
    'SCRUM-1266: the branch pilot flag is set through the approved park enablement procedure. The till only reads the flag.',
  ],
  // 2026-12-02, SCRUM-1100 H4: the OTO App's server reads it with its provision key once its Events cards and month totals read the POS (story H5).
  ['GET /otoapp/parties/billing', "the OTO App's Events cards and month totals (SCRUM-1100 H5) are its caller, with the operator-bound provision key; not wired yet"],
  ['POST /auth/unlock-offline', '2026-11-03 SCRUM-728: deprecated compatibility route for older virtual tills; the current till authenticates its box directly, and removal waits for verified retirement of older clients'],
  // 2026-11-03, SCRUM-674: the Console's support lookup reads these in process, as the caller, through its own route.
  ['GET /branches/{id}/gate-events', 'GET /console/support/lookup reads it per park through callPlatform; no screen calls it on its own'],
  ['GET /vouchers/by-code', 'GET /console/support/lookup reads it through callPlatform; no screen calls it on its own'],
  // 2026-10-25, SCRUM-637: one Overview read composes the native services; these bounded routes have no separate browser caller.
  ['GET /aggregates/members', 'Overview v2 composes this native service in GET /overview; the bounded period route has no separate browser caller'],
  ['GET /aggregates/bookings', 'Overview v2 composes this native service in GET /overview; the bounded period route has no separate browser caller'],
  ['GET /aggregates/assistant-usage', 'Overview v2 composes this native service in GET /overview; the bounded period route has no separate browser caller'],
  ['GET /aggregates/inbox-ai-usage', 'Overview v2 composes this native service in GET /overview; the bounded period route has no separate browser caller'],
  ['GET /aggregates/fleet', 'Overview v2 composes this native service in GET /overview; the independent current-snapshot route has no separate browser caller'],
  // 2026-10-23, SCRUM-626 Q10: canonical teams remain editable, never deletable.
  ['DELETE /inbox/teams/{id}', 'the compatibility route returns the approved team-deletion refusal; the editor explains it without offering a destructive action'],
  // 2026-10-14, the walker's first run.
  [
    'GET /box/v1/station/{stationId}/channel',
    "apps/pos/src/api/bridge.ts watchBridgeSnapshots opens the staff stream through bridgeUrl; the walker does not resolve this fetch transport",
  ],
  [
    'GET /box/v1/station/{stationId}/display/channel',
    'apps/pos/src/api/bridge.ts watchBridgeSnapshots opens the paired bearer stream through bridgeUrl; covered by s710-stream.test.ts and the API/Pi display-channel tests',
  ],
  ['POST /settlements/batches/{batchId}/terminal-result', 'the box agent reports the terminal run'],
  ['POST /payments/attempts/{id}/result', 'the card terminal round trip, not a screen'],
  [
    'GET /devices/{id}/printouts/{seq}/preview.png',
    'reached through DYNAMIC: the URL the api returns',
  ],
  ['POST /boxes/{id}/simulate', 'the virtual box simulator, driven from tests and the dev harness'],
  ['POST /stations/{id}/scan/simulate', 'the virtual box simulator'],
  ['POST /stations/{id}/button', 'the virtual box simulator'],
  ['GET /stations/{id}/session', 'the till reaches the station session through the box bridge'],
  ['POST /stations/{id}/lease', 'the till reaches the station session through the box bridge'],
  [
    'POST /stations/{id}/lease/renew',
    'the till reaches the station session through the box bridge',
  ],
  [
    'POST /stations/{id}/lease/release',
    'the till reaches the station session through the box bridge',
  ],
  ['POST /stations/{id}/intents', 'the till reaches the station session through the box bridge'],
  ['PATCH /me', 'no screen edits the signed-in account yet'],
  ['GET /visits/{id}', 'no screen reads a visit back yet'],
  ['POST /sales/{id}/benefit/preview', 'the benefit preview rides the cart quote instead'],
  ['GET /branches/{branchId}/tax-overrides', 'no tax override screen yet'],
  ['POST /branches/{branchId}/tax-overrides', 'no tax override screen yet'],
  ['GET /branches/{branchId}/tax-resolve', 'no screen asks the tax resolver directly'],
  ['GET /product-categories', 'no screen reads the operator category list yet'],
  ['GET /branches/{branchId}/stock/movements', 'no stock movement screen yet'],
  ['GET /branches/{branchId}/print-jobs', 'no print job list screen yet'],
  ['PUT /booths/{id}/prize-order', 'the Console reorders prizes some other way today'],
  ['POST /booth-layouts', 'the Console reads booth layouts but does not create one yet'],
  ['PATCH /booth-layouts/{id}', 'the Console reads booth layouts but does not edit one yet'],
  ['GET /benefits/profiles/{employeeId}/effective', 'no screen reads one effective profile yet'],
  ['GET /checkin/registrations/{id}', 'no screen reads one registration back yet'],
  ['GET /events/{id}', 'the event screens read the list, not one event'],
  ['GET /events/{id}/roster', 'no roster screen yet'],
  ['GET /analytics/sources', 'no analytics source screen yet'],
  ['PUT /analytics/sources/{branchId}', 'no analytics source screen yet'],
  ['GET /analytics/reports/benefits', 'no benefits report screen yet'],
  ['GET /analytics/reports/benefits/transactions', 'no benefits report screen yet'],
  // 2026-10-20, S2-19 I2g (SCRUM-586): the PDPA erasure lands before its
  // screen. The erasure console (an Inbox or Console settings page, with the
  // 409 preview as its second confirmation) comes later and deletes this.
  ['POST /inbox/contacts/{id}/erase', 'the erasure console lands after I3 (the api ships first, plan §3.6)'],
  [
    'POST /inbox/test-lines',
    'SCRUM-908: the WhatsApp test line is set up once per deployment by a person with inbox:channel:manage calling the api directly; there is no set-up screen yet',
  ],
  // 2026-10-20, SCRUM-591 round I2: the internal assistant's api lands before
  // its screens. The launcher's ask panel, "My questions" and feedback (round
  // I3a) now call the ask routes; the reviewer's view is the Console's, later.
  ['GET /assistant/review/asks', "the reviewers' view (a Console page) follows round I3a"],
]);

function machineCaller(path: string): string | null {
  const hit = MACHINE_CALLERS.find(
    (m) => (m.exact ? path === m.prefix : path.startsWith(m.prefix)) && !(m.except && path.startsWith(m.except)),
  );
  return hit?.caller ?? null;
}

describe('every front-end call reaches a route the api describes (SCRUM-293)', () => {
  it('finds what it is meant to check', () => {
    // A move or rename must not turn this into a walk over nothing.
    expect(routes.length).toBeGreaterThan(300);
    expect(calls.length).toBeGreaterThan(300);
    for (const root of FRONT_ENDS) {
      expect(
        calls.some((c) => c.file.startsWith(`${root}/`)),
        root,
      ).toBe(true);
    }
    expect(calls.some((c) => c.file === 'apps/pos/src/api/members.ts')).toBe(true);
  });

  it('reads every call path, or names it in DYNAMIC', () => {
    const unread = calls
      .filter((c) => c.path === null)
      .map((c) => `${c.file} ${c.method} ${c.shown}`);
    expect(unread.filter((key) => !DYNAMIC.has(key))).toEqual([]);
    expect([...DYNAMIC.keys()].filter((key) => !unread.includes(key))).toEqual([]);
  });

  it('reads lifted DELETE bodies, file downloads and native download addresses', () => {
    const lifted = collectCalls({ path: 'fixtures/lifted.ts', text: `
      api.deleteWithBody('/members/test/tier-verification', { reason: 'ZZ TEST' });
      api.getFile('/branches/test/menu/export.xlsx');
      api.href('/voucher-campaigns/test/codes');
    ` });
    expect(lifted.map(call => ({ method: call.method, path: call.path, bodyKeys: call.bodyKeys }))).toEqual([
      { method: 'DELETE', path: '/members/test/tier-verification', bodyKeys: ['reason'] },
      { method: 'GET', path: '/branches/test/menu/export.xlsx', bodyKeys: null },
      { method: 'GET', path: '/voucher-campaigns/test/codes', bodyKeys: null },
    ]);
  });

  it('keeps the typed POS forwarding adapter to its declared transport methods', () => {
    const forwarding = calls.filter(call => call.file === 'apps/pos/src/api/admin-screen-api.ts');
    expect(forwarding.every(call => call.path === null && call.shown === 'path')).toBe(true);
    expect(forwarding.map(call => call.method).sort()).toEqual([
      'DELETE', 'DELETE', 'GET', 'GET', 'GET', 'PATCH', 'POST', 'POST', 'PUT',
    ]);
  });

  it('reaches a route that answers the call’s method', () => {
    const lost = calls
      .filter((c) => c.path !== null && reached(c).length === 0)
      .map((c) => {
        const there = resolvePath(c.path!, routes).map((r) => r.method);
        return there.length > 0
          ? `${where(c)} — the route answers ${[...new Set(there)].join(', ')} only`
          : `${where(c)} — no route on the api has this path`;
      });
    expect(lost).toEqual([]);
  });

  it('writes only query parameters the route reads', () => {
    const unread = calls.flatMap((c) =>
      reached(c).flatMap((r) =>
        c.query
          .filter((q) => !r.query.has(q))
          .map((q) => `${where(c)} — ${r.path} reads no "${q}"`),
      ),
    );
    expect(unread).toEqual([]);
  });

  it('sends only body fields the route reads', () => {
    const dropped = calls.flatMap((c) =>
      c.bodyKeys === null || c.bodyKeys.length === 0
        ? []
        : reached(c).flatMap((r) => {
            if (!r.body)
              return [`${where(c)} — ${r.path} reads no body, sent ${c.bodyKeys!.join(', ')}`];
            const keys = bodyKeys(r.body);
            return keys === null
              ? []
              : c
                  .bodyKeys!.filter((k) => !keys.has(k))
                  .map((k) => `${where(c)} — ${r.path} does not read "${k}"; the server drops it`);
          }),
    );
    expect(dropped).toEqual([]);
  });

  it('names, in a generated type, the route the call reaches', () => {
    const wrong = calls.flatMap((c) =>
      c.generated.flatMap((g) => {
        const target = reached(c);
        const named = `${g.method.toUpperCase()} ${trimSlash(g.path)}`;
        if (!target.some((r) => routeKey(r) === named)) {
          return [
            `${where(c)} — ${g.helper} names ${named}, the call reaches ${target.map(routeKey).join(', ') || 'nothing'}`,
          ];
        }
        if (g.helper === 'ApiResponse' && !target.some((r) => r.describedResponse)) {
          return [`${where(c)} — ${named} declares no response schema, so ApiResponse is unknown`];
        }
        return [];
      }),
    );
    expect(wrong).toEqual([]);
  });

  it('leaves no route without a caller, a machine caller or a NOT_YET_CALLED reason', () => {
    const called = new Set(calls.flatMap((c) => reached(c).map(routeKey)));
    const orphans = routes
      .filter((r) => !called.has(routeKey(r)) && !machineCaller(r.path))
      .map(routeKey);
    expect(orphans.filter((key) => !NOT_YET_CALLED.has(key))).toEqual([]);
    // A line for a route that now has a caller, or no longer exists, is stale.
    expect([...NOT_YET_CALLED.keys()].filter((key) => !orphans.includes(key))).toEqual([]);
  });

  it('does not let hand-typed response types regrow (migration-list.ts)', () => {
    const counts: Record<string, number> = {};
    for (const c of calls) if (c.handTyped) counts[c.file] = (counts[c.file] ?? 0) + 1;
    const moved = Object.keys({ ...counts, ...HAND_TYPED })
      .sort()
      .filter((file) => (counts[file] ?? 0) !== (HAND_TYPED[file] ?? 0))
      .map((file) => {
        const now = counts[file] ?? 0;
        const listed = HAND_TYPED[file] ?? 0;
        return now > listed
          ? `${file}: ${now} hand-typed, ${listed} allowed — type the new call from @oto/api-types`
          : `${file}: ${now} hand-typed, list says ${listed} — lower its number in migration-list.ts`;
      });
    expect(moved).toEqual([]);
  });
});
