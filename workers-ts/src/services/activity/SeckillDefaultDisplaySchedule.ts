import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeSeckillTime } from '@/models/schema/activity';
import { ValidateException } from '@/utils/errors';
import { seckillDayStart, seckillSlotMinutes } from './SeckillScheduleService';

const MAX_SLOTS = 64;
const int32 = (value: number) => Number.isSafeInteger(value) && value >= -2_147_483_648 && value <= 2_147_483_647;

export interface SeckillDefaultDisplayScheduleInput {
  status: number;
  /** Converted display request value, not activity or actor authority. */
  requestTimeId: number;
  /** Values of the parent's model getter. Do not substitute child time IDs. */
  parentTimeIds: readonly number[];
  now: Date;
}

/** Actual old-detail display status is different from purchase eligibility:
 * it uses request time_id or parent-only fallback, enabled rows in DAO order,
 * and today's Shanghai wall clock. It does not clip to parent/child dates or
 * confer purchase authorization. The caller supplies the established RR read
 * handle and the already converted request integer. Unsupported malformed
 * historical slot values fail closed rather than invent a date/state. */
export async function readSeckillDefaultDisplaySchedule(
  db: Pick<DbClient, 'select'>, input: SeckillDefaultDisplayScheduleInput,
): Promise<{ status: number; last_time: number }> {
  const { status, requestTimeId, parentTimeIds, now } = input;
  if (!int32(status) || !Number.isSafeInteger(requestTimeId) || parentTimeIds.length > MAX_SLOTS ||
      parentTimeIds.some(id => !int32(id) || id <= 0)) throw new ValidateException('秒杀展示时段参数无效');
  const dayStart = seckillDayStart(now);
  if (status !== 1 || (!requestTimeId && !parentTimeIds.length)) return { status, last_time: 0 };
  // A nonzero legacy integer outside the target signed-int32 ID domain
  // selects no row; it must not accidentally fall back to parent time IDs.
  if (requestTimeId && !int32(requestTimeId)) return { status: 0, last_time: 0 };
  const selected = requestTimeId ? [requestTimeId] : [...new Set(parentTimeIds)];
  const rows = await db.select({ id: storeSeckillTime.id, startTime: storeSeckillTime.startTime,
    endTime: storeSeckillTime.endTime }).from(storeSeckillTime)
    .where(and(eq(storeSeckillTime.status, 1), requestTimeId
      ? eq(storeSeckillTime.id, requestTimeId) : inArray(storeSeckillTime.id, selected)))
    .orderBy(asc(storeSeckillTime.startTime), desc(storeSeckillTime.id)).limit(MAX_SLOTS + 1);
  if (rows.length > MAX_SLOTS) throw new ValidateException('秒杀展示时段超过完整读取容量');
  const seen = new Set<number>();
  const slots = rows.map(row => {
    if (!selected.includes(row.id) || seen.has(row.id)) throw new ValidateException('秒杀展示时段结果无效');
    seen.add(row.id);
    const start = seckillSlotMinutes(row.startTime), end = seckillSlotMinutes(row.endTime, true);
    if (start >= end) throw new ValidateException('秒杀展示时段时间无效');
    return { start, end };
  });
  const currentMinute = Math.floor((now.getTime() - dayStart) / 60_000);
  // PHP uses the single result even if outside its hours, while with multiple
  // results it selects only the first currently active row in DAO order.
  const current = slots.length === 1 ? slots[0] : slots.find(slot => slot.start <= currentMinute && currentMinute < slot.end);
  if (!current) return { status: 0, last_time: 0 };
  if (current.start <= currentMinute && currentMinute < current.end) {
    return { status: 1, last_time: (dayStart + current.end * 60_000) / 1000 };
  }
  return { status: current.start > currentMinute ? 2 : 0, last_time: 0 };
}
