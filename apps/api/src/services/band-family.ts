import { and, eq, gt, inArray, or } from 'drizzle-orm';
import { child, member, sale, visit, wallet, walletEntry, walletKey } from '@oto/db';
import { allergiesMedicalOf, type WalletEntryView, type WalletView } from '@oto/shared';
import { findBandsByCode } from './bands';
import type { Exec } from './tx';
import { ledgerOf, walletViewOf } from './wallet';

/**
 * SCRUM-1226 — THE FAMILY BEHIND A PLAIN WRISTBAND.
 *
 * A ticket wristband with no credit and no supervised stay opens its own F&B
 * order (`ScanWristband.tsx`, `plainBandTab`). The owner's answer of
 * 11 December 2026: that order shows what the till already knows of the
 * wearer, read here from the band's own records.
 *
 *  - THE CHILD. A kid band issued to a saved child (`band.child_id`, set when
 *    the visit named one) carries that child's allergy / medical line and food
 *    restriction, joined as a stay's are (`bandStayViewOf`). Read only for an
 *    account holding `pos:checkin:read` at the park, as the stay is.
 *  - THE MEMBER. The band's own member, else its sale's, else the sale's
 *    visit's. The order names it as an order taken for that member does, so
 *    the prep ticket carries the member's children's allergy line
 *    (`sale-printing.ts`, `orderChildren`); no new printed line.
 *  - THE MEMBER'S CREDIT (`memberCreditOf`), on an active band: one of the
 *    member's wallets, offered on the order as a member's own band offers its
 *    wallet. The till spends it through the wallet tender as any other, by
 *    the wallet's voucher QR (`key`): the spend, its lock, its permission and
 *    its audit are the existing path's (`debitForSale`), nothing new.
 *
 * A key that names no band of this park, or more than one, finds nothing.
 */
export interface BandFamilyChild {
  name: string;
  allergiesMedical: string | null;
  foodRestrictions: string | null;
}

/** The member's wallet the order offers: the key the till spends it by, and the wallet as `/wallets/lookup` shows it. */
export interface BandFamilyCredit {
  key: string;
  wallet: WalletView;
  ledger: WalletEntryView[];
}

export interface BandFamilyView {
  found: boolean;
  memberId: string | null;
  child: BandFamilyChild | null;
  credit: BandFamilyCredit | null;
}

const NOTHING: BandFamilyView = { found: false, memberId: null, child: null, credit: null };

export async function bandFamilyOf(
  db: Exec,
  operatorId: string,
  branchId: string,
  key: string,
  opts: { mayReadChild: boolean },
): Promise<BandFamilyView> {
  const matches = await findBandsByCode(db, operatorId, key, branchId);
  if (matches.length !== 1) return NOTHING;
  const row = matches[0]!;
  const memberId = row.memberId ?? (row.saleId ? await saleMemberOf(db, operatorId, row.saleId) : null);
  const kid = row.kind === 'kid' && row.childId && opts.mayReadChild ? await childNotesOf(db, operatorId, row.childId) : null;
  const credit = memberId && row.status === 'active' ? await memberCreditOf(db, operatorId, memberId, row.saleId) : null;
  return { found: true, memberId, child: kid, credit };
}

/**
 * THE MEMBER'S CREDIT A PLAIN BAND'S ORDER OFFERS: one wallet, since an order
 * spends one wallet. The member's wallets are those that name the member, or
 * whose credit a sale of the member granted (the rule `shownHolderNamesOf`
 * reads a wallet's member by). Offered only a wallet with credit a counter may
 * spend now (active, not expired, net of lapsed credit) and a voucher QR to
 * spend it by; never a Drop-Off child's own prepaid food (a wallet keyed to
 * the child), which their pick-up settles. The wallet of this band's own sale
 * first, then the most credit, then the oldest. Null when there is none.
 */
