import { and, asc, desc, eq, gt, inArray, or } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeProduct } from '@/models/schema/product';
import { storeBrand, storeProductEnsure, storeProductLabel } from '@/models/schema/product_relations';
import { publicOrdinaryProductIdentitySql } from '@/services/product/OrdinaryProductReadData';
import { NotFoundException, ValidateException } from '@/utils/errors';

type ActivityProduct = { productId: number; type: number; relationId: number };

/** Read the original product that owns this activity. A missing/hidden brand
 * leaves its name empty without hiding an otherwise visible product. */
export async function readSeckillDefaultProduct(tx: DbClient, activity: ActivityProduct) {
  const [row] = await tx.select({
    id: storeProduct.id, type: storeProduct.type, relationId: storeProduct.relationId,
    isVip: storeProduct.isVip, sales: storeProduct.sales, ficti: storeProduct.ficti,
    brandName: storeBrand.brandName,
  }).from(storeProduct)
    .leftJoin(storeBrand, and(eq(storeBrand.id, storeProduct.brandId), gt(storeBrand.id, 0),
      eq(storeBrand.isShow, 1), eq(storeBrand.isDel, 0)))
    .where(and(eq(storeProduct.id, activity.productId), publicOrdinaryProductIdentitySql(),
      eq(storeProduct.isVipProduct, 0), eq(storeProduct.isPresaleProduct, 0))).limit(1);

  if (!row) throw new NotFoundException('秒杀商品不存在或不可见');
  if (row.id !== activity.productId || row.type !== activity.type || row.relationId !== activity.relationId) {
    throw new NotFoundException('活动原商品不存在或归属异常');
  }
  // sales and ficti are PostgreSQL int4. Their sum remains an exact JS integer.
  return { id: row.id, type: row.type, relationId: row.relationId, isVip: row.isVip,
    brandName: row.brandName ?? '', total: row.sales + row.ficti };
}

/** Model getters are comma lists, not arbitrary JSON or normalized Sets. For
 * catalog reads, refuse non-canonical references rather than doing PHP's weak
 * integer casts on unverified persisted owner/identity data. */
export function seckillCatalogReferences(raw: string | null) {
  if (!raw || raw === '0') return { display: [] as string[], ids: [] as number[] };
  if (raw.length > 6000) throw new ValidateException('秒杀详情引用超过完整读取容量');
  const display = raw.split(',');
  if (display.length > 500 || display.some(value => !/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2_147_483_647)) {
    throw new ValidateException('秒杀详情目录引用无效');
  }
  return { display, ids: [...new Set(display.map(Number))] };
}

export async function readSeckillDefaultLabelRows(tx: DbClient, ids: number[], owner: { type: number; relationId: number }) {
  if (ids.length === 0) return [];
  const platform = and(eq(storeProductLabel.type, 0), eq(storeProductLabel.relationId, 0));
  const supplier = owner.type === 2 ? and(eq(storeProductLabel.type, 2), eq(storeProductLabel.relationId, owner.relationId)) : undefined;
  const rows = await tx.select({
    id: storeProductLabel.id, label_name: storeProductLabel.labelName, style_type: storeProductLabel.styleType,
    color: storeProductLabel.color, bg_color: storeProductLabel.bgColor, border_color: storeProductLabel.borderColor,
    icon: storeProductLabel.icon, ownerType: storeProductLabel.type, ownerId: storeProductLabel.relationId,
  }).from(storeProductLabel).where(and(inArray(storeProductLabel.id, ids),
    eq(storeProductLabel.status, 1), eq(storeProductLabel.isShow, 1), or(platform, supplier)))
    .orderBy(desc(storeProductLabel.sort), asc(storeProductLabel.id)).limit(501);
  if (rows.length > 500) throw new ValidateException('秒杀标签超过完整读取容量');
  return rows;
}

export function seckillDisplayLabel(row: Awaited<ReturnType<typeof readSeckillDefaultLabelRows>>[number], icon: string) {
  return { id: row.id, label_name: row.label_name, style_type: row.style_type, color: row.color,
    bg_color: row.bg_color, border_color: row.border_color, icon };
}

/** The legacy default detail uses only the activity's explicit ensure IDs.
 * Its uncached catalogue query orders by descending sort and descending ID.
 * Each attachment is admitted later under the persisted ensure row's owner. */
export async function readSeckillDefaultEnsureRows(tx: DbClient, ids: number[], owner: { type: number; relationId: number }) {
  if (ids.length === 0) return [];
  const platform = and(eq(storeProductEnsure.type, 0), eq(storeProductEnsure.relationId, 0));
  const supplier = owner.type === 2 ? and(eq(storeProductEnsure.type, 2), eq(storeProductEnsure.relationId, owner.relationId)) : undefined;
  const rows = await tx.select({
    id: storeProductEnsure.id, name: storeProductEnsure.name, image: storeProductEnsure.image,
    desc: storeProductEnsure.desc, ownerType: storeProductEnsure.type, ownerId: storeProductEnsure.relationId,
  }).from(storeProductEnsure).where(and(inArray(storeProductEnsure.id, ids), eq(storeProductEnsure.status, 1), or(platform, supplier)))
    .orderBy(desc(storeProductEnsure.sort), desc(storeProductEnsure.id)).limit(501);
  if (rows.length > 500) throw new ValidateException('秒杀保障超过完整读取容量');
  return rows;
}

export function seckillDisplayEnsure(row: Awaited<ReturnType<typeof readSeckillDefaultEnsureRows>>[number], image: string) {
  return { id: row.id, name: row.name, image, desc: row.desc };
}
