import { and, eq, sql } from 'drizzle-orm';
import type { DB } from '@/dao/BaseDao';
import { withTx, type Container } from '@/lib/di';
import { storeProductLog, storeVisit } from '@/models/schema/product_relations';
import { ValidateException } from '@/utils/errors';

const VISIT_LOCK_NAMESPACE = 731_615;
const VISIT_THROTTLE_SECONDS = 20;
const MAX_INT32 = 2_147_483_647;
const MIN_INT32 = -2_147_483_648;

/** Identities captured from one successful trusted default-detail read. The
 * caller must bind them to that read's durable receipt before queue dispatch.
 * This shape by itself is NOT evidence of that provenance and must never be
 * accepted from a request, raw queue body, current product ID or SKU view. */
export interface SeckillVisitReadReceipt {
  uid: number;
  activityId: number;
  baseProductId: number;
}

type VisitDb = Pick<DB, 'execute' | 'select' | 'insert' | 'update'>;
export type SeckillVisitWriteResult = 'inserted' | 'incremented' | 'throttled';
type JobClock = () => number;
const systemJobClock: JobClock = () => Math.floor(Date.now() / 1000);

function int32(value: unknown, minimum = MIN_INT32): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= MAX_INT32;
}

export function captureSeckillVisitReadReceipt(receipt: SeckillVisitReadReceipt): SeckillVisitReadReceipt {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(receipt))) {
    throw new ValidateException('秒杀浏览记录参数错误');
  }
  const keys = ['uid', 'activityId', 'baseProductId'] as const;
  if (Reflect.ownKeys(receipt).length !== keys.length) throw new ValidateException('秒杀浏览记录参数错误');
  const values = keys.map(key => {
    const descriptor = Object.getOwnPropertyDescriptor(receipt, key);
    if (!descriptor?.enumerable || !('value' in descriptor) || !int32(descriptor.value, key === 'uid' ? 0 : 1)) {
      throw new ValidateException('秒杀浏览记录参数错误');
    }
    return descriptor.value;
  });
  return { uid: values[0], activityId: values[1], baseProductId: values[2] };
}

function readProcessingTime(clock: JobClock): number {
  const now = clock();
  if (!int32(now, 1)) throw new ValidateException('秒杀浏览记录时间错误');
  return now;
}

/** Same-write-transaction primitive for a future durable receipt consumer.
 * The caller must supply an actual READ COMMITTED READ WRITE transaction and
 * successful-read-bound identities. Re-reading the activity or user here is
 * wrong for the legacy asynchronous job (they may have changed or disappeared
 * since the successful read); it also cannot establish receipt provenance.
 * This primitive does not own the receipt or prove every historical writer
 * obeys the advisory lock. Do not register an unbound queue consumer. */
export async function recordSeckillVisitInTransaction(
  tx: VisitDb, receipt: SeckillVisitReadReceipt, clock: JobClock = systemJobClock,
): Promise<SeckillVisitWriteResult> {
  const { uid, activityId, baseProductId } = captureSeckillVisitReadReceipt(receipt);
  await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
  await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
  const modes = await tx.select({ safe: sql<boolean>`pg_catalog.current_setting('transaction_isolation')='read committed' AND pg_catalog.current_setting('transaction_read_only')='off'` })
    .from(sql`(VALUES (1)) AS seckill_visit_tx(n)`);
  if (modes.length !== 1 || modes[0]?.safe !== true) throw new Error('秒杀浏览记录需要可写的 READ COMMITTED 事务');

  // Same visit lock namespace, but the activity ID and seckill discriminator
  // are deliberately distinct from ordinary product visits. After this lock,
  // RC reads can observe a preceding committed writer's aggregate.
  await tx.execute(sql`SELECT pg_catalog.pg_advisory_xact_lock(${VISIT_LOCK_NAMESPACE}, pg_catalog.hashtext(${`${uid}:${activityId}:seckill`}))`);

  // PHP createLog('visit') uses base product ID, and runs for UID 0 too.
  // One admitted event always appends even if its aggregate is throttled.
  const loggedAt = readProcessingTime(clock);
  const logs = await tx.insert(storeProductLog).values({
    type: 'visit', productId: baseProductId, uid, visitNum: 1, addTime: loggedAt,
  }).returning({ id: storeProductLog.id });
  if (logs.length !== 1 || !int32(logs[0]?.id, 1)) throw new Error('秒杀浏览日志写入核验失败');

  const scope = and(eq(storeVisit.uid, uid), eq(storeVisit.productId, activityId), eq(storeVisit.productType, 'seckill'));
  const existing = await tx.select({ id: storeVisit.id, count: storeVisit.count, addTime: storeVisit.addTime })
    .from(storeVisit).where(scope).limit(2).for('update');
  // PHP's column-key collapse does not establish an explicit duplicate
  // winner. Reject ambiguity without deleting/rewriting any of these rows.
  if (existing.length > 1) throw new Error('秒杀浏览记录存在重复聚合');
  const current = existing[0];
  // PHP setView takes a separate job-clock reading after loading the aggregate.
  const decisionAt = readProcessingTime(clock);
  if (!current) {
    const inserted = await tx.insert(storeVisit).values({
      productId: activityId, productType: 'seckill', cateId: baseProductId,
      type: 'view', uid, count: 1, content: '', addTime: decisionAt,
    }).returning({ id: storeVisit.id });
    if (inserted.length !== 1 || !int32(inserted[0]?.id, 1)) throw new Error('秒杀浏览聚合写入核验失败');
    return 'inserted';
  }
  if (!int32(current.id, 1) || !int32(current.count) || !int32(current.addTime)) throw new Error('秒杀浏览聚合数据无效');
  if (current.addTime + VISIT_THROTTLE_SECONDS >= decisionAt) return 'throttled';
  if (current.count === MAX_INT32) throw new Error('秒杀浏览聚合超出整数容量');

  // Existing PHP aggregate changes only count/add_time, never cate_id/type.
  const updated = await tx.update(storeVisit).set({ count: current.count + 1, addTime: readProcessingTime(clock) })
    .where(and(scope, eq(storeVisit.id, current.id))).returning({ id: storeVisit.id });
  if (updated.length !== 1 || updated[0]?.id !== current.id) throw new Error('秒杀浏览聚合更新核验失败');
  return 'incremented';
}

/** Standalone candidate writer, not an HTTP or queue entrypoint. The real
 * transaction covers both mutations: errors/duplicates roll both back. This
 * intentionally differs from PHP's possibly partially committed log followed
 * by a caught aggregate failure. Retries are not exactly-once without the
 * future receipt transaction calling recordSeckillVisitInTransaction. The
 * processing clock is seconds (PHP job time()), not a request timestamp.
 * Its individual readings follow createLog/setView/update, not enqueue time. */
export async function recordSeckillVisit(
  container: Container, receipt: SeckillVisitReadReceipt,
  clock: JobClock = systemJobClock,
): Promise<SeckillVisitWriteResult> {
  const captured = captureSeckillVisitReadReceipt(receipt);
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE`);
    return recordSeckillVisitInTransaction(tx, captured, clock);
  });
}