async function memberCreditOf(
  db: Exec,
  operatorId: string,
  memberId: string,
  saleId: string | null,
  now: Date = new Date(),
): Promise<BandFamilyCredit | null> {
  const grantedToMember = db
    .select({ id: walletEntry.walletId })
    .from(walletEntry)
    .innerJoin(sale, eq(sale.id, walletEntry.saleId))
    .where(and(eq(sale.operatorId, operatorId), eq(sale.memberId, memberId), eq(walletEntry.kind, 'grant')));
  const rows = await db
    .select()
    .from(wallet)
    .where(
      and(
        eq(wallet.operatorId, operatorId),
        eq(wallet.status, 'active'),
        gt(wallet.balanceSatang, 0),
        or(eq(wallet.memberId, memberId), inArray(wallet.id, grantedToMember)),
      ),
    );
  if (rows.length === 0) return null;
  const keys = await db
    .select({ walletId: walletKey.walletId, kind: walletKey.kind, value: walletKey.value })
    .from(walletKey)
    .where(and(eq(walletKey.operatorId, operatorId), inArray(walletKey.walletId, rows.map((r) => r.id))));
  const ofSale = saleId
    ? new Set(
        (
          await db
            .select({ id: walletEntry.walletId })
            .from(walletEntry)
            .where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant')))
        ).map((e) => e.id),
      )
    : new Set<string>();
  const offered: { row: (typeof rows)[number]; key: string; view: WalletView; spendable: number }[] = [];
  for (const row of rows) {
    const own = keys.filter((k) => k.walletId === row.id);
    const qr = own.find((k) => k.kind === 'voucher_qr')?.value;
    if (!qr || own.some((k) => k.kind === 'child')) continue;
    const view = await walletViewOf(db, row);
    const spendable = spendableSatang(view, now);
    if (spendable > 0) offered.push({ row, key: qr, view, spendable });
  }
  offered.sort(
    (a, b) =>
      Number(ofSale.has(b.row.id)) - Number(ofSale.has(a.row.id)) ||
      b.spendable - a.spendable ||
      a.row.createdAt.getTime() - b.row.createdAt.getTime(),
  );
  const best = offered[0];
  if (!best) return null;
  return { key: best.key, wallet: best.view, ledger: await ledgerOf(db, operatorId, best.row.id) };
}

/** What a counter may spend of a wallet right now, as the till reads it (`walletSpendableSatang`). */
function spendableSatang(view: WalletView, now: Date): number {
  if (view.status !== 'active') return 0;
  if (view.expiresAt && Date.parse(view.expiresAt) <= now.getTime()) return 0;
  return Math.max(0, view.balanceSatang - (view.lapsedSatang ?? 0));
}

/** The sale's member, else the member of the visit it was rung up for. */
async function saleMemberOf(db: Exec, operatorId: string, saleId: string): Promise<string | null> {
  const [found] = await db
    .select({ memberId: sale.memberId, visitMemberId: visit.memberId })
    .from(sale)
    .leftJoin(visit, eq(visit.id, sale.visitId))
    .where(and(eq(sale.id, saleId), eq(sale.operatorId, operatorId)))
    .limit(1);
  return found?.memberId ?? found?.visitMemberId ?? null;
}

/** A saved child's food safety notes, inside the operator. */
async function childNotesOf(db: Exec, operatorId: string, childId: string): Promise<BandFamilyChild | null> {
  const [saved] = await db
    .select({
      name: child.name,
      allergies: child.allergies,
      medicalNotes: child.medicalNotes,
      foodRestrictions: child.foodRestrictions,
      dietary: child.dietary,
    })
    .from(child)
    .innerJoin(member, eq(member.id, child.memberId))
    .where(and(eq(child.id, childId), eq(member.operatorId, operatorId)))
    .limit(1);
  if (!saved) return null;
  return {
    name: saved.name,
    allergiesMedical: allergiesMedicalOf(saved.allergies, saved.medicalNotes),
    foodRestrictions: saved.foodRestrictions?.trim() || saved.dietary?.trim() || null,
  };
}
