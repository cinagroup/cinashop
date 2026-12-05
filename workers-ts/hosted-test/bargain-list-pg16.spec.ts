import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { bargainList } from '../src/controllers/api/v1/UserActivityController';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Container;
let db: DbClient['$client'];
beforeAll(async () => { container = await openHostedQrDatabase(); db = container.db.$client; });
beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider I/O in hosted bargain catalogue')); });
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); });
afterAll(async () => { await db?.end({ timeout:5 }); });

describe('registered bargain catalogue on disposable PostgreSQL 16', () => {
  it('reads base brand and original price, scoped media and grouped initiator counts for the real active page', async () => {
    const key = randomUUID();
    const [visible] = await db`INSERT INTO public.store_brand (brand_name,is_show,is_del) VALUES ('可见砍价品牌',1,0) RETURNING id`;
    const [hidden] = await db`INSERT INTO public.store_brand (brand_name,is_show,is_del) VALUES ('隐藏砍价品牌',0,0) RETURNING id`;
    const [deleted] = await db`INSERT INTO public.store_brand (brand_name,is_show,is_del) VALUES ('删除砍价品牌',1,1) RETURNING id`;
    async function product(suffix:string, brand:number, old:number, isDel = 0, isShow = 1) {
      const [row] = await db`INSERT INTO public.store_product (store_name,brand_id,price,ot_price,is_del,is_show)
        VALUES (${key+suffix},${brand},12.30,${old},${isDel},${isShow}) RETURNING id`;
      return row.id as number;
    }
    const a = await product('a',visible.id,99.90,0,0);
    const b = await product('b',hidden.id,0);
    const c = await product('c',deleted.id,31.25);
    const d = await product('d',visible.id,5.00,1);
    const e = await product('e',2147483646,7.00);
    const [foreign] = await db`INSERT INTO public.system_attachment
      (type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (4,999,1,1,8,'attachments/supplier/999/bargain.png','image/png') RETURNING att_id`;
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+foreign.att_id} WHERE att_id=${foreign.att_id}`;
    const [platform] = await db`INSERT INTO public.system_attachment
      (type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (1,0,1,1,8,'attachments/admin/1/bargain.png','image/png') RETURNING att_id`;
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+platform.att_id} WHERE att_id=${platform.att_id}`;
    const start = new Date(Date.now()-3600_000).toISOString(), stop = new Date(Date.now()+3600_000).toISOString();
    async function activity(productId:number, name:string, sort:number, image:string, status=1, isDel=0, from:string|null=start) {
      const [row] = await db`INSERT INTO public.store_bargain
        (product_id,title,store_name,sort,start_time,stop_time,status,is_del,price,min_price,people,sales,stock,image,info)
        VALUES (${productId},${name},'备用名',${sort},${from},${stop},${status},${isDel},20.00,2.50,999,3,8,${image},'只读目录')
        RETURNING id`;
      return row.id as number;
    }
    const first = await activity(a,'可见品牌',100,'/static/bargain.png');
    const second = await activity(b,'隐藏品牌',100,'/api/assets/'+foreign.att_id);
    const third = await activity(c,'删除品牌',99,'/api/assets/'+platform.att_id);
    const fourth = await activity(e,'缺失品牌',98,'/static/bargain.png');
    await activity(d,'删除原商品',999,'');
    await activity(2147483646,'缺失原商品',999,'');
    await activity(a,'关闭活动',999,'',0);
    await activity(a,'删除活动',999,'',1,1);
    await activity(a,'空开始',999,'',1,0,null);
    await db`INSERT INTO public.store_bargain_user_help (uid,bargain_id,type)
      VALUES (11,${first},1),(11,${first},1),(12,${first},0),(13,${second},0),(14,${third},1),(14,${third},1)`;
    const app = new Hono<{ Bindings:Env; Variables:AppVariables }>();
    app.use('*', async (ctx,next) => { ctx.set('container',container); await next(); });
    app.get('/api/bargain/list', bargainList);
    async function page(n:number) {
      const response = await app.request('/api/bargain/list?page='+n+'&limit=2',{}, { APP_KEY: 'synthetic-hosted-bargain-media-key' } as Env);
      expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store');
      const body = await response.json<{status:number; data:Array<Record<string,unknown>>}>();
      expect(body.status).toBe(200); return body.data;
    }
    const p1 = await page(1);
    expect(p1).toEqual([
      { id:second,type:0,relation_id:0,product_id:b,product_type:0,price:20,min_price:2.5,ot_price:0,image:'',
        title:'隐藏品牌',info:'只读目录',sales:3,stock:8,people:0,brand_name:'' },
      { id:first,type:0,relation_id:0,product_id:a,product_type:0,price:20,min_price:2.5,ot_price:99.9,image:'/static/bargain.png',
        title:'可见品牌',info:'只读目录',sales:3,stock:8,people:2,brand_name:'可见砍价品牌' },
    ]);
    const p2 = await page(2);
    expect(p2).toEqual([
      expect.objectContaining({id:third,ot_price:31.25,people:2,brand_name:'',image:expect.stringMatching(new RegExp('^/api/assets/'+platform.att_id+'\\?expires=[0-9]+&signature='))}),
      expect.objectContaining({id:fourth,ot_price:7,people:0,brand_name:''}),
    ]);
    expect(await page(3)).toEqual([]);
    // The list never creates help evidence or adjusts activity inventory.
    expect((await db`SELECT count(*)::int AS count FROM public.store_bargain_user_help WHERE bargain_id IN (${first},${second},${third},${fourth})`)[0].count).toBe(6);
    expect((await db`SELECT stock,people FROM public.store_bargain WHERE id=${first}`)[0]).toEqual({stock:8,people:999});
  });
});
