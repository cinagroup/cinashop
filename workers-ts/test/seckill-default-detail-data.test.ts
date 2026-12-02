import { createHmac } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import { storeSeckill } from '../src/models/schema/activity';
import { systemAttachment } from '../src/models/schema/attachment';
import { readSeckillDefaultDetailData, renderSeckillDefaultDetailData } from '../src/services/activity/SeckillDefaultDetailData';

// All source readers, design/reply DAOs and media admission/rendering are real.
// Only transport and row values are synthetic. The caller-owned flag guards
// where queries occur, not actual PostgreSQL MVCC or production permission.
const activity: typeof storeSeckill.$inferSelect = {
  id: 20, activityId: 40, type: 0, productId: 70, productType: 0, relationId: 0, timeId: '8,0,9',
  storeName: '秒杀商品', image: '/cover.png', images: '["/gallery.png"]', info: '简介', price: '6.25', otPrice: '10.00',
  cost: 'SECRET_COST', giveIntegral: '0.00', num: 4, quota: 2, quotaShow: 3, stock: 86, sales: 5, unitName: '件',
  postage: '2.00', description: null, isPostage: 0, isHot: 0, isDel: 0, isShow: 1, tempId: 0, freight: 2,
  weight: '0.00', volume: '0.00', onceNum: 2, isSupportRefund: 1, deliveryType: '1,2', customForm: 'SECRET_FORM',
  systemFormId: 0, storeLabelId: '7,6', ensureId: '4', specs: '[{"name":"材质","value":"铜","sort":0}]',
  startTime: null, stopTime: null, status: 1, sort: 0, addTime: 1,
};
const dimension = (id: number, owner: number, values: string, type: number) => [id, owner, '规格', values, type];
const sku = (id: number, owner: number, type: number, suk: string, stock: number, price: string, image = '/api/assets/60') =>
  [id, owner, 0, suk, stock, 12, 3, price, 'SECRET_SETTLEMENT', 0, image, `sku-${id}`, 'SECRET_COST', 'SECRET_BAR',
    '30.00', 'SECRET_VIP', '1.00', '0.10', 'SECRET_BROKER', 'SECRET_SECOND', type, 6, 9, 'SECRET_CODE', 'SECRET_DISK', 1, 1, 0, 0, 0];
function orderedRow(columns: Record<string, { name: string }>, row: Record<string, unknown>) {
  return Object.values(columns).map(column => {
    if (!Object.hasOwn(row, column.name)) throw new Error(`Missing fixture column: ${column.name}`);
    return row[column.name];
  });
}
function asset(id: number) {
  const foreign = id === 61;
  return { att_id: id, type: foreign ? 4 : 1, file_type: 1, relation_id: foreign ? 8 : 0,
    name: foreign ? 'attachments/supplier/8/foreign.png' : `attachments/admin/1/data-${id}.png`,
    att_dir: `/api/assets/${id}`, satt_dir: '', att_size: '12', att_type: 'image/png', pid: 0,
    time: 1, image_type: 8, module_type: 1, real_name: '', scan_token: '' };
}

