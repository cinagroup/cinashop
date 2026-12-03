import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables,Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { storeCouponIssue } from '../src/models/schema';
import { v1Routes } from '../src/routes/v1';
import { v2Routes } from '../src/routes/v2';
import { createToken,md5 } from '../src/utils/jwt';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});

it('runs the actual coupon centre contract, exact scope/order/paging, member-only durable receipts and isolated grant readback',async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,stamp=Math.floor(Date.now()/1000);
  const provider=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected outbound I/O for local coupon'));
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next();});app.onError(errorHandler);
  app.route('/api/v2',v2Routes);app.route('/api',v1Routes);
  async function member(label:string){
    const [row]=await db`INSERT INTO public."user"(account,pwd,status,is_del) VALUES (${label+key.slice(-12)},'synthetic-coupon-centre',1,0) RETURNING uid,pwd`;
    return {uid:row.uid as number,token:(await createToken(row.uid,'api',md5(row.pwd),key)).token};
  }
  const owner=await member('centre-a'),other=await member('centre-b');
  const [asset]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
    VALUES (1,0,1,1,8,'attachments/admin/1/centre.png','image/png') RETURNING att_id`;
  const [foreign]=await db`INSERT INTO public.system_attachment(type,relation_id,module_type,file_type,image_type,name,att_type)
    VALUES (4,999,1,1,8,'attachments/supplier/999/centre.png','image/png') RETURNING att_id`;
  for(const row of [asset,foreign])await db`UPDATE public.system_attachment SET att_dir=${'/api/assets/'+row.att_id} WHERE att_id=${row.att_id}`;
  const [good]=await db`INSERT INTO public.store_product(store_name,image,price,is_show,is_del,is_verify,product_type,type,relation_id,pid)
    VALUES ('领券中心合法商品',${'/api/assets/'+asset.att_id},100,1,0,1,0,0,0,0) RETURNING id`;
  const [bad]=await db`INSERT INTO public.store_product(store_name,image,price,is_show,is_del,is_verify,product_type,type,relation_id,pid)
    VALUES ('领券中心非授权封面',${'/api/assets/'+foreign.att_id},100,1,0,1,0,0,0,0) RETURNING id`;
  type Issue=typeof storeCouponIssue.$inferInsert;
  const ids:number[]=[];
  async function issue(fields:Partial<Issue>){
    const [row]=await container.db.insert(storeCouponIssue).values({couponTitle:'中心'+ids.length,couponType:0,type:1,couponPrice:'5.00',
      useMinPrice:'0.00',remainCount:2,totalCount:2,receiveLimit:1,receiveType:1,category:1,appType:0,status:1,day:7,
      sort:2_000_000_000+ids.length,addTime:stamp+ids.length,...fields}).returning({id:storeCouponIssue.id});ids.push(row.id);return row.id;
  }
  const exp=new Date((stamp+3600)*1000);
  const general=await issue({couponPrice:'3.00',startTime:new Date((stamp-60)*1000),endTime:exp});
  const category=await issue({couponType:1,couponPrice:'2.00'});
  const product=await issue({couponType:2,legacyProductIds:String(good.id),couponPrice:'10.00',remainCount:1,totalCount:1,
    rule:`<p>完整规则<img src="/api/assets/${asset.att_id}" onerror="alert(1)"><img src="/api/assets/${foreign.att_id}"></p>`});
  const brand=await issue({couponType:3,type:2,couponPrice:'85.00',day:0,useStartTime:new Date((stamp-15)*1000),useEndTime:new Date((stamp+86400*10)*1000)});
  const deniedImage=await issue({couponType:2,legacyProductIds:String(bad.id),couponPrice:'12.00'});
  const disabled=await issue({couponType:2,legacyProductIds:String(good.id),couponPrice:'30.00',appType:1});
  const memberCoupon=await issue({category:2,couponPrice:'4.00'});
  const hidden=await issue({status:0,couponPrice:'40.00'});
  const expired=await issue({startTime:new Date((stamp-120)*1000),endTime:new Date((stamp-1)*1000)});
  const exhausted=await issue({remainCount:0});
  const [wallet]=await db`INSERT INTO public.store_coupon_user(uid,issue_coupon_id,status) VALUES (${owner.uid},${general},1) RETURNING id`;
  await db`INSERT INTO public.store_coupon_issue_user(uid,issue_coupon_id,add_time) VALUES (${owner.uid},${category},${stamp}),(${other.uid},${brand},${stamp})`;
  const projection=async()=>({
    issues:await db`SELECT id,remain_count FROM public.store_coupon_issue WHERE id=ANY(${db.array(ids)}::int[]) ORDER BY id`,
    wallet:await db`SELECT id,uid,issue_coupon_id,status FROM public.store_coupon_user WHERE issue_coupon_id=ANY(${db.array(ids)}::int[]) ORDER BY id`,
    logs:await db`SELECT * FROM public.store_coupon_issue_user WHERE issue_coupon_id=ANY(${db.array(ids)}::int[]) ORDER BY uid,issue_coupon_id,add_time`,
  });
  try {
  const before=await projection();
  type Item={id:number;scopeType:number;receivedCount:number;claimable:boolean;claimReason:string;benefitValue:string;sample:{id:number;image:string}|null;rule:string};
  type Page={uid:number;filter:string;sort:string;page:number;limit:number;total:number;items:Item[]};
  async function request(path:string,token='',opts:RequestInit={}){
    const response=await app.request(path,{...opts,headers:{...(token?{Authorization:'Bearer '+token}:{}),...opts.headers}},env);
    const body=await response.json<{status:number;data:any;msg:string}>();return {body,response};
  }
  async function page(filter='all',sort='default',index=1,limit=20,token=''){
    const {body,response}=await request(`/api/v2/coupons/center?type=${filter}&sort=${sort}&page=${index}&limit=${limit}`,token);
    expect(body.status,JSON.stringify(body)).toBe(200);expect(response.headers.get('cache-control')).toBe('private, no-store');return body.data as Page;
  }
  async function all(filter='all',sort='default',token=''){
    const first=await page(filter,sort,1,20,token),rows=[...first.items];
    for(let index=2;rows.length<first.total;index++){const next=await page(filter,sort,index,20,token);expect(next.total).toBe(first.total);rows.push(...next.items);}
    expect(new Set(rows.map(row=>row.id)).size).toBe(first.total);return rows;
  }
  const byId=(rows:Item[],id:number)=>rows.find(row=>row.id===id)!;
  const guest=await all();
  expect(guest.filter(row=>ids.includes(row.id)).map(row=>row.id)).toEqual([memberCoupon,disabled,deniedImage,brand,product,category,general]);
  expect(guest.some(row=>[hidden,expired,exhausted].includes(row.id))).toBe(false);
  expect(byId(guest,product)).toMatchObject({receivedCount:0,claimable:false,claimReason:'登录后领取',scopeType:2,benefitValue:'10.00',
    sample:{id:good.id,image:expect.stringMatching(new RegExp('^/api/assets/'+asset.att_id+'\\?expires=\\d+&signature='))}});
  expect(byId(guest,product).rule).toContain('/api/assets/'+asset.att_id+'?expires=');
  expect(byId(guest,product).rule).not.toContain('/api/assets/'+foreign.att_id);
  expect(byId(guest,product).rule).not.toContain('onerror');
  expect(byId(guest,deniedImage).sample).toEqual({id:bad.id,title:'领券中心非授权封面',image:''});
  expect((await page('2','default',1,2)).items.map(row=>row.id)).toEqual([disabled,deniedImage]);
  expect((await page('2','default',2,2)).items[0]?.id).toBe(product);
  for(const filter of ['0','1','2','3'])expect((await all(filter)).every(row=>row.scopeType===Number(filter))).toBe(true);
  expect((await all('-1')).map(row=>row.id)).toContain(general);
  const known=[general,category,product,brand,deniedImage,disabled,memberCoupon];
  expect((await all('all','latest-asc')).filter(row=>known.includes(row.id)).map(row=>row.id)).toEqual(known);
  expect((await all('all','latest-desc')).filter(row=>known.includes(row.id)).map(row=>row.id)).toEqual([...known].reverse());
  expect((await all('all','value-asc')).filter(row=>known.includes(row.id)).map(row=>row.id)).toEqual([category,general,memberCoupon,product,deniedImage,brand,disabled]);
  expect((await all('all','value-desc')).filter(row=>known.includes(row.id)).map(row=>row.id)).toEqual([disabled,brand,deniedImage,product,memberCoupon,general,category]);
  const a=await all('all','default',owner.token),b=await all('all','default',other.token);
  expect(byId(a,general)).toMatchObject({receivedCount:1,claimable:false,claimReason:'已领取'});
  expect(byId(a,category)).toMatchObject({receivedCount:1,claimable:false});
  expect(byId(b,general)).toMatchObject({receivedCount:0,claimable:true});
  expect(byId(b,category)).toMatchObject({receivedCount:0,claimable:true});
  expect(byId(b,brand)).toMatchObject({receivedCount:1,claimable:false});
  expect(byId(a,disabled)).toMatchObject({receivedCount:0,claimable:false,claimReason:'该优惠券不允许手动领取'});
  expect(byId(a,memberCoupon).claimable).toBe(false);
  async function receipt(id:number,token:string){
    const {body,response}=await request('/api/v2/coupons/center/'+id+'/receipt',token);
    expect(body.status,JSON.stringify(body)).toBe(200);expect(response.headers.get('cache-control')).toBe('private, no-store');return body.data;
  }
  expect(await receipt(general,owner.token)).toMatchObject({uid:owner.uid,couponId:general,receivedCount:1,latestCouponUserId:wallet.id});
  expect(await receipt(category,owner.token)).toMatchObject({uid:owner.uid,couponId:category,receivedCount:1,latestCouponUserId:null});
  expect(await receipt(general,other.token)).toMatchObject({uid:other.uid,couponId:general,receivedCount:0,latestCouponUserId:null});
  expect((await request('/api/v2/coupons/center/'+general+'/receipt')).body.status).not.toBe(200);
  for(const url of ['/api/v2/coupons/center?type=2&type=3','/api/v2/coupons/center?uid='+owner.uid,
    '/api/v2/coupons/center?sort=garbage','/api/v2/coupons/center?limit=21','/api/v2/coupons/center/'+general+'/receipt?uid='+owner.uid])
    expect((await request(url,other.token)).body.status).not.toBe(200);
  expect(await projection()).toEqual(before);
  const claimed=await request('/api/coupon/receive',owner.token,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:product})});
  expect(claimed.body.status,JSON.stringify(claimed.body)).toBe(200);
  expect((await all('2','default',owner.token)).find(row=>row.id===product)).toBeUndefined();
  expect(await receipt(product,owner.token)).toMatchObject({uid:owner.uid,couponId:product,receivedCount:1,latestCouponUserId:claimed.body.data.couponUserId});
  expect(await receipt(product,other.token)).toMatchObject({uid:other.uid,couponId:product,receivedCount:0,latestCouponUserId:null});
  const after=await projection();
  expect(after.issues.find(row=>row.id===product)?.remain_count).toBe(0);
  expect(after.wallet.length).toBe(before.wallet.length+1);
  expect(after.logs.length).toBe(before.logs.length+1);
  expect(provider).not.toHaveBeenCalled();
  } finally {
    // The other hosted compatibility specs share this disposable database;
    // remove only this case's synthetic issues and ownership rows.
    await db`DELETE FROM public.store_coupon_issue_user WHERE issue_coupon_id=ANY(${db.array(ids)}::int[])`;
    await db`DELETE FROM public.store_coupon_user WHERE issue_coupon_id=ANY(${db.array(ids)}::int[])`;
    await db`DELETE FROM public.store_coupon_issue WHERE id=ANY(${db.array(ids)}::int[])`;
    await db`DELETE FROM public.store_product WHERE id=ANY(${db.array([good.id,bad.id])}::int[])`;
    await db`DELETE FROM public.system_attachment WHERE att_id=ANY(${db.array([asset.att_id,foreign.att_id])}::int[])`;
    await db`DELETE FROM public."user" WHERE uid=ANY(${db.array([owner.uid,other.uid])}::int[])`;
  }
});
