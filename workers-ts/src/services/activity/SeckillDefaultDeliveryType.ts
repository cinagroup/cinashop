import { and, eq } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { systemStore } from '@/models/schema/store_operations';
import { ValidateException } from '@/utils/errors';

/** Independently observed, already PHP-decoded values of the two *single*
 * sys_config calls in StoreProductServices::getDeliveryType. Do not substitute
 * the separate batch-more() configuration frame or read new configuration
 * keys on behalf of this projection. */
export interface SeckillDeliveryConfigObservation {
  readonly storeFuncStatus: unknown;
  readonly storeSelfMention: unknown;
}

function phpTruthy(value: unknown): boolean {
  if (value === null || value === false || value === '' || value === '0' || value === 0) return false;
  if (typeof value === 'number' && !Number.isFinite(value) || value === undefined) throw new ValidateException('秒杀配送配置无效');
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return true;
  throw new ValidateException('秒杀配送配置无效');
}

function phpEqualStringTwo(value: string): boolean {
  // PHP's loose comparison of two strings uses numeric comparison only when
  // both are numeric strings. This preserves the first-match behavior for
  // historical values such as '02', '2.0', and ' 2 '.
  return /^[\t\n\v\f\r ]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[\t\n\v\f\r ]*$/u.test(value) && Number(value) === 2;
}

function deliveryModelGetter(raw: string | null): string[] {
  // StoreSeckill::getDeliveryTypeAttr is evaluated before ?? in the detail
  // service: SQL null, empty string and "0" become [] (not a base-product
  // fallback); comma list empties/duplicates/whitespace remain observable.
  if (raw === null || raw === '' || raw === '0') return [];
  if (typeof raw !== 'string' || raw.length > 2048 || /[\u0000\ud800-\udfff]/u.test(raw)) throw new ValidateException('秒杀配送方式无效');
  const values = raw.split(',');
  if (values.length > 128) throw new ValidateException('秒杀配送方式超过完整读取容量');
  return values;
}

/** Real store eligibility lookup plus source-specific display projection.
 * Same existing read snapshot supplied by the caller; no config IO/cache,
 * no purchase authorization, and no silent substitution of a default. */
export async function readSeckillDefaultDeliveryType(db: Pick<DB, 'select'>, input: {
  type: number; relationId: number; rawDeliveryType: string | null; config: SeckillDeliveryConfigObservation;
}): Promise<string[]> {
  const { type, relationId, rawDeliveryType, config } = input;
  if (![0, 1, 2].includes(type) || !Number.isSafeInteger(relationId) || relationId < 0 || relationId > 2_147_483_647 ||
      !config || !Object.hasOwn(config, 'storeFuncStatus')) throw new ValidateException('秒杀配送来源无效');
  const delivery = deliveryModelGetter(rawDeliveryType);
  const firstPickup = delivery.findIndex(phpEqualStringTwo);
  const functionEnabled = phpTruthy(config.storeFuncStatus);
  let mentionEnabled = false, storeMention = true;
  if (functionEnabled) {
    if (!Object.hasOwn(config, 'storeSelfMention')) throw new ValidateException('秒杀配送配置无效');
    mentionEnabled = phpTruthy(config.storeSelfMention);
    if (type === 1 && relationId) {
      const rows = await db.select({ id: systemStore.id, isStore: systemStore.isStore }).from(systemStore)
        .where(and(eq(systemStore.id, relationId), eq(systemStore.isShow, 1), eq(systemStore.isDel, 0))).limit(1);
      if (rows.length > 1 || rows[0] && rows[0].id !== relationId) throw new ValidateException('秒杀配送门店结果无效');
      storeMention = rows[0]?.isStore === 1;
    }
  }
  // Original PHP unset(array_search(...)) removes only the first matching
  // entry, and array_merge reindexes. Purchase eligibility remains separate.
  if ((!functionEnabled || !mentionEnabled || !storeMention) && firstPickup >= 0) delivery.splice(firstPickup, 1);
  return delivery;
}
