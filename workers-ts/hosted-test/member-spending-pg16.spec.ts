import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll,beforeAll,expect,it,vi } from 'vitest';
import type { AppVariables,Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { v2Routes } from '../src/routes/v2';
import { createToken,md5 } from '../src/utils/jwt';
import * as tokenCache from '../src/utils/cache';
import { openHostedQrDatabase } from './qr-pg16-database';

let container:Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async()=>{container=await openHostedQrDatabase();});
afterAll(async()=>{vi.restoreAllMocks();await container?.db.$client.end({timeout:5});});

type Row={id:number;type:1|7;price:string;day:string;add_time:string;title:string;type_name:string};
type History={version:1;owner_uid:number;page:number;limit:number;start:number;stop:number;list:Row[];count:number};
type LegacyRow=Row&{flow_id:string;order_id:string;store_id:number;uid:number;nickname:string;phone:string;pay_type:string;mark:string};

it('reads the signed external purchase history and 15-row Shanghai-date pages without publishing internal fields or writing',async()=>{
  const db=container.db.$client,key=randomUUID(),env={APP_KEY:key} as Env;
  const start=1704038400,stop=1704124799;
  const outbound=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider I/O for spending history'));
  const clearToken=vi.spyOn(tokenCache,'clearToken');
  const users:number[]=[],flows:number[]=[];
  const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*',async(c,next)=>{c.set('container',container);await next()});
  app.onError(errorHandler);app.route('/api/v2',v2Routes);
  async function member(name:string,level=0){
    const [row]=await db`INSERT INTO public."user"(account,pwd,nickname,phone,real_name,status,level_status,is_money_level,now_money,brokerage_price)
      VALUES (${key.slice(0,20)+'-'+users.length},'synthetic-spend-pwd',${name},'13800000000','private-name',1,${level},${level},987.65,321.09)
      RETURNING uid,pwd`;
    const uid=row.uid as number;users.push(uid);
    return {uid,pwd:String(row.pwd),token:(await createToken(uid,'api',md5(row.pwd),key)).token};
  }
  async function flow(uid:number,type:number,price:string,time:number){
    const index=flows.length;
    const [row]=await db`INSERT INTO public.capital_flow(uid,trading_type,price,add_time,nickname,phone,
      flow_id,order_id,store_id,pay_type,mark,event_key)
      VALUES (${uid},${type},${price},${time},'PRIVATE CASH NAME','13800000000',
        ${'FLOW-PRIVATE-'+index},${'ORDER-PRIVATE-'+index},91,'weixin','PRIVATE STAFF MEMO',${'synthetic-spend:'+key+':'+index}) RETURNING id`;
    const id=row.id as number;flows.push(id);return {id,type,price,time};
  }
  async function request<T>(path:string,token='',headers?:Record<string,string>,privateView=true){
    const response=await app.request('/api/v2/'+path,{headers:headers??(token?{Authorization:'Bearer '+token}:{})},env);
    expect(response.status,path).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    if(privateView){
      expect(response.headers.get('pragma')).toBe('no-cache');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }
    return response.json<{status:number;msg:string;data:T}>();
  }
  const query=(page=1,limit=5,from=0,to=0)=>'user/spending_records?'+new URLSearchParams({page:String(page),limit:String(limit),start:String(from),stop:String(to)});
  async function get(token:string,page=1,limit=5,from=0,to=0,headers?:Record<string,string>){
    const body=await request<History>(query(page,limit,from,to),token,headers);
    expect(body.status,JSON.stringify(body)).toBe(200);return body.data;
  }
  async function reject(path:string,token='',headers?:Record<string,string>,auth=true){
    const body=await request<null>(path,token,headers);expect(auth?[410000,410001,410002]:[400]).toContain(body.status);expect(body.data).toBeNull();
  }
  try{
    const a=await member('owner-A',0),b=await member('owner-B-private',1),c=await member('owner-empty'),d=await member('owner-corrupt');
    const zero=await flow(a.uid,1,'0.00',0);
    const beforeDay=await flow(a.uid,7,'8.00',start-1);
    const day:Array<Awaited<ReturnType<typeof flow>>>=[];
    for(let i=0;i<17;i++){
      day.push(await flow(a.uid,i%2?7:1,['0.10','0.20','10.01','123.45'][i%4]!,i===0?start:i===16?stop:start+32123));
    }
    const afterDay=await flow(a.uid,7,'19.99',stop+1);
    for(const type of [2,3,4,5,6,8])await flow(a.uid,type,String(type)+'.77',start+456);
    const b1=await flow(b.uid,1,'777.77',start),b2=await flow(b.uid,7,'888.88',stop);
    await flow(d.uid,1,'-1.25',start);
    // Zero is a real persisted payment movement, not a fabricated missing data default.
    const snapshot=async()=>({
      users:await db`SELECT row_to_json(u) AS row FROM public."user" u WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid`,
      history:await db`SELECT row_to_json(f) AS row FROM public.capital_flow f WHERE id=ANY(${db.array(flows)}::int[]) ORDER BY id`,
      money:await db`SELECT row_to_json(m) AS row FROM public.user_money m WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      bill:await db`SELECT row_to_json(m) AS row FROM public.user_bill m WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      brokerage:await db`SELECT row_to_json(m) AS row FROM public.user_brokerage m WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      orders:await db`SELECT row_to_json(o) AS row FROM public.store_order o WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      levels:await db`SELECT row_to_json(l) AS row FROM public.user_level l WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      outbox:await db`SELECT count(*)::int AS count FROM public.store_order_outbox`,
      notices:await db`SELECT count(*)::int AS count FROM public.order_notification_delivery`,
    });
    const before=await snapshot(),ids=(rows:Row[])=>rows.map(row=>row.id);
    const ordered=[afterDay,...day.slice().reverse(),beforeDay,zero].map(row=>row.id);
    const preview=await get(a.token);
    expect(Object.keys(preview).sort()).toEqual(['count','limit','list','owner_uid','page','start','stop','version']);
    expect(preview).toMatchObject({version:1,owner_uid:a.uid,page:1,limit:5,start:0,stop:0,count:20});
    expect(ids(preview.list)).toEqual(ordered.slice(0,5));
    for(const row of preview.list)expect(Object.keys(row).sort()).toEqual(['add_time','day','id','price','title','type','type_name']);
    expect(preview.list[0]).toEqual({id:afterDay.id,type:7,price:'19.99',day:'2024-01-02',add_time:'2024/01/02 00:00',title:'购买会员',type_name:'购买会员'});
    expect(preview.list[1]).toEqual({id:day[16]!.id,type:1,price:'0.10',day:'2024-01-01',add_time:'2024/01/01 23:59',title:'商城购物',type_name:'商城购物'});
    expect(JSON.stringify(preview)).not.toMatch(/PRIVATE CASH|PRIVATE STAFF|FLOW-PRIVATE|ORDER-PRIVATE|13800000000|777\.77|888\.88|987\.65|321\.09|weixin|owner-B/);

    const all1=await get(a.token,1,15),all2=await get(a.token,2,15);
    expect(ids([...all1.list,...all2.list])).toEqual(ordered);
    expect(all2.list.at(-1)).toMatchObject({id:zero.id,price:'0.00',day:'',add_time:''});
    expect(all2.list.at(-2)).toMatchObject({id:beforeDay.id,day:'2023-12-31',add_time:'2023/12/31 23:59'});
    expect(await get(a.token,3,15)).toMatchObject({owner_uid:a.uid,count:20,list:[]});

    const day1=await get(a.token,1,15,start,stop),day2=await get(a.token,2,15,start,stop);
    expect(day1).toMatchObject({owner_uid:a.uid,page:1,limit:15,start,stop,count:17});
    expect(day2).toMatchObject({owner_uid:a.uid,page:2,limit:15,start,stop,count:17});
    expect(ids([...day1.list,...day2.list])).toEqual(day.map(row=>row.id).reverse());
    expect(day2.list.at(-1)).toMatchObject({id:day[0]!.id,price:'0.10',day:'2024-01-01',add_time:'2024/01/01 00:00'});
    expect(new Set(day1.list.map(row=>row.price))).toEqual(new Set(['0.10','0.20','10.01','123.45']));
    expect(await get(a.token,3,15,start,stop)).toMatchObject({count:17,list:[]});
    expect((await get(a.token,1,15,start-86400,stop+86400)).count).toBe(19);
    expect(await get(c.token)).toMatchObject({owner_uid:c.uid,count:0,list:[]});
    const other=await get(b.token,1,15,start,stop);
    expect(other).toMatchObject({owner_uid:b.uid,count:2});
    expect(ids(other.list)).toEqual([b2.id,b1.id]);
    expect(ids((await get(a.token,1,5,0,0,{'Authori-zation':'Bearer '+a.token})).list)).toEqual(ids(preview.list));
    await reject(query(),d.token,undefined,false); // contradictory historic amount: do not invent a debit

    for(const raw of ['', 'page=1&limit=5&start=0','page=1&limit=5&start=0&stop=0&uid='+b.uid,
      'page=1&page=2&limit=5&start=0&stop=0','page=1&limit=5&limit=5&start=0&stop=0',
      'page=1&limit=5&start=0&stop=0&stop=0','page=01&limit=5&start=0&stop=0',
      'page=1001&limit=5&start=0&stop=0','page=1&limit=21&start=0&stop=0','page=1&limit=5&start=0&stop='+stop,
      'page=1&limit=5&start='+(start+1)+'&stop='+stop,'page=1&limit=5&start='+start+'&stop='+(stop+1),
      'page=1&limit=5&start='+(stop+1)+'&stop='+stop,'page=1&limit=5&start=0&stop=0%0A']){
      await reject('user/spending_records?'+raw,a.token,undefined,false);
    }
    await reject(query());await reject(query(),'invalid-token');
    await reject(query(),'',{'Authori-zation':''});
    await reject(query(),'',{'Authorization':'Bearer '+a.token,'Authori-zation':'Bearer '+b.token});
    const stale=(await createToken(a.uid,'api',md5('synthetic old password'),key)).token;
    const expired=(await createToken(a.uid,'api',md5(a.pwd),key,'cinashop',Math.floor(Date.now()/1000)-8*86400)).token;
    await reject(query(),stale);await reject(query(),expired);

    // Legacy v2 GET, including its full original personal row and coercing
    // pagination, continues to operate without changing any producer or data.
    const legacy=await request<{list:LegacyRow[];time:string[]}>('user/money_list/9?page=1tail&limit=5&start=0&stop=0',a.token,undefined,false);
    expect(legacy.status).toBe(200);
    expect(Object.keys(legacy.data).sort()).toEqual(['list','time']);
    expect(ids(legacy.data.list)).toEqual(ids(preview.list));
    expect(legacy.data.list[0]).toMatchObject({uid:a.uid,phone:'13800000000',nickname:'PRIVATE CASH NAME',store_id:91,pay_type:'weixin',mark:'PRIVATE STAFF MEMO',price:'19.99'});
    expect(legacy.data.list[0]!.flow_id).toMatch(/^FLOW-PRIVATE-/);
    expect(legacy.data.list[0]!.order_id).toMatch(/^ORDER-PRIVATE-/);
    expect(legacy.data.time).toEqual(['2024-01']);
    const legacyCorrupt=await request<{list:LegacyRow[]}>('user/money_list/9?page=1&limit=5',d.token,undefined,false);
    expect(legacyCorrupt.status).toBe(200);expect(legacyCorrupt.data.list[0]!.price).toBe('-1.25');
    expect(await snapshot()).toEqual(before);

    // Real middleware recheck must refuse publication if the synthetic
    // account password changes after the successful RR snapshot.
    const original=container.userDao.findForAuth.bind(container.userDao);
    let calls=0;
    const revoke=vi.spyOn(container.userDao,'findForAuth').mockImplementation(async(uid)=>{
      if(uid===a.uid&&++calls===3)await db`UPDATE public."user" SET pwd='synthetic-spend-revoked' WHERE uid=${a.uid}`;
      return original(uid);
    });
    try{await reject(query(),a.token);expect(calls).toBe(3);}
    finally{revoke.mockRestore();await db`UPDATE public."user" SET pwd=${a.pwd} WHERE uid=${a.uid}`;}
    expect(await snapshot()).toEqual(before);
    expect(outbound).not.toHaveBeenCalled();expect(clearToken).not.toHaveBeenCalled();
  }finally{
    if(flows.length)await db`DELETE FROM public.capital_flow WHERE id=ANY(${db.array(flows)}::int[])`;
    if(users.length)await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    outbound.mockRestore();clearToken.mockRestore();
  }
});
