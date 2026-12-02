import { and, eq } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { userRelation } from '@/models/schema/user_center';
import { ValidateException } from '@/utils/errors';

/** PHP isProductRelationCache looks up product-category collection membership,
 * including UID 0. The caller supplies an already authenticated/rechecked UID,
 * the eligible base product, and its existing read-only snapshot handle. */
export async function readSeckillDefaultCollection(db: Pick<DB, 'select'>, input: { uid: number; baseProductId: number }): Promise<boolean> {
  const { uid, baseProductId } = input;
  if (!Number.isSafeInteger(uid) || uid < 0 || uid > 2_147_483_647 || !Number.isSafeInteger(baseProductId) ||
      baseProductId <= 0 || baseProductId > 2_147_483_647) throw new ValidateException('秒杀收藏读取参数无效');
  const rows = await db.select({ id: userRelation.id }).from(userRelation).where(and(eq(userRelation.uid, uid),
    eq(userRelation.relationId, baseProductId), eq(userRelation.type, 'collect'), eq(userRelation.category, 'product'))).limit(1);
  return rows.length > 0;
}
