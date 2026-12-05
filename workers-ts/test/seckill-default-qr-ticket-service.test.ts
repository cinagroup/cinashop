import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import type { Env } from '../src/env';
import { publishSeckillDefaultQrTicket, type SeckillDefaultQrTicketReadReceipt } from '../src/services/activity/SeckillDefaultQrTicketService';

vi.mock('../src/utils/cache', async original => ({
  ...await original<typeof import('../src/utils/cache')>(),
  cacheGet:async()=>null, cacheSet:async()=>true, cacheDelete:async()=>true,
}));
const receipt:SeckillDefaultQrTicketReadReceipt={activityId:20,baseProductId:17,ownerType:0,ownerRelationId:0,
  request:{timeId:3,time:'08:00',status:'2',isWechat:true,isSsl:true},shareQrcodeTruthy:true,
  expectedAppId:'owned-app',actor:{uid:9,authVersion:createHash('md5').update('user-version').digest('hex'),expiresAt:2_100_000_000}};
const initial=1_800_000_000;
const rowKey=(parts:unknown[])=>JSON.stringify(parts);
type Row=Record<string,unknown>;
const raw=(rows:Row[])=>({rows:rows as unknown as unknown[][]});

function fixture() {
  let clock=initial,inTx=false,posts=0,liveAccount='owned-app',secretVersion='1',visible=true,safe=true,gate=true;
  let tokenFails=false,postFails=false,sqlFails=false,ownerId=17,lostCommit:'reserve'|'publish'|undefined;
  let duringToken:(()=>void)|undefined;
  let beforePublish:(()=>void)|undefined;
  let duringPost:(()=>Promise<void>|void)|undefined;
  let stored=new Map<string,Row>();
  const queries:string[]=[];
  vi.spyOn(Date,'now').mockImplementation(()=>clock*1000);
  const db=drizzle(async(query,params)=>{
    expect(inTx).toBe(true);
    queries.push(query);
    if (query.startsWith('SET ')) return raw([]);
    if (query.includes('pg_catalog.pg_class')) return raw([{safe}]);
    if (query.includes('pg_try_advisory_xact_lock_shared')) {
      if (posts && [...stored.values()].some(row=>row.attempt!==null)) beforePublish?.();
      return raw([{locked:gate}]);
    }
    if (query.includes('pg_catalog.hashtextextended')) return raw([]);
    if (query.includes('FROM ONLY public.store_seckill')) return raw(visible?[{activityId:20,baseProductId:ownerId,
      ownerType:0,ownerRelationId:0,parentId:0,productType:0}]:[]);
    if (query.includes('FROM ONLY public."user"')) return raw([{uid:params[0],pwd:'user-version'}]);
    if (query.includes('FROM ONLY public.seckill_default_qr_ticket_v1')) {
      const row=stored.get(rowKey(params));return raw(row?[{...row}]:[]);
    }
    if (query.startsWith('INSERT INTO public.seckill_default_qr_ticket_v1')) {
      const [appId,thirdType,thirdId,activityId,baseProductId,ownerType,ownerRelationId,requestTime,requestStatus,attempt,attemptAt]=params;
      const key=rowKey([appId,thirdType,thirdId]);
      if (stored.has(key)) throw Error('fixture duplicate key');
      stored.set(key,{appId,thirdType,thirdId,activityId,baseProductId,ownerType,ownerRelationId,requestTime,requestStatus,attempt,attemptAt,
        ticket:null,qrcodeUrl:null,url:null,ttl:null,issuedAt:null,expiresAt:null,createdAt:null});
      return raw([{attempt}]);
    }
    if (query.startsWith('UPDATE ONLY public.seckill_default_qr_ticket_v1 SET attempt=NULL')) {
      const row=stored.get(rowKey(params.slice(0,3)));
      if (row && row.attempt===params[3]) Object.assign(row,{attempt:null,attemptAt:null});
      return raw([]);
    }
    if (query.startsWith('UPDATE ONLY public.seckill_default_qr_ticket_v1 SET attempt=')) {
      const row=stored.get(rowKey(params.slice(2)));
      if (!row || row.attempt!==null) return raw([]);
      Object.assign(row,{attempt:params[0],attemptAt:params[1]});return raw([{attempt:row.attempt}]);
    }
    if (query.startsWith('UPDATE ONLY public.seckill_default_qr_ticket_v1 SET ticket=')) {
      if (sqlFails) throw Error('fixture write failure');
      const [ticket,qrcodeUrl,url,ttl,issuedAt,createdAt,app,type,id,attempt]=params, row=stored.get(rowKey([app,type,id]));
      if (!row || row.attempt!==attempt) return raw([]);
      Object.assign(row,{ticket,qrcodeUrl,url,ttl,issuedAt,createdAt:row.createdAt??createdAt,expiresAt:Number(issuedAt)+Number(ttl),
        attempt:null,attemptAt:null});
      return raw([{...row}]);
    }
    throw Error('unexpected SQL');
  });
  const config={from:()=>config,where:()=>config,orderBy:()=>config,limit:async()=>[
    {id:1,menuName:'wechat_appid',value:JSON.stringify(liveAccount),rowVersion:'1'},
    {id:2,menuName:'wechat_appsecret',value:'"synthetic-secret"',rowVersion:secretVersion}]};
  const tx={execute:db.execute.bind(db),select:()=>config};
  const transaction=async(work:(handle:typeof tx)=>Promise<unknown>)=>{
    expect(inTx).toBe(false);
    const before=structuredClone(stored),offset=queries.length;
    inTx=true;
    let result:unknown;
    try {result=await work(tx);} catch(error) {stored=before;throw error;} finally {inTx=false;}
    const newly=queries.slice(offset);
    if ((lostCommit==='reserve'&&newly.some(q=>q.startsWith('INSERT INTO public.seckill_default_qr_ticket_v1'))) ||
      (lostCommit==='publish'&&newly.some(q=>q.startsWith('UPDATE ONLY public.seckill_default_qr_ticket_v1 SET ticket=')))) {
      lostCommit=undefined;throw Error('synthetic lost COMMIT acknowledgement');
    }
    return result;
  };
  const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async(input)=>{
    expect(inTx).toBe(false);
    const path=new NodeURL(input instanceof Request?input.url:String(input)).pathname;
    if (path==='/cgi-bin/token') {
      duringToken?.();
      if (tokenFails) throw Error('failed before issuance');
      return Response.json({access_token:'synthetic-token',expires_in:7200});
    }
    expect(path).toBe('/cgi-bin/qrcode/create'); posts++;
    await duringPost?.();
    if (postFails) throw Error('lost provider response');
    return Response.json({ticket:'owned +/'+posts,url:'http://weixin.qq.com/q/'+posts,expire_seconds:7});
  });
  const container={db:{transaction}} as unknown as Container,env={APP_KEY:'owned-fixture'} as Env;
  return {run:(read=receipt)=>publishSeckillDefaultQrTicket(container,env,read), rows:()=>[...stored.values()], queries,fetcher,
    posts:()=>posts,at:(n:number)=>{clock=n;},app:(v:string)=>{liveAccount=v;},rotate:()=>{secretVersion='2';},
    visibility:(b:boolean)=>{visible=b;},owner:(id:number)=>{ownerId=id;},catalog:(b:boolean)=>{safe=b;},writer:(b:boolean)=>{gate=!b;},
    tokenError:(b:boolean)=>{tokenFails=b;},postError:()=>{postFails=true;},writeError:()=>{sqlFails=true;},
    inToken:(fn:typeof duringToken)=>{duringToken=fn;},
    beforePublication:(fn:typeof beforePublish)=>{beforePublish=fn;},
    loseCommit:(v:typeof lostCommit)=>{lostCommit=v;},inProvider:(fn:typeof duringPost)=>{duringPost=fn;}};
}
afterEach(()=>vi.restoreAllMocks());

