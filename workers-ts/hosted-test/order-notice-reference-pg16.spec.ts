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
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});

type Kind='order'|'membership';
type Reference={version:1;owner_uid:number;order_no:string;kind:Kind};

it('actual synthetic signed shopper order notice resolves exact goods or paid membership domain, rejects foreign/deleted/ambiguous and all fallback without writes',async()=>{
  const db=container.db.$client,key=randomUUID(),prefix=key.slice(0,16),env={APP_KEY:key} as Env;
  const outbound=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider IO for order notice reference fixture'));
  const clearToken=vi.spyOn(tokenCache,'clearToken');
  const users:number[]=[],orders:number[]=[],other:number[]=[],recharges:number[]=[],integrals:number[]=[],refunds:number[]=[];
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next()});app.onError(errorHandler);app.route('/api',v1Routes);
  async function member(){
    const [row]=await db`INSERT INTO public."user"(account,pwd,nickname,status) VALUES (${prefix+'-u'+users.length},'synthetic-order-notice-pwd','synthetic',1) RETURNING uid,pwd`;
    const uid=row.uid as number,pwd=String(row.pwd);users.push(uid);return {uid,pwd,token:(await createToken(uid,'api',md5(pwd),key)).token};
  }
  async function order(uid:number,reference:string,deleted=0,systemDeleted=0,unique=prefix+'-uk'+orders.length){
    const [row]=await db`INSERT INTO public.store_order(order_id,"unique",uid,pid,paid,is_del,is_system_del)
      VALUES (${reference},${unique},${uid},0,1,${deleted},${systemDeleted}) RETURNING id`;
    const id=row.id as number;orders.push(id);return id;
  }
  async function membership(uid:number,reference:string,type=1,paid=1,deleted=0){
    const [row]=await db`INSERT INTO public.other_order(order_id,uid,type,paid,is_del) VALUES (${reference},${uid},${type},${paid},${deleted}) RETURNING id`;
    other.push(row.id as number);
  }
  async function recharge(uid:number,reference:string){
    const [row]=await db`INSERT INTO public.user_recharge(order_id,uid,paid) VALUES (${reference},${uid},1) RETURNING id`;
    recharges.push(row.id as number);
  }
  async function integral(uid:number,reference:string){
    const [row]=await db`INSERT INTO public.store_integral_order(order_id,uid,"unique",paid) VALUES (${reference},${uid},${'N'+integrals.length},1) RETURNING id`;
    integrals.push(row.id as number);
  }
  async function refund(uid:number,orderId:number,reference:string){
    const [row]=await db`INSERT INTO public.store_order_refund(uid,store_order_id,order_id,refund_type,is_del,refund_num,refund_price)
      VALUES (${uid},${orderId},${reference},6,0,1,0.11) RETURNING id`;refunds.push(row.id as number);
  }
  async function request(query:string,token='',headers?:Record<string,string>){
    const response=await app.request('/api/order/notice/reference'+query,{headers:headers??(token?{Authorization:'Bearer '+token}:{})},env);
    expect(response.headers.get('cache-control')).toBe('private, no-store');expect(response.headers.get('pragma')).toBe('no-cache');expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    return response.json<{status:number;msg:string;data:Reference|null}>();
  }
  async function expected(reference:string,actor:{uid:number;token:string},kind:Kind){
    const value=await request('?order_no='+reference,actor.token);expect(value.status).toBe(200);
    expect(value.data).toEqual({version:1,owner_uid:actor.uid,order_no:reference,kind});
  }
  async function reject(query:string,token='',headers?:Record<string,string>){
    const value=await request(query,token,headers);expect(value.status).not.toBe(200);expect(value.data).toBeNull();return value;
  }
  async function snapshot(){
    return {
      users:await db`SELECT to_jsonb(t) AS row FROM public."user" t WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      orders:await db`SELECT to_jsonb(t) AS row FROM public.store_order t WHERE id=ANY(${db.array(orders)}::int[]) ORDER BY id`,
      other:await db`SELECT to_jsonb(t) AS row FROM public.other_order t WHERE id=ANY(${db.array(other)}::int[]) ORDER BY id`,
      recharges:await db`SELECT to_jsonb(t) AS row FROM public.user_recharge t WHERE id=ANY(${db.array(recharges)}::int[]) ORDER BY id`,
      integrals:await db`SELECT to_jsonb(t) AS row FROM public.store_integral_order t WHERE id=ANY(${db.array(integrals)}::int[]) ORDER BY id`,
      refunds:await db`SELECT to_jsonb(t) AS row FROM public.store_order_refund t WHERE id=ANY(${db.array(refunds)}::int[]) ORDER BY id`,
    };
  }
  try{
    const a=await member(),b=await member(),goodsNo='hy'+prefix+'-goods',memberNo='wx'+prefix+'-member',freeNo=prefix+'-free';
    const owned=await order(a.uid,goodsNo);
    // Same literal business number for a different account's distinct domain
    // is neither a conflict nor evidence for the current shopper's kind.
    await membership(b.uid,goodsNo);await membership(a.uid,memberNo);await membership(a.uid,freeNo,0);
    const foreign=prefix+'-foreign';await order(b.uid,foreign);
    const del=prefix+'-deleted',sysdel=prefix+'-sysdel',unique=prefix+'-checkout';
    const noFallback=await order(a.uid,prefix+'-physical',0,0,unique);
    // A numeric-looking order business reference must be matched as text,
    // never choose the physical order with that number.
    const numeric='0'+String(owned);await order(a.uid,numeric);
    await order(a.uid,del,1);await order(a.uid,sysdel,0,1);
    const unpaid=prefix+'-unpaid',deletedMember=prefix+'-memberdel',drawn=prefix+'-draw',duplicate=prefix+'-memberdup';
    await membership(a.uid,unpaid,1,0);await membership(a.uid,deletedMember,1,1,1);await membership(a.uid,drawn,2);
    await membership(a.uid,duplicate);await membership(a.uid,duplicate);
    const mixed=prefix+'-mixed',mixedDel=prefix+'-mixdel',mixedDraw=prefix+'-mixdraw';
    await order(a.uid,mixed);await membership(a.uid,mixed);await order(a.uid,mixedDel);await membership(a.uid,mixedDel,1,1,1);
    await order(a.uid,mixedDraw);await membership(a.uid,mixedDraw,2);
    const rechargeNo=prefix+'-recharge',integralNo=prefix+'-integral',refundNo=prefix+'-refund';
    await recharge(a.uid,rechargeNo);await integral(a.uid,integralNo);await refund(a.uid,owned,refundNo);
    const mixedRecharge=prefix+'-mixrecharge',mixedIntegral=prefix+'-mixintegral',mixedRefund=prefix+'-mixrefund';
    await membership(a.uid,mixedRecharge);await recharge(a.uid,mixedRecharge);await order(a.uid,mixedIntegral);await integral(a.uid,mixedIntegral);
    await order(a.uid,mixedRefund);await refund(a.uid,owned,mixedRefund);
    const before=await snapshot();
    await expected(goodsNo,a,'order');await expected(goodsNo,b,'membership');await expected(memberNo,a,'membership');
    await expected(freeNo,a,'membership');await expected(numeric,a,'order');
    const missing=await reject('?order_no='+prefix+'-missing',a.token);
    for(const wrong of [foreign,String(noFallback),unique,del,sysdel,unpaid,deletedMember,drawn,duplicate,mixed,mixedDel,mixedDraw,
      rechargeNo,integralNo,refundNo,mixedRecharge,mixedIntegral,mixedRefund,goodsNo.toUpperCase()])
      expect(await reject('?order_no='+wrong,a.token)).toEqual(missing);
    expect(await reject('?order_no='+memberNo,b.token)).toEqual(missing);
    for(const q of ['', '?order_no='+goodsNo+'&uid='+b.uid,'?order_no='+goodsNo+'&order_no='+memberNo,
      '?order_no=%'+goodsNo.charCodeAt(0).toString(16)+goodsNo.slice(1),'?order_no='+goodsNo+'%0A','?order_id='+goodsNo])await reject(q,a.token);
    await reject('?order_no='+goodsNo);await reject('?order_no='+goodsNo,'invalid-token');
    await reject('?order_no='+goodsNo,'',{Authorization:'Bearer '+a.token,'Authori-zation':'Bearer '+b.token});
    const stale=(await createToken(a.uid,'api',md5('synthetic old password'),key)).token;await reject('?order_no='+goodsNo,stale);
    expect(await snapshot()).toEqual(before);
    const original=container.userDao.findForAuth.bind(container.userDao);let calls=0;
    const revoke=vi.spyOn(container.userDao,'findForAuth').mockImplementation(async(uid)=>{
      if(uid===a.uid&&++calls===3)await db`UPDATE public."user" SET pwd='synthetic-order-notice-revoked' WHERE uid=${a.uid}`;
      return original(uid);
    });
    try{await reject('?order_no='+goodsNo,a.token);expect(calls).toBe(3);}
    finally{revoke.mockRestore();await db`UPDATE public."user" SET pwd=${a.pwd} WHERE uid=${a.uid}`;}
    expect(await snapshot()).toEqual(before);expect(clearToken).not.toHaveBeenCalled();expect(outbound).not.toHaveBeenCalled();
  }finally{
    if(refunds.length)await db`DELETE FROM public.store_order_refund WHERE id=ANY(${db.array(refunds)}::int[])`;
    if(integrals.length)await db`DELETE FROM public.store_integral_order WHERE id=ANY(${db.array(integrals)}::int[])`;
    if(recharges.length)await db`DELETE FROM public.user_recharge WHERE id=ANY(${db.array(recharges)}::int[])`;
    if(other.length)await db`DELETE FROM public.other_order WHERE id=ANY(${db.array(other)}::int[])`;
    if(orders.length)await db`DELETE FROM public.store_order WHERE id=ANY(${db.array(orders)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();clearToken.mockRestore();
  }
});
