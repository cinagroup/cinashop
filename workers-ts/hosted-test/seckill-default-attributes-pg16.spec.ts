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
