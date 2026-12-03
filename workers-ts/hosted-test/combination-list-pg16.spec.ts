import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { combinationList } from '../src/controllers/api/v1/UserActivityController';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Container;
let db: DbClient['$client'];
beforeAll(async () => { container = await openHostedQrDatabase(); db = container.db.$client; });
beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider I/O in hosted catalogue')); });
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { await db?.end({ timeout:5 }); });

describe('registered combination catalogue list on hosted PostgreSQL 16', () => {
  it('joins exact base prices and visible brand, filtering missing/deleted products and inactive dates before pagination', async () => {
    const key = randomUUID();
    const [visibleBrand] = await db`INSERT INTO public.store_brand (brand_name,is_show,is_del)
      VALUES ('可见拼团品牌',1,0) RETURNING id`;
    const [hiddenBrand] = await db`INSERT INTO public.store_brand (brand_name,is_show,is_del)
      VALUES ('隐藏拼团品牌',0,0) RETURNING id`;
    const [a] = await db`INSERT INTO public.store_product (store_name,price,ot_price,brand_id,is_del,is_show)
      VALUES (${key},12.34,99.99,${visibleBrand.id},0,1) RETURNING id`;
    // PHP's list gates deletion, not the separate base-product sale visibility.
    const [b] = await db`INSERT INTO public.store_product (store_name,price,ot_price,brand_id,is_del,is_show)
      VALUES (${key+'hidden'},17.89,23.45,${hiddenBrand.id},0,0) RETURNING id`;
    const [deleted] = await db`INSERT INTO public.store_product (store_name,price,ot_price,is_del)
      VALUES (${key+'deleted'},3.00,4.00,1) RETURNING id`;
    const now = new Date(Date.now() - 5_000);
    const start = new Date(now.getTime()-3600_000), stop = new Date(now.getTime()+3600_000);
    async function add(productId: number, label: string, sort: number, from: Date | null, until: Date | null,
      isShow=1, isDel=0, status=1, quota=4) {
      const [row] = await db`INSERT INTO public.store_combination
        (product_id,store_name,sort,start_time,stop_time,is_show,is_del,status,quota,quota_show,stock,price,ot_price,image,people)
        VALUES (${productId},${label},${sort},${from?.toISOString() ?? null},${until?.toISOString() ?? null},${isShow},${isDel},${status},${quota},10,3,5.67,444.44,'/static/combination.png',3)
        RETURNING id`;
      return row.id as number;
    }
    const first = await add(a.id,'第一活动',100,start,stop);
    const second = await add(b.id,'第二活动',100,start,stop,1,0,1,11);
    const third = await add(a.id,'第三活动',99,start,stop);
    // Higher-sort disqualified rows cannot shorten the first page.
    await add(deleted.id,'已删除原商品',200,start,stop);
    await add(2147483646,'缺失原商品',200,start,stop);
    await add(a.id,'空开始',200,null,stop);
    await add(a.id,'空结束',200,start,null);
    await add(a.id,'未来活动',200,stop,new Date(stop.getTime()+1000));
    await add(a.id,'结束活动',200,new Date(start.getTime()-1000),start);
    await add(a.id,'隐藏活动',200,start,stop,0);
    await add(a.id,'删除活动',200,start,stop,1,1);
    await add(a.id,'停用活动',200,start,stop,1,0,0);

    const app = new Hono<{ Bindings:Env; Variables:AppVariables }>();
    app.use('*', async (c,next) => { c.set('container',container); await next(); });
    app.get('/api/combination/list', combinationList);
    async function page(n:number) {
      const response=await app.request('/api/combination/list?page='+n+'&limit=2',{},{} as Env);
      expect(response.status).toBe(200);
      const body=await response.json<{status:number;data:Array<Record<string,unknown>>}>();
      expect(body.status).toBe(200);
      return body.data;
    }
    expect(await page(1)).toEqual([
      { id:second,title:'第二活动',image:'/static/combination.png',price:5.67,product_id:b.id,people:3,
        quota:11,quota_show:10,stock:3,product_price:17.89,ot_price:23.45,pink_count:0,brand_name:'' },
      { id:first,title:'第一活动',image:'/static/combination.png',price:5.67,product_id:a.id,people:3,
        quota:4,quota_show:10,stock:3,product_price:12.34,ot_price:99.99,pink_count:6,brand_name:'可见拼团品牌' },
    ]);
    expect((await page(2)).map(row=>row.id)).toEqual([third]);
    expect(await page(3)).toEqual([]);
    // Both date comparisons include their persisted endpoint, using one clock.
    const tie = await add(a.id,'同一时刻边界',300,now,now);
    expect((await container.storeCombinationDao.list(1,1,now)).map(row=>row.id)).toEqual([tie]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
