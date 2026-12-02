import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import {
  jsonSeckillCurrentDetailSuccess, jsonSeckillDefaultDetailSuccess, serializeSeckillDefaultDetailSuccess,
  type SeckillDefaultDetailWireData,
} from '../src/services/activity/SeckillDefaultDetailWire';

function detail(buy_num: string): SeckillDefaultDetailWireData {
  return {
    buy_num,
    storeInfo: { id: 20, title: '秒杀 "商品"', activity: [], percent: 33.3 },
    reply: [{ content: '普通文本: buy_num' }],
    replyChance: '100%', replyCount: 1,
    productAttr: [{ id: 10, attr_values: ['绿', '蓝'] }],
    productValue: { '绿': { stock: 9, price: '6.25' } },
    routine_contact_type: '', store_func_status: 0, store_self_mention: 0,
    site_name: '测试商店', share_qrcode: false, product_poster_title: '',
  };
}

describe('PHP seckill detail buy_num wire boundary', () => {
  it('retains the current flat response fields while emitting an exact numeric quantity', async () => {
    const app = new Hono();
    app.get('/detail', c => jsonSeckillCurrentDetailSuccess(c, {
      buy_num: '9007199254740993', id: 20, userCollect: true, title: '商品', image: '/media',
      schedule: { state: 'future' }, reply: [], optional: undefined,
    }));
    const response = await app.request('/detail');
    const text = await response.text();
    expect(text).toContain('"buy_num":9007199254740993,');
    expect(JSON.parse(text).data).toMatchObject({ id: 20, userCollect: true, title: '商品', image: '/media',
      schedule: { state: 'future' }, reply: [] });
    expect(JSON.parse(text).data).not.toHaveProperty('optional');
  });
  it('retains signed zero only in storeInfo.percent and preserves ordinary sibling JSON encoding', () => {
    const value = detail('1');
    const storeInfo = { title: '"percent":0', percent: -0, hidden: undefined,
      other: -0, nested: { percent: -0 }, checker: { toJSON: (key: string) => key } };
    const text = serializeSeckillDefaultDetailSuccess({ ...value, storeInfo });
    expect(JSON.parse(text).data.storeInfo).toEqual({ title: '"percent":0', percent: -0, other: 0,
      nested: { percent: 0 }, checker: 'checker' });
    expect(Object.keys(JSON.parse(text).data.storeInfo)).toEqual(['title', 'percent', 'other', 'nested', 'checker']);
  });

  it.each(['0', '2147483648', '9007199254740993', '-19', '-9223372036854775808', '9223372036854775807'])(
    'writes %s as an exact, unquoted JSON number in an actual response', async quantity => {
      const app = new Hono();
      const value = detail(quantity);
      app.get('/detail', c => {
        c.header('Cache-Control', 'private, no-store');
        return jsonSeckillDefaultDetailSuccess(c, value);
      });
      const response = await app.request('/detail');
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('application/json');
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      const text = await response.text();
      const prefix = `{"status":200,"msg":"ok","data":{"buy_num":${quantity},`;
      expect(text.startsWith(prefix)).toBe(true);
      // Compare the other 12 independently serializable fields structurally;
      // a consumer's IEEE-754 conversion cannot verify the exact int64 token.
      const parsed = JSON.parse(text) as { status: number; msg: string; data: Record<string, unknown> };
      const { buy_num: decoded, ...remaining } = parsed.data;
      expect(typeof decoded).toBe('number');
      const { buy_num: internal, ...expected } = value;
      expect(internal).toBe(quantity);
      expect(remaining).toEqual(expected);
      expect(Object.keys(parsed.data)).toEqual(Object.keys(value));
    },
  );

  it.each(['', '-0', '01', '+1', '1.0', '1e3', ' 1', '9223372036854775808', '-9223372036854775809'])(
    'rejects noncanonical or out-of-range aggregate text %s', quantity => {
      expect(() => serializeSeckillDefaultDetailSuccess(detail(quantity))).toThrow('Invalid bought quantity result');
    },
  );

  it('rejects an incomplete projection rather than silently dropping a legacy field', () => {
    const missing = detail('1');
    Reflect.deleteProperty(missing, 'productValue');
    expect(() => serializeSeckillDefaultDetailSuccess(missing)).toThrow('Missing seckill detail field: productValue');
    const unset = { ...detail('1'), site_name: undefined };
    expect(() => serializeSeckillDefaultDetailSuccess(unset)).toThrow('Unserializable seckill detail field: site_name');
    expect(() => serializeSeckillDefaultDetailSuccess({ ...detail('1'), buy_num: 1 } as unknown as SeckillDefaultDetailWireData))
      .toThrow('Invalid bought quantity result');
  });
});
