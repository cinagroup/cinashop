import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables,Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { v1Routes } from '../src/routes/v1';
import { createToken, md5 } from '../src/utils/jwt';
import * as tokenCache from '../src/utils/cache';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{ container=await openHostedQrDatabase(); });
afterAll(async()=>{ vi.restoreAllMocks(); await container?.db.$client.end({timeout:5}); });

type Reference={version:1;owner_uid:number;refund_no:string;refund_id:number};

it('resolves actual synthetic signed own refund business-number notice exactly, never numeric PK fallback, foreign/deleted/ambiguous read or write',async()=>{
  const db=container.db.$client,key=randomUUID(),prefix=key.slice(0,18),env={APP_KEY:key} as Env;
  const outbound=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider IO for the refund reference fixture'));
  const clearToken=vi.spyOn(tokenCache,'clearToken');
  const users:number[]=[],orders:number[]=[],refunds:number[]=[];
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next()});app.onError(errorHandler);app.route('/api',v1Routes);
  async function member(){
    const [row]=await db`INSERT INTO public."user"(account,pwd,nickname,status) VALUES (${prefix+'-u'+users.length},'synthetic-reference-pwd','synthetic',1) RETURNING uid,pwd`;
    const uid=row.uid as number,pwd=String(row.pwd);users.push(uid);return {uid,pwd,token:(await createToken(uid,'api',md5(pwd),key)).token};
  }
  async function order(uid:number,deleted=0){
    const [row]=await db`INSERT INTO public.store_order(order_id,"unique",uid,pid,paid,is_del)
      VALUES (${prefix+'-o'+orders.length},${prefix+'-u'+orders.length},${uid},0,1,${deleted}) RETURNING id`;
    const id=row.id as number;orders.push(id);return id;
  }
  async function refund(uid:number,orderId:number,reference:string,deleted=0){
    const [row]=await db`INSERT INTO public.store_order_refund(uid,store_order_id,order_id,refund_type,is_del,refund_num,refund_price,refund_reason,remark,refund_phone)
      VALUES (${uid},${orderId},${reference},6,${deleted},1,0.11,'synthetic reason','synthetic operator mark','synthetic') RETURNING id`;
    const id=row.id as number;refunds.push(id);return id;
  }
  async function request(query:string,token='',headers?:Record<string,string>){
    const response=await app.request('/api/order/refund/reference'+query,{headers:headers??(token?{Authorization:'Bearer '+token}:{})},env);
    expect(response.headers.get('cache-control')).toBe('private, no-store');expect(response.headers.get('pragma')).toBe('no-cache');expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    return response.json<{status:number;msg:string;data:Reference|null}>();
  }
  async function expected(reference:string,actor:{uid:number;token:string},id:number){
    const value=await request('?refund_no='+reference,actor.token);
    expect(value.status).toBe(200);expect(value.data).toEqual({version:1,owner_uid:actor.uid,refund_no:reference,refund_id:id});
  }
  async function reject(query:string,token='',headers?:Record<string,string>){
    const value=await request(query,token,headers);expect(value.status).not.toBe(200);expect(value.data).toBeNull();return value;
  }
  async function snapshot(){
    return {
      users:await db`SELECT to_jsonb(t) AS row FROM public."user" t WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      orders:await db`SELECT to_jsonb(t) AS row FROM public.store_order t WHERE id=ANY(${db.array(orders)}::int[]) ORDER BY id`,
      refunds:await db`SELECT to_jsonb(t) AS row FROM public.store_order_refund t WHERE id=ANY(${db.array(refunds)}::int[]) ORDER BY id`,
    };
  }
  try {
    const a=await member(),b=await member(),ao=await order(a.uid),bo=await order(b.uid),deletedOrder=await order(a.uid,1);
    const reference=prefix+'-own',aRefund=await refund(a.uid,ao,reference),bRefund=await refund(b.uid,bo,reference);
    const pk=await refund(a.uid,ao,prefix+'-pk'),numeric=String(pk),numericRefund=await refund(a.uid,ao,numeric),noPkFallback=await refund(a.uid,ao,prefix+'-plain');
    const ambiguous=prefix+'-dup';await refund(a.uid,ao,ambiguous);await refund(a.uid,ao,ambiguous);
    const foreign=prefix+'-foreign';await refund(b.uid,bo,foreign);
    const removed=prefix+'-deleted';await refund(a.uid,ao,removed,1);
    const removedOrder=prefix+'-order-deleted';await refund(a.uid,deletedOrder,removedOrder);
    const mismatched=prefix+'-order-foreign';await refund(a.uid,bo,mismatched);
    const before=await snapshot();
    await expected(reference,a,aRefund);await expected(reference,b,bRefund);await expected(numeric,a,numericRefund);
    const missing=await reject('?refund_no='+prefix+'-missing',a.token);
    for(const wrong of [String(noPkFallback),ambiguous,foreign,removed,removedOrder,mismatched,reference.toUpperCase()]){
      const unavailable=await reject('?refund_no='+wrong,a.token);expect(unavailable).toEqual(missing);
    }
    for(const q of ['','?refund_no='+reference+'&uid='+b.uid,'?refund_no='+reference+'&refund_no='+foreign,'?refund_no=%'+reference.charCodeAt(0).toString(16)+reference.slice(1),'?refund_no='+reference+'%0A','?refund_no='+reference+'&isReturen=1'])await reject(q,a.token);
    await reject('?refund_no='+reference);
    await reject('?refund_no='+reference,'invalid-token');
    await reject('?refund_no='+reference,'',{'Authorization':'Bearer '+a.token,'Authori-zation':'Bearer '+b.token});
    const stale=(await createToken(a.uid,'api',md5('synthetic old password'),key)).token;
    await reject('?refund_no='+reference,stale);
    expect(await snapshot()).toEqual(before);
    // Authorization is revalidated after the exact read snapshot, so a
    // concurrent account change cannot publish old admitted reference data.
    const original=container.userDao.findForAuth.bind(container.userDao);let calls=0;
    const revoke=vi.spyOn(container.userDao,'findForAuth').mockImplementation(async(uid)=>{
      if(uid===a.uid&&++calls===3)await db`UPDATE public."user" SET pwd='synthetic-reference-revoked' WHERE uid=${a.uid}`;
      return original(uid);
    });
    try { await reject('?refund_no='+reference,a.token);expect(calls).toBe(3); }
    finally { revoke.mockRestore();await db`UPDATE public."user" SET pwd=${a.pwd} WHERE uid=${a.uid}`; }
    expect(await snapshot()).toEqual(before);expect(clearToken).not.toHaveBeenCalled();expect(outbound).not.toHaveBeenCalled();
  } finally {
    if(refunds.length)await db`DELETE FROM public.store_order_refund WHERE id=ANY(${db.array(refunds)}::int[])`;
    if(orders.length)await db`DELETE FROM public.store_order WHERE id=ANY(${db.array(orders)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();clearToken.mockRestore();
  }
});
