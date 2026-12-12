import { and, eq, sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { storeBargain, storeCombination, storeDiscountsProducts, storeIntegral, storeNewcomer,
  storeProduct, storeProductAttrValue, storeSeckill } from '@/models/schema';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

// The six activity SKU namespaces used by ProductSkuRetirementService.
// A package SKU belongs to the product entry, not the package itself.
const sources = [
  [1, storeSeckill], [2, storeBargain], [3, storeCombination],
  [4, storeIntegral], [5, storeDiscountsProducts], [7, storeNewcomer],
] as const;

export function checkProductActivity(container: Container, actor: AdminAuthorityActor, id: number) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new ValidateException('商品编号无效');
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'product.manage');
    if (live.divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
    const [product] = await db.select({ id: storeProduct.id }).from(storeProduct).where(and(
      eq(storeProduct.id, id), eq(storeProduct.type, 0), eq(storeProduct.relationId, 0),
      eq(storeProduct.pid, 0), eq(storeProduct.isDel, 0),
    )).limit(1);
    if (!product) throw new NotFoundException('平台商品不存在');

    // Retained links matter even when the activity is disabled, deleted, or
    // lacks its SKU graph. Never join different activity types on ID alone.
    const direct = sources.map(([, table]) => sql`EXISTS (
      SELECT 1 FROM ${table} activity WHERE activity.product_id = ${id}
    )`);
    const matching = sources.map(([type, table]) => sql`EXISTS (
      SELECT 1 FROM ${table} activity
        JOIN ${storeProductAttrValue} linked ON linked.product_id = activity.id AND linked.type = ${type}
        JOIN ${storeProductAttrValue} ordinary ON ordinary.product_id = activity.product_id
          AND ordinary.type = 0 AND ordinary.suk = linked.suk
      WHERE activity.product_id = ${id}
    )`);
    const [row] = await db.execute(sql`SELECT (${sql.join(direct, sql` OR `)}) AS direct,
      (${sql.join(matching, sql` OR `)}) AS matching`);
    if (typeof row?.direct !== 'boolean' || typeof row.matching !== 'boolean' || (row.matching && !row.direct))
      throw Error('商品活动关联核对失败');
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { checked_types: sources.map(([type]) => type),
      direct_activity_reference: row.direct, matching_activity_sku: row.matching };
  }).catch(adminAuthorityWriteError);
}