describe('source-specific temporary seckill ticket registry candidate',()=>{
  it('issues once, hits at exact expiry, then refreshes the same identity using the actual returned TTL',async()=>{
    const f=fixture();
    const result=await f.run();
    expect(result).toEqual({code_base:'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=owned+%2B%2F1',reused:false,expiresAt:initial+7});
    expect(f.rows()[0]).toMatchObject({thirdType:'seckill-20-9-08:00-2',thirdId:9,createdAt:initial,qrcodeUrl:'http://weixin.qq.com/q/1'});
    f.at(initial+7);
    expect(await f.run()).toEqual({...result,reused:true});expect(f.posts()).toBe(1);
    f.at(initial+8);
    expect(await f.run()).toMatchObject({expiresAt:initial+15,reused:false});
    expect(f.rows()).toHaveLength(1);expect(f.rows()[0]).toMatchObject({createdAt:initial,issuedAt:initial+8,ticket:'owned +/2'});
  });
  it('keeps an issued ticket expiring during local publication and lets the next request refresh it',async()=>{
    const f=fixture();
    f.beforePublication(()=>{f.at(initial+8);f.beforePublication(undefined);});
    await expect(f.run()).rejects.toThrow('记录暂不可用');
    expect(f.rows()[0]).toMatchObject({attempt:null,ticket:'owned +/1',expiresAt:initial+7});
    expect(await f.run()).toMatchObject({reused:false,expiresAt:initial+15});
    expect(f.posts()).toBe(2);
  });
  it('isolates accounts, users and request values and does not adopt a ticket after product reassignment',async()=>{
    const f=fixture();await f.run();
    await f.run({...receipt,actor:{uid:0,authVersion:'',expiresAt:0}});
    await f.run({...receipt,request:{...receipt.request,time:'09:00'}});
    f.app('second-account');
    await expect(f.run()).rejects.toThrow('账户配置已变化');
    await f.run({...receipt,expectedAppId:'second-account'});
    expect(f.posts()).toBe(4);expect(f.rows()).toHaveLength(4);
    f.app('owned-app');f.owner(22);
    await expect(f.run({...receipt,baseProductId:22})).rejects.toThrow('记录暂不可用');
    expect(f.posts()).toBe(4);
  });
  it('a second requester observing a committed in-flight reservation cannot call the provider',async()=>{
    const f=fixture();f.inProvider(async()=>{await expect(f.run()).rejects.toThrow('等待核对');});
    await f.run();expect(f.posts()).toBe(1);
  });
  it('rechecks the live activity after token I/O before either authorizing a POST or releasing the unsent attempt',async()=>{
    const f=fixture();
    f.inToken(()=>f.visibility(false));
    await expect(f.run()).rejects.toThrow();
    expect(f.posts()).toBe(0);expect(f.rows()[0].attempt).toBeNull();
    f.inToken(undefined);f.visibility(true);await f.run();expect(f.posts()).toBe(1);
  });
  it('retains an uncertain provider outcome across subsequent requests regardless of reservation age',async()=>{
    const f=fixture();f.postError();
    await expect(f.run()).rejects.toThrow();f.at(initial+40*86400);
    await expect(f.run()).rejects.toThrow('等待核对');expect(f.posts()).toBe(1);
  });
  it('releases a definitively unsent attempt, including after a lost reservation commit acknowledgement',async()=>{
    const f=fixture();f.loseCommit('reserve');
    await expect(f.run()).rejects.toThrow('lost COMMIT');expect(f.rows()[0].attempt).toBeNull();
    f.tokenError(true);
    await expect(f.run()).rejects.toThrow();expect(f.posts()).toBe(0);expect(f.rows()[0].attempt).toBeNull();
    f.tokenError(false);await f.run();expect(f.posts()).toBe(1);
  });
  it.each(['rotated','hidden','sql'] as const)('keeps the reservation when publication after issue fails: %s',async fail=>{
    const f=fixture();f.inProvider(()=>{if (fail==='rotated') f.rotate();else if (fail==='hidden') f.visibility(false);else f.writeError();});
    await expect(f.run()).rejects.toThrow();
    expect(f.rows()[0]).toMatchObject({ticket:null,attempt:expect.any(String)});
    f.visibility(true);await expect(f.run()).rejects.toThrow('等待核对');expect(f.posts()).toBe(1);
  });
  it('recovers a committed successful publication after the acknowledgement was lost without another POST',async()=>{
    const f=fixture();f.loseCommit('publish');await expect(f.run()).rejects.toThrow('lost COMMIT');
    expect(await f.run()).toMatchObject({reused:true,expiresAt:initial+7});expect(f.posts()).toBe(1);
  });
  it('fails closed for foreign public URL, disabled live authorities, over-width and ambiguous scene inputs',async()=>{
    const f=fixture();await f.run();
    f.rows()[0].url='https://other.example/';
    await expect(f.run()).rejects.toThrow('记录暂不可用');
    f.catalog(false);await expect(f.run()).rejects.toThrow();
    f.catalog(true);f.writer(true);await expect(f.run()).rejects.toThrow();
    f.writer(false);f.visibility(false);await expect(f.run()).rejects.toThrow('不存在或归属已变化');
    for (const time of ['-','z'.repeat(31)]) await expect(f.run({...receipt,request:{...receipt.request,time}})).rejects.toThrow();
    expect(f.posts()).toBe(1);
  });
  it('declares an owner-only account-scoped registry with generated expiry and unique ticket lookup',()=>{
    const ddl=readFileSync(new NodeURL('../src/migrations/maintenance/0206_seckill_default_qr_ticket.sql',import.meta.url),'utf8');
    expect(ddl).toContain('PRIMARY KEY(app_id, third_type, third_id)');expect(ddl).toContain('UNIQUE(app_id, ticket)');
    expect(ddl).toContain('GENERATED ALWAYS AS (issued_at + provider_ttl) STORED');
    expect(ddl).toContain('REVOKE ALL ON TABLE public.seckill_default_qr_ticket_v1 FROM PUBLIC');
    expect(ddl).toContain('pg_catalog.aclexplode');expect(ddl).toContain('a.grantee<>c.relowner');
    expect(ddl).not.toMatch(/^\s*GRANT\b/im);
  });
});
