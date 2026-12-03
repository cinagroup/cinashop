import { createHmac } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it } from 'vitest';
import { systemAttachment } from '../src/models/schema/attachment';
import {
  readSeckillDefaultRecommendedReplies, renderSeckillDefaultRecommendedReplies,
} from '../src/services/activity/SeckillDefaultRecommendedReplies';

const now = new Date('2026-12-02T02:00:00Z'), seconds = now.valueOf() / 1000;
const config = { memberCardTruthy: true, memberLevelTruthy: true };
function source(id: number, uid: number, opts: { pics?: string; avatar?: string; add?: number; score?: number; comment?: string } = {}) {
  return [id, 70, uid, 0, 0, '顾客甲', opts.avatar ?? '', opts.comment ?? '0', '蓝色', opts.score ?? 4, 5, 5,
    opts.pics ?? '[]', '回复', '公开回复', 0, opts.add ?? seconds - 3600, 2, 'product', 3, 0, 1];
}
function platformAsset(id: number) {
  const record: Record<string, unknown> = { att_id: id, type: 1, file_type: 1, relation_id: 0, name: 'attachments/admin/1/public.png',
    att_dir: `/api/assets/${id}`, satt_dir: `/api/assets/${id}`, att_size: '12', att_type: 'image/png', pid: 0, time: 1,
    image_type: 8, module_type: 1, real_name: '', scan_token: '' };
  return Object.values(getTableColumns(systemAttachment)).map(column => record[column.name]);
}
function buyerAsset(id: number, uid: number) {
  return [id, 3, uid, 3, 1, 8, `attachments/user/${uid}/review.png`, `/api/assets/${id}`, `/api/assets/${id}`, 'image/png'];
}
function fixture(options: { rows?: unknown[][]; total?: string; good?: string; inactive?: boolean; levelMissing?: boolean } = {}) {
  const rows = options.rows ?? [source(8, 21, { avatar: '/api/assets/60', pics: JSON.stringify(['/api/assets/61','/api/assets/62', '/x/../api/assets/63', '/attachments/user/21/raw.png']) }),
    source(7, 0, { avatar: '/api/assets/64', pics: '["/images/review.jpg"]', add: seconds, score: 5, comment: '评价' })];
  let inSnapshot = false;
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const db = drizzle(async (sql, params) => {
    expect(inSnapshot, 'query after snapshot ended').toBe(true);
    queries.push({ sql, params });
    if (/from "store_product_reply"/i.test(sql)) {
      if (/COUNT\(\*\)::text/i.test(sql)) return { rows: [[options.total ?? String(rows.length), options.good ?? '1']] };
      return { rows: rows.slice(0, Number(params.at(-1))) };
    }
    if (/from "user"/i.test(sql)) return { rows: options.inactive ? [] : [[21, 1, seconds + 1, 4]] };
    if (/from "system_user_level"/i.test(sql)) return { rows: options.levelMissing ? [] : [[4, 5]] };
    if (/from "system_attachment"/i.test(sql)) {
      if (sql.includes('"att_size"')) return { rows: params.includes(64) ? [platformAsset(64)] : [] };
      return { rows: [buyerAsset(60, 21), buyerAsset(61, 22), buyerAsset(62, 21)].filter(row => params.includes(row[0])) };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  async function read(overrides: Partial<Parameters<typeof readSeckillDefaultRecommendedReplies>[1]> = {}) {
    inSnapshot = true;
    try { return await readSeckillDefaultRecommendedReplies(db as never, { baseProductId: 70, enabled: true, replyNum: 2, now, config, ...overrides }); }
    finally { inSnapshot = false; }
  }
  return { read, queries };
}
function signed(ref: string, id: number) {
  const url = new URL(ref, 'https://example.invalid');
  expect(url.pathname).toBe(`/api/assets/${id}`);
  const expires = url.searchParams.get('expires');
  expect(url.searchParams.get('signature')).toBe(createHmac('sha256', 'app-key').update(`GET\n/api/assets/${id}\n${expires}`).digest('base64url'));
}

describe('default seckill source-specific recommended reply view', () => {
  it('reads actual source order and all-five counts from the same snapshot and source reviewer badges without a visitor query', async () => {
    const f = fixture({ total: '3', good: '1' });
    const read = await f.read();
    expect(read).toMatchObject({ replyCount: 3, replyChance: '33', reply: [
      { id: 8, product_id: 70, nickname: '顾***甲', comment: '此用户没有填写评价', sku: '蓝色', suk: '蓝色', star: '4',
        vip_status: 1, is_money_level: 1, level_name: 5, add_time: '1小时前', merchant_reply_time: '1970-01-01 08:00', avatar: '/api/assets/60',
        pics: ['', '/api/assets/62', '', ''] },
      { id: 7, vip_status: '', level_name: '', star: '5', add_time: null, avatar: '/api/assets/64', pics: ['/images/review.jpg'] },
    ] });
    expect(read.reply[0]).not.toHaveProperty('is_praise');
    for (const key of ['oid','unique','sku_unique','order_cart_info_id','community_sync_digest']) expect(read.reply[0]).not.toHaveProperty(key);
    const list = f.queries.find(q => q.sql.includes('order by'))!;
    expect(list.sql).toMatch(/order by "store_product_reply"\."add_time" desc, "store_product_reply"\."product_score" desc, "store_product_reply"\."service_score" desc/i);
    expect(list.params).toEqual([70, 0, 1, 2]);
    expect(list.sql).not.toContain('"top"'); expect(list.sql).not.toContain('"unique"');
    const count = f.queries.find(q => q.sql.includes('COUNT(*)'))!;
    expect(count.sql).toMatch(/"product_score"=5 AND .*"service_score"=5 AND .*"delivery_score"=5/i);
    expect(count.params).toEqual([70, 0, 1]);
    expect(f.queries.some(q => /user_relation|system_config/i.test(q.sql))).toBe(false);
    const before = f.queries.length;
    const rendered = await renderSeckillDefaultRecommendedReplies('app-key', read);
    expect(f.queries.length).toBe(before);
    signed(rendered.reply[0].avatar, 60); signed(rendered.reply[0].pics[1], 62); signed(rendered.reply[1].avatar, 64);
    expect(rendered.reply[0].pics[0]).toBe('');
  });

  it('keeps disabled and active-empty source branches distinct', async () => {
    const disabled = fixture();
    expect(await disabled.read({ enabled: false, config: undefined })).toEqual({ reply: [], replyChance: 0, replyCount: 0, pictureSourceQuestions: [] });
    expect(disabled.queries).toEqual([]);
    const activeEmpty = fixture({ rows: [], good: '0' });
    expect(await activeEmpty.read({ config: undefined })).toEqual({ reply: [], replyChance: 100, replyCount: 0, pictureSourceQuestions: [] });
    expect(activeEmpty.queries.length).toBe(2);
  });

  it('preserves numeric zero for no good review and rejects missing reviewer config', async () => {
    const f = fixture({ good: '0' });
    expect((await f.read()).replyChance).toBe(0);
    await expect(f.read({ config: undefined })).rejects.toThrow('秒杀推荐评价');
    const r = await f.read({ config: { memberCardTruthy: false, memberLevelTruthy: false } });
    expect(r.reply[0]).toMatchObject({ level_name: '', vip_status: 0 });
    expect(f.queries.filter(q => q.sql.includes('from "system_user_level"'))).toHaveLength(1);
    const inactive = await fixture({ inactive: true }).read();
    expect(inactive.reply[0]).toMatchObject({ vip_status: '', level_name: '' });
    expect(inactive.reply[0]).not.toHaveProperty('is_money_level');
  });

  it('rejects unsupported source counts, identity or pictures without truncating', async () => {
    await expect(fixture({ total:'1', good:'2' }).read()).rejects.toThrow('秒杀推荐评价');
    await expect(fixture({ total:'101' }).read({replyNum:0})).rejects.toThrow('秒杀推荐评价');
    await expect(fixture({ rows:[source(8, 21, { pics:'{"x":"/images/review.png"}'})] }).read()).rejects.toThrow('秒杀推荐评价');
    await expect(fixture({ rows:[source(8, 21), source(8, 21)] }).read()).rejects.toThrow('秒杀推荐评价');
  });

  it.each([['100','29','29'],['101','1','0']] as const)('uses exact PHP positive count rate (%s total, %s good)',async(total,good,chance)=>{
    expect(await fixture({total,good}).read()).toMatchObject({replyCount:Number(total),replyChance:chance});
  });

  it('handles future timestamps and the exact all-positive string rate, including 100', async () => {
    const f = fixture({ rows:[source(8, 21, { add: seconds+1, score: 5 })] });
    expect(await f.read()).toMatchObject({ replyCount: 1, replyChance: '100', reply:[{ add_time:'-1年前', star:'5' }] });
  });
});
