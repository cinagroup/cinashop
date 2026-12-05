import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { seckillDetail } from '../src/controllers/api/v1/UserActivityController';
import { authMiddleware } from '../src/middleware/auth';
import { errorHandler } from '../src/middleware/error';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Container;
let db: DbClient['$client'];
let designId: number;
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use('*', async (c, next) => { c.set('container', container); await next(); });
app.get('/api/seckill/detail/:id/:time?', authMiddleware({ force: false }), seckillDetail);
app.onError(errorHandler);

beforeAll(async () => {
  container = await openHostedQrDatabase();
  db = container.db.$client;
  const [design] = await db`INSERT INTO public.system_dise (template_name,type,value)
    VALUES ('product_detail',3,'{"showReply":0,"showService":[]}') RETURNING id`;
  designId = design.id;
});
afterAll(async () => {
  if (!db) return;
  try {
    if (designId) await db`DELETE FROM public.system_dise WHERE id=${designId}`;
  } finally { await db.end({ timeout: 5 }); }
});

async function storefront() {
  const [product] = await db`INSERT INTO public.store_product (store_name,is_verify) VALUES ('基础商品',1) RETURNING id`;
  // Keep the activity and product IDs distinct even when both serial sequences start at one.
  const [activity] = await db`INSERT INTO public.store_seckill (id,product_id,store_name,is_show,is_del,status)
    VALUES (1000000+nextval(pg_get_serial_sequence('public.store_seckill','id')),${product.id},'秒杀商品',1,0,1) RETURNING id`;
  return { activityId: Number(activity.id), productId: Number(product.id) };
}

function detail(id: number) {
  return app.request(`/api/seckill/detail/${id}?uid=99&product_id=999&productAttr=forged`, undefined, {} as Env);
}

describe('public seckill attribute dimensions on PostgreSQL 16', () => {
  it('returns the intersecting activity options with original order and multiplicity', async () => {
    const { activityId, productId } = await storefront();
    const [dimension] = await db`INSERT INTO public.store_product_attr (product_id,type,attr_name,attr_values)
      VALUES (${activityId},1,'颜色','红,蓝,红,绿') RETURNING id`;
    await db`INSERT INTO public.store_product_attr (product_id,type,attr_name,attr_values)
      VALUES (${productId},0,'基础属性','隐藏')`;
    await db`INSERT INTO public.store_product_attr_value (product_id,type,suk,"unique") VALUES
      (${activityId},1,'绿','attr263a'),(${activityId},1,'红','attr263b'),(${productId},0,'蓝','attr263c')`;
    const response = await detail(activityId);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await response.json<{ status: number; data: { uid: number; productAttr: unknown[] } }>();
    expect(body).toMatchObject({ status: 200, data: { uid: 0 } });
    expect(body.data.productAttr).toEqual([{ id: dimension.id, product_id: activityId, type: 1, attr_name: '颜色',
      attr_values: ['红','红','绿'], attr_value: [{ attr: '红', check: false }, { attr: '红', check: false }, { attr: '绿', check: false }] }]);
  });

  it('falls back to the base dimensions while using only activity SKU combinations', async () => {
    const { activityId, productId } = await storefront();
    const [dimension] = await db`INSERT INTO public.store_product_attr (product_id,type,attr_name,attr_values)
      VALUES (${productId},0,'尺码',' ,S,M,') RETURNING id`;
    await db`INSERT INTO public.store_product_attr_value (product_id,type,suk,"unique") VALUES
      (${productId},0,'S','attr263d'),(${activityId},1,'L','attr263e')`;
    const body = await (await detail(activityId)).json<{ status: number; data: { productAttr: unknown[] } }>();
    expect(body.status).toBe(200);
    expect(body.data.productAttr).toEqual([{ id: dimension.id, product_id: productId, type: 0, attr_name: '尺码',
      attr_values: [' ', 'S', 'M', ''], attr_value: [
        { attr: ' ', check: false }, { attr: 'S', check: false }, { attr: 'M', check: false }, { attr: '', check: false },
      ] }]);
  });

  it('withholds existing dimensions when the source product becomes hidden', async () => {
    const { activityId, productId } = await storefront();
    await db`INSERT INTO public.store_product_attr (product_id,type,attr_name,attr_values)
      VALUES (${activityId},1,'内部属性','不公开')`;
    await db`UPDATE public.store_product SET is_show=0 WHERE id=${productId}`;
    const response = await detail(activityId);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ status: 404, msg: '秒杀商品不存在或不可见', data: null });
  });
});

/** Both readers run through the real anonymous auth middleware and current HTTP
 * entrypoint against the disposable PG16 database. No mock counts/DAO. */
