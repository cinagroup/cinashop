import { describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/pg-proxy';
import type { DB } from '../src/dao/BaseDao';
import { readSeckillDefaultBoughtQuantity } from '../src/services/activity/SeckillDefaultBoughtQuantity';

// pg-proxy exercises Drizzle's SQL generation and mapping only. This is not a
// PostgreSQL connection, transaction, constraint check, or query execution.
function setup(rows: unknown[][]) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const db = drizzle(async (sql, params) => {
    calls.push({ sql, params: [...params] });
    return { rows };
  }) as unknown as DB;
  return { db, calls };
}

describe('seckill default bought quantity', () => {
  it('queries uid zero with the exact type, parent and paid/delete conditions', async () => {
    const { db, calls } = setup([['0']]);
    expect(await readSeckillDefaultBoughtQuantity(db, { uid: 0, activityId: 21 })).toBe('0');
    expect(calls).toHaveLength(1);
    const { sql, params } = calls[0]!;
    expect(sql).toMatch(/coalesce\s*\(\s*sum\([^)]*"total_num"\s*\)\s*,\s*0\s*\)::text/i);
    expect(sql).toMatch(/from "store_order"/i);
    expect(sql).toMatch(/where\s+\("store_order"\."uid" = \$1 and "store_order"\."type" = \$2 and "store_order"\."activity_id" = \$3 and "store_order"\."pid" in \(\$4, \$5\) and \("store_order"\."paid" = \$6 or \("store_order"\."paid" = \$7 and "store_order"\."is_del" = \$8\)\)\)/i);
    expect(params).toEqual([0, 1, 21, 0, -1, 1, 0, 0]);
    expect(sql).not.toMatch(/::int\b|refund_status|is_system_del/i);
  });

  it.each(['0', '2147483648', '9007199254740993', '-19', '-9223372036854775808', '9223372036854775807'])(
    'preserves the exact signed aggregate %s as internal decimal text', async value => {
      const { db } = setup([[value]]);
      expect(await readSeckillDefaultBoughtQuantity(db, { uid: 9, activityId: 1 })).toBe(value);
    },
  );

  it.each([[], [['1'], ['2']], [[null]], [[1]], [['']], [['01']], [['-0']], [['1.0']],
    [['9223372036854775808']], [['-9223372036854775809']]].map(rows => ({ rows })))(
    'rejects malformed aggregate framing or an out-of-range result', async ({ rows }) => {
      const { db } = setup(rows);
      await expect(readSeckillDefaultBoughtQuantity(db, { uid: 1, activityId: 1 })).rejects.toThrow();
    },
  );

  it('rejects invalid uid or activity identity before querying', async () => {
    const { db, calls } = setup([['0']]);
    for (const uid of [-1, 1.5, NaN, Infinity, 2_147_483_648]) {
      await expect(readSeckillDefaultBoughtQuantity(db, { uid, activityId: 1 })).rejects.toThrow();
    }
    for (const activityId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
      await expect(readSeckillDefaultBoughtQuantity(db, { uid: 0, activityId })).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
  });

  it('propagates an unavailable database rather than inventing a zero', async () => {
    const db = drizzle(async () => { throw new Error('synthetic driver failure'); }) as unknown as DB;
    await expect(readSeckillDefaultBoughtQuantity(db, { uid: 0, activityId: 1 })).rejects.toThrow();
  });
});
