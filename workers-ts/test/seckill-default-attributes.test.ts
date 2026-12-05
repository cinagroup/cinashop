import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import { readSeckillDefaultAttributeSources, projectSeckillDefaultAttributeSources } from '../src/services/activity/SeckillDefaultAttributes';

// Real Drizzle SQL generation against synthetic rows; this is not PostgreSQL.
const dimension = (id: number, productId: number, values: string, type: number) =>
  [id, productId, '规格', values, type];
const sku = (id: number, productId: number, type: number, suk: string, stock: number, price: string, unique: string) =>
  [id, productId, 0, suk, stock, 12, 3, price, '1.00', 0, '/sku.png', unique, '3.50', 'bar',
    '30.00', '7.00', '1.00', '0.10', '0.20', '0.30', type, 6, 9, 'code', null, 1, 1, 0, 0, 0];
function fixture(input: { activityAttrs?: unknown[][]; baseAttrs?: unknown[][];
  activityValues?: unknown[][]; baseValues?: unknown[][] } = {}) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    const activity = params[0] === 20 && params[1] === 1;
    if (/from "store_product_attr"/i.test(sql)) {
      return { rows: activity ? (input.activityAttrs ?? []) : (input.baseAttrs ?? []) };
    }
    if (/from "store_product_attr_value"/i.test(sql)) {
      return { rows: activity ? (input.activityValues ?? []) : (input.baseValues ?? []) };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  return { queries, read: (maxRows = 10) => readSeckillDefaultAttributeSources(db as never,
    { activityId: 20, baseProductId: 70, maxRows }) };
}

describe('seckill default attribute source reader', () => {
  it('reads all four real table/identity pairs and orders SKU values without retired filtering', async () => {
    const f = fixture({ activityAttrs: [dimension(1, 20, '红,蓝', 1)],
      baseAttrs: [dimension(2, 70, '大,小', 0)],
      activityValues: [sku(3, 20, 1, '红', 8, '9.00', 'a')],
      baseValues: [sku(4, 70, 0, '红', 2, '11.00', 'b')] });
    const source = await f.read();
    expect(source.activityAttrs[0]).toMatchObject({ productId: 20, attrValues: '红,蓝' });
    expect(source.activityValues[0]).toMatchObject({ stock: 8, cost: '3.50', brokerage: '0.20', writeTimes: 1 });
    expect(source.baseValues[0]).toMatchObject({ stock: 2, price: '11.00' });
    expect(f.queries).toHaveLength(4);
    expect(f.queries.map(q => q.params.slice(0, 2))).toEqual([[20, 1], [70, 0], [20, 1], [70, 0]]);
    for (const q of f.queries) {
      if (q.sql.includes('from "store_product_attr_value"')) expect(q.sql).toMatch(/order by .*"id" asc/i);
      else expect(q.sql).not.toMatch(/order by/i);
      expect(q.sql).not.toContain('is_retired');
      expect(q.params.at(-1)).toBe(11);
    }
  });
  it('rejects overflow rather than returning a truncated set', async () => {
    const f = fixture({ baseValues: [sku(1, 70, 0, 'a', 1, '1.00', 'a'), sku(2, 70, 0, 'b', 1, '1.00', 'b')] });
    await expect(f.read(1)).rejects.toThrow('超过读取上限');
  });
  it('rejects invalid identifiers and budgets before querying', async () => {
    const f = fixture();
    for (const max of [0, -1, 1.2, Number.NaN, 2147483647]) await expect(f.read(max)).rejects.toThrow('参数无效');
    expect(f.queries).toHaveLength(0);
  });
});

describe('seckill default attribute internal projection', () => {
  it('uses activity dimensions, keeps empty/whitespace values and overwrites duplicate activity suk by id order', async () => {
    const source = await fixture({ activityAttrs: [dimension(1, 20, '红,, 蓝,蓝', 1), dimension(2, 20, 'S,M', 1)],
      baseAttrs: [dimension(3, 70, '基础', 0)],
      activityValues: [sku(4, 20, 1, '红,L', 9, '8.00', 'first'), sku(5, 20, 1, '红,L', 7, '6.00', 'last')],
      baseValues: [sku(6, 70, 0, '红,L', 2, '15.00', 'base')] }).read();
    const result = projectSeckillDefaultAttributeSources(source);
    expect(result.dimensions[0].attrValues).toEqual(['红']);
    // Empty intersection retains the entire original dimension.
    expect(result.dimensions[1].attrValues).toEqual(['S', 'M']);
    expect(result.valueEntries).toHaveLength(1);
    expect(result.valueEntries[0]).toMatchObject({ suk: '红,L', source: { unique: 'last', stock: 7, price: '6.00' },
      productStock: 2, productPrice: '15.00' });
    expect(result.valueEntries[0].source).toBe(source.activityValues[1]);
  });
  it('falls back only dimensions; activity values never fall back to base', async () => {
    const source = await fixture({ baseAttrs: [dimension(1, 70, ' ,x,', 0)],
      baseValues: [sku(2, 70, 0, 'x', 2, '5.00', 'base')] }).read();
    const result = projectSeckillDefaultAttributeSources(source);
    expect(result.dimensions[0].attrValues).toEqual([' ', 'x', '']);
    expect(result.dimensions[0].attrValue).toEqual([{ attr: ' ', check: false }, { attr: 'x', check: false }, { attr: '', check: false }]);
    expect(result.valueEntries).toEqual([]);
  });
  it('refuses missing activity dimensions instead of silently fabricating their fallback', async () => {
    const source = await fixture({ activityAttrs: [dimension(1, 20, '红', 1), dimension(2, 20, 'S,M', 1)],
      activityValues: [sku(3, 20, 1, '红', 1, '2.00', 'a')] }).read();
    expect(() => projectSeckillDefaultAttributeSources(source)).toThrow('缺少属性维度');
  });
  it('uses numeric zero only for absent base stock and price and rejects ambiguous base labels', async () => {
    const missing = await fixture({ activityValues: [sku(1, 20, 1, 'x', 5, '7.00', 'a')] }).read();
    expect(projectSeckillDefaultAttributeSources(missing).valueEntries[0]).toMatchObject({ productStock: 0, productPrice: 0, source: { stock: 5 } });
    const duplicate = await fixture({ baseValues: [sku(2, 70, 0, 'x', 1, '1.00', 'b'), sku(3, 70, 0, 'x', 2, '2.00', 'c')] }).read();
    expect(() => projectSeckillDefaultAttributeSources(duplicate)).toThrow('规格名称重复');
  });
});
