import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import type { DB } from '../src/dao/BaseDao';
import { readSeckillDefaultDeliveryType } from '../src/services/activity/SeckillDefaultDeliveryType';

function fixture(rows: unknown[][] = []) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const db = drizzle(async (sql, params) => { calls.push({ sql, params }); return { rows }; }) as unknown as Pick<DB, 'select'>;
  return { db, calls };
}
const base = { type: 0, relationId: 0, rawDeliveryType: '1,2', config: { storeFuncStatus: 1, storeSelfMention: 1 } };

describe('PHP seckill default detail independent delivery projection', () => {
  it('preserves source comma order, empty members and exact first pickup removal', async () => {
    const f = fixture();
    expect(await readSeckillDefaultDeliveryType(f.db, { ...base, rawDeliveryType: '1,02,2, ,',
      config: { storeFuncStatus: '0', storeSelfMention: undefined } })).toEqual(['1', '2', ' ', '']);
    expect(await readSeckillDefaultDeliveryType(f.db, { ...base, rawDeliveryType: '1,2foo,2.0,2',
      config: { storeFuncStatus: 1, storeSelfMention: false } })).toEqual(['1', '2foo', '2']);
    expect(f.calls).toHaveLength(0);
  });

  it.each([null, '', '0'])('uses the actual PHP model empty array for raw %s, not a base-product fallback', async rawDeliveryType => {
    const f = fixture(); expect(await readSeckillDefaultDeliveryType(f.db, { ...base, rawDeliveryType })).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('reads the exact visible undeleted store only when the platform function is enabled and the activity is store-owned', async () => {
    const ok = fixture([[9, 1]]);
    expect(await readSeckillDefaultDeliveryType(ok.db, { ...base, type: 1, relationId: 9 })).toEqual(['1', '2']);
    expect(ok.calls).toHaveLength(1);
    expect(ok.calls[0].sql).toContain('from "system_store"');
    expect(ok.calls[0].sql).toContain('"is_show"'); expect(ok.calls[0].sql).toContain('"is_del"');
    expect(ok.calls[0].params).toEqual([9, 1, 0, 1]);
    for (const rows of [[], [[9, 0]]]) {
      const f = fixture(rows);
      expect(await readSeckillDefaultDeliveryType(f.db, { ...base, type: 1, relationId: 9 })).toEqual(['1']);
    }
  });

  it('retains PHP truthiness for independently admitted values and does not read config or supplier rows', async () => {
    const f = fixture();
    expect(await readSeckillDefaultDeliveryType(f.db, { ...base, type: 2, relationId: 9,
      config: { storeFuncStatus: 'false', storeSelfMention: ['value'] } })).toEqual(['1', '2']);
    expect(await readSeckillDefaultDeliveryType(f.db, { ...base, type: 1, relationId: 9,
      config: { storeFuncStatus: false, storeSelfMention: true } })).toEqual(['1']);
    expect(f.calls).toHaveLength(0);
    const store = fixture([[9, 1]]);
    expect(await readSeckillDefaultDeliveryType(store.db, { ...base, type: 1, relationId: 9,
      config: { storeFuncStatus: true, storeSelfMention: '0' } })).toEqual(['1']);
    expect(store.calls).toHaveLength(1); // PHP reads the store before its final pickup decision.
  });

  it('requires actual observed values and propagates invalid results instead of inventing a config', async () => {
    const f = fixture([[10, 1]]);
    await expect(readSeckillDefaultDeliveryType(f.db, { ...base, config: { storeFuncStatus: undefined, storeSelfMention: 1 } })).rejects.toThrow();
    await expect(readSeckillDefaultDeliveryType(f.db, { ...base, type: 1, relationId: 9 })).rejects.toThrow('秒杀配送门店结果无效');
  });
});
