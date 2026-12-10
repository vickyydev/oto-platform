import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import {
  PARTY_CANCEL_DECIDE_PERMISSION,
  PartyBandAnswerSchema,
  PartyCancelAnswerSchema,
  PartyCancelBodySchema,
  PartyBandQuerySchema,
  PartyChargeBodySchema,
  PartyDepositBodySchema,
  PartyDepositTenderBodySchema,
  PartyDepositSlipReprintAnswerSchema,
  PartyDepositSlipReprintBodySchema,
  PartyGuestOrderAnswerSchema,
  PartyGuestOrderBodySchema,
  PartyDetailWithSlipsAnswerSchema,
  PartyKitchenChoicesAnswerSchema,
  PartyKitchenChoicesQuerySchema,
  PartyKitchenEditAnswerSchema,
  PartyKitchenEditBodySchema,
  PartyPatchBodySchema,
  PartyPaymentBodySchema,
  PartyQuerySchema,
  PartySettleAnswerSchema,
  PartySettleBodySchema,
  PartySettlePreviewAnswerSchema,
  PartySettlePreviewBodySchema,
  PartySlipsPrintAnswerSchema,
  PartySlipsPrintBodySchema,
  PartyTenderBodySchema,
  PartyWriteAnswerSchema,
  PARTY_DEPOSIT_EDIT_PERMISSION,
  newId,
  type Permission,
} from '@oto/shared';
import type { App } from '../app';
import { hasPermission } from '../services/permissions';
import { branchClockOf, chargeParty, getParty, payParty, startPartyTender, updateParty } from '../services/parties';
import { partyCancellationsOf } from '../services/party-cancellation-read';
import { startPartyDepositQr, takePartyDeposit } from '../services/party-counter-deposit';
import { cancelParty, settleCancellationGatewaySlices } from '../services/party-cancel';
import { gatewayFor } from '../services/payments/gateway';
import { reprintPartyDepositSlip } from '../services/party-deposit-slip';
import { linkGuestOrder, resolvePartyBand } from '../services/party-guest-orders';
import { editPartyKitchenPlan, partyDetailWithPlan, partyKitchenChoices } from '../services/party-kitchen-edit';
import { previewPartySettlement, settleParty } from '../services/party-settlement';
import { printPartySlipsNow } from '../services/party-slips';
import { queueDrawerKick } from '../services/payments/drawer';
import type { ActorContext } from '../services/sale';
import { AttemptSchema } from './payments';
import { opCtx } from '../services/tx';

/**
 * S2-20 E4 — THE PARTY TAB (SCRUM-217; plan
 * docs/progress/plans/events-kiosk/PLAN.md §3, §8, §10 and the E4 row of §9).
 *
 * A party is an OTO App event (C10); these are the POS's actions on it, the
 * ports of `updateParty`, `addPartyExtraCharge` and `addPartyPayment`:
 *
 *   GET   /parties/:id            the party, its bill, its ledgers, the edit stamp
 *   PATCH /parties/:id            edit its own fields — written back to the OTO App
 *   POST  /parties/:id/charges    extra tickets or F&B on the tab — a ledger entry, not a sale
 *   POST  /parties/:id/payments   money against the balance — a real tender, not a sale of goods
 *   POST  /parties/:id/deposits   a deposit taken at the counter, part of the one deposit (SCRUM-1100)
 *   POST  /parties/:id/cancel     cancel the booking; a manager decides on its deposit (SCRUM-1200)
 *   POST  /parties/:id/deposits/:paymentId/slip  its deposit slip again, at this till (SCRUM-1200)
 *   POST  /parties/:id/slips/print  its kitchen and bar slips, now (SCRUM-805)
 *   GET   /parties/:id/kitchen-plan/choices  the set menu's choice groups (SCRUM-907)
 *   PUT   /parties/:id/kitchen-plan  a manager's change of the kitchen plan, written to the BEO (SCRUM-907)
 *
 * Branch-scoped like every events route: the permission is checked at the
 * branch the till names, and the service loads that branch inside the
 * caller's operator before the OTO App's views are asked. Every write is keyed
 * by the id the till minted, so the same id again answers what it made
 * (under `x-oto-replay`) and writes nothing.
 */