function fixture(options: { uid?: number; actual?: Partial<typeof activity>; parent?: { id: number; startDay: number; endDay: number; timeId: string } | null;
  baseVip?: number; wrongOwner?: boolean; noActivityAttrs?: boolean; values?: unknown[][]; noReplies?: boolean; requestTimeId?: number;
  deliveryConfig?: { storeFuncStatus: unknown; storeSelfMention: unknown };
  vip?: Parameters<typeof readSeckillDefaultDetailData>[1]['vip'];
  configFrame?: Parameters<typeof readSeckillDefaultDetailData>[1]['configFrame'] } = {}) {
  const uid = options.uid ?? 0, row = { ...activity, ...options.actual };
  const parent = options.parent === undefined ? { id: 40, startDay: 3600, endDay: 7200, timeId: '8,9' } : options.parent;
  const queries: { sql: string; params: unknown[] }[] = [];
  let inSnapshot = false;
  const tx = drizzle(async (sql, params) => {
    expect(inSnapshot, 'Reader used a connection after caller snapshot closed').toBe(true);
    queries.push({ sql, params });
    if (/from "store_product"/i.test(sql)) {
      if (sql.includes('left join "store_brand"')) return { rows: [[70, options.wrongOwner ? 2 : 0,
        options.wrongOwner ? 8 : 0, options.baseVip ?? 0, 12, 15, '品牌甲']] };
      return { rows: [[70, 0, 0, '', '[]']] };
    }
    if (/from "store_product_label"/i.test(sql)) return { rows: [
      [6, '标签甲', 2, '#111', '#222', '#333', '/api/assets/61', 0, 0],
      [7, '标签乙', 1, '#000', '#111', '#222', '/api/assets/62', 0, 0],
    ] };
    if (/from "store_product_ensure"/i.test(sql)) {
      const projection = sql.split(/\bfrom\b/i)[0];
      return { rows: [projection.includes('"relation_id"') ? [4, '保障甲', '/api/assets/62', '说明', 0, 0] : [4, '保障甲', '/api/assets/62', '说明']] };
    }
    if (/from "user_relation"/i.test(sql)) return { rows: params.includes('collect') ? [[7]] : uid ? [[31]] : [] };
    if (/from "store_order"/i.test(sql)) return { rows: [['9007199254740993']] };
    if (/from "store_seckill_time"/i.test(sql)) return { rows: [[8, '09:00', '11:00'], [9, '12:00', '14:00'], [6, '15:00', '16:00']]
      .filter(slot => params.slice(1, -1).includes(slot[0])) };
    if (/from "store_product_attr"/i.test(sql)) return { rows: params[0] === 20
      ? options.noActivityAttrs ? [] : [dimension(1, 20, '红,蓝', 1)] : [dimension(2, 70, '红,蓝', 0)] };
    if (/from "store_product_attr_value"/i.test(sql)) return { rows: params[0] === 20
      ? options.values ?? [sku(3, 20, 1, '红', 9, '8.00'), sku(4, 20, 1, '红', 7, '6.00')]
      : [sku(6, 70, 0, '红', 2, '15.00')] };
    if (/from "system_dise"/i.test(sql)) {
      const value = JSON.stringify({ showService: [2], showReply: options.noReplies ? 0 : 1 });
      return { rows: [[1, 'product_detail', 3, 0, 1, 1, 1, 1, value, Buffer.byteLength(value), '2']] };
    }
    if (/from "store_product_relation"/i.test(sql)) return { rows: [] };
    if (/from "store_product_description"/i.test(sql)) return { rows: [['<script>PRIVATE_SCRIPT</script><p>正文</p>']] };
    if (/from "store_product_reply"/i.test(sql)) return { rows: /COUNT\(\*\)::text/i.test(sql)
      ? [['1','1']] : [[31, 70, 21, 0, 0, '顾客甲', '', '公开评价', '红', 5, 5, 5, '[]', '', '', 0, 1, 0, 'product', 3, 0, 0]] };
    if (/from "user"/i.test(sql)) return { rows: [[21, 0, 0, 0]] };
    if (/from "member_right"/i.test(sql)) return { rows: [[1, 'vip_price', 1]] };
    if (/from "system_attachment"/i.test(sql)) return { rows: [60, 61, 62].filter(id => params.includes(id))
      .map(id => orderedRow(getTableColumns(systemAttachment), asset(id))) };
    throw new Error(`Unexpected source query: ${sql}`);
  });
  return { queries, async read() {
    inSnapshot = true;
    try { return await readSeckillDefaultDetailData(tx as never, { uid, activity: row, parent,
      now: new Date('2026-12-02T02:00:00Z'), requestTimeId: options.requestTimeId, deliveryConfig: options.deliveryConfig,
      replyConfig: { memberCardTruthy: false, memberLevelTruthy: false }, vip: options.vip, configFrame: options.configFrame }); }
    finally { inSnapshot = false; }
  } };
}

function expectSigned(value: string, id: number) {
  const parsed = new URL(value, 'https://fixture.invalid');
  expect(parsed.pathname).toBe(`/api/assets/${id}`);
  const expires = parsed.searchParams.get('expires');
  expect(parsed.searchParams.get('signature')).toBe(createHmac('sha256', 'test-app-key').update(`GET\n/api/assets/${id}\n${expires}`).digest('base64url'));
}

