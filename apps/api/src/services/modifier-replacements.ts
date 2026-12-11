import { and, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { auditLog } from '@oto/db';
import type { ChosenModifiers, ModifierGroupWithOptions } from './menu';
import type { Exec } from './tx';

interface Replacement {
  productId: string;
  oldGroupId: string;
  newGroupId: string;
}

/** A menu edit replaced one of this product's questions with a clone in the same recorded edit. */
export function readModifierReplacements(db: Exec, scope: { operatorId: string; branchId: string },
  productIds: string[], oldGroupIds: string[]): Promise<Replacement[]> {
  const clone = alias(auditLog, 'cloned_group');
  const original = sql<string>`${clone.after}->>'optionsFrom'`;
  const before = sql`${auditLog.before}->'linked'`;
  const after = sql`${auditLog.after}->'linked'`;
  return db.selectDistinct({ productId: auditLog.entityId, oldGroupId: original, newGroupId: clone.entityId })
    .from(auditLog).innerJoin(clone, and(eq(clone.operatorId, auditLog.operatorId),
      eq(clone.branchId, auditLog.branchId), eq(clone.requestId, auditLog.requestId),
      eq(clone.entityType, 'modifier_group'), eq(clone.action, 'modifier_group.create')))
    .where(and(eq(auditLog.operatorId, scope.operatorId), eq(auditLog.branchId, scope.branchId),
      eq(auditLog.entityType, 'product'), eq(auditLog.action, 'menu_item.update'),
      inArray(auditLog.entityId, productIds), inArray(original, oldGroupIds),
      sql`jsonb_typeof(${before}) = 'array' and jsonb_typeof(${after}) = 'array'
        and (${before}) ? (${original}) and not ((${after}) ? (${original}))
        and (${after}) ? ${clone.entityId} and not ((${before}) ? ${clone.entityId})`));
}

/** An open cart may still carry the old question. Keep the original refusal for any ambiguous or changed choice. */
export function replaceCartModifiers(productId: string, chosen: ChosenModifiers[], offered: ModifierGroupWithOptions[],
  library: ModifierGroupWithOptions[], replacements: Replacement[]): ChosenModifiers[] {
  const resolved = chosen.map(selection => {
    if (offered.some(({ group }) => group.id === selection.groupId)) return selection;
    const source = library.find(({ group }) => group.id === selection.groupId);
    if (!source) return selection;
    const targets = offered.filter(({ group }) => group.productId === null && group.selectionType === source.group.selectionType
      && replacements.some(link => link.productId === productId && link.oldGroupId === source.group.id && link.newGroupId === group.id));
    if (targets.length !== 1) return selection;
    const target = targets[0]!;
    const optionIds: string[] = [];
    for (const id of selection.optionIds) {
      const old = source.options.find(option => option.id === id);
      if (!old) return selection;
      const matches = target.options.filter(option => option.name === old.name && option.priceSatang === old.priceSatang
        && (option.priceWeekendSatang ?? option.priceSatang) === (old.priceWeekendSatang ?? old.priceSatang));
      if (matches.length !== 1) return selection;
      optionIds.push(matches[0]!.id);
    }
    return { groupId: target.group.id, optionIds };
  });
  if (resolved.some((row, i) => row !== chosen[i] && resolved.some((other, j) => i !== j && other.groupId === row.groupId))) return chosen;
  return resolved;
}