describe('public seckill source reply counts and BCMath-compatible wire types on PostgreSQL 16', () => {
  const reviewDesign = (showReply: 0 | 1) => db`UPDATE public.system_dise
    SET value=${JSON.stringify({ showReply, replyNum: 1, showService: [] })} WHERE id=${designId}`;

  async function rating(activityId: number, replyCount: number, replyChance: string | number, enabled: 0 | 1 = 1) {
    const response = await detail(activityId);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const raw = await response.text();
    const body = JSON.parse(raw) as { status: number; data: { uid: number; replyCount: number; replyChance: string | number;
      reply: { id: number; product_id: number; comment: string }[]; product_detail_design: { configured: boolean; value: { showReply: number; replyNum: number } } } };
    expect(body, raw).toMatchObject({ status: 200, data: { uid: 0, replyCount, replyChance,
      product_detail_design: { configured: true, value: { showReply: enabled, replyNum: 1 } } } });
    // Assert the actual JSON token too, not merely a converted consumer value.
    expect(raw).toContain(`"replyChance":${JSON.stringify(replyChance)}`);
    expect(raw).toContain(`"replyCount":${replyCount}`);
    return body.data.reply;
  }

  it('counts only the requested base product’s published live replies, independently of the list limit', async () => {
    const main = await storefront(), other = await storefront();
    try {
      await reviewDesign(1);
      // For each of the 71 non-good reviews exactly one of the three relevant
      // scores is below five, independently challenging each aggregate leg.
      await db`INSERT INTO public.store_product_reply
        (product_id,"unique",nickname,comment,product_score,service_score,delivery_score,logistics_score,status,is_del,add_time)
        SELECT ${main.productId}, 'r264-'||g, '公开顾客', '公开评价-'||g,
          CASE WHEN g>29 AND g%3=0 THEN 4 ELSE 5 END,
          CASE WHEN g>29 AND g%3=1 THEN 4 ELSE 5 END,
          CASE WHEN g>29 AND g%3=2 THEN 4 ELSE 5 END,
          5,1,0,g FROM generate_series(1,100) AS rows(g)`;
      // Put omitted rows ahead of the entire real list; they would alter the
      // count, rate AND returned row if any identity/moderation predicate fell.
      await db`INSERT INTO public.store_product_reply
        (product_id,"unique",nickname,comment,product_score,service_score,delivery_score,status,is_del,top,add_time) VALUES
        (${main.productId},'r264-deleted','未公开','DELETED_REVIEW',5,5,5,1,1,1,101),
        (${main.productId},'r264-pending','未公开','UNAPPROVED_REVIEW',5,5,5,0,0,1,102),
        (${main.activityId},'r264-activity','未公开','ACTIVITY_ID_REVIEW',5,5,5,1,0,1,103),
        (${other.productId},'r264-other','另一顾客','OTHER_PRODUCT_REVIEW',5,5,5,1,0,1,104)`;
      const mainReply = await rating(main.activityId,100,'29');
      expect(mainReply).toEqual([expect.objectContaining({ product_id: main.productId, comment: '公开评价-100' })]);
      expect(await rating(other.activityId,1,'100')).toEqual([
        expect.objectContaining({ product_id: other.productId, comment: 'OTHER_PRODUCT_REVIEW' }),
      ]);

      await db`UPDATE public.store_product_reply SET product_score=4
        WHERE product_id=${main.productId} AND status=1 AND is_del=0`;
      expect(await rating(main.activityId,100,0)).toHaveLength(1);

      // A positive numerator that truncates to zero must still be a string.
      await db`UPDATE public.store_product_reply SET product_score=5,service_score=5,delivery_score=5
        WHERE product_id=${main.productId} AND "unique"='r264-1'`;
      await db`INSERT INTO public.store_product_reply
        (product_id,"unique",nickname,comment,product_score,status,is_del,add_time)
        VALUES (${main.productId},'r264-101','公开顾客','公开评价-101',4,1,0,105)`;
      expect(await rating(main.activityId,101,'0')).toHaveLength(1);

      // Active-but-empty results must not publish existing pending/deleted rows.
      await db`UPDATE public.store_product_reply SET status=0 WHERE product_id=${main.productId} AND status=1 AND is_del=0`;
      expect(await rating(main.activityId,0,100)).toEqual([]);

      // Restore physical reviews without restoring moderation-excluded decoys;
      // disabling the actual saved DIY config suppresses both list and totals.
      await db`UPDATE public.store_product_reply SET status=1
        WHERE product_id=${main.productId} AND comment LIKE '公开评价-%' AND is_del=0`;
      await reviewDesign(0);
      expect(await rating(main.activityId,0,0,0)).toEqual([]);
      const [persisted] = await db`SELECT count(*)::integer AS total FROM public.store_product_reply
        WHERE product_id=${main.productId} AND status=1 AND is_del=0`;
      expect(persisted.total).toBe(101);
    } finally {
      await reviewDesign(0);
      await db`DELETE FROM public.store_product_reply WHERE product_id IN (${main.productId},${main.activityId},${other.productId})`;
    }
  });
});
