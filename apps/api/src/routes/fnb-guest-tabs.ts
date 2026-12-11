import { and, eq } from 'drizzle-orm';
import { branch } from '@oto/db';
import { FnbTabDetail, FnbTabList, FnbTabOrderBody, FnbTabReason, FnbTabSearch } from '@oto/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { App } from '../app';
import { errors } from '../lib/errors';
import { addFnbTabOrder, cancelTabOrder, tabAudit } from '../services/fnb-tab-orders';
import { listGuestTabs, readGuestTab, tabSettings, type TabActor } from '../services/fnb-tab-read';
import { leaveTabUnpaid, prepareTabSettlement, releaseTabCollection, writeOffTab } from '../services/fnb-tab-settlement';
import { retryTabSlip } from '../services/fnb-tab-slips';
import { opCtx, withTx } from '../services/tx';

const branchParams = z.object({ branchId: z.string().uuid() });
const tabParams = branchParams.extend({ tabId: z.string().uuid() });
const orderParams = tabParams.extend({ saleId: z.string().uuid() });
const prefix = '/branches/:branchId/fnb-tabs';
const target = { branchId: 'params.branchId' } as const;
const read = { permission: 'pos:sale:read' as const, target };
const write = { permission: 'pos:sale:update' as const, target };
const approve = { permission: 'pos:cash:approve' as const, target };
const settings = z.object({ enabled: z.boolean() });
const detail = { 200: FnbTabDetail };

function actor(req: FastifyRequest, branchId: string): TabActor {
  const auth = req.requireAuth();
  return { operatorId: auth.operatorId, branchId, accountId: auth.accountId, stationId: auth.stationId, requestId: req.id };
}

export async function fnbGuestTabRoutes(app: App) {
  app.get(prefix, { config: read, schema: { params: branchParams, querystring: FnbTabSearch, response: { 200: FnbTabList } } },
    req => listGuestTabs(app.db, actor(req, req.params.branchId), req.query));
  // A scanned credential or a customer's phone belongs in the body, outside request URLs.
  app.post(prefix + '/lookup', { config: read, schema: { params: branchParams, body: FnbTabSearch, response: { 200: FnbTabList } } },
    req => listGuestTabs(app.db, actor(req, req.params.branchId), req.body));
  app.get(prefix + '/settings', { config: read, schema: { params: branchParams, response: { 200: settings } } },
    req => tabSettings(app.db, actor(req, req.params.branchId)));
  app.put(prefix + '/settings', { config: approve, schema: { params: branchParams, body: settings, response: { 200: settings } } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.setting', async tx => {
      const who = actor(req, req.params.branchId);
      const [park] = await tx.update(branch).set({ fnbGuestTabsEnabled: req.body.enabled })
        .where(and(eq(branch.id, who.branchId), eq(branch.operatorId, who.operatorId))).returning({ enabled: branch.fnbGuestTabsEnabled });
      if (!park) throw errors.notFound('Park not found');
      await tabAudit(tx, who, 'fnb_tab.setting', who.branchId, park);
      return park;
    }));
  app.post(prefix + '/orders', { config: write, schema: { params: branchParams, body: FnbTabOrderBody, response: detail } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.order', tx => addFnbTabOrder(tx, actor(req, req.params.branchId), req.body)));
  app.get(prefix + '/:tabId', { config: read, schema: { params: tabParams, response: detail } },
    req => readGuestTab(app.db, actor(req, req.params.branchId), req.params.tabId));
  app.post(prefix + '/:tabId/settlement', { config: write, schema: { params: tabParams,
    body: z.object({ expectedTotalSatang: z.number().int().nonnegative() }), response: { 200: z.object({ saleId: z.string().uuid() }) } } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.collection', tx =>
      prepareTabSettlement(tx, actor(req, req.params.branchId), req.params.tabId, req.body.expectedTotalSatang)));
  app.post(prefix + '/:tabId/release-collection', { config: write, schema: { params: tabParams, response: detail } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.collection_released', tx => releaseTabCollection(tx, actor(req, req.params.branchId), req.params.tabId)));
  app.post(prefix + '/:tabId/left-unpaid', { config: write, schema: { params: tabParams, response: detail } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.left_unpaid', tx => leaveTabUnpaid(tx, actor(req, req.params.branchId), req.params.tabId)));
  app.post(prefix + '/:tabId/write-off', { config: approve, schema: { params: tabParams, body: FnbTabReason, response: detail } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.write_off', tx => writeOffTab(tx, actor(req, req.params.branchId), req.params.tabId, req.body.reason)));
  app.post(prefix + '/:tabId/orders/:saleId/cancel', { config: approve, schema: { params: orderParams,
    body: FnbTabReason.extend({ stock: z.enum(['prepared', 'returned']) }), response: detail } },
    req => withTx(app.db, opCtx(req), 'fnb_tab.order_cancelled', tx => cancelTabOrder(tx, actor(req, req.params.branchId), req.params.tabId, req.params.saleId, req.body)));
  app.post(prefix + '/:tabId/orders/:saleId/slips/:slipId/reprint', { config: { permission: 'pos:print:reprint', target },
    schema: { params: orderParams.extend({ slipId: z.string().uuid() }), response: detail } },
  req => withTx(app.db, opCtx(req), 'fnb_tab.prep_reprint', async tx => {
    const who = actor(req, req.params.branchId);
    const tab = await readGuestTab(tx, who, req.params.tabId);
    if (!tab.orders.some(o => o.saleId === req.params.saleId)) throw errors.notFound('Order not found on this tab');
    await retryTabSlip(tx, who, req.params.saleId, req.params.slipId, new Date());
    await tabAudit(tx, who, 'fnb_tab.prep_reprint', tab.tab.id, { slipId: req.params.slipId });
    return readGuestTab(tx, who, tab.tab.id);
  }));
}
