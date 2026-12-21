import { build } from 'esbuild';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { Hono } from 'hono';
import { readFileSync } from 'node:fs';
import { getTableName } from 'drizzle-orm';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { LoginService } from '@/services/user/LoginService';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { v1Routes } from '@/routes/v1';
import { ACCOUNT_CANCELLATION_SQL } from '@/migrations/accountCancellation';
import { userRemovalGuarded } from '@/migrations/adminUserRemoval';
import { newcomerCartAddReplay } from '@/models/schema/newcomer_cart_replay';
import { seckillVisitEvent } from '@/models/schema/seckill_visit_event';
import * as schema from '@/models/schema';
import type { TokenBucket } from '@/utils/cache';
import { createToken,md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const {buckets,clear}=vi.hoisted(()=>{
  const buckets=new Map<string,TokenBucket>();
  return {buckets,clear:vi.fn(async(key:string)=>buckets.delete(key))};
});
vi.mock('@/utils/cache',async mod=>({...await mod<typeof import('@/utils/cache')>(),
  getTokenBucket:async(key:string)=>buckets.get(key)??null,clearToken:clear}));
const app=new Hono<AppHonoEnv>();
const limit=vi.fn(async()=>({allowed:true}));
const env={APP_KEY:crypto.randomUUID(),UPSTASH_REDIS_URL:'https://synthetic.invalid',UPSTASH_REDIS_TOKEN:'fixture',
  TOKEN_BUCKET:{getByName:()=>({consumeRateLimit:limit})}} as unknown as Env;
const path='/api/cancel/user',password='fixture-new-password',phone='13800000043',agreement='确认注销后将无法登录原账号。';
let f:Awaited<ReturnType<typeof financeMemoryPostgres>>,token:string,second:string;
const tables=[schema.storeCouponUser,schema.storeCouponIssueUser,schema.storePink,
  schema.storeBargainUser,schema.storeBargainUserHelp,schema.adminUserWriteReplay,
  schema.storeService,schema.storeServiceLog,schema.storeServiceRecord,schema.storeServiceTransfer,
  schema.kefuVisitorSession,schema.agentLevelTaskRecord,schema.userBrokerage,
  schema.userExtract,schema.promoterApply,schema.userSpread,
  schema.userFriends,schema.userBrokerageFrozen,schema.community,
  schema.communityComment,schema.divisionApply,schema.storeIntegralOrder,
  schema.luckLotteryRecord,schema.storeCart,schema.storeOrder,
  schema.storeOrderCartInfo,schema.userBill,schema.storeDeliveryOrder,
  schema.storeOrderRefund,schema.outUserWriteReplay,schema.memberCard,
  schema.otherOrder,schema.storeProductReply,schema.videoComment,
  schema.systemStoreStaff,schema.deliveryService,schema.storeUser,
  schema.userAddress,schema.userRelation,schema.userSign,
  schema.userMoney,schema.userRecharge,schema.userInvoice,
  schema.userLevel,schema.userLabelRelation,schema.wechatUser,
  schema.userEnter,schema.userCard,schema.workClient,
  schema.storeOrderProductCouponReward,schema.storeOrderPromotionGiftCouponReward,schema.storeServiceFeedback,
  schema.storeProductVirtual,schema.customerCityDeliveryJob,schema.customerCityDeliveryBinding,
  schema.capitalFlow,schema.storeFinanceFlow,schema.storeOrderInvoiceAllocation,
  schema.storeOrderInvoiceEvidence,schema.storeOrderInvoiceManualRedNote,schema.storeOrderInvoiceManualRedReview,
  schema.luckLotteryEntitlement,schema.systemMessage,schema.userMessage,
  newcomerCartAddReplay,schema.userNoticeSee,schema.orderNotificationDelivery,
  schema.storeOrderEconomize,schema.storeOrderInvoice,schema.storeOrderPromotions,
  schema.storeOrderWriteoff,schema.storeOrderRefundSplit,schema.storeOrderFulfillmentBranch,
  schema.storeProductLog,schema.storeVisit,schema.storeProductReplyComment,
  seckillVisitEvent,schema.systemUserApply,schema.supplierFlowingWater,
  schema.supplierTransactions,schema.systemFormData,schema.userSearch,
  schema.userVisit,schema.wechatQrcode,schema.wechatQrcodeRecord,
  schema.workClientCurrent,schema.workMemberCurrent,
  schema.workMember];
async function login(uid=41,type:'api'|'admin'='api') {
  const result=await createToken(uid,type,md5(md5(password)),env.APP_KEY,'cinashop',undefined,crypto.randomUUID());
  buckets.set(md5(result.token),{uid,type,...result});
  return result.token;
}
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('no network'));
  expect(tables.map(getTableName).sort()).toEqual([...userRemovalGuarded].sort());
  f=await financeMemoryPostgres([schema.user,schema.communityUser,schema.legacyCache,
    ...tables.filter(t=>t!==schema.kefuVisitorSession)],{namespace:'public'});
  expect(f.isMemory).toBe(true);
  await f.exec(readFileSync('migrations/0104_kefu_visitor_session.sql','utf8'));
  await f.exec(`create unique index active_phone on "user"(phone) where is_del=0 and delete_time is null and phone<>'';
    create role cancel_reader nologin;
    ${ACCOUNT_CANCELLATION_SQL}
    create role cancellation_owner nologin;
    alter schema cinashop_cancellation owner to cancellation_owner;
    alter table cinashop_cancellation.receipt owner to cancellation_owner;
    alter function cinashop_cancellation.eligible(integer,boolean) owner to cancellation_owner;
    grant select,update on "user",community_user,cache,${userRemovalGuarded.join(',')} to cancellation_owner;
    grant usage on schema cinashop_cancellation to cancel_reader;
    grant execute on function cinashop_cancellation.eligible(integer,boolean) to cancel_reader;
    grant select,insert on cinashop_cancellation.receipt to cancel_reader;
    grant select,update on "user",community_user to cancel_reader;
    grant select on cache to cancel_reader;`);
  const container=createContainerFromDb(f.db);
  app.use('*',async(c,next)=>{c.set('container',container);await next();});
  app.route('/api',v1Routes);
  app.onError(errorHandler);
},30000);
beforeEach(async()=>{
  buckets.clear();vi.clearAllMocks();
  await f.exec(`truncate ${userRemovalGuarded.join(',')},"user",community_user,cache,cinashop_cancellation.receipt`);
  await f.db.insert(schema.user).values([
    {uid:41,account:phone,phone,nickname:'fixture-user',pwd:md5(password),userType:'h5',addIp:'192.0.2.44',addTime:10,lastTime:20},
    {uid:42,account:'13800000042',phone:'13800000042',userType:'h5',pwd:md5(password)}]);
  await f.db.insert(schema.legacyCache).values({key:'cancel',result:JSON.stringify(agreement)});
  token=await login();second=await login();
});
afterAll(async()=>{try {expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
async function send(method:string,url:string,bearer:string,headers:Record<string,string>,body?:string) {
  await f.exec('set role cancel_reader');
  try {
    const response=await app.request(url,{method,headers:{'Authori-zation':'Bearer '+bearer,...headers},body},env);
    expect(response.headers.get('cache-control')).toContain('no-store');
    if (method==='HEAD') return {status:response.status};
    const text=await response.text();
    expect(text).not.toMatch(/fixture-|138000000|192\.0\.2\.|system_log|postgres|pwd|SELECT |credential/iu);
    return JSON.parse(text);
  } finally {await f.exec('reset role');}
}
const prepare=(login=token,body=JSON.stringify({password}))=>send('POST',path+'/prepare',login,{'Content-Type':'application/json'},body);
const confirm=(proof:string,login=token,headers:Record<string,string>={},url=path)=>send('GET',url,login,
  {'Idempotency-Key':proof,'X-Requested-With':'confirm-account-cancellation',...headers});
async function preview() {
  const result=await prepare();
  expect(result).toMatchObject({status:200,data:{uid:41,phone_tail:'0043',agreement}});
  expect(result.data.expires_at).toBeLessThanOrEqual(Date.now()/1000+180);
  return result.data.confirmation as string;
}
const state=()=>f.db.select().from(schema.user).orderBy(schema.user.uid);
it('closes only the verified user, removes personal fields, invalidates both logins and recovers the exact result',async()=>{
  const before=await state(),proof=await preview();
  expect(await state()).toEqual(before);
  expect((await confirm(proof,second)).status).toBe(409);
  expect((await confirm(proof,await login(42))).status).toBe(409);
  expect(await confirm(proof)).toMatchObject({status:200,data:{uid:41,cancelled:true,replayed:false}});
  const [removed,other]=await state();
  expect(other).toEqual(before[1]);
  expect(removed).toMatchObject({uid:41,status:0,isDel:1,account:'',phone:'',nickname:'',addIp:'',integral:0});
  expect(removed.deleteTime).toBeInstanceOf(Date);
  expect(removed.pwd).not.toBe(before[0].pwd);
  const service=new LoginService(createContainerFromDb(f.db),env);
  await expect(service.loginByPassword(phone,password,0,'127.0.0.1')).rejects.toThrow('账号或密码错误');
  await expect(service.loginByVerifiedUid(41)).rejects.toThrow('已失效');
  expect(buckets.has(md5(token))).toBe(false);
  expect((await prepare(second)).status).toBe(410001);
  expect((await confirm(proof,second)).status).not.toBe(200);
  expect(await confirm(proof)).toMatchObject({status:200,data:{uid:41,cancelled:true,replayed:true}});
  await f.db.insert(schema.user).values({uid:50,phone,account:phone});
  expect((await state())[2].uid).toBe(50);
});
it('requires a fresh password, explicit intent and valid current bearer and refuses malformed or ambient inputs',async()=>{
  for(const body of [{password,uid:42},{password:'no'},{}]) expect((await prepare(token,JSON.stringify(body))).status).not.toBe(200);
  expect((await prepare(token,'{"password":"no","password":"other"}')).status).toBe(400);
  expect((await prepare(await login(41,'admin'))).status).not.toBe(200);
  limit.mockResolvedValueOnce({allowed:false});
  expect((await prepare()).status).not.toBe(200);
  const proof=await preview();
  expect((await send('HEAD',path,token,{})).status).toBe(405);
  for(const [name,value] of [['Purpose','prefetch'],['X-Requested-With',''],['X-Uid','42'],['Origin','https://other.invalid'],
    ['Authorization','Bearer '+second],['Sec-Fetch-Dest','document']])
    expect((await confirm(proof,token,{[name]:value})).status).not.toBe(200);
  expect((await confirm(proof,token,{},path+'?uid=41')).status).toBe(400);
  buckets.clear();
  expect((await confirm(proof)).status).not.toBe(200);
  expect((await state())[0].isDel).toBe(0);
});
it('blocks money, points, affiliate links and third-party, order or withdrawal records even after preview',async()=>{
  for(const [change,undo] of [
    ['update "user" set now_money=12 where uid=41','update "user" set now_money=0 where uid=41'],
    [`update "user" set extend_info='external-link' where uid=41`,'update "user" set extend_info=null where uid=41'],
    ['update "user" set integral=3 where uid=41','update "user" set integral=0 where uid=41'],
    ['update "user" set brokerage_price=9 where uid=41','update "user" set brokerage_price=0 where uid=41'],
    ['update "user" set spread_uid=41 where uid=42','update "user" set spread_uid=0 where uid=42'],
    ['insert into store_order(uid) values(41)','truncate store_order'],
    ['insert into user_extract(uid) values(41)','truncate user_extract'],
    ["insert into wechat_user(uid,openid,user_type) values(41,'identity','apple')",'truncate wechat_user'],
  ]) {
    const proof=await preview();
    await f.exec(change);
    const before=await state();
    expect((await confirm(proof)).status,change).toBe(409);
    expect((await prepare()).status,change).toBe(409);
    expect(await state()).toEqual(before);
    await f.exec(undo);
  }
  expect(clear).not.toHaveBeenCalled();
});
it('rejects a login-enabled owner, mutable receipts, a changed password and a broken eligibility function',async()=>{
  for(const [change,undo] of [
    ['alter role cancellation_owner login','alter role cancellation_owner nologin'],
    ['grant update(proof) on cinashop_cancellation.receipt to cancel_reader','revoke update(proof) on cinashop_cancellation.receipt from cancel_reader'],
    ['alter function cinashop_cancellation.eligible(integer,boolean) security invoker',
      'alter function cinashop_cancellation.eligible(integer,boolean) security definer'],
    [`update "user" set pwd=md5('different') where uid=41`,`update "user" set pwd='${md5(password)}' where uid=41`],
  ]) {
    const proof=await preview();
    await f.exec(change);
    try {
      expect((await confirm(proof)).status).not.toBe(200);
      expect((await state())[0].isDel).toBe(0);
    } finally { await f.exec(undo); }
  }
  expect(clear).not.toHaveBeenCalled();
});
it('invalidates the preview on a changed agreement, user version or deadline',async()=>{
  const proof=await preview();
  await f.exec("update cache set result=result where key='cancel'");
  expect((await confirm(proof)).status).toBe(409);
  const updated=await preview();
  await f.exec('update "user" set nickname=nickname where uid=41');
  expect((await confirm(updated)).status).toBe(409);
  const expired=await preview();
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+181000);
  try {expect((await confirm(expired)).status).toBe(409);}finally{clock.mockRestore();}
  expect(clear).not.toHaveBeenCalled();
});
it('rolls both rows back if the durable receipt fails, and revoked credentials stay invalid if cache eviction fails',async()=>{
  await f.db.insert(schema.communityUser).values({id:9,relationId:41,type:2,nickname:'fixture-user'});
  const proof=await preview(),before=await state();
  await f.exec('alter table cinashop_cancellation.receipt add constraint reject_receipt check(false)');
  try {expect((await confirm(proof)).status).toBe(503);}finally{await f.exec('alter table cinashop_cancellation.receipt drop constraint reject_receipt');}
  expect(await state()).toEqual(before);
  expect(await f.db.select().from(schema.communityUser)).toMatchObject([{status:1,isDel:0}]);
  expect(clear).not.toHaveBeenCalled();
  clear.mockRejectedValueOnce(Error('cache unavailable'));
  expect((await confirm(proof)).status).toBe(200);
  expect(await f.db.select().from(schema.communityUser)).toMatchObject([{status:0,isDel:1,nickname:''}]);
  expect((await prepare()).status).toBe(410001);
  expect((await confirm(proof)).data.replayed).toBe(true);
});

it('bridges the UniApp caller, rejects stale sessions and repeats only the original intent after a lost receipt',async()=>{
  const root=resolve(import.meta.dirname,'../../view/uniapp-ts');
  const local=createRequire(resolve(root,'package.json'));
  const {setActivePinia,createPinia}=local('pinia');
  setActivePinia(createPinia());
  const bundle=await build({absWorkingDir:root,stdin:{resolveDir:root,contents:
    "export { reviewCancellation } from './src/api/accountCancellation'; export { useAuthStore } from './src/stores/auth';"},
    alias:{'@':resolve(root,'src')},external:['pinia','vue'],platform:'node',format:'cjs',write:false,bundle:true});
  const mod={exports:{}}, store=new Map<string,unknown>(), keys:string[]=[];
  let responseMode='normal';
  const uni={
    getStorageSync:(key:string)=>store.get(key),
    setStorageSync:(key:string,value:unknown)=>store.set(key,value),
    removeStorageSync:(key:string)=>store.delete(key),
    request:(opts:{url:string;method:string;data?:unknown;header:Record<string,string>;success(r:unknown):void;fail():void})=>{
      const post=opts.method==='POST';
      expect(opts).toMatchObject({url:path+(post?'/prepare':''),method:post?'POST':'GET',withCredentials:false});
      expect(opts.header['Authori-zation']).toBe('Bearer '+token);
      if(post) expect(opts.data).toEqual({password});
      else {
        expect(opts).not.toHaveProperty('data');
        expect(opts.header['X-Requested-With']).toBe('confirm-account-cancellation');
        keys.push(opts.header['Idempotency-Key']);
      }
      send(opts.method,opts.url,token,opts.header,JSON.stringify(opts.data)).then(data=>{
        if(responseMode==='lost') return opts.fail();
        if(responseMode==='wrong') data.data.uid=42;
        if(responseMode==='replace') auth.setLogin(second,41);
        opts.success({statusCode:200,data});
      }).catch(()=>opts.fail());
    },
  };
  new Function('require','module','uni',bundle.outputFiles[0].text)(local,mod,uni);
  const {reviewCancellation,useAuthStore}=mod.exports as {
    reviewCancellation(password:string):Promise<{tail:string;agreement:string;confirm(accept:boolean,typed:string):Promise<void>}>;
    useAuthStore():{token:string;setLogin(token:string,uid:number):void};
  };
  const auth=useAuthStore();
  auth.setLogin(token,41);
  responseMode='replace';
  await expect(reviewCancellation(password)).rejects.toThrow();
  expect(auth.token).toBe(second);
  auth.setLogin(token,41);
  responseMode='normal';
  const stale=await reviewCancellation(password);
  auth.setLogin(token,41);
  await expect(stale.confirm(true,'注销')).rejects.toThrow();
  const review=await reviewCancellation(password);
  expect(review).toMatchObject({agreement,tail:'0043'});
  await expect(review.confirm(false,'注销')).rejects.toThrow();
  await expect(review.confirm(true,'取消')).rejects.toThrow();
  expect(keys).toEqual([]);
  responseMode='lost';
  await expect(review.confirm(true,'注销')).rejects.toThrow();
  expect((await state())[0].isDel).toBe(1);
  expect(keys).toHaveLength(1);
  expect(auth.token).toBe(token);
  responseMode='wrong';
  await expect(review.confirm(true,'注销')).rejects.toThrow();
  expect(store.get('uni_token')).toBe(token);
  responseMode='normal';
  await review.confirm(true,'注销');
  expect(store.has('uni_token')).toBe(false);
  expect(auth.token).toBe('');
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(1);
});
