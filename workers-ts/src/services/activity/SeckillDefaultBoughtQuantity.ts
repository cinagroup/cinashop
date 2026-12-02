import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { storeOrder } from '@/models/schema/order';
import { ValidateException } from '@/utils/errors';

/** Internal exact value only. The caller supplies an existing read-only repeatable
 * read transaction and establishes the activity and user identity. This is not
 * the PHP JSON number representation or an authorization decision. */
export async function readSeckillDefaultBoughtQuantity(
  db: DB,
  input: { uid: number; activityId: number },
): Promise<string> {
  const { uid, activityId } = input;
  if (!Number.isSafeInteger(uid) || uid < 0 || uid > 2_147_483_647 ||
      !Number.isSafeInteger(activityId) || activityId < 1 || activityId > 2_147_483_647) {
    throw new ValidateException('秒杀已购数量读取参数无效');
  }

  const rows = await db.select({
    total: sql<string>`COALESCE(SUM(${storeOrder.totalNum}), 0)::text`,
  }).from(storeOrder).where(and(
    eq(storeOrder.uid, uid),
    eq(storeOrder.type, 1),
    eq(storeOrder.activityId, activityId),
    inArray(storeOrder.pid, [0, -1]),
    or(eq(storeOrder.paid, 1), and(eq(storeOrder.paid, 0), eq(storeOrder.isDel, 0))),
  ));

  if (!Array.isArray(rows) || rows.length !== 1 || rows[0] === null || typeof rows[0] !== 'object' ||
      Object.keys(rows[0]).length !== 1) {
    throw new Error('Invalid bought quantity result');
  }
  const value = Object.getOwnPropertyDescriptor(rows[0], 'total');
  if (!value || !('value' in value) || typeof value.value !== 'string' ||
      !/^(?:0|-?[1-9][0-9]{0,18})$/.test(value.value)) {
    throw new Error('Invalid bought quantity result');
  }
  const exact = BigInt(value.value);
  if (exact < -9_223_372_036_854_775_808n || exact > 9_223_372_036_854_775_807n) {
    throw new Error('Invalid bought quantity result');
  }
  return value.value;
}
