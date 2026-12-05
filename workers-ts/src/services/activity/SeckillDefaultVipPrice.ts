import { and, desc, eq } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { memberRight } from '@/models/schema/member';
import { ValidateException } from '@/utils/errors';
import { seckillObservedPhpEqualsMinusOne, seckillObservedPhpTruthy } from './SeckillDefaultVipPhpValue';

/** Independently admitted post-call PHP values, NOT one normalized batch or
 * an inference from missing rows. The caller supplies only the calls that
 * were needed by the original short-circuit expression. */
export interface SeckillDefaultVipConfigObservation {
  readonly memberCardStatus?: unknown;
  readonly memberCardStatusSentinelReread?: unknown;
  readonly svipPriceStatus?: unknown;
}

export type SeckillDefaultVipRightObservation =
  | { readonly kind: 'source-warm-cache'; readonly firstVipPrice: null | { readonly id: number; readonly status: unknown } }
  | { readonly kind: 'fresh-active-right-list' };

const invalid = (): never => { throw new ValidateException('秒杀会员价配置来源不完整或无效'); };
const validId = (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647;
const validSmallint = (value: number) => Number.isInteger(value) && value >= -32768 && value <= 32767;
const readOwn = (observation: object | undefined, name: PropertyKey): unknown => {
  if (!observation || typeof observation !== 'object') return invalid();
  const field = Object.getOwnPropertyDescriptor(observation, name);
  return field?.enumerable && 'value' in field ? field.value : invalid();
};

/** Real source-specific fresh-list projection: the PHP cold-cache branch
 * loads status=1 rows with sort DESC,id DESC, then chooses the first matching
 * vip_price row. The target may read those exact business rows without
 * using checkout's number>0 or lowest-id rule. This does not read a Redis
 * cache or assert equivalence for its existing warm id-ordered map.
 * No user membership, price authorization or configuration IO occurs. */
async function readFreshVipPriceRight(db: Pick<DB, 'select'>): Promise<boolean> {
  const rows = await db.select({ id: memberRight.id, rightType: memberRight.rightType, status: memberRight.status })
    .from(memberRight).where(and(eq(memberRight.rightType, 'vip_price'), eq(memberRight.status, 1)))
    .orderBy(desc(memberRight.sort), desc(memberRight.id)).limit(1);
  if (rows.length > 1 || rows[0] &&
      (!validId(rows[0].id) || rows[0].rightType !== 'vip_price' || rows[0].status !== 1)) return invalid();
  return rows.length === 1;
}

/** This is the PHP product detail VIP offer switch, not paid membership
 * entitlement or checkout pricing. In particular, isOpenMemberCardCache
 * passes get_number=false, so the right's "number" is not even selected.
 * The same admitted snapshot supplies the persisted base product flag and
 * the optional fresh right-list read; warm-cache data remains an independent
 * observation requiring source authorization. No sys_config access/grants. */
export async function readSeckillDefaultVipPriceEnabled(db: Pick<DB, 'select'>, input: {
  baseIsVip: number;
  config?: SeckillDefaultVipConfigObservation;
  right?: SeckillDefaultVipRightObservation;
}): Promise<boolean> {
  if (!validSmallint(input.baseIsVip)) return invalid();
  if (!input.baseIsVip) return false;
  const status = readOwn(input.config, 'memberCardStatus');
  if (!seckillObservedPhpTruthy(status)) return false;
  const memberCard = seckillObservedPhpEqualsMinusOne(status)
    ? readOwn(input.config, 'memberCardStatusSentinelReread') : status;
  if (!seckillObservedPhpTruthy(memberCard)) return false;
  const rightKind = readOwn(input.right, 'kind');
  let rightEnabled: boolean;
  if (rightKind === 'fresh-active-right-list') {
    rightEnabled = await readFreshVipPriceRight(db);
  } else if (rightKind === 'source-warm-cache') {
    // The legacy Redis map is ksort(pk) and a nonempty map can contain a
    // disabled first match. Do not requery the cold source or skip that row.
    const first = readOwn(input.right, 'firstVipPrice');
    if (first === null) rightEnabled = false;
    else if (typeof first === 'object' && validId(readOwn(first, 'id') as number)) {
      rightEnabled = seckillObservedPhpTruthy(readOwn(first, 'status'));
    } else return invalid();
  } else return invalid();
  if (!rightEnabled) return false;
  return seckillObservedPhpTruthy(readOwn(input.config, 'svipPriceStatus'));
}

/** Enabled PHP rows retain their persisted decimal string. Disabled detail
 * rows explicitly overwrite it with integer zero, not "0.00" and never a
 * logged-in user's computed membership discount. */
export function projectSeckillDefaultVipPrice(enabled: boolean, sourcePrice: string): string | 0 {
  if (typeof enabled !== 'boolean') return invalid();
  if (!enabled) return 0;
  if (typeof sourcePrice !== 'string' || !/^-?(?:0|[1-9]\d{0,9})\.\d{2}$/u.test(sourcePrice)) return invalid();
  return sourcePrice;
}
