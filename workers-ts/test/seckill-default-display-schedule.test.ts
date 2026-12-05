import { describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/pg-proxy';
import type { DbClient } from '../src/lib/di';
import { readSeckillDefaultDisplaySchedule } from '../src/services/activity/SeckillDefaultDisplaySchedule';

// Actual query construction and result mapping only; no PostgreSQL connection.
function dbWithRows(rows: unknown[][]) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const db = drizzle(async (sql, params) => {
    calls.push({ sql, params: [...params] });
    return { rows };
  }) as unknown as Pick<DbClient, 'select'>;
  return { db, calls };
}
// 09:30 Shanghai, with the source PHP's configured Asia/Shanghai timezone.
const now = new Date('2026-12-02T01:30:00.000Z');
const base = { status: 1, requestTimeId: 0, parentTimeIds: [] as number[], now };

describe('PHP default seckill display schedule', () => {
  it('uses only the explicit request ID when it is nonzero, even if parent differs', async () => {
    const { db, calls } = dbWithRows([[4, '1000', '1100']]);
    expect(await readSeckillDefaultDisplaySchedule(db, { ...base, requestTimeId: 4, parentTimeIds: [2, 3] }))
      .toEqual({ status: 2, last_time: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual([1, 4, 65]);
    expect(calls[0].sql).toMatch(/where \("store_seckill_time"\."status" = \$1 and "store_seckill_time"\."id" = \$2\)/i);
    expect(calls[0].sql).toMatch(/order by "store_seckill_time"\."start_time" asc, "store_seckill_time"\."id" desc/i);
  });

  it('falls back only to parent IDs; ties and overlap use the first active DAO row', async () => {
    const { db, calls } = dbWithRows([[8, '0900', '1030'], [7, '0900', '1100'], [3, '1000', '1200']]);
    const end = Date.parse('2026-12-02T02:30:00.000Z') / 1000;
    expect(await readSeckillDefaultDisplaySchedule(db, { ...base, parentTimeIds: [3, 7, 8, 8] }))
      .toEqual({ status: 1, last_time: end });
    expect(calls[0].params).toEqual([1, 3, 7, 8, 65]);
    expect(calls[0].sql).toMatch(/"id" in \(\$2, \$3, \$4\)/i);
  });

  it('keeps status unchanged without a selected ID or without active original status', async () => {
    const { db, calls } = dbWithRows([]);
    expect(await readSeckillDefaultDisplaySchedule(db, base)).toEqual({ status: 1, last_time: 0 });
    expect(await readSeckillDefaultDisplaySchedule(db, { ...base, status: 2, parentTimeIds: [3] }))
      .toEqual({ status: 2, last_time: 0 });
    expect(calls).toHaveLength(0);
  });

  it.each([
    { rows: [[4, '10:00', '12:00']], ids: [4], expected: 2 },
    { rows: [[4, '10:00', '12:00'], [7, '13:00', '14:00']], ids: [4, 7], expected: 0 },
    { rows: [[4, '08:00', '09:30']], ids: [4], expected: 0 },
    { rows: [], ids: [4], expected: 0 },
  ])('reproduces singleton versus multi-slot nonactive behavior %#', async ({ rows, ids, expected }) => {
    const { db } = dbWithRows(rows);
    expect(await readSeckillDefaultDisplaySchedule(db, { ...base, parentTimeIds: ids }))
      .toEqual({ status: expected, last_time: 0 });
  });

  it('outputs today\'s slot end as epoch seconds, including next midnight', async () => {
    const { db } = dbWithRows([[4, '09:00', '24:00']]);
    expect(await readSeckillDefaultDisplaySchedule(db, { ...base, requestTimeId: 4 }))
      .toEqual({ status: 1, last_time: Date.parse('2026-12-02T16:00:00.000Z') / 1000 });
  });

  it('rejects malformed persisted time rows and unsupported input instead of clipping dates', async () => {
    const { db, calls } = dbWithRows([[4, '25:00', '24:00']]);
    await expect(readSeckillDefaultDisplaySchedule(db, { ...base, requestTimeId: 4 })).rejects.toThrow();
    await expect(readSeckillDefaultDisplaySchedule(db, { ...base, requestTimeId: 2 ** 53 })).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
  it('does not fall back to a parent slot when a nonzero converted ID cannot exist in the target integer column', async () => {
    const { db, calls } = dbWithRows([[4, '09:00', '10:00']]);
    for (const requestTimeId of [2 ** 31, -(2 ** 31) - 1, Number.MAX_SAFE_INTEGER]) {
      expect(await readSeckillDefaultDisplaySchedule(db, { ...base, requestTimeId, parentTimeIds: [4] }))
        .toEqual({ status: 0, last_time: 0 });
    }
    expect(calls).toHaveLength(0);
  });
});
