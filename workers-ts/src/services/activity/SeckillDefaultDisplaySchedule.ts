import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeSeckillTime } from '@/models/schema/activity';
import { ValidateException } from '@/utils/errors';
import { seckillDayStart, seckillSlotMinutes } from './SeckillScheduleService';

class UnsupportedDisplayEncoding extends ValidateException {}

const MAX_SLOTS = 64;
const int32 = (value: number) => Number.isSafeInteger(value) && value >= -2_147_483_648 && value <= 2_147_483_647;

/** PHP timeId getter filters PHP-empty string members without reindexing.
 * Preserve the JSON array/object distinction for the supported ID domain. */
export function seckillDisplayTimeIds(raw: string | null): number[] | Record<string, number> {
  if (!raw || raw === '0') return [];
  if (raw.length > 1024) throw new UnsupportedDisplayEncoding('秒杀展示时段超过完整读取容量');
  const entries: [string, number][] = [];
  const parts = raw.split(',');
  if (parts.length > MAX_SLOTS) throw new UnsupportedDisplayEncoding('秒杀展示时段超过完整读取容量');
  parts.forEach((value, index) => {
    if (value === '' || value === '0') return;
    if (!/^[1-9]\d{0,9}$/.test(value) || !int32(Number(value))) throw new UnsupportedDisplayEncoding('秒杀展示时段无效');
    entries.push([String(index), Number(value)]);
  });
  return entries.every(([index], i) => index === String(i)) ? entries.map(([, id]) => id) : Object.fromEntries(entries);
}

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
    let start: number, end: number;
    try {
      start = seckillSlotMinutes(row.startTime);
      end = seckillSlotMinutes(row.endTime, true);
    } catch (error) {
      if (error instanceof ValidateException) throw new UnsupportedDisplayEncoding(error.message);
      throw error;
    }
    if (start >= end) throw new UnsupportedDisplayEncoding('秒杀展示时段时间无效');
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

/** A successful flat response historically includes the whole camelCase parent or null.
 * Add PHP parent fields and the display status only for an observed default.
 * A dangling nonzero parent fails PHP getInfo; it has no successful legacy display. */
export async function readSeckillFlatDefaultDisplay<T extends { id: number; startDay: number; endDay: number; timeId: string | null }>(
  db: Pick<DbClient, 'select'>, parentId: number, activity: T | null, status: number, requestTimeId: 0 | null, now: Date,
) {
  if (requestTimeId === null || parentId !== 0 && activity?.id !== parentId) return { activity };
  try {
    const ids = seckillDisplayTimeIds(activity?.timeId ?? null);
    const display = await readSeckillDefaultDisplaySchedule(db, { status, requestTimeId, parentTimeIds: Object.values(ids), now });
    return { ...display, activity: activity ? {
      ...activity, start_day: activity.startDay, end_day: activity.endDay, time_id: ids,
    } : null };
  } catch (error) {
    // Keep the supported flat response for historical slot encodings outside
    // the verified PHP domain. Storage failures still fail the request.
    if (error instanceof UnsupportedDisplayEncoding) return { activity };
    throw error;
  }
}
