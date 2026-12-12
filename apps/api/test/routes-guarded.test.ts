import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, teardownAll, type TestContext } from './helpers';

/**
 * S2-01b — every route is guarded, and the proof does not depend on anyone
 * remembering to write a test for their route.
 *
 * This walks the registry the permission plugin fills as routes register and
 * fails if a route declares none of: a permission, a platform-wide gate, a
 * session requirement, a deliberate `public: true`, or an explicit
 * `dynamicPermission` where the permission depends on the request. A new
 * route with no `config` fails here on the day it is written.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

/**
 * Routes Fastify or a plugin registers for us, which we do not configure.
 *
 * `/docs/json` was on this list until SCRUM-254 and is ours after all: the
 * OpenAPI document served to anyone with no session. It was exempt here
 * because it was declared above the guard plugins, where `permissionPlugin`'s
 * `onRoute` hook never saw it — so it was absent from `routeRegistry` and the
 * exemption made that absence look deliberate. It is declared below the
 * plugins now and takes `admin:health:read`, so it walks with everything else.
 */
const NOT_OURS = new Set(['/*']);

describe('route guards (S2-01b)', () => {
  it('requires a session for the reach-filtered Analytics and Configuration readers (SCRUM-646)', async () => {
    for (const url of ['/console/analytics', '/console/analytics/drift', '/console/configuration']) {
      const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
      expect(route, url).toBeDefined();
      expect(route?.config.dynamicPermission, url).toBe(true);
      expect(route?.config.public, url).not.toBe(true);
      expect(route?.config.credential, url).toBeUndefined();
      expect((await ctx.app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
    }
  });

  it('guards the Console sources panel: reads on the Analytics door, writes on their own permissions (SCRUM-646 Q27)', async () => {
    for (const [url, query] of [['/console/analytics/sources', ''],
      ['/console/analytics/sources/preview', '?branchId=01964600-0000-7000-8000-000000000001&source=pisell']] as const) {
      const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
      expect(route?.config.dynamicPermission, url).toBe(true);
      expect(route?.config.public, url).not.toBe(true);
      expect((await ctx.app.inject({ method: 'GET', url: url + query })).statusCode, url).toBe(401);
    }
    const writes = [
      ['PUT', '/console/analytics/sources/:branchId', 'console:analytics:manage_source', { branchId: 'params.branchId' }],
      ['POST', '/console/analytics/rerun', 'console:analytics:rerun', { branchId: 'body.branchId' }],
    ] as const;
    for (const [method, url, permission, target] of writes) {
      const route = ctx.app.routeRegistry.find(r => r.method === method && r.url === url);
      expect(route?.config.permission, url).toBe(permission);
      expect(route?.config.target, url).toEqual(target);
      expect(route?.config.public, url).not.toBe(true);
      expect(route?.config.credential, url).toBeUndefined();
    }
  });

  it('requires a session for every Money oversight read, none of them public or credentialed (SCRUM-647)', async () => {
    const money = ctx.app.routeRegistry.filter(r => r.url.startsWith('/console/money') && r.method !== 'HEAD' && r.method !== 'OPTIONS');
    expect(money.map(r => `${r.method} ${r.url}`).sort()).toEqual([
      'GET /console/money/cash', 'GET /console/money/costs', 'GET /console/money/discounts', 'GET /console/money/integrity',
      'GET /console/money/refunds', 'GET /console/money/sales', 'GET /console/money/settlement', 'GET /console/money/wallets',
    ]);
    for (const route of money) {
      expect(route.config.dynamicPermission, route.url).toBe(true);
      expect(route.config.public, route.url).not.toBe(true);
      expect(route.config.credential, route.url).toBeUndefined();
      expect((await ctx.app.inject({ method: 'GET', url: `${route.url}?from=2026-10-01&to=2026-10-01` })).statusCode, route.url).toBe(401);
    }
  });

  it('requires the operator-wide switch permission for the current native session (SCRUM-640)', async () => {
    const route = ctx.app.routeRegistry.find(r => r.method === 'PUT' && r.url === '/me/session/operator');
    expect(route?.config.permission).toBe('platform:operator:switch');
    expect(route?.config.target).toEqual({ operator: true });
    expect(route?.config.public).not.toBe(true); expect(route?.config.credential).toBeUndefined();
    expect((await ctx.app.inject({ method: 'PUT', url: '/me/session/operator',
      headers: { 'idempotency-key': 'zz-test-640-guard' }, payload: { operatorId: null, expectedRevision: 0 } })).statusCode).toBe(401);
  });

  it('requires a session and genuine platform authority on all Platform reads (SCRUM-639)', async () => {
    for (const url of ['/platform/alerts', '/platform/jobs', '/platform/environment']) {
      const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
      expect(route, url).toBeDefined();
      expect(route?.config.permission, url).toBe('admin:health:read');
      expect(route?.config.target, url).toEqual({ operator: true });
      expect(route?.config.platformWide, url).toBe(true);
      expect(route?.config.public, url).not.toBe(true);
      expect(route?.config.credential, url).toBeUndefined();
      expect((await ctx.app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
    }
  });

  it('guards every suite control (SCRUM-643): the launcher read by session alone, every write platform-wide', async () => {
    const launcher = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === '/suite/apps');
    expect(launcher?.config.auth).toBe('session'); expect(launcher?.config.permission).toBeUndefined();
    expect(launcher?.config.public).not.toBe(true);
    for (const url of ['/console/flags', '/console/flags/preview']) {
      const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
      expect(route?.config.permission, url).toBe('console:release:read');
      expect(route?.config.target, url).toEqual({ operator: true });
    }
    const writes: Array<[string, string, string | undefined]> = [
      ['PUT', '/console/apps/:key/maintenance', 'console:app_registry:manage'],
      ['POST', '/console/apps/:key/maintenance/clear', 'console:app_registry:manage'],
      ['POST', '/console/flags/approvals', 'console:release:kill_switch'],
      ['POST', '/console/flags/approvals/:id/approve', 'console:release:kill_switch'],
      ['POST', '/console/flags/approvals/:id/apply', 'console:release:kill_switch'],
      ['POST', '/console/deploy-events', 'console:app_registry:manage'],
      ['PUT', '/console/flags', undefined],
      ['POST', '/console/flags/clear', undefined],
    ];
    for (const [method, url, permission] of writes) {
      const route = ctx.app.routeRegistry.find(r => r.method === method && r.url === url);
      expect(route, url).toBeDefined();
      expect(route!.config.platformWide, url).toBe(true);
      if (permission) expect(route!.config.permission, url).toBe(permission);
      else expect(route!.config.dynamicPermission, url).toBe(true);
      expect(route!.config.public, url).not.toBe(true); expect(route!.config.credential, url).toBeUndefined();
    }
    for (const [method, url] of [['GET', '/suite/apps'], ['GET', '/console/flags'], ['PUT', '/console/flags'],
      ['PUT', '/console/apps/inbox/maintenance'], ['POST', '/console/deploy-events']] as const) {
      expect((await ctx.app.inject({ method, url, headers: { 'idempotency-key': 'zz-test-643-guard' }, payload: method === 'GET' ? undefined : {} })).statusCode, url).toBe(401);
    }
  });

  it('requires operator-wide assistant management for both settings routes (SCRUM-638)', async () => {
    for (const method of ['GET', 'PUT'] as const) {
      const route = ctx.app.routeRegistry.find(r => r.method === method && r.url === '/assistant-settings');
      expect(route).toBeDefined();
      expect(route!.config.permission).toBe('inbox:ai:manage');
      expect(route!.config.target).toEqual({ operator: true });
      expect(route!.config.public).not.toBe(true);
      expect(route!.config.credential).toBeUndefined();
      expect((await ctx.app.inject({ method, url: '/assistant-settings' })).statusCode).toBe(401);
    }
  });

  it('requires a session on all five reach-filtered aggregate reads (SCRUM-636)', async () => {
    for (const url of [
      '/aggregates/members', '/aggregates/bookings', '/aggregates/assistant-usage',
      '/aggregates/inbox-ai-usage', '/aggregates/fleet',
    ]) {
      const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
      expect(route, url).toBeDefined();
      expect(route?.config.dynamicPermission, url).toBe(true);
      expect(route?.config.public, url).not.toBe(true);
      expect(route?.config.credential, url).toBeUndefined();
      const query = url === '/aggregates/fleet' ? '' : '?from=2026-10-01&to=2026-10-02';
      expect((await ctx.app.inject({ method: 'GET', url: `${url}${query}` })).statusCode, url).toBe(401);
    }
  });

  it('requires a session before the Staff summary dynamic two-permission check (SCRUM-634)', async () => {
    const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === '/staff/summary');
    expect(route?.config.dynamicPermission).toBe(true);
    expect(route?.config.public).not.toBe(true);
    expect(route?.config.credential).toBeUndefined();
    expect((await ctx.app.inject({ method: 'GET', url: '/staff/summary' })).statusCode).toBe(401);
  });

  it('binds lifecycle delivery to the OTO App operator credential before body validation (SCRUM-633)', async () => {
    const url = '/admin/apps/oto_app/lifecycle-deactivations';
    const route = ctx.app.routeRegistry.find(r => r.method === 'POST' && r.url === url);
    expect(route?.config.credential).toBe('otoapp-provision');
    expect(route?.config.public).not.toBe(true);
    const response = await ctx.app.inject({ method: 'POST', url, payload: { eventId: 'invalid' } });
    expect(response.statusCode).toBe(401);
  });

  it('binds lifecycle restriction to the OTO App operator credential before body validation (SCRUM-769)', async () => {
    const url = '/admin/apps/oto_app/lifecycle-restrictions';
    const route = ctx.app.routeRegistry.find(r => r.method === 'POST' && r.url === url);
    expect(route?.config.credential).toBe('otoapp-provision');
    expect(route?.config.public).not.toBe(true);
    const response = await ctx.app.inject({ method: 'POST', url, payload: { eventId: 'invalid' } });
    expect(response.statusCode).toBe(401);
  });

  it('binds the OTO App’s read of a party’s money to its operator credential before the params are read (SCRUM-822)', async () => {
    const url = '/otoapp/parties/:eventId/billing';
    const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
    expect(route?.config.credential).toBe('otoapp-provision');
    expect(route?.config.public).not.toBe(true);
    expect(route?.config.permission).toBeUndefined();
    // Refused as no key before the id is validated: an anonymous probe learns nothing of the shape.
    const response = await ctx.app.inject({ method: 'GET', url: '/otoapp/parties/not-a-uuid/billing' });
    expect(response.statusCode).toBe(401);
  });

  it('binds the OTO App’s batch read of its parties’ money to its operator credential before the query is read (SCRUM-1100)', async () => {
    const url = '/otoapp/parties/billing';
    const route = ctx.app.routeRegistry.find(r => r.method === 'GET' && r.url === url);
    expect(route?.config.credential).toBe('otoapp-provision');
    expect(route?.config.public).not.toBe(true);
    expect(route?.config.permission).toBeUndefined();
    // Refused as no key before the ids are validated: an anonymous probe learns nothing of the shape.
    const response = await ctx.app.inject({ method: 'GET', url: `${url}?eventIds=not-a-uuid` });
    expect(response.statusCode).toBe(401);
  });

  it('binds the OTO App’s party additional-bill, deposit and menu doors to its operator credential, and the deposit return to no session (SCRUM-825, SCRUM-990)', async () => {
    const doors = ctx.app.routeRegistry
      .filter((r) => r.url.startsWith('/otoapp/parties/:eventId/') && r.url !== '/otoapp/parties/:eventId/billing' && r.method !== 'HEAD' && r.method !== 'OPTIONS')
      .map((r) => `${r.method} ${r.url}`)
      .sort();
    expect(doors).toEqual([
      'GET /otoapp/parties/:eventId/deposit-request',
      // SCRUM-1116: the previews of the sends, under the same key.
      'GET /otoapp/parties/:eventId/deposit-request/:requestId/cancel/preview',
      'GET /otoapp/parties/:eventId/deposit-request/:requestId/resend/preview',
      'POST /otoapp/parties/:eventId/beo-additions',
      'POST /otoapp/parties/:eventId/deposit-request',
      'POST /otoapp/parties/:eventId/deposit-request/:requestId/cancel',
      'POST /otoapp/parties/:eventId/deposit-request/:requestId/resend',
      'POST /otoapp/parties/:eventId/deposit-request/preview',
      'POST /otoapp/parties/:eventId/menu-link',
      'POST /otoapp/parties/:eventId/menu-link/preview',
      'POST /otoapp/parties/:eventId/menu-received',
    ]);
    for (const key of doors) {
      const [method, url] = key.split(' ') as [string, string];
      const route = ctx.app.routeRegistry.find((r) => r.method === method && r.url === url);
      expect(route?.config.credential, key).toBe('otoapp-provision');
      expect(route?.config.public, key).not.toBe(true);
      expect(route?.config.permission, key).toBeUndefined();
      // Refused as no key before the id is validated: an anonymous probe learns nothing of the shape.
      const probe = url.replace(':eventId', 'not-a-uuid').replace(':requestId', 'not-a-uuid');
      const response = await ctx.app.inject({ method: method as 'GET' | 'POST', url: probe, ...(method === 'POST' ? { payload: {} } : {}) });
      expect(response.statusCode, key).toBe(401);
    }
    // The family's browser return: public by name, writes nothing (route-write-conformance pins the no-write).
    for (const method of ['GET', 'POST'] as const) {
      const route = ctx.app.routeRegistry.find((r) => r.method === method && r.url === '/public/parties/deposit/return');
      expect(route?.config.public, method).toBe(true);
      expect(route?.config.credential, method).toBeUndefined();
    }
  });

  it('the Console Teams and routing surface declares actual scoped management guards (SCRUM-626)', () => {
    const routes = ctx.app.routeRegistry.filter(r => /^\/inbox\/(teams|routing-rules)(\/|$)/.test(r.url)
      && r.method !== 'HEAD' && r.method !== 'OPTIONS');
    expect(routes.map(r => `${r.method} ${r.url}`).sort()).toEqual([
      'DELETE /inbox/routing-rules/:id', 'DELETE /inbox/teams/:id',
      'GET /inbox/routing-rules', 'GET /inbox/teams', 'PATCH /inbox/routing-rules/:id',
      'PATCH /inbox/teams/:id', 'POST /inbox/routing-rules', 'POST /inbox/teams',
    ]);
    for (const route of routes) {
      expect(route.config.dynamicPermission).toBe(true);
      expect(route.config.public).not.toBe(true);
      expect(route.config.credential).toBeUndefined();
    }
  });

  it('Book Date is a session write, guarded at the conversation by its handler (SCRUM-775)', async () => {
    const route = ctx.app.routeRegistry.find((r) => r.method === 'POST' && r.url === '/inbox/conversations/:id/book-date');
    expect(route).toBeDefined();
    expect(route?.config.dynamicPermission).toBe(true);
    expect(route?.config.permission).toBeUndefined();
    expect(route?.config.public).not.toBe(true);
    expect(route?.config.credential).toBeUndefined();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/inbox/conversations/01964600-0000-7000-8000-000000000001/book-date',
      payload: {
        id: '01964600-0000-7000-8000-000000000002',
        branchId: '01964600-0000-7000-8000-000000000003',
        date: '2099-03-14',
        startTime: '14:00',
        kids: 10,
        adults: null,
        contactName: 'Guard',
        phone: null,
        childName: null,
        childAge: null,
      },
    });
    expect(res.statusCode).toBe(401);
  });

  it('Create BEO is a session write, guarded at the conversation and at the OTO App by its handler (SCRUM-775)', async () => {
    const route = ctx.app.routeRegistry.find((r) => r.method === 'POST' && r.url === '/inbox/conversations/:id/open-beo');
    expect(route).toBeDefined();
    expect(route?.config.dynamicPermission).toBe(true);
    expect(route?.config.permission).toBeUndefined();
    expect(route?.config.secretResponse).toBe(true);
    expect(route?.config.public).not.toBe(true);
    expect(route?.config.credential).toBeUndefined();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/inbox/conversations/01964600-0000-7000-8000-000000000001/open-beo',
    });
    expect(res.statusCode).toBe(401);
    // SCRUM-660: Create BEO's AI Fill flag rides the same guard.
    const filled = await ctx.app.inject({
      method: 'POST',
      url: '/inbox/conversations/01964600-0000-7000-8000-000000000001/open-beo',
      payload: { aiFill: true },
    });
    expect(filled.statusCode).toBe(401);
  });

  it("the BEO's confirmation message is a session read, guarded at the conversation by its handler (SCRUM-660)", async () => {
    const route = ctx.app.routeRegistry.find(
      (r) => r.method === 'GET' && r.url === '/inbox/conversations/:id/beo-confirmation',
    );
    expect(route).toBeDefined();
    expect(route?.config.dynamicPermission).toBe(true);
    expect(route?.config.permission).toBeUndefined();
    expect(route?.config.public).not.toBe(true);
    expect(route?.config.credential).toBeUndefined();
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/inbox/conversations/01964600-0000-7000-8000-000000000001/beo-confirmation',
    });
    expect(res.statusCode).toBe(401);
  });

  it('keeps access review behind the existing role-read gate (SCRUM-616)', () => {
    const route = ctx.app.routeRegistry.find((r) => r.method === 'GET' && r.url.replace(/\/$/, '') === '/access-review');
    expect(route?.config.permission).toBe('admin:role:read');
    expect(route?.config.public).not.toBe(true);
  });

  it('keeps the department directory behind the existing account-read gate (SCRUM-615)', () => {
    const route = ctx.app.routeRegistry.find((r) => r.method === 'GET' && r.url.replace(/\/$/, '') === '/departments');
    expect(route?.config.permission).toBe('admin:account:read');
    expect(route?.config.public).not.toBe(true);
  });

  it('keeps the employee directory behind the existing account-read gate (SCRUM-614)', () => {
    const route = ctx.app.routeRegistry.find((r) => r.method === 'GET' && r.url.replace(/\/$/, '') === '/employees');
    expect(route?.config.permission).toBe('admin:account:read');
    expect(route?.config.public).not.toBe(true);
  });

  it('the Roles catalogue, reverse lookup and preview retain the permission-read gate (SCRUM-612)', () => {
    for (const url of ['/roles', '/roles/holders', '/roles/preview']) {
      const route = ctx.app.routeRegistry.find((r) => r.method === 'GET' && r.url === url);
      expect(route?.config.permission, url).toBe('admin:role:read');
      expect(route?.config.public, url).not.toBe(true);
    }
  });

  it('pins the cloud trading surface refused by a selected forced-offline station', () => {
    const trading = ctx.app.routeRegistry
      .filter((r) => r.config.stationTrading && r.method !== 'HEAD' && r.method !== 'OPTIONS')
      .map((r) => `${r.method} ${r.url.replace(/\/$/, '')}`)
      .sort();
    expect(trading).toEqual([
      'DELETE /members/:id',
      'DELETE /members/:id/tier-verification',
      'DELETE /members/children/:childId',
      'DELETE /sales/:id/benefit',
      'DELETE /sales/:id/vouchers/:voucherId',
      // SCRUM-477: a booking is read where it is redeemed — on the box, once
      // the station is forced offline — so the three lookups refuse with it.
      'GET /bookings/:id',
      'GET /bookings/by-qr',
      'GET /bookings/by-reference/:reference',
      'GET /members/lookup',
      'GET /vouchers/lookup',
      // SCRUM-503: the counter's band scan is read on the box once the station
      // is forced offline, as a real outage reads it.
      'GET /wallets/scan',
      'PATCH /members/:id',
      'PATCH /members/children/:childId',
      // S2-20 E4: the party tab — an edit written back to the OTO App, a charge
      // on the tab and money against its balance — online only, like the
      // walk-up that charges the same tab.
      'PATCH /parties/:id',
      // SCRUM-1200: a band discarded by mistake is stopped online, like the refund and reprint beside it.
      'POST /bands/:id/discard',
      'POST /bookings/:id/redeem',
      // SCRUM-723: a fresh booked arrival must select the box before any
      // platform check-in or idempotency replay can complete.
      'POST /checkin/check-in-booked',
      // S2-20 E2: a pass is a sale and a walk-up a charge on a party's tab —
      // online only, like the sale path they ride and the members they name.
      'POST /events/:id/attendees',
      // S2-20 E3: check-in and check-out are box facts — a station forced
      // offline does them through its box — and a reprint is the platform's.
      'POST /events/:id/attendees/:attendeeId/checkin',
      'POST /events/:id/attendees/:attendeeId/checkout',
      'POST /events/:id/attendees/:attendeeId/reprint',
      'POST /events/:id/passes',
      // SCRUM-732: a pass paid by QR or card rings its sale up here, online only
      // like the one-press pass, and a party's balance takes those tenders online.
      'POST /events/:id/passes/open',
      'POST /members',
      'POST /members/:id/children',
      'POST /members/:id/tier-verification',
      // SCRUM-1200 (wave 2): a party guest's arrival band is a check-in at the counter, as an event check-in is.
      'POST /parties/:id/arrivals',
      // SCRUM-1200: cancelling a booking hands deposit money back at the counter, online only like a refund.
      'POST /parties/:id/cancel',
      'POST /parties/:id/charges',
      // SCRUM-1100 (H1): a deposit taken at the counter is cloud trading, as a party payment is.
      'POST /parties/:id/deposits',
      'POST /parties/:id/deposits/tender',
      'POST /parties/:id/payments',
      'POST /parties/:id/payments/tender',
      // SCRUM-804: a party settled as one sale rings that sale up here, online
      // only like the sale path it rides.
      'POST /parties/:id/settle',
      'POST /payments/attempts',
      // Walking away from a gateway QR is a platform write on the attempt row,
      // like the press that opened it.
      'POST /payments/attempts/:id/cancel',
      'POST /payments/attempts/:id/confirm',
      'POST /payments/attempts/:id/inquire',
      'POST /payments/manual',
      'POST /print-jobs/:id/reprint',
      'POST /sales',
      // SCRUM-1204: Edit order records a sale added to a cloud order; online only, as Add time is.
      'POST /sales/:id/additions',
      'POST /sales/:id/benefit/preview',
      // SCRUM-495: extra time is a new charge against a cloud admission and
      // its bracelets, online only like the refund that corrects a sale; the
      // bracelet repair changes which bands the paid minutes sit on.
      'POST /sales/:id/extensions',
      'POST /sales/:id/extensions/:extensionId/bands',
      'POST /sales/:id/extensions/:extensionId/pay-later',
      'POST /sales/:id/finalise',
      'POST /sales/:id/finalise-band-credit',
      // SCRUM-774: parking a sale in Held sales and taking it back are online only, as its tender is.
      'POST /sales/:id/hold',
      'POST /sales/:id/lines/:lineId/remove-free-socks',
      // SCRUM-779: the member a walk-in became joins their open sale, online only like the hold.
      'POST /sales/:id/member',
      // S2-11: a refund and a reprint are online-only, like the sale they correct.
      'POST /sales/:id/refunds',
      'POST /sales/:id/reprints',
      'POST /sales/:id/resume',
      // SCRUM-1204: resuming a Drop-Off charge left unpaid is recorded on the platform, online only as its charge is.
      'POST /sales/:id/supervision-addition/resume',
      // SCRUM-1204: Drop-Off added to a child already inside is a charge against a cloud admission, as Add time is.
      'POST /sales/:id/supervision-additions',
      // SCRUM-1203: undoing a ฿0 entry is a refund of nothing, online only as a refund is.
      'POST /sales/:id/undo-entry',
      'POST /sales/:id/void',
      'POST /sales/:id/vouchers',
      'POST /sales/food-pickups/claim',
      'POST /sales/quote',
      // SCRUM-772: the Thai rate approved by hand is the document check's
      // twin — a platform record before it prices anything, online only.
      'POST /sales/tier-approvals',
      'POST /sales/tier-claims',
      'POST /visits',
      // SCRUM-339: the second screen's children join the family's open visit.
      'POST /visits/:id/children',
      // S2-14a round 5: a voucher is issued and its credit printed by the
      // platform, at the till — online only, like a voucher's redemption.
      'POST /vouchers/:id/credit/print',
      'POST /vouchers/issue',
    ]);
    expect(ctx.app.routeRegistry.filter((r) => r.config.stationTrading &&
      (r.config.public || r.config.credential || r.url.startsWith('/boxes/')))).toEqual([]);
  });

  it('retires the staff-session display mailbox after independent display rollout', () => {
    expect(ctx.app.routeRegistry.some(route => route.url.includes('pending-lookup'))).toBe(false);
  });

  it('every registered route declares how it is guarded', () => {
    const routes = ctx.app.routeRegistry.filter(
      (r) => !NOT_OURS.has(r.url) && r.method !== 'HEAD' && r.method !== 'OPTIONS',
    );
    expect(routes.length).toBeGreaterThan(40);

    const unguarded = routes.filter(
      (r) =>
        !r.config.permission &&
        !r.config.platformWide &&
        !r.config.dynamicPermission &&
        !r.config.public &&
        !r.config.credential &&
        r.config.auth !== 'session',
    );
    expect(
      unguarded.map((r) => `${r.method} ${r.url}`),
      'routes with no declared guard — add config: { permission } (or public/auth/platformWide/credential)',
    ).toEqual([]);
  });

  it('the open surface is only what it should be', () => {
    const open = ctx.app.routeRegistry
      .filter((r) => r.config.public && r.method !== 'HEAD')
      .map((r) => `${r.method} ${r.url}`)
      .sort();
    // Anything added here is a deliberate decision, made visible in a diff.
    expect(open).toEqual([
      /**
       * SCRUM-1207 — a party's booking page, opened from the family's SMS link
       * with no sign-in: the booking (number, day, package, counts, money,
       * status) and nothing of the family (no phone, no names), for an
       * unguessable code that expires seven days after the party. `/:code`
       * answers only on the link's own host (PARTY_LINK_BASE).
       */
      'GET /:code',
      'GET /b/:code',
      'GET /health',
      /**
       * S2-12 (SCRUM-209) — the booking site's waiting page, polling one
       * booking by its own id. It answers the booking's state and, once the
       * gateway has confirmed the money, its signed QR — no name, no phone, no
       * child.
       */
      'GET /public/bookings/:id/status',
      /** The same browser return as the POST below, reached by a GET. Writes nothing. */
      'GET /public/bookings/return',
      'GET /public/branches/:code/catalog',
      /**
       * S2-20 E5 — the event passes the booking site offers for a visit date
       * (consistency #21): a title, a day, its times, a place and a flat
       * price. No roster, no party, nobody's name.
       */
      'GET /public/branches/:code/event-passes',
      /**
       * SCRUM-507 — the booking site's park chooser: the code and name of each
       * open park of the operator that runs the site's park. Nothing else.
       */
      'GET /public/branches/:code/parks',
      'GET /public/member-tier',
      /** SCRUM-825 — the party deposit's browser return, reached by a GET. Writes nothing. */
      'GET /public/parties/deposit/return',
      'GET /ready',
      /**
       * S2-12 — the SIMULATED hosted payment page, the guest's stand-in for
       * 2C2P's own public page. 404 on any deployment with the real gateway,
       * which is every live park (`assertProductionSafe`).
       */
      'GET /webhooks/2c2p/checkout/:attemptId/:key',
      'GET /webhooks/2c2p/hosted/:attemptId',
      /**
       * S2-19 I2d — Meta's webhook subscription challenge for one inbox
       * channel account. It echoes `hub.challenge` only when the verify token
       * is this deployment's, answers 403 otherwise, and writes nothing.
       */
      'GET /webhooks/inbox/:channelAccountId',
      // S2-02: the app's origin has no session yet — that is the point. The
      // token is the credential, fenced by its signature, its one-minute life
      // and its single-use jti.
      'POST /auth/handoff/exchange',
      'POST /auth/password-reset/complete',
      'POST /auth/password-reset/request',
      'POST /auth/setup/complete',
      'POST /auth/setup/start',
      'POST /auth/sign-in',
      'POST /auth/sign-out',
      // SCRUM-244 — the one open route the Lucky Wheel has left.
      //
      // Six `/booth/*` routes were on this list until the booth learned to
      // pair: the television carried nothing (D15 forbids a token in a bundle
      // on a screen in a shopping centre) and `POST /booth/spin` was therefore
      // a URL a stranger could press to mint a voucher. They now declare
      // `credential: 'booth'` and are pinned in their own list below, the same
      // separation the box surface has.
      //
      // This one cannot be anything else: a screen with no credential is
      // exactly what it is for, and the six digits it takes ARE the credential
      // for that one call — single use, ten minutes, counted per address on
      // failure. Same shape as `POST /box/v1/register`.
      'POST /booth/pair',
      'POST /public/bookings',
      /**
       * S2-12 — the booking's ONE payment: an attempt on the `WEB` invoice
       * segment and the hosted page's address. It pays nothing; a booking is
       * paid only by the webhook below plus an inquiry, or by the poller.
       */
      'POST /public/bookings/:id/checkout',
      /**
       * S2-12 — the hosted page sending the guest's browser back. Verified,
       * read as a display hint, and it WRITES NOTHING — the invariant of the
       * round, held by `route-write-conformance.test.ts`'s no-write list.
       */
      'POST /public/bookings/return',
      /**
       * SCRUM-825 — the same browser return for a party deposit's hosted page:
       * a plain page in the family's words from a signed display hint, and
       * nothing written (route-write-conformance's no-write list). The GET
       * is the same page reached by a GET.
       */
      'POST /public/parties/deposit/return',
      /**
       * SCRUM-357 — a returning family's saved children on the booking site,
       * only behind a six-digit code sent to the member's phone. `code` sends
       * it (same answer for any phone, per-phone code budget); `verify` spends
       * it and answers the children's review fields — no member id, phone,
       * notes or photo.
       */
      'POST /public/saved-children/code',
      /**
       * SCRUM-1011 — the family's own changes saved to their record (the
       * children confirmed, removed, the contact app), only with the family
       * pass the code check answered for that phone's member; per-address cap
       * as the booking route's.
       */
      'POST /public/saved-children/save',
      'POST /public/saved-children/verify',
      /** S2-12 — a press of pay / fail on the simulated hosted page. Simulator only. */
      'POST /webhooks/2c2p/checkout/:attemptId/:key/:method',
      'POST /webhooks/2c2p/hosted/:attemptId',
      /**
       * S2-10a — what the payment gateway posts to us.
       *
       * Its caller is 2C2P's server, which has no session and never will: the
       * HS256 signature on the body IS the authentication, verified before a
       * single claim is read, and `PGW_WEBHOOK_SECRET` on the URL is a filter
       * for internet noise that this file's readers should not mistake for a
       * credential check. It is the one route on this list that must answer
       * **200 even when it refuses** — a 4xx makes 2C2P redeliver all evening
       * — so "open" here means open to being told something, never open to
       * being believed.
       */
      'POST /webhooks/2c2p/payment',
      /**
       * S2-19 I2d — what a messaging provider (Meta's WhatsApp Cloud API, or
       * the inbox simulator in-process) posts to us. The same contract as the
       * 2C2P webhook above: no session will ever exist for the caller, the
       * `X-Hub-Signature-256` HMAC over the raw bytes IS the authentication
       * and is checked before a field is read, and it answers 200 even when it
       * refuses — a refused delivery is a receipt with `signature_ok=false`.
       */
      'POST /webhooks/inbox/:channelAccountId',
      /**
       * SCRUM-908 — Twilio's form posts for the WhatsApp test line. The same
       * contract: `X-Twilio-Signature` over the CONFIGURED public origin, the
       * route's path and every field IS the authentication, checked before a
       * field is read; it answers 200 with empty TwiML even when it refuses.
       */
      'POST /webhooks/inbox/twilio/:channelAccountId',
    ]);
  });

  /**
   * SCRUM-244 — the booth's television surface, pinned the way the box's is.
   *
   * Its own list for the same reason the box has one: a route added here
   * cannot be mistaken for an open endpoint, and an open endpoint cannot be
   * smuggled in as a booth route, because both lists have to be edited on
   * purpose. The behavioural half — an anonymous press writes no spin row — is
   * in `booth-pairing.test.ts`, which is where the database is.
   */
  it('the booth surface is only what it should be, and is credential-guarded', () => {
    const boothRoutes = ctx.app.routeRegistry
      .filter((r) => r.url.startsWith('/booth/') && r.method !== 'HEAD')
      .map((r) => `${r.method} ${r.url} [${r.config.credential ?? (r.config.public ? 'public' : '')}]`)
      .sort();
    expect(boothRoutes).toEqual([
      'GET /booth/config [booth]',
      'GET /booth/status [booth]',
      // The pairing exchange, and the only open one. It is on the open list
      // above as well, deliberately: it belongs to both surfaces and a reader
      // of either list should see it.
      'POST /booth/pair [public]',
      'POST /booth/print [booth]',
      'POST /booth/reprint [booth]',
      'POST /booth/spin [booth]',
    ]);
  });

  /**
   * S2-04 — the machine surface, pinned separately from the open one.
   *
   * A box carries a credential and these routes refuse a caller without one,
   * so they are emphatically not public; but there is no session and no
   * account behind them either, which is why they declare a third kind of
   * guard. Keeping them in their own list means a route added here cannot be
   * mistaken for an open endpoint, and an open endpoint cannot be smuggled in
   * as a box route: both lists have to be edited on purpose.
   */
  /**
   * The station bridge's mount (offline plan Round 3) shares the box's version
   * prefix — it is the contract a Pi serves at the same path — but its caller
   * is a till or a display, not a box, so it is pinned on its own below.
   */
  const isBridge = (url: string): boolean => url.startsWith('/box/v1/station/');

  it('the box surface is only what it should be, and is credential-guarded', async () => {
    const boxRoutes = ctx.app.routeRegistry
      .filter((r) => r.url.startsWith('/box/') && !isBridge(r.url) && r.method !== 'HEAD')
      .map((r) => `${r.method} ${r.url} [${r.config.credential}]`)
      .sort();
    expect(boxRoutes).toEqual([
      // The cache bundle (S2-05): the branch's members, children and prices, so
      // a counter keeps working with no internet. It is the single largest
      // thing a box is ever given, which is why the list it appears on is one
      // somebody has to edit deliberately.
      'GET /box/v1/cache [box]',
      'GET /box/v1/config [box]',
      // S2-11: the content of a sale's print job, fetched as the box prints it,
      // so no printout's member, allergy line or band code is ever stored in a
      // command.
      'GET /box/v1/print-jobs/:id/document [box]',
      'GET /box/v1/sync/pull [box]',
      'POST /box/v1/commands/:commandId/result [box]',
      'POST /box/v1/commands/poll [box]',
      'POST /box/v1/heartbeat [box]',
      // S2-13 round 4: a photo a counter took with the link down — an upload
      // URL for it, then its link to its row, exactly once. Photos of faces
      // only, never a document.
      'POST /box/v1/photos/:id/link [box]',
      'POST /box/v1/photos/:id/upload-url [box]',
      // What happened to a print job (S2-06). Its own route rather than a
      // command result, because a job that waited on an empty roll reports
      // long after the command that queued it was acknowledged.
      'POST /box/v1/print-jobs/:id/result [box]',
      // The one route a box reaches before it has a credential: the claim
      // code IS the credential, single-use and short-lived.
      'POST /box/v1/register [box-claim]',
      // SCRUM-736: live scanner delivery is authenticated by the sending box.
      'POST /box/v1/scans [box]',
      'POST /box/v1/sync/key [box]',
      'POST /box/v1/sync/push [box]',
    ]);
    // None of them is also marked public — the two are different guards and a
    // route carrying both would be read as open by anyone skimming.
    expect(
      ctx.app.routeRegistry.filter((r) => r.config.credential && r.config.public),
    ).toEqual([]);
  });

  /**
   * EVERY box route, anonymously — the behaviour, not the label.
   *
   * `config.credential` used to be a label: the permission plugin installed a
   * preHandler only for `config.permission`, so the box surface was safe purely
   * because each handler remembered to call `authenticateBox` itself. A sixth
   * route that forgot would have been open and would still have passed this
   * file, because the two tests above pin the declared labels and the URL list.
   * So the guard now lives in `plugins/credential.ts` and this walks the whole
   * surface rather than one route of it — including the poll and the result,
   * which had no anonymous test at all.
   */
  it('every box route refuses a caller with no credential', async () => {
    const boxUrls = ctx.app.routeRegistry.filter(
      (r) =>
        r.url.startsWith('/box/') &&
        !isBridge(r.url) &&
        r.method !== 'HEAD' &&
        r.method !== 'OPTIONS',
    );
    // Fourteen since SCRUM-736 added the box-authenticated scan relay.
    expect(boxUrls.length).toBe(14);

    const bodies: Record<string, unknown> = {
      'POST:/box/v1/register': { claimCode: undefined, agentVersion: '0.1.0' },
      'POST:/box/v1/heartbeat': { reportedAt: new Date().toISOString(), agentVersion: '0.1.0' },
      // Even malformed scans must be refused by authentication first.
      'POST:/box/v1/scans': {},
      'POST:/box/v1/commands/poll': { max: 5 },
      'POST:/box/v1/commands/:commandId/result': { state: 'succeeded' },
      'POST:/box/v1/print-jobs/:id/result': { status: 'printed', attempts: 1 },
      'POST:/box/v1/photos/:id/upload-url': { target: { kind: 'release', id: '00000000-0000-7000-8000-000000000000' } },
      'POST:/box/v1/photos/:id/link': { target: { kind: 'release', id: '00000000-0000-7000-8000-000000000000' } },
      'POST:/box/v1/sync/key': { publicKey: 'x'.repeat(44) },
      // A whole batch of facts, sent by nobody. It must be refused before the
      // body is looked at, which is what preValidation buys.
      'POST:/box/v1/sync/push': { events: [] },
    };

    for (const route of boxUrls) {
      const url = route.url
        .replace(':commandId', '00000000-0000-7000-8000-000000000000')
        .replace(':id', '00000000-0000-7000-8000-000000000000');
      const res = await ctx.app.inject({
        method: route.method as 'GET' | 'POST',
        url,
        ...(route.method === 'GET'
          ? {}
          : { payload: (bodies[`${route.method}:${route.url}`] ?? {}) as never }),
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
      // Register answers with its own code — the claim code IS the credential
      // there — and everything else with the box one. Both are refusals, and
      // neither is a schema complaint about a body nobody was entitled to send.
      expect(
        ['BOX_UNAUTHORIZED', 'BOX_CLAIM_INVALID'],
        `${route.method} ${route.url}`,
      ).toContain(res.json().error.code);
    }
  });

  /**
   * THE STATION BRIDGE ON THE API (offline plan §2.2, Round 3): the platform
   * session for a till standing at the station (OD-2), a paired display's own
   * credential for the customer display (OD-10), and nothing for anybody else.
   * Deliberately NOT `stationTrading`: it is the box's surface and keeps
   * answering with the station forced offline — `offline-capability.test.ts`
   * is where that is proved.
   */
  it('the station bridge is only what it should be, and refuses a caller with neither credential', async () => {
    const bridge = ctx.app.routeRegistry
      .filter((r) => isBridge(r.url) && r.method !== 'HEAD' && r.method !== 'OPTIONS')
      .map((r) => `${r.method} ${r.url} [${r.config.credential ?? (r.config.dynamicPermission ? 'session' : '?')}]`)
      .sort();
    expect(bridge).toEqual([
      'GET /box/v1/station/:stationId/channel [session]',
      'GET /box/v1/station/:stationId/display/channel [display]',
      'GET /box/v1/station/:stationId/display/session [display]',
      'GET /box/v1/station/:stationId/displays [session]',
      // S2-20 K2 — the kiosk's own screen: which kiosk it is, polled.
      'GET /box/v1/station/:stationId/kiosk/state [kiosk]',
      'GET /box/v1/station/:stationId/members/lookup [session]',
      'GET /box/v1/station/:stationId/session [session]',
      'GET /box/v1/station/:stationId/status [session]',
      'POST /box/v1/station/:stationId/display/intents [display]',
      'POST /box/v1/station/:stationId/intents [session]',
      // S2-20 K1 — the self-service kiosk, on its own paired credential and device scope.
      'POST /box/v1/station/:stationId/kiosk/redeem [kiosk]',
      // S2-20 K2 — a guest's session, opened at the attract screen and abandoned on the idle timeout (Q9).
      'POST /box/v1/station/:stationId/kiosk/sessions [kiosk]',
      'POST /box/v1/station/:stationId/kiosk/sessions/:sessionId/abandon [kiosk]',
      'POST /box/v1/station/:stationId/lease [session]',
      'POST /box/v1/station/:stationId/lease/release [session]',
      'POST /box/v1/station/:stationId/lease/renew [session]',
      'POST /box/v1/station/:stationId/lock [session]',
      'POST /box/v1/station/:stationId/unlock [session]',
    ]);
    expect(
      ctx.app.routeRegistry.filter((r) => isBridge(r.url) && r.config.stationTrading),
    ).toEqual([]);
    const station = '00000000-0000-7000-8000-000000000000';
    for (const route of ctx.app.routeRegistry.filter(
      (r) => isBridge(r.url) && r.method !== 'HEAD' && r.method !== 'OPTIONS',
    )) {
      const res = await ctx.app.inject({
        method: route.method as 'GET' | 'POST',
        url: `${route.url.replace(':stationId', station)}${route.url.endsWith('lookup') ? '?phone=1' : ''}`,
        ...(route.method === 'GET' ? {} : { payload: {} as never }),
      });
      expect([400, 401], `${route.method} ${route.url}`).toContain(res.statusCode);
      if (res.statusCode === 400) {
        // A body schema checked before the session: still nothing done.
        expect(res.json().error.code, `${route.method} ${route.url}`).toBe('VALIDATION');
      }
    }
  });

  /**
   * The declared guard is not always the guard.
   *
   * `config: { permission }` installs a preHandler, so declaring it IS the
   * guard. `dynamicPermission: true` installs nothing — it says "the handler
   * asks, because the permission depends on the request" — and forty routes
   * declare it. Nothing above checks that any of them actually asks. That is
   * the same shape of hole `credential` had before the box test below was
   * widened: a label that reads as protection and enforces nothing, which the
   * next route to declare it and forget would inherit.
   *
   * Authentication is not global here — `sessionPlugin` loads `req.auth` and
   * leaves it to the handler to call `requireAuth()` — so a handler that never
   * asks runs for a caller with no cookie at all. Every guarded route refuses
   * one before it does any work: 401 from `requireAuth`, or 400 where a body
   * schema is validated first.
   *
   * **What this does not cover.** On a route with a body schema, validation
   * runs before the handler, so an unguarded one would answer 400 here and
   * pass. The 400s are therefore an admission, not a result: what this pins is
   * that no route answers an anonymous caller with a 2xx, or reaches a lookup
   * and answers 404.
   */
  it('no route answers an anonymous caller', async () => {
    const reachable = ctx.app.routeRegistry.filter(
      (r) =>
        !NOT_OURS.has(r.url) &&
        r.method !== 'HEAD' &&
        r.method !== 'OPTIONS' &&
        !r.config.public &&
        !r.config.credential,
    );
    expect(reachable.length).toBeGreaterThan(40);

    const answered: string[] = [];
    for (const route of reachable) {
      const url = route.url.replace(/:[A-Za-z]+/g, '00000000-0000-7000-8000-000000000000');
      const res = await ctx.app.inject({
        method: route.method as 'GET',
        url,
        ...(route.method === 'GET' || route.method === 'DELETE' ? {} : { payload: {} as never }),
      });
      if (![400, 401].includes(res.statusCode)) {
        answered.push(`${route.method} ${route.url} → ${res.statusCode}`);
      }
    }
    expect(
      answered,
      'these routes did something for a caller with no session — a handler that never calls requireAuth/requirePermission',
    ).toEqual([]);
  });

  it('refuses a route registered without a guard', async () => {
    // The check itself, run against a deliberately bad route.
    const registry = [
      ...ctx.app.routeRegistry,
      { method: 'POST', url: '/oops', config: {} },
    ];
    const unguarded = registry.filter(
      (r) =>
        !r.config.permission &&
        !r.config.platformWide &&
        !r.config.dynamicPermission &&
        !r.config.public &&
        !r.config.credential &&
        r.config.auth !== 'session' &&
        !NOT_OURS.has(r.url) &&
        r.method !== 'HEAD' &&
        r.method !== 'OPTIONS',
    );
    expect(unguarded.map((r) => r.url)).toEqual(['/oops']);
  });

  it('the declared guard actually runs — no session, no entry', async () => {
    const guarded = ctx.app.routeRegistry.find(
      (r) => r.method === 'GET' && /^\/accounts\/?$/.test(r.url),
    );
    expect(guarded?.config.permission).toBe('admin:account:read');
    const res = await ctx.app.inject({ method: 'GET', url: '/accounts' });
    expect(res.statusCode).toBe(401);
  });
});