const PartyParams = z.object({ id: z.string().uuid() });

/** The acting account, with the scope check for the branch the write turns out to be for. */
function actorOf(req: FastifyRequest, permission: Permission, ...also: Permission[]): ActorContext {
  const auth = req.requireAuth();
  return {
    accountId: auth.accountId,
    operatorId: auth.operatorId,
    branchId: auth.branchId,
    requestId: req.id,
    assertBranchAllowed: async (branchId: string) => {
      await req.requirePermission(permission, { branchId });
      for (const more of also) await req.requirePermission(more, { branchId });
    },
  };
}

/** The press: the body's action id, else the header's. */
function actionIdOf(req: FastifyRequest, bodyActionId: string | undefined): string | undefined {
  const header = req.headers['x-oto-action-id'];
  return bodyActionId ?? (typeof header === 'string' && header.length <= 200 ? header : undefined);
}

export async function partyRoutes(app: App): Promise<void> {
  const deps = (req: FastifyRequest) => ({ db: app.db, directory: app.otoAppDirectory, log: req.log });

  app.get(
    '/band',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — a wristband scanned at the food counter, resolved to its party at this branch: a party band is " +
          "a band of one of the party's event check-ins. Answers the party (its booking number, date and times), the " +
          "band in words and who pays for a guest's order by default, from the host's answer at booking " +
          '(`guestOrdersPaidBy`: `host_pays` or no answer — the host; `guests_pay` — the guest). `not_party` for any ' +
          'other band, which changes nothing; `refused` with plain words for a band no longer active or a party ' +
          'cancelled or completed. Writes nothing.',
        querystring: PartyBandQuerySchema,
        response: { 200: PartyBandAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return resolvePartyBand(app.db, { operatorId: auth.operatorId, branchId: req.query.branchId, band: req.query.band });
    },
  );

  app.post(
    '/:id/guest-orders',
    {
      config: {
        permission: 'pos:sale:create',
        target: { branchId: 'body.branchId' },
      },
      schema: {
        description:
          "SCRUM-1200 — record a guest's own food order under the party: a normal food sale the guest pays at the " +
          "counter with its own receipt, taken against one of the party's wristbands. Never a charge on the party " +
          "bill and never in its settlement: the sale is its own revenue. The party page lists it under Guests' own " +
          'orders. The same link id again answers what it made, under x-oto-replay; a sale already recorded under ' +
          'another party is refused. Refused for a party cancelled or completed, or a band not of this party.',
        params: PartyParams,
        body: PartyGuestOrderBodySchema,
        response: { 200: PartyGuestOrderAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:sale:create');
      const answer = await linkGuestOrder(deps(req), opCtx(req), actor, req.params.id, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.get(
    '/:id',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "One of the branch's parties: the OTO App's booking and bill, laid under the edits a till made that the app " +
          "has not taken yet, with the tab's POS ledgers — the walk-ups, the charges and the payments — the till's " +
          'edit stamp and the bill (total = base + charges; outstanding = total − deposit − payments, never below ' +
          'zero). 404 for anything that is not one of the branch\'s parties. SCRUM-804 — with the plan the OTO App ' +
          'published for it (`plan`: the package with its limits and prices, the counts, the add-ons, the ' +
          'entertainment, the set menu, the food times and the deposit, money in satang), or null and the reason ' +
          '(`planStatus`); and its settlement sale (`event.party.settlement`): while the package and its deposit ' +
          'are that sale\'s, the bill is the tab\'s own charges and payments. SCRUM-805 — and its kitchen and bar ' +
          'slips on its day (`slips`: the slip time, the station the park names for them, the newest slip per ' +
          'station and every run), null for a party with no plan. SCRUM-906 — and its whole kitchen plan ' +
          '(`kitchenPlan`: every food line, coded or typed, with where it came from, its entered price and whether ' +
          'the till sells it; the bar lines; the cake; the food, bar and slip times), with or without a package, ' +
          'null when the OTO App has none; a party with a kitchen plan and no package has its slips too. ' +
          'SCRUM-1100 (H3, D36 A) — and its programme rows (`programme`: each activity of the BEO\'s programme not ' +
          'hidden from its timeline, with its time, its name and whether an outside company runs it, timed rows by ' +
          'minute, then the rest), `[]` with none, absent where the OTO App\'s view does not publish them. ' +
          'SCRUM-1200 — and, for a party with a plan and no settlement open or settled, asked by an account holding ' +
          'pos:party:charge at the branch, the bill Settle party\'s preview would show (`settleQuote`: the counts ' +
          'its form opens on, priced by the preview\'s own code at `stationId` from the plan this read returns), so ' +
          'the page shows its bill without reading the plan twice. Shown only: Settle party prices it again. ' +
          'Absent where the preview would refuse, which then says why.',
        params: PartyParams,
        querystring: PartyQuerySchema,
        response: { 200: PartyDetailWithSlipsAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      // SCRUM-1200: the bill Settle party's preview would show, for an account that may ask it here.
      const mayPrice = hasPermission(await req.effectivePermissions(), 'pos:party:charge', {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
      });
      // SCRUM-907: the one read the kitchen plan's edit answers with too.
      return partyDetailWithPlan(app.db, {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
        partyId: req.params.id,
        date: req.query.date,
        now: new Date(),
        price: mayPrice ? { actor: actorOf(req, 'pos:party:charge'), stationId: req.query.stationId ?? null } : null,
      });
    },
  );

  app.get(
    '/:id/kitchen-plan/choices',
    {
      config: { permission: 'pos:party:kitchen_update', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-907 — the set menu's choice groups of a party's BEO and the options of each, as the OTO App's " +
          "template names them, for a manager changing a choice on the till's party Edit form. Asked of the OTO App " +
          "through its directory each time; `status` \"unavailable\" with why (the app not answering, this deployment " +
          'not configured) and no groups otherwise, so the form offers no choice it cannot check. Writes nothing. ' +
          "404 for anything that is not one of the branch's parties. Needs pos:party:kitchen_update at the branch.",
        params: PartyParams,
        querystring: PartyKitchenChoicesQuerySchema,
        response: { 200: PartyKitchenChoicesAnswerSchema },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:party:kitchen_update');
      return partyKitchenChoices(deps(req), actor, req.params.id, req.query.branchId);
    },
  );

  app.put(
    '/:id/kitchen-plan',
    {
      config: { permission: 'pos:party:kitchen_update', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-907 — a branch manager or an administrator changes a party's kitchen and bar plan on the till, and " +
          "the BEO is changed: a line's count and note, an extra added (picked from the till's menu with its code, " +
          "or typed) or removed, a set-menu choice within its group, the cake's time and note. Never a price. The " +
          "OTO App owns the plan: the changes are written there through its directory under the edit's own id (the " +
          "same id again writes nothing), by the BEO's own Save, and recorded in the BEO's activity as changed on " +
          'the till by this account; then the party is read again from the app and answered as the BEO now holds it ' +
          '(the slips follow by their change detection). Nothing of the plan is kept on the platform; an audit row ' +
          'keeps the lines before and after. A refusal from the app is answered 409 in its words (404 for a party ' +
          'it no longer knows); no answer is a 502, and Save may be pressed again. Needs pos:party:kitchen_update ' +
          "at the branch: a branch manager's or an administrator's, not reception's.",
        params: PartyParams,
        body: PartyKitchenEditBodySchema,
        response: { 200: PartyKitchenEditAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:kitchen_update');
      const answer = await editPartyKitchenPlan(deps(req), opCtx(req), actor, req.params.id, req.body);
      if (answer.kitchenEdit.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/settle/preview',
    {
      config: { permission: 'pos:party:charge', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          'SCRUM-804 — what settling a party as one sale comes to with these counts: the package at its own price ' +
          "for the party's date, the children and adults beyond its included counts at its own extra prices, the " +
          "socks beyond its free pairs, and the plan's add-ons and entertainment kept, priced by the sale engine " +
          'exactly as the settlement will be, with the F&B credit the add-ons grant, the deposit recorded as paid ' +
          'in advance and the balance, and the walk-up guests the check-in board already put on the tab (which ' +
          'the settlement refuses). Writes nothing. 409 PARTY_NO_PACKAGE for a party the OTO App has no package ' +
          'for, and the refusals a settlement makes for counts it cannot price. SCRUM-1218 — `bill`: asked for ' +
          "the party's bill, priced without the party day's door rule (children with no adult), which Settle " +
          "party's own preview keeps.",
        params: PartyParams,
        body: PartySettlePreviewBodySchema,
        response: { 200: PartySettlePreviewAnswerSchema },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:party:charge');
      return previewPartySettlement({ db: app.db, log: req.log }, actor, req.params.id, req.body);
    },
  );

  app.post(
    '/:id/settle',
    {
      // A party route takes a party permission; the sale it rings up needs
      // `pos:sale:create` at the same branch too, checked by the service.
      config: {
        permission: 'pos:party:charge',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "SCRUM-804 — settle a party as ONE sale from the OTO App's plan: the package fee, the included items as " +
          '0-baht lines, the children and adults on admission lines (a band prints for each at the close), the free ' +
          'and sold socks (taken off the Regular Socks shelf), the add-ons and entertainment kept (an F&B credit ' +
          'add-on grants its credit and prints its voucher at the close), and the deposit recorded on the sale as ' +
          '"Deposit (paid in advance)". The sale is left at the payment stage for the balance (POST ' +
          '/sales/:id/finalise and the tender routes, as any sale); a deposit that covers it all closes it here. ' +
          'When it closes, the sale id is written back to the OTO App through the party edit path. Refused 409 ' +
          'PARTY_ALREADY_SETTLED while an earlier settlement sale is open or paid (void or refund it first), 409 ' +
          'PARTY_WALK_UPS_ON_TAB while walk-up guests the check-in board added are on the tab (its balance is then ' +
          'taken on the tab), 409 PARTY_PAID_ON_TAB when the tab already took money for the package, and as the ' +
          'preview refuses. The same ' +
          'settlement id again answers what it made, under x-oto-replay. Needs pos:party:charge and pos:sale:create at ' +
          'the branch.',
        params: PartyParams,
        body: PartySettleBodySchema,
        response: { 200: PartySettleAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:charge', 'pos:sale:create');
      const actionId = actionIdOf(req, req.body.actionId);
      const answer = await settleParty(
        { db: app.db, directory: app.otoAppDirectory, log: req.log },
        opCtx(req),
        actor,
        req.params.id,
        { ...req.body, ...(actionId ? { actionId } : {}) },
      );
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.patch(
    '/:id',
    {
      config: {
        permission: 'pos:party:update',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "Edit a party's own fields (`updateParty`) — those the OTO App's record holds: title, status, date, times, " +
          'room, headcount, child, parent and WhatsApp, decoration, base price, deposit and its date. Its ' +
          'id, its branch, its charges and its payments are protected and never change here: a body carrying them, or ' +
          'a field the app has no home for, is saved without them and the answer names them (`edit.ignored`). The edit ' +
          'is stamped with who and when, committed, then written back to the OTO App under the till\'s `editId` ' +
          '(`edit.syncState`); a write the app has not taken is retried from Failures. The same edit id again answers ' +
          'what it made, under x-oto-replay. SCRUM-1100 — the base price, the deposit and its date also need ' +
          'pos:party:deposit_update at the branch (a branch manager, an administrator): without it an edit naming any ' +
          'of them is refused 403 PARTY_DEPOSIT_EDIT_FORBIDDEN, nothing saved, and the refusal is audited. A deposit ' +
          'below what was already paid (taken at the POS, or paid by link) is refused 409 PARTY_DEPOSIT_BELOW_PAID ' +
          'in words naming the floor, and nothing is saved or sent. SCRUM-1100 (H3, D36 A) — `activities` is no ' +
          "longer a till's field (the programme is planned in the BEO): a body naming it has it named back in " +
          '`edit.ignored`, unsaved; naming nothing else it is refused 400 PARTY_EDIT_EMPTY.',
        params: PartyParams,
        body: PartyPatchBodySchema,
        response: { 200: PartyWriteAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const actor = {
        ...actorOf(req, 'pos:party:update'),
        // SCRUM-1100 (H2): the base price, the deposit and its date are a manager's.
        mayChangeMoney: async (branchId: string) =>
          hasPermission(await req.effectivePermissions(), PARTY_DEPOSIT_EDIT_PERMISSION, { operatorId: auth.operatorId, branchId }),
      };
      const answer = await updateParty(deps(req), opCtx(req), actor, req.params.id, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/charges',
    {
      config: {
        permission: 'pos:party:charge',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "Charge extra tickets or F&B to a party's tab (`addPartyExtraCharge`): a ledger entry of the till's items " +
          'and its total, clamped at ฿0. Not a sale — no receipt, no kitchen ticket, no stock movement, no bands — so ' +
          "the money reaches the books only when the party's balance is paid. The same charge id again answers what " +
          'it made, under x-oto-replay. A guest\'s order charged with their party band at the food station is the one ' +
          'exception: its items that name the kitchen or the bar print there once, headed as a party guest order.',
        params: PartyParams,
        body: PartyChargeBodySchema,
        response: { 200: PartyWriteAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:charge');
      const answer = await chargeParty(deps(req), opCtx(req), actor, req.params.id, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/payments',
    {
      config: {
        permission: 'pos:party:payment',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "Take money against a party's balance (`addPartyPayment`): whole baht, capped at what is outstanding, " +
          'refused when nothing is. Recorded through the tender machine as a real tender at the counter (a cash ' +
          'one opens the drawer) with no sale behind it — not a sale of goods — and counted by End of Day on the ' +
          "party prepayments line on the day it is taken, for that day's party, never on the cash, card or QR line. " +
          'A payment of an additional bill (`additionalBillId`) is the exception (SCRUM-1002): End of Day counts it on ' +
          'the line of its own tender, and the payment that pays the bill off gives the bill its own receipt — a sale ' +
          "of that bill's lines in this station's receipt series, printed here — shown on the bill as `receipt`; " +
          '`receiptNotes` says what its printing noted, or why none was issued (the payment stands either way). ' +
          'A balance that moved since the till showed it (`expectedOutstandingSatang`) is refused 409 ' +
          'PARTY_BALANCE_CHANGED with nothing taken. This call counts as confirmation that the money was taken, so a ' +
          'QR, or a card neither confirmed by staff (`staffConfirmed`, SCRUM-1224) nor keyed in with its approval code, ' +
          'is refused 409 PARTY_TENDER_ROUTED: those go by ' +
          '/payments/tender. A card confirmed by staff without the reference number from the payment receipt in ' +
          '`approvalCode` (at least 2 characters, SCRUM-1238) is refused 400 CARD_REFERENCE_REQUIRED. The same payment id again answers what it took, under x-oto-replay, and takes nothing; ' +
          'one whose tender has not been paid is refused 409 PARTY_PAYMENT_NOT_TAKEN.',
        params: PartyParams,
        body: PartyPaymentBodySchema,
        response: { 200: PartyWriteAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:payment');
      const { answer, drawerKick } = await payParty(deps(req), opCtx(req), actor, req.params.id, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      // Cash in the till opens the till, once the money is committed (S2-10a O-4).
      if (drawerKick) await queueDrawerKick(app.db, opCtx(req), actor, drawerKick);
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/deposits',
    {
      config: {
        permission: 'pos:party:payment',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "SCRUM-1100 (H1) — take a party's DEPOSIT at the POS before it is settled: cash, or a configured \"Other\" " +
          "tender such as the park's bank transfer, or (SCRUM-1200) a card confirmed by staff once the card machine approved it " +
          '(SCRUM-1224 `staffConfirmed`, with the reference number from its payment receipt in `approvalCode`, at least 2 ' +
          'characters, SCRUM-1238: 400 CARD_REFERENCE_REQUIRED without it), at a counter. A real tender with no sale behind it (cash opens the ' +
          'drawer), counted by End of Day on the party prepayments line on the day it is taken, never on the cash line. ' +
          "It is added to the party's one deposit in the OTO App (a `pos_deposit` fact written back through the party " +
          'edit path, which never lowers the deposit the app holds; `edit.syncState` says whether the app has it), so ' +
          'the bill, the settle quote and the BEO read the same figure, the settlement records it as "Deposit (paid in ' +
          'advance)" and never as tab money, and a refund of the settlement keeps it with the party. Refused in words with ' +
          'nothing taken: 400 PARTY_DEPOSIT_AMOUNT (not whole baht, under ฿1), 409 PARTY_DEPOSIT_TOO_MUCH (more than is ' +
          'still to pay), PARTY_DEPOSIT_NOTHING_OWED, PARTY_DEPOSIT_TENDER (a QR: it goes by /deposits/tender; or a card neither confirmed nor keyed in), ' +
          'PARTY_DEPOSIT_CHANGED (the deposit moved since `expectedDepositSatang`), PARTY_DEPOSIT_SETTLED, ' +
          'PARTY_DEPOSIT_CANCELLED, EVENT_ARCHIVED. The same payment id again answers what it took, under x-oto-replay, ' +
          'and takes nothing; a QR deposit, once the gateway has confirmed it, answers here under its own id. ' +
          'Needs pos:party:payment at the branch.',
        params: PartyParams,
        body: PartyDepositBodySchema,
        response: { 200: PartyWriteAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:payment');
      const { answer, drawerKick } = await takePartyDeposit(deps(req), opCtx(req), actor, req.params.id, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      // Cash in the till opens the till, once the money is committed.
      if (drawerKick) await queueDrawerKick(app.db, opCtx(req), actor, drawerKick);
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/cancel',
    {
      config: {
        permission: 'pos:party:book',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          'SCRUM-1200 — CANCEL A PARTY BOOKING at the till. A party with no deposit taken at the POS is cancelled after a ' +
          'reason, by staff who may book (pos:party:book). A party WITH deposits taken at the POS is cancelled only on a ' +
          "manager's decision (pos:refund:approve at the branch, the permission a refund takes; 403 PARTY_CANCEL_NEEDS_MANAGER " +
          'without it): `handBackSatang`, from 0 to the deposits together, goes back newest deposit first, each through its own ' +
          "tender as a sale's refund goes (cash out of this till's drawer, which opens, with the refund receipt and its signed " +
          'drawer copy; a gateway QR through the gateway after the commit; a card slip or another tender recorded for staff to ' +
          'reverse by hand); the rest is kept by the park and stays the deposit payments it already is. End of Day takes what went ' +
          'back off its tender line on the day of the cancellation. A deposit QR still waiting is taken down first. The party is ' +
          'cancelled in the OTO App FIRST (the party edit path, status cancelled: calendar slot freed, no kitchen or bar slip); an ' +
          'app that cannot be reached cancels nothing and hands nothing back (503 PARTY_CANCEL_UNAVAILABLE). Refused with nothing ' +
          'done: PARTY_CANCEL_SETTLED, PARTY_CANCEL_UNDER_WAY, PARTY_CANCEL_GUESTS_ARRIVED (a guest wristband is live), ' +
          'PARTY_CANCEL_TAB_MONEY, PARTY_CANCEL_QR_NEEDS_A_PERSON, PARTY_CANCEL_HAND_BACK_REQUIRED / _TOO_MUCH / _BAHT, ' +
          'PARTY_CANCEL_DEPOSIT_CHANGED, PARTY_CANCEL_ALREADY. The same `cancellationId` again answers what it did, under ' +
          'x-oto-replay, and does nothing twice. A party the OTO App itself cancelled keeps its deposits; a manager decides on ' +
          'them afterwards through this same call, which then writes nothing to the app.',
        params: PartyParams,
        body: PartyCancelBodySchema,
        response: { 200: PartyCancelAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const actor = {
        ...actorOf(req, 'pos:party:book'),
        stationId: auth.stationId ?? null,
        mayDecide: async (branchId: string) =>
          hasPermission(await req.effectivePermissions(), PARTY_CANCEL_DECIDE_PERMISSION, { operatorId: auth.operatorId, branchId }),
      };
      const { answer, drawerKick, gatewayPending } = await cancelParty(
        { ...deps(req), env: app.env, log: req.log },
        opCtx(req),
        actor,
        req.params.id,
        { ...req.body, actionId: actionIdOf(req, req.body.actionId) },
      );
      // Cash handed back opens the till, once the money is committed.
      if (drawerKick) await queueDrawerKick(app.db, opCtx(req), actor, drawerKick);
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      if (!gatewayPending) return answer;
      // After the commit: a call to the gateway's server holds no lock. The answer then carries each slice as it ended.
      const clock = await branchClockOf(app.db, auth.operatorId, req.body.branchId);
      await settleCancellationGatewaySlices(app.db, opCtx(req), answer.cancellation.id, gatewayFor(app.env, req.log).qr, clock.timezone);
      const fresh = (await partyCancellationsOf(app.db, { branchId: clock.id, eventIds: [answer.party.id] })).get(answer.party.id);
      return fresh ? { ...answer, cancellation: fresh } : answer;
    },
  );

  app.post(
    '/:id/deposits/tender',
    {
      config: {
        permission: 'pos:party:payment',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "SCRUM-1200 — a party's DEPOSIT by QR at a counter: the same payment gateway path a sale's QR and a party " +
          "balance's QR take, opened with no sale behind it, at a counter whose QR goes through the gateway (else 409 " +
          'PARTY_DEPOSIT_QR_ROUTE, or STATION_QR_DISABLED). The answer is the attempt the till then polls on ' +
          'GET /payments/attempts/:id, with the QR to show; POST /payments/attempts/:id/cancel takes it down. NOTHING is ' +
          "recorded as a deposit until the gateway confirms the money: then, in the settlement's own transaction, it is " +
          'recorded exactly as a cash deposit is (the party_payment deposit row, the pos_deposit fact to the OTO App, ' +
          'the party.deposit audit) with QR as its tender, End of Day counts it on the party prepayments line, and ' +
          'POST /parties/:id/deposits under the same payment id answers it. A cancel or an expiry records nothing; money ' +
          "the gateway reports after either is flagged for a person, as a sale's late QR is. Refused in words before " +
          'any QR is shown, as a cash deposit is: 400 PARTY_DEPOSIT_AMOUNT, 409 PARTY_DEPOSIT_TOO_MUCH (more than is ' +
          'still to pay, less what tenders still waiting have asked for), PARTY_DEPOSIT_NOTHING_OWED, ' +
          'PARTY_DEPOSIT_CHANGED, PARTY_DEPOSIT_SETTLED, PARTY_DEPOSIT_CANCELLED, EVENT_ARCHIVED. The same payment id ' +
          'again answers the same QR, under x-oto-replay. Needs pos:party:payment at the branch.',
        params: PartyParams,
        body: PartyDepositTenderBodySchema,
        response: {
          200: z.object({
            route: z.enum(['card_terminal', 'manual', 'gateway']),
            attempt: AttemptSchema.nullable(),
            replayed: z.boolean(),
            outstandingSatang: z.number().int(),
            qrPayload: z.string().nullable(),
            qrImageUrl: z.string().nullable(),
            expiresAt: z.string().nullable(),
            expiryTimerMs: z.number().int().nullable(),
          }),
        },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:payment');
      const answer = await startPartyDepositQr(
        { ...deps(req), env: app.env, log: req.log },
        opCtx(req),
        actor,
        req.params.id,
        { ...req.body, actionId: actionIdOf(req, req.body.actionId) },
      );
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/deposits/:paymentId/slip',
    {
      // Paper about money already taken: the permission that takes it, at the branch.
      config: { permission: 'pos:party:payment', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — \"Print again\" on the party page's line of a deposit taken at the POS: a copy of its deposit " +
          'slip, as it was composed when the deposit was recorded (the branch heading, "Party deposit", the booking ' +
          "number, the party's date and time, what was taken and how, the party's total, paid so far and balance after " +
          'it, the member of staff and the time, and that it is not a tax invoice), on the receipt printer of the till ' +
          'named. A deposit recorded before slips gets its first slip here. A till with no receipt printer prints ' +
          'nothing and `note` says so. The same action id again answers the job it made, under x-oto-replay, and prints ' +
          "nothing. 404 for a deposit that is not this party's at this branch. Needs pos:party:payment at the branch.",
        params: z.object({ id: z.string().uuid(), paymentId: z.string().uuid() }),
        body: PartyDepositSlipReprintBodySchema,
        response: { 200: PartyDepositSlipReprintAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:payment');
      const answer = await reprintPartyDepositSlip(app.db, opCtx(req), actor, req.params.id, req.params.paymentId, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId) ?? newId(),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/payments/tender',
    {
      config: {
        permission: 'pos:party:payment',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "Take money against a party's balance by a tender that answers later, routed by the station as a sale's " +
          'tender is: a QR through the gateway or the terminal, a card on the terminal. The answer is the attempt the ' +
          'till then polls on GET /payments/attempts/:id, with the QR to show. Nothing is on the bill until the attempt ' +
          'is paid; meanwhile what it asked for is reserved, and another payment over the rest of the balance is ' +
          'refused 409 PAYMENT_IN_FLIGHT. A station that keys cards in by hand answers route `manual` and opens ' +
          'nothing. The same payment id again answers the same tender. Once it is paid, POST /parties/:id/payments ' +
          'under the same payment id answers what it took.',
        params: PartyParams,
        body: PartyTenderBodySchema,
        response: {
          200: z.object({
            route: z.enum(['card_terminal', 'manual', 'gateway']),
            attempt: AttemptSchema.nullable(),
            replayed: z.boolean(),
            outstandingSatang: z.number().int(),
            qrPayload: z.string().nullable(),
            qrImageUrl: z.string().nullable(),
            expiresAt: z.string().nullable(),
            expiryTimerMs: z.number().int().nullable(),
          }),
        },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:party:payment');
      const answer = await startPartyTender(
        { ...deps(req), env: app.env, log: req.log },
        opCtx(req),
        actor,
        req.params.id,
        { ...req.body, actionId: actionIdOf(req, req.body.actionId) },
      );
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/slips/print',
    {
      // An act on the party itself, as an edit is: no money, no sale.
      config: { permission: 'pos:party:update', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-805 — \"Print party slips now\": the party's kitchen slip and bar slip, composed from the set menu and " +
          'bar plan the OTO App publishes for it and headed "Birthday party" with its name, room, children and ' +
          'READY BY (the kids\' food time less the ready offset; a note in its place when the kitchen plan has no ' +
          'kids\' food time), queued to the kitchen and bar printers of the till it is pressed at (`stationId`, else ' +
          "the session's station; SCRUM-1200). From no till: the party's own till while its box is online, else any " +
          'till of the branch online, else the first of them, printing once its box is back. A reprint, never in ' +
          'place of the run the job makes at the slip time. A new run whatever ran before, kept beside the earlier ' +
          'ones: a slip with no till to take it, or no printer of its kind on that till, is recorded ' +
          '`no_printer` and nothing is queued; one the plan has nothing for, `nothing_to_print`. The same action id ' +
          'again answers the run it made, under x-oto-replay, as does the same Idempotency-Key. 409 PARTY_NO_PLAN ' +
          'for a party the OTO App has no package for; 404 for anything that is not one of the branch\'s parties.',
        params: PartyParams,
        body: PartySlipsPrintBodySchema,
        response: { 200: PartySlipsPrintAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const now = new Date();
      // The branch's party, or 404, before anything prints.
      const party = await getParty(app.db, {
        operatorId: auth.operatorId,
        branchId: req.body.branchId,
        partyId: req.params.id,
        now,
      });
      const answer = await printPartySlipsNow(app.db, opCtx(req), {
        operatorId: auth.operatorId,
        branchId: req.body.branchId,
        eventId: party.event.id,
        actorAccountId: auth.accountId,
        // SCRUM-1200 — the till it is pressed at; the session's station when the body names none.
        stationId: req.body.stationId ?? auth.stationId ?? null,
        actionId: actionIdOf(req, req.body.actionId) ?? newId(),
        requestId: req.id,
        now,
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );
}