describe('default seckill same-snapshot assembler candidate', () => {
  it('rejects a dangling nonzero parent before composing a legacy success', async () => {
    const f = fixture({ parent: null });
    await expect(f.read()).rejects.toThrow('秒杀父活动不存在');
    expect(f.queries).toHaveLength(0);
  });

  it('adds actual legacy delivery projection only with independently admitted single-config observations', async () => {
    const f = fixture({ deliveryConfig: { storeFuncStatus: 1, storeSelfMention: 0 } });
    const result = await renderSeckillDefaultDetailData('test-app-key', await f.read());
    expect(result.storeInfo).toMatchObject({ delivery_type: ['1'] });
    expect(f.queries.some(q => /from "system_config"/i.test(q.sql))).toBe(false);
    expect((await fixture().read()).storeInfo).not.toHaveProperty('delivery_type');
  });
  it.each([0, 11])('reads actual collected relation, buy count, activity SKUs, display and replies for UID %i', async uid => {
    const f = fixture({ uid }), data = await f.read();
    const readCount = f.queries.length;
    const result = await renderSeckillDefaultDetailData('test-app-key', data);
    expect(f.queries).toHaveLength(readCount);
    expect(result).toMatchObject({ buy_num: '9007199254740993', storeInfo: {
      id: 20, product_id: 70, store_name: '秒杀商品', uid, userCollect: true, userLike: 0,
      give_integral: '0.00', postage: '2.00', freight: 2, is_support_refund: 1, add_time: '1970-01-01 08:00:01',
      stock: 2, percent: 33.3, activity: { id: 40, start_day: 3600, end_day: 7200, time_id: [8, 9] },
      status: 1, last_time: Date.parse('2026-12-02T03:00:00Z') / 1000,
      time_id: { '0': 8, '2': 9 }, brand_name: '品牌甲', total: 27, store_label_id: ['7', '6'],
      store_label: [{ id: 6, icon: '' }, { id: 7 }], ensure_id: ['4'], ensure: [{ id: 4 }],
      specs: [{ name: '材质', value: '铜' }], description: '<p>正文</p>',
    }, productAttr: [{ id: 1, product_id: 20, attr_name: '规格', attr_values: ['红'], type: 1, attr_value: [{ attr: '红', check: false }] }],
      productValue: { 红: { id: 4, stock: 7, price: '6.00', product_stock: 2, product_price: '15.00', vip_price: 0 } },
      reply: [{ id: 31, nickname: '顾***甲', star: '5', vip_status: 0 }], replyChance: '100', replyCount: 1 });
    expect(result.reply[0]).not.toHaveProperty('is_praise');
    expect(f.queries.filter(q => /from "store_product_reply"/i.test(q.sql))).toHaveLength(2);
    expect(f.queries.some(q => /from "user_relation"/i.test(q.sql) && q.params.includes('like'))).toBe(false);
    expectSigned(result.storeInfo.store_label[1].icon, 62);
    expectSigned(result.storeInfo.ensure[0].image, 62);
    const values = result.productValue as Record<string, { image: string }>;
    expectSigned(values['红'].image, 60);
    const literal = JSON.stringify(result); expect(literal).not.toMatch(/SECRET_|PRIVATE_SCRIPT/);
    for (const key of ['code_base', 'delivery_type', 'small_image']) expect(result.storeInfo).not.toHaveProperty(key);
    for (const key of ['routine_contact_type', 'store_func_status', 'store_self_mention', 'site_name', 'share_qrcode', 'product_poster_title']) expect(result).not.toHaveProperty(key);
    const collection = f.queries.find(q => q.sql.includes('from "user_relation"') && q.params.includes('collect'))!;
    expect(collection.params).toEqual([uid, 70, 'collect', 'product', 1]);
    const buy = f.queries.find(q => q.sql.includes('from "store_order"'))!;
    expect(buy.params.slice(0, 8)).toEqual([uid, 1, 20, 0, -1, 1, 0, 0]);
    expect(buy.sql).toContain('COALESCE(SUM(');
    const labels = f.queries.find(q => q.sql.includes('from "store_product_label"'))!;
    expect(labels.sql).toMatch(/order by .*"sort" desc, .*"id" asc/i);
    const slots = f.queries.find(q => q.sql.includes('from "store_seckill_time"'))!;
    expect(slots.params.slice(0, -1)).toEqual([1, 8, 9]);
    expect(f.queries.some(q => /from "system_config"|^\s*(?:insert|update|delete)\b/i.test(q.sql))).toBe(false);
  });

  it('uses base dimensions only when activity dimensions are absent; preserves empty value list and missing parent', async () => {
    const f = fixture({ noActivityAttrs: true, values: [], parent: null, actual: { activityId: 0, quota: -1, quotaShow: 0 }, noReplies: true });
    const result = await renderSeckillDefaultDetailData('test-app-key', await f.read());
    expect(result).toMatchObject({ storeInfo: { activity: [], stock: 0, percent: 100, status: 1, last_time: 0 }, productAttr: [{ id: 2, product_id: 70, attr_values: ['红', '蓝'] }],
      productValue: [], reply: [], replyChance: 0, replyCount: 0 });
    expect(f.queries.some(q => q.sql.includes('from "store_product_reply"') || q.sql.includes('from "store_seckill_time"'))).toBe(false);
  });

  it('does not invent a conditional VIP display price or flatten deliberate PHP list keys into an object', async () => {
    const f = fixture({ baseVip: 1, values: [sku(3, 20, 1, '0', 3, '4.00'), sku(4, 20, 1, '1', 5, '6.00')] });
    const result = await renderSeckillDefaultDetailData('test-app-key', await f.read());
    expect(result.productValue).toEqual([expect.objectContaining({ suk: '0' }), expect.objectContaining({ suk: '1' })]);
    for (const row of result.productValue as Record<string, unknown>[]) expect(row).not.toHaveProperty('vip_price');
  });

  it('integrates actual source-specific VIP right and thumbnail branches without another read after the snapshot', async () => {
    const value = sku(3, 20, 1, '红', 3, '4.00');
    value[15] = '3.25';
    const f = fixture({ baseVip: 1, values: [value], vip: { config: { memberCardStatus: 1, svipPriceStatus: 1 },
      right: { kind: 'fresh-active-right-list' } } });
    const data = await f.read(), before = f.queries.length;
    expect(f.queries.find(q => q.sql.includes('from "member_right"'))?.params).toEqual(['vip_price', 1, 1]);
    const disabled = await renderSeckillDefaultDetailData('test-app-key', data, { config: { imageThumbStatus: 0 } });
    expect(disabled.storeInfo).toHaveProperty('small_image', disabled.storeInfo.image);
    const normal = (disabled.productValue as Record<string, { image: string; small_image: string; vip_price: string }>)['红'];
    expect(normal.small_image).toBe(normal.image); expect(normal.vip_price).toBe('3.25');
    const resized = await renderSeckillDefaultDetailData('test-app-key', data, { config: { imageThumbStatus: 1,
      thumbSmallWidth: 160, thumbSmallHeight: 120, imageWatermarkStatus: 0 }, coverSourceHasQuestion: false, legacyUnchangedReferences: ['/cover.png'] });
    const small = (resized.productValue as Record<string, { small_image: string }>)['红'].small_image;
    expect(new URL(small, 'https://fixture.invalid').searchParams.get('variant')).toBe('mid');
    expect(f.queries).toHaveLength(before);
  });

  it('projects all six top-level config fields only from an admitted complete batch frame', async () => {
    const row = (value: string) => ({ exists: true, value });
    const f = fixture({ configFrame: { site_url: row('"https://shop.example"'), routine_contact_type: row('"1"'),
      site_name: row('"商店"'), share_qrcode: row('true'), store_self_mention: row('"2abc"'), store_func_status: row('1'),
      product_poster_title: { exists: false, value: '' } }, actual: { addTime: 0 } });
    const data = await f.read();
    expect(data.configProjection).toMatchObject({ siteUrl:'https://shop.example', shareQrcodeTruthy:true });
    const result = await renderSeckillDefaultDetailData('test-app-key', data);
    expect(result).toMatchObject({ routine_contact_type:'1', site_name:'商店', share_qrcode:true, store_func_status:1,
      store_self_mention:2, product_poster_title:'', storeInfo:{ add_time:'' } });
    expect(result).not.toHaveProperty('site_url'); expect(result.storeInfo).not.toHaveProperty('delivery_type');
    expect(f.queries.some(q => /from "system_config"/i.test(q.sql))).toBe(false);
  });

  it('uses the request display slot independently of child/parent schedule dates', async () => {
    const f = fixture({ requestTimeId: 6 });
    const result = await renderSeckillDefaultDetailData('test-app-key', await f.read());
    expect(result.storeInfo).toMatchObject({ status: 2, last_time: 0, time_id: { '0': 8, '2': 9 } });
    expect(f.queries.find(q => q.sql.includes('from "store_seckill_time"'))!.params.slice(0, -1)).toEqual([1, 6]);
  });

  it('fails closed for inconsistent persisted ownership before other reads', async () => {
    const f = fixture({ wrongOwner: true });
    await expect(f.read()).rejects.toThrow('归属异常');
    expect(f.queries).toHaveLength(1);
  });

  it('rejects ambiguous persisted catalog references rather than casting them into another owner', async () => {
    const f = fixture({ actual: { storeLabelId: '7x,6' } });
    await expect(f.read()).rejects.toThrow('目录引用无效');
    expect(f.queries).toHaveLength(1);
  });
});
