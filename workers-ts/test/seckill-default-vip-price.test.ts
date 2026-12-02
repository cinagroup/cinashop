import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import type { DB } from '../src/dao/BaseDao';
import { projectSeckillDefaultVipPrice, readSeckillDefaultVipPriceEnabled } from '../src/services/activity/SeckillDefaultVipPrice';

function fixture(rows: unknown[][] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => { calls.push({ sql, params }); return { rows }; }) as unknown as Pick<DB, 'select'>;
  return { db, calls };
}
const fresh = { kind: 'fresh-active-right-list' } as const;
const warm = (status: unknown) => ({ kind: 'source-warm-cache', firstVipPrice: { id: 20, status } } as const);

describe('default seckill VIP display source', () => {
  it('short-circuits false persisted base flag before config or rights', async () => {
    const f = fixture();
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 0 })).toBe(false);
    expect(projectSeckillDefaultVipPrice(false, '88.50')).toBe(0);
    expect(f.calls).toEqual([]);
  });

  it.each([null, false, 0, '', '0', [], {}].map(value => [value]))('short-circuits an explicitly observed PHP-falsey card switch (%j)', async memberCardStatus => {
    const f = fixture();
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config: { memberCardStatus } })).toBe(false);
    expect(f.calls).toEqual([]);
  });

  it.each([true, -1, ' -1.0 ', '-1e0'])('requires the legacy loose -1 reread (%j), including boolean true', async memberCardStatus => {
    const f = fixture();
    await expect(readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config: { memberCardStatus }, right: fresh })).rejects.toThrow();
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1,
      config: { memberCardStatus, memberCardStatusSentinelReread: '0' }, right: fresh })).toBe(false);
    expect(f.calls).toEqual([]);
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1,
      config: { memberCardStatus, memberCardStatusSentinelReread: -1, svipPriceStatus: true }, right: warm(1) })).toBe(true);
  });

  it('reads the actual cold cache candidate only on the truthy card path, with source ordering and no number/UID/config read', async () => {
    const f = fixture([[9, 'vip_price', 1]]);
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: -2,
      config: { memberCardStatus: 'false', svipPriceStatus: '2' }, right: fresh })).toBe(true);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].sql).toContain('from "member_right"');
    expect(f.calls[0].sql).toMatch(/order by "member_right"\."sort" desc, "member_right"\."id" desc/);
    expect(f.calls[0].sql).not.toContain('"number"');
    expect(f.calls[0].sql).not.toContain('system_config');
    expect(f.calls[0].params).toEqual(['vip_price', 1, 1]);
    expect(projectSeckillDefaultVipPrice(true, '0.00')).toBe('0.00');
    expect(projectSeckillDefaultVipPrice(true, '9999999999.99')).toBe('9999999999.99');
  });

  it('does not invent cold data when the first warm-map match is disabled or missing', async () => {
    const f = fixture([[9, 'vip_price', 1]]);
    const config = { memberCardStatus: 1 };
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config, right: warm('0') })).toBe(false);
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config,
      right: { kind: 'source-warm-cache', firstVipPrice: null } })).toBe(false);
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1,
      config: { ...config, svipPriceStatus: '0' }, right: warm('1') })).toBe(false);
    expect(await readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config: { ...config, svipPriceStatus: 'false' },
      right: warm('2') })).toBe(true);
    expect(f.calls).toEqual([]);
  });

  it('preserves short-circuit on a real absent active right and rejects erroneous read results', async () => {
    const empty = fixture();
    expect(await readSeckillDefaultVipPriceEnabled(empty.db, { baseIsVip: 1, config: { memberCardStatus: 1 }, right: fresh })).toBe(false);
    for (const rows of [[[0, 'vip_price', 1]], [[9, 'other', 1]], [[9, 'vip_price', 0]], [[9, 'vip_price', 1], [10, 'vip_price', 1]]]) {
      const f = fixture(rows);
      await expect(readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config: { memberCardStatus: 1 }, right: fresh })).rejects.toThrow();
    }
  });

  it('never treats missing unobserved config or malformed prices as PHP default values', async () => {
    const f = fixture();
    await expect(readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1 })).rejects.toThrow();
    await expect(readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config: { memberCardStatus: 1 } })).rejects.toThrow();
    await expect(readSeckillDefaultVipPriceEnabled(f.db, { baseIsVip: 1, config: { memberCardStatus: 1 }, right: warm(1) })).rejects.toThrow();
    expect(() => projectSeckillDefaultVipPrice(true, 'NaN')).toThrow();
    expect(() => projectSeckillDefaultVipPrice(true, '10000000000.00')).toThrow();
    expect(f.calls).toEqual([]);
  });
});
