import { and, eq } from 'drizzle-orm';
import { child, member, sale, visit } from '@oto/db';
import { allergiesMedicalOf } from '@oto/shared';
import { findBandsByCode } from './bands';
import type { Exec } from './tx';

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
 *
 * A key that names no band of this park, or more than one, finds nothing.
 */
export interface BandFamilyChild {
  name: string;
  allergiesMedical: string | null;
  foodRestrictions: string | null;
}

export interface BandFamilyView {
  found: boolean;
  memberId: string | null;
  child: BandFamilyChild | null;
}

const NOTHING: BandFamilyView = { found: false, memberId: null, child: null };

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
  return { found: true, memberId, child: kid };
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
