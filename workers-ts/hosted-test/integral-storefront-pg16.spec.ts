import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { v1Routes } from '../src/routes/v1/index';
import { errorHandler } from '../src/middleware/error';
import { createToken, md5 } from '../src/utils/jwt';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Container;
let db: DbClient['$client'];
beforeAll(async () => { container = await openHostedQrDatabase(); db = container.db.$client; });
beforeEach(() => { vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No outbound I/O for points catalogue')); });
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); });
afterAll(async () => { await db?.end({ timeout:5 }); });

describe('registered integral storefront on disposable PostgreSQL 16', () => {
  it('selects visible brands and admitted covers with exact legacy filters, recommendation and signed-member points', async () => {
    const key=randomUUID(), env={APP_KEY:key} as Env;
    const [visible]=await db`INSERT INTO public.store_brand (brand_name,is_show,is_del) VALUES ('积分可见品牌',1,0) RETURNING id`;
    const [hidden]=await db`INSERT INTO public.store_brand (brand_name,is_show,is_del) VALUES ('积分隐藏品牌',0,0) RETURNING id`;
    const [deleted]=await db`INSERT INTO public.store_brand (brand_name,is_show,is_del) VALUES ('积分删除品牌',1,1) RETURNING id`;
    async function product(name:string,brand:number,isDel=0,isShow=1) {
      const [row]=await db`INSERT INTO public.store_product (store_name,brand_id,is_del,is_show)
        VALUES (${key+name},${brand},${isDel},${isShow}) RETURNING id`;
      return row.id as number;
    }
    const p1=await product('a',visible.id,0,0),p2=await product('b',hidden.id),p3=await product('c',deleted.id);
    const p4=await product('d',2147483646),pBad=await product('e',visible.id,1);
    const [foreign]=await db`INSERT INTO public.system_attachment (type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (4,999,1,1,8,'attachments/supplier/999/integral.png','image/png') RETURNING att_id`;
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+foreign.att_id} WHERE att_id=${foreign.att_id}`;
    const [platform]=await db`INSERT INTO public.system_attachment (type,relation_id,module_type,file_type,image_type,name,att_type)
      VALUES (1,0,1,1,8,'attachments/admin/1/integral.png','image/png') RETURNING att_id`;
    await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+platform.att_id} WHERE att_id=${platform.att_id}`;
    async function activity(productId:number,name:string,integral:number,price:number,sales:number,sort:number,image:string,host=0,show=1,del=0,status=1) {
      const [row]=await db`INSERT INTO public.store_integral
        (product_id,store_name,integral,price,sales,sort,image,is_host,is_show,is_del,status,stock)
        VALUES (${productId},${name},${integral},${price},${sales},${sort},${image},${host},${show},${del},${status},8) RETURNING id`;
      return row.id as number;
    }
    const a=await activity(p1,'积分商品甲',50,1.5,2,20,'/static/integral.png',1);
    const b=await activity(p2,'积分商品乙',50,3,10,20,'/api/assets/'+foreign.att_id);
    const c=await activity(p3,'积分商品丙',90,0,5,15,'/api/assets/'+platform.att_id,1);
    const d=await activity(p4,'积分商品丁',120,0,0,10,'');
    await activity(pBad,'删除原商品',50,1,100,999,'',1);
    await activity(2147483645,'缺失原商品',50,1,100,999,'',1);
    await activity(p1,'隐藏活动',50,1,100,999,'',1,0);
    await activity(p1,'删除活动',50,1,100,999,'',1,1,1);
    await activity(p1,'停用活动',50,1,100,999,'',1,1,0,0);
    await db`INSERT INTO public.category ("group",name,integral_min,integral_max,sort,is_show)
      VALUES (5,'低积分',0,100,20,1),(5,'高积分',101,500,10,1),(5,'隐藏区间',501,900,100,0),(4,'其他分类',0,100,100,1)`;
    const [group]=await db`INSERT INTO public.system_group (config_name) VALUES ('integral_shop_banner') RETURNING id`;
    await db`INSERT INTO public.system_group_data (gid,value,sort,status)
      VALUES (${group.id},${JSON.stringify({img:{value:'/static/integral-banner.png'},comment:{value:'积分活动'},link:{value:'/pages/user/integral'}})},10,1)`;
    const [member]=await db`INSERT INTO public."user" (account,pwd,integral,status)
      VALUES (${key.slice(0,26)+'-a'},'synthetic-pwd',321,1) RETURNING uid,pwd`;
    const [other]=await db`INSERT INTO public."user" (account,pwd,integral,status)
      VALUES (${key.slice(0,26)+'-b'},'other-pwd',987,1) RETURNING uid,pwd`;
    async function token(row:{uid:number;pwd:string}) {return (await createToken(row.uid,'api',md5(row.pwd),key)).token;}
    const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
    app.use('*',async(c,next)=>{c.set('container',container);await next();});
    app.onError(errorHandler);app.route('/api',v1Routes);
    async function read(path:string,auth='') {
      const response=await app.request('/api/store_integral/'+path,{headers:auth?{Authorization:auth}:{}},env);
      expect(response.status).toBe(200);
      const raw=await response.json() as {status:number;data:any};
      expect(raw.status).toBe(200);return {data:raw.data,cache:response.headers.get('cache-control')};
    }
    const p=(await read('list?range=0-100&priceOrder=desc&page=1&limit=2')).data;
    expect(p).toEqual([
      {id:b,product_id:p2,image:'',title:'积分商品乙',integral:50,price:3,sales:10,stock:8,brand_name:''},
      {id:a,product_id:p1,image:'/static/integral.png',title:'积分商品甲',integral:50,price:1.5,sales:2,stock:8,brand_name:'积分可见品牌'},
    ]);
    const second=(await read('list?range=0-100&priceOrder=desc&page=2&limit=2')).data;
    expect(second).toEqual([expect.objectContaining({id:c,brand_name:'',image:expect.stringMatching(new RegExp('^/api/assets/'+platform.att_id+'\\?expires=[0-9]+&signature='))})]);
    expect((await read('list?range=101-500')).data).toEqual([expect.objectContaining({id:d,brand_name:''})]);
    expect((await read('list?range=500-100')).data).toEqual([]);
    expect((await read('list?salesOrder=desc&limit=2')).data.map((row:{id:number})=>row.id)).toEqual([b,c]);
    expect((await read('list?store_name='+encodeURIComponent('积分商品甲'))).data.map((row:{id:number})=>row.id)).toEqual([a]);
    expect((await read('category')).data).toEqual([{label:'低积分',value:'0-100'},{label:'高积分',value:'101-500'}]);
    const firstHome=await read('index?uid='+other.uid+'&limit=2',await token(member as {uid:number;pwd:string}));
    expect(firstHome.cache).toBe('private, no-store');
    expect(firstHome.data.integral).toBe(321);expect(firstHome.data.list.map((row:{id:number})=>row.id)).toEqual([a,c]);
    expect(firstHome.data.banner).toEqual([expect.objectContaining({img:'/static/integral-banner.png',comment:'积分活动'})]);
    expect((await read('index?uid='+member.uid,await token(other as {uid:number;pwd:string}))).data.integral).toBe(987);
    expect((await read('index?uid='+member.uid)).data.integral).toBe(0);
    // Catalogue and personal points reads never reserve, debit or change stock.
    expect(await db`SELECT integral FROM public."user" WHERE uid IN (${member.uid},${other.uid}) ORDER BY uid`).toEqual([{integral:321},{integral:987}]);
    expect((await db`SELECT stock,sales FROM public.store_integral WHERE id=${a}`)[0]).toEqual({stock:8,sales:2});
    expect((await db`SELECT count(*)::int AS count FROM public.store_order WHERE uid IN (${member.uid},${other.uid})`)[0].count).toBe(0);
  });
});
