import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll,beforeAll,expect,it,vi } from 'vitest';
import type { AppVariables,Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { v1Routes } from '../src/routes/v1';
import { v2Routes } from '../src/routes/v2';
import { createToken,md5 } from '../src/utils/jwt';
import * as tokenCache from '../src/utils/cache';
import { openHostedQrDatabase } from './qr-pg16-database';

let container:Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});

type Summary={version:1;owner_uid:number;now_money:string;credited_total:string;debited_total:string;balance_enabled:boolean;recharge_enabled:boolean};
type Row={id:number;pm:0|1;title:string;number:string;month:string;day:string;add_time:string;posted:boolean};
type History={version:1;owner_uid:number;type:0|1|2;page:number;limit:15;list:Row[];count:number};
type LegacyRow={id:number;uid:number;pm:number;type:string;title:string;number:string;mark:string;link_id:string;balance:string;time_key:string;refund_status?:string};
type LegacyList={list:LegacyRow[];count:number;time:string[]};

it('reads the real signed wallet overview and all/expense/credit bill pages, exact settled cents and month boundaries, without writes',async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env,stamp=1706716800;
  const outbound=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider I/O for wallet history'));
  const clearToken=vi.spyOn(tokenCache,'clearToken');
  const users:number[]=[],ledgers:number[]=[],configs:number[]=[],orders:number[]=[],refunds:number[]=[],recharges:number[]=[],cashFlows:number[]=[],levels:number[]=[];
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next()});
  app.onError(errorHandler);app.route('/api/v2',v2Routes);app.route('/api',v1Routes);
  async function member(name:string,money:string){
    const [row]=await db`INSERT INTO public."user"(account,pwd,nickname,phone,real_name,status,now_money,brokerage_price,is_money_level,level_status)
      VALUES (${key.slice(0,20)+'-'+users.length},'synthetic-wallet-pwd',${name},'13800000000','private-name',1,${money},543.21,1,1) RETURNING uid,pwd`;
    const uid=row.uid as number;users.push(uid);return {uid,pwd:String(row.pwd),token:(await createToken(uid,'api',md5(row.pwd),key)).token};
  }
  async function ledger(uid:number,type:string,pm:number,number:string,status:number,time:number,title='wallet-visible',link='private-link'){
    const [row]=await db`INSERT INTO public.user_money(uid,type,pm,number,status,add_time,title,link_id,balance,mark)
      VALUES (${uid},${type},${pm},${number},${status},${time},${title},${link},${'765.43'},'PRIVATE OPERATOR MARK') RETURNING id`;
    const id=row.id as number;ledgers.push(id);return {id,pm,type,number,status,time,title,link};
  }
  async function config(name:string,value:string,isStore=0,sort=2147483647){
    const [row]=await db`INSERT INTO public.system_config(menu_name,value,is_store,sort) VALUES (${name},${value},${isStore},${sort}) RETURNING id`;
    const id=row.id as number;configs.push(id);return id;
  }
  async function order(uid:number,price:string){
    const [row]=await db`INSERT INTO public.store_order(order_id,"unique",uid,pid,paid,is_del,refund_status,pay_price,real_name,user_phone,trade_no)
      VALUES (${key.slice(0,16)+'-O'+orders.length},${key.slice(0,16)+'-U'+orders.length},${uid},0,1,0,0,${price},'ORDER PRIVATE','13800000000','PRIVATE TRADE') RETURNING id`;
    const id=row.id as number;orders.push(id);return id;
  }
  async function recharge(uid:number){
    const [row]=await db`INSERT INTO public.user_recharge(uid,order_id,price,paid,refund_price,trade_no)
      VALUES (${uid},${key.slice(0,16)+'-R'+recharges.length},10.00,1,2.00,'RECHARGE PRIVATE') RETURNING id`;
    const id=row.id as number;recharges.push(id);return id;
  }
  async function refund(uid:number,orderId:number){
    const [row]=await db`INSERT INTO public.store_order_refund(uid,store_order_id,refund_type,refund_price)
      VALUES (${uid},${orderId},6,0.11) RETURNING id`;
    const id=row.id as number;refunds.push(id);
  }
  async function capital(uid:number){
    const [row]=await db`INSERT INTO public.capital_flow(uid,trading_type,price,add_time,event_key,flow_id,order_id,mark)
      VALUES (${uid},1,999.99,${stamp},${'wallet-separate-cash:'+key},'CASH-PRIVATE','CASH-ORDER','CASH PRIVATE MEMO') RETURNING id`;
    const id=row.id as number;cashFlows.push(id);return id;
  }
  async function level(uid:number){
    const [row]=await db`INSERT INTO public.user_level(uid,level_id,status) VALUES (${uid},99,1) RETURNING id`;
    levels.push(row.id as number);
  }
  async function request<T>(path:string,token='',headers?:Record<string,string>,privacy=true,version='v2/'){
    const response=await app.request('/api/'+version+path,{headers:headers??(token?{Authorization:'Bearer '+token}:{})},env);
    expect(response.status,path).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    if(privacy){expect(response.headers.get('pragma')).toBe('no-cache');expect(response.headers.get('referrer-policy')).toBe('no-referrer');}
    return response.json<{status:number;msg:string;data:T}>();
  }
  const overviewPath='user/wallet_overview';
  const historyPath=(type=0,page=1)=>'user/wallet_history?'+new URLSearchParams({type:String(type),page:String(page),limit:'15'});
  async function overview(token:string,headers?:Record<string,string>){
    const r=await request<Summary>(overviewPath,token,headers);expect(r.status,JSON.stringify(r)).toBe(200);return r.data;
  }
  async function history(token:string,type=0,page=1,headers?:Record<string,string>){
    const r=await request<History>(historyPath(type,page),token,headers);expect(r.status,JSON.stringify(r)).toBe(200);return r.data;
  }
  async function reject(path:string,token='',headers?:Record<string,string>,auth=true){
    const r=await request<null>(path,token,headers);expect(auth?[410000,410001,410002]:[400]).toContain(r.status);expect(r.data).toBeNull();
  }
  try{
    const a=await member('owner-A','-12.34'),b=await member('owner-B-private','333.33'),empty=await member('owner-empty','0.00'),
      corrupt=await member('owner-corrupt','1.00'),direction=await member('owner-bad-direction','2.00');
    const aOrder=await order(a.uid,'222.22');await order(b.uid,'777.00');
    const aRecharge=await recharge(a.uid);await refund(a.uid,aOrder);const cash=await capital(a.uid);await level(a.uid);await level(b.uid);
    // Older global values and store-local overrides must not win over the
    // highest-priority, latest global configuration row.
    await config('balance_func_status','0',0,2147483646);await config('recharge_switch','0');
    const balanceConfig=await config('balance_func_status','1'),rechargeConfig=await config('recharge_switch','"1"');
    await config('balance_func_status','0',9);await config('recharge_switch','0',9);
    const own:Array<Awaited<ReturnType<typeof ledger>>>=[];
    const add=async(type:string,pm:number,amount:string,status:number,time:number,title='wallet-visible',link='private-link')=>{
      const r=await ledger(a.uid,type,pm,amount,status,time,title,link);own.push(r);return r;
    };
    const zero=await add('system_add',1,'0.00',1,0,'zero-time');
    await add('system_add',1,'0.10',1,stamp-1,'credit-system');
    const rechargeRow=await add('recharge',1,'0.20',1,stamp-1,'credit-recharge',String(aRecharge));
    await add('extract',1,'10.01',1,stamp-1,'credit-extract');
    await add('lottery_add',1,'1.00',1,stamp-1,'credit-lottery');
    await add('newcomer_add',1,'2.00',1,stamp,'credit-newcomer');
    await add('level_add',1,'3.00',1,stamp,'credit-level');
    const pendingCredit=await add('recharge',1,'900.00',0,stamp,'pending-credit');
    await add('system_add',1,'800.00',-1,stamp,'unposted-credit');
    const otherCredit=await add('pay_product_refund',1,'100.00',1,stamp,'other-credit');
    await add('system_sub',1,'4.00',1,stamp,'other-type-credit');
    const paidDebit=await add('pay_product',0,'0.11',1,stamp,'wallet-order',String(aOrder));
    await add('system_sub',0,'0.22',1,stamp,'wallet-adjustment');
    await add('offline_scan',0,'3.33',1,stamp,'wallet-scan');
    await add('pay_member',0,'4.44',1,stamp,'wallet-member');
    await add('system_add',0,'5.50',1,stamp,'wallet-odd-type');
    const pendingDebit=await add('pay_product',0,'600.00',0,stamp,'pending-debit');
    await add('system_sub',0,'700.00',-1,stamp,'unposted-debit');
    for(let i=0;i<8;i++)await add('pay_product_refund',1,'0.00',1,stamp,'same-month-'+i);
    const bCredit=await ledger(b.uid,'recharge',1,'777.77',1,stamp,'B-private-title');
    const bDebit=await ledger(b.uid,'pay_product',0,'888.88',1,stamp,'B-private-title');
    await ledger(corrupt.uid,'system_add',1,'-1.25',1,stamp,'malformed-credit');
    await ledger(corrupt.uid,'system_sub',0,'-0.50',1,stamp,'malformed-debit');
    await ledger(direction.uid,'system_add',2,'3.00',1,stamp,'malformed-direction');

    const snapshot=async()=>({
      users:await db`SELECT row_to_json(u) AS row FROM public."user" u WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      money:await db`SELECT row_to_json(m) AS row FROM public.user_money m WHERE id=ANY(${db.array(ledgers)}::int[]) ORDER BY id`,
      config:await db`SELECT row_to_json(c) AS row FROM public.system_config c WHERE menu_name IN ('balance_func_status','recharge_switch') ORDER BY id`,
      orders:await db`SELECT row_to_json(o) AS row FROM public.store_order o WHERE id=ANY(${db.array(orders)}::int[]) ORDER BY id`,
      refunds:await db`SELECT row_to_json(r) AS row FROM public.store_order_refund r WHERE id=ANY(${db.array(refunds)}::int[]) ORDER BY id`,
      recharges:await db`SELECT row_to_json(r) AS row FROM public.user_recharge r WHERE id=ANY(${db.array(recharges)}::int[]) ORDER BY id`,
      cash:await db`SELECT row_to_json(f) AS row FROM public.capital_flow f WHERE id=ANY(${db.array(cashFlows)}::int[]) ORDER BY id`,
      levels:await db`SELECT row_to_json(l) AS row FROM public.user_level l WHERE id=ANY(${db.array(levels)}::int[]) ORDER BY id`,
      bill:await db`SELECT row_to_json(m) AS row FROM public.user_bill m WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      outbox:await db`SELECT count(*)::int AS count FROM public.store_order_outbox`,
      notices:await db`SELECT count(*)::int AS count FROM public.order_notification_delivery`,
    });
    const before=await snapshot(),ids=(rows:{id:number}[])=>rows.map(row=>row.id),ordered=own.slice().reverse();
    const summary=await overview(a.token);
    expect(Object.keys(summary).sort()).toEqual(['balance_enabled','credited_total','debited_total','now_money','owner_uid','recharge_enabled','version']);
    expect(summary).toEqual({version:1,owner_uid:a.uid,now_money:'-12.34',credited_total:'16.31',debited_total:'13.60',balance_enabled:true,recharge_enabled:true});
    expect(await overview(b.token)).toMatchObject({owner_uid:b.uid,now_money:'333.33',credited_total:'777.77',debited_total:'888.88'});
    expect(await overview(empty.token)).toMatchObject({owner_uid:empty.uid,now_money:'0.00',credited_total:'0.00',debited_total:'0.00'});
    expect(await overview(corrupt.token)).toMatchObject({owner_uid:corrupt.uid,credited_total:'-1.25',debited_total:'-0.50'});

    const first=await history(a.token,0,1),second=await history(a.token,0,2);
    expect(Object.keys(first).sort()).toEqual(['count','limit','list','owner_uid','page','type','version']);
    expect(first).toMatchObject({version:1,owner_uid:a.uid,type:0,page:1,limit:15,count:26});
    expect(second).toMatchObject({owner_uid:a.uid,type:0,page:2,limit:15,count:26});
    expect(ids([...first.list,...second.list])).toEqual(ids(ordered));
    for(const row of [...first.list,...second.list])expect(Object.keys(row).sort()).toEqual(['add_time','day','id','month','number','pm','posted','title']);
    expect(first.list.at(-1)!.month).toBe('2024-02');expect(second.list[0]!.month).toBe('2024-02');
    expect(second.list.find(row=>row.id===rechargeRow.id)).toMatchObject({month:'2024-01',day:'2024-01-31',add_time:'2024/01/31 23:59'});
    expect(second.list.at(-1)).toMatchObject({id:zero.id,number:'0.00',month:'',day:'',add_time:'',posted:true});
    expect([...first.list,...second.list].find(row=>row.id===pendingCredit.id)).toMatchObject({number:'900.00',posted:false,pm:1});
    expect([...first.list,...second.list].find(row=>row.id===pendingDebit.id)).toMatchObject({number:'600.00',posted:false,pm:0});
    expect(JSON.stringify([summary,first,second])).not.toMatch(/PRIVATE|private-link|13800000000|765\.43|543\.21|777\.77|888\.88|CASH-ORDER|refund_status|link_id|mark/);
    expect(await history(a.token,0,3)).toMatchObject({count:26,list:[]});
    const debit=await history(a.token,1),credit1=await history(a.token,2),credit2=await history(a.token,2,2);
    expect(debit.count).toBe(7);expect(ids(debit.list)).toEqual(ids(ordered.filter(row=>row.pm===0)));
    expect(credit1.count).toBe(19);expect(ids([...credit1.list,...credit2.list])).toEqual(ids(ordered.filter(row=>row.pm===1)));
    expect(ids([...credit1.list,...credit2.list])).toContain(otherCredit.id);
    expect(ids((await history(b.token)).list)).toEqual([bDebit.id,bCredit.id]);
    expect(await history(empty.token)).toMatchObject({owner_uid:empty.uid,count:0,list:[]});
    await reject(historyPath(),corrupt.token,undefined,false);await reject(historyPath(),direction.token,undefined,false);
    expect(await overview(a.token,{'Authori-zation':'Bearer '+a.token})).toEqual(summary);
    expect(ids((await history(a.token,0,1,{'Authori-zation':'Bearer '+a.token})).list)).toEqual(ids(first.list));

    // A disabled or malformed global recharge flag never invalidates existing
    // wallet history or bypasses the current global balance capability.
    await db`UPDATE public.system_config SET value='0' WHERE id=${rechargeConfig}`;
    expect(await overview(a.token)).toMatchObject({balance_enabled:true,recharge_enabled:false});
    await db`UPDATE public.system_config SET value='malformed' WHERE id=${rechargeConfig}`;
    expect(await overview(a.token)).toMatchObject({balance_enabled:true,recharge_enabled:false});
    await db`UPDATE public.system_config SET value='"1"' WHERE id=${rechargeConfig}`;
    await db`UPDATE public.system_config SET value='0' WHERE id=${balanceConfig}`;
    expect(await overview(a.token)).toMatchObject({balance_enabled:false,recharge_enabled:false});
    expect(await history(a.token)).toEqual(first);
    await db`UPDATE public.system_config SET value='1' WHERE id=${balanceConfig}`;
    expect(await overview(a.token)).toEqual(summary);

    for(const raw of ['uid='+b.uid,'owner_uid='+b.uid,'type=0','page=1','limit=15'])await reject(overviewPath+'?'+raw,a.token,undefined,false);
    for(const raw of ['', 'type=0&page=1','type=0&page=1&limit=15&uid='+b.uid,'type=0&type=1&page=1&limit=15',
      'type=0&page=1&page=2&limit=15','type=0&page=1&limit=15&limit=15','type=3&page=1&limit=15',
      'type=01&page=1&limit=15','type=0&page=01&limit=15','type=0&page=1001&limit=15','type=0&page=1&limit=20',
      'type=0&page=1&limit=15%0A'])await reject('user/wallet_history?'+raw,a.token,undefined,false);
    for(const path of [overviewPath,historyPath()]){
      await reject(path);await reject(path,'invalid-token');await reject(path,'',{'Authori-zation':''});
      await reject(path,'',{'Authorization':'Bearer '+a.token,'Authori-zation':'Bearer '+b.token});
      const stale=(await createToken(a.uid,'api',md5('synthetic old password'),key)).token;
      const expired=(await createToken(a.uid,'api',md5(a.pwd),key,'cinashop',Math.floor(Date.now()/1000)-8*86400)).token;
      await reject(path,stale);await reject(path,expired);
    }

    // Existing v1/PC balance deliberately uses paid-order total, not wallet
    // debits; every old ledger keeps its compatibility projection.
    const legacySummary=await request<{now_money:string;recharge:number;orderStatusSum:number}>('user/balance',a.token,undefined,false,'');
    expect(legacySummary.status).toBe(200);expect(legacySummary.data).toEqual({now_money:'-12.34',recharge:16.31,orderStatusSum:222.22});
    for(const type of [0,1,2]){
      const old=await request<LegacyList>('user/money_list/'+type+'?page=1tail&limit=100',a.token,undefined,false);
      expect(old.status).toBe(200);
      const expected=ordered.filter(row=>type===0||row.pm===(type===1?0:1));
      expect(old.data.count).toBe(expected.length);expect(ids(old.data.list)).toEqual(ids(expected));
      expect(old.data.list[0]).toMatchObject({uid:a.uid,mark:'PRIVATE OPERATOR MARK',balance:'765.43'});
      if(type!==2)expect(old.data.list.find(row=>row.id===paidDebit.id)).toMatchObject({link_id:String(aOrder),refund_status:'已退款'});
      if(type!==1)expect(old.data.list.find(row=>row.id===rechargeRow.id)).toMatchObject({link_id:String(aRecharge),refund_status:'已退款'});
    }
    const oldCash=await request<{list:{id:number;price:string}[]}>('user/money_list/9?page=1&limit=15',a.token,undefined,false);
    expect(oldCash.status).toBe(200);expect(oldCash.data.list).toMatchObject([{id:cash,price:'999.99'}]);
    const newCash=await request<{list:{id:number;price:string}[];count:number}>('user/spending_records?page=1&limit=5&start=0&stop=0',a.token);
    expect(newCash.status).toBe(200);expect(newCash.data).toMatchObject({count:1,list:[{id:cash,price:'999.99'}]});
    expect(await snapshot()).toEqual(before);

    for(const path of [overviewPath,historyPath()]){
      const original=container.userDao.findForAuth.bind(container.userDao);let calls=0;
      const revoke=vi.spyOn(container.userDao,'findForAuth').mockImplementation(async(uid)=>{
        if(uid===a.uid&&++calls===3)await db`UPDATE public."user" SET pwd='synthetic-wallet-revoked' WHERE uid=${a.uid}`;
        return original(uid);
      });
      try{await reject(path,a.token);expect(calls).toBe(3);}
      finally{revoke.mockRestore();await db`UPDATE public."user" SET pwd=${a.pwd} WHERE uid=${a.uid}`;}
    }
    expect(await snapshot()).toEqual(before);
    expect(outbound).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
    if(ledgers.length)await db`DELETE FROM public.user_money WHERE id=ANY(${db.array(ledgers)}::int[])`;
    if(refunds.length)await db`DELETE FROM public.store_order_refund WHERE id=ANY(${db.array(refunds)}::int[])`;
    if(orders.length)await db`DELETE FROM public.store_order WHERE id=ANY(${db.array(orders)}::int[])`;
    if(recharges.length)await db`DELETE FROM public.user_recharge WHERE id=ANY(${db.array(recharges)}::int[])`;
    if(cashFlows.length)await db`DELETE FROM public.capital_flow WHERE id=ANY(${db.array(cashFlows)}::int[])`;
    if(levels.length)await db`DELETE FROM public.user_level WHERE id=ANY(${db.array(levels)}::int[])`;
    if(configs.length)await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();clearToken.mockRestore();
  }
});
