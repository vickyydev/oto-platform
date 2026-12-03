import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import { product, productCategory } from '@oto/db';
import { effectiveTaxCategory } from './menu';
import type { Exec } from './tx';

const PRODUCT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The same branch menu for displaying and accepting a named child's prepaid choices. */
export async function childFoodMenu(db: Exec, operatorId: string, branchId: string, selected?: string[]) {
  const ids = selected?.filter(id => PRODUCT_ID.test(id));
  if (ids?.length === 0) return { products: [], categories: [] };
  const [items, categories] = await Promise.all([
    db.select().from(product).where(and(
      eq(product.operatorId, operatorId), eq(product.kind, 'menu'), eq(product.active, true),
      isNull(product.archivedAt), or(isNull(product.branchId), eq(product.branchId, branchId)),
      ids ? inArray(product.id, ids) : undefined,
    )).orderBy(asc(product.sortOrder), asc(product.name), asc(product.id)),
    db.select().from(productCategory).where(eq(productCategory.operatorId, operatorId))
      .orderBy(asc(productCategory.sortOrder), asc(productCategory.name)),
  ]);
  const active = new Set(categories.filter(c => !c.archivedAt).map(c => c.id));
  const visible = new Set(categories.filter(c => active.has(c.id) && (!c.parentId || active.has(c.parentId))).map(c => c.id));
  const products = items.filter(item =>
    (!item.categoryId || visible.has(item.categoryId)) && effectiveTaxCategory(item, categories) !== 'bar');
  const used = new Set(products.map(item => item.categoryId));
  return { products, categories: categories.filter(c => used.has(c.id)) };
}
