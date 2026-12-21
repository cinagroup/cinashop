import { newcomerCartAddReplay } from '@/models/schema/newcomer_cart_replay';
import { seckillVisitEvent } from '@/models/schema/seckill_visit_event';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sql, getTableName } from 'drizzle-orm';
import * as schema from '@/models/schema';
import { ADMIN_USER_REMOVAL_SQL, userRemovalGuarded } from '@/migrations/adminUserRemoval';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { ApiErrorCode } from '@/utils/errors';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const grant='user_removal.manage', register='user_registration.manage', manage='user.manage';
const full=[manage,register,grant].join(','),other=full+',level.manage';
const denied=[manage,grant,manage+','+register,manage+','+grant,register+','+grant,manage+','+register+',998',full+',config.view'];
const base='/adminapi/user/user',phone='13800000001',nickname='建档样本';
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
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
let uid:number;
beforeAll(async()=>{
  expect(tables.map(getTableName).sort()).toEqual([...userRemovalGuarded].sort());
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external operation'));
  f=await adminLegacyHttp([schema.user,schema.communityUser,schema.systemLog,schema.systemConfig,...tables.filter(t=>t!==schema.kefuVisitorSession)],[full,...denied,other]);
  await f.exec(readFileSync(resolve(import.meta.dirname,'../migrations/0104_kefu_visitor_session.sql'),'utf8'));
  open.mockReturnValue(f.session);
  await f.db.insert(schema.systemMenus).values({id:998,apiUrl:'user/user/:id',access:1,authType:2,methods:'DELETE',uniqueAuth:grant});
  await f.exec(`update system_admin set division_id=1 where id=8107;
    create unique index user_active_phone_uq on "user"(phone) where is_del=0 and delete_time is null and phone<>'';
    create role removal_admin nologin;
    ${ADMIN_USER_REMOVAL_SQL}
    grant usage on schema cinashop_user_removal to removal_admin;
    grant execute on function cinashop_user_removal.fence() to removal_admin;
    grant select,insert on cinashop_user_removal.receipt to removal_admin;
    grant select,update on system_admin,system_role to removal_admin;
    grant select on system_menus,${userRemovalGuarded.join(',')} to removal_admin;
    revoke select on capital_flow,user_visit from removal_admin;
    grant select(uid) on capital_flow,user_visit to removal_admin;
    grant select,update(status,is_del,delete_time,phone,account,nickname,pwd) on "user" to removal_admin;
    grant select,update(status,is_del,nickname) on community_user to removal_admin;
    grant select,insert on system_log to removal_admin;
    grant usage on sequence system_log_id_seq to removal_admin;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec(`truncate ${userRemovalGuarded.join(',')},"user",community_user,cinashop_user_removal.receipt,system_log;
    update system_role set rules='${full}' where id=8100;`);
});
async function registerUser(info=false) {
  const form=await (await f.request(base+'/create'+(info?'?target=save_info':''),full)).json<any>();
  expect(form.status).toBe(200);
  const fields=Object.fromEntries(form.data.rules.map((r:{field:string;value:string})=>[r.field,r.value]));
  const submit=async()=> (await f.request(base+(info?'/save':''),full,'POST',
    JSON.stringify({request_id:fields.request_id,revision:fields.revision,phone,nickname}))).json<any>();
  const res=await submit();
  expect(res.status).toBe(200);
  uid=res.data.uid;
  return submit;
}
function headers(key:string,revision?:string) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['user-removal',uid,revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function call(h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full,url=base+'/'+uid,body?:string) {
  await f.exec('set role removal_admin');
  try {
    const res=await f.request(url,role,'DELETE',body,h);
    expect(res.headers.get('cache-control')).toContain('private, no-store');
    const text=await res.text();
    expect(text).not.toMatch(/13800000001|cinashop_user_removal|system_log|credential|pwd|legacy_user_create/i);
    return JSON.parse(text);
  } finally {await f.exec('reset role');}
}
async function preview() {
  const key=crypto.randomUUID(),result=await call(headers(key));
  expect(result).toEqual({status:200,msg:expect.any(String),data:{uid,nickname,phone_tail:'0001',add_time:expect.any(Number),
    preview:true,request_id:key,revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  return headers(key,result.data.revision);
}
async function state() {
  return {
    users:await f.db.select().from(schema.user),profiles:await f.db.select().from(schema.communityUser),
    logs:await f.db.select().from(schema.systemLog),receipts:await f.db.execute(sql`select * from cinashop_user_removal.receipt`),
  };
}

it.each([false,true])('withdraws only untouched registrations, replays once and protects a reclaimed phone, save_info=%s',async info=>{
  const original=await registerUser(info);
  const before=await state(),h=await preview();
  expect(await state()).toEqual(before);
  expect(await call(h)).toMatchObject({status:200,data:{uid,removed:true,replayed:false}});
  const after=await state();
  expect(after.users[0]).toEqual({...before.users[0],phone:'',account:'',nickname:'',status:0,isDel:1,deleteTime:expect.any(Date),pwd:expect.any(String)});
  expect(after.users[0].pwd).not.toBe(before.users[0].pwd);
  expect(after.profiles).toEqual([{...before.profiles[0],nickname:'',status:0,isDel:1}]);
  expect(after.logs).toHaveLength(2);
  expect(after.logs.find(r=>r.type==='user_removal')).toMatchObject({adminId:8100,method:'DELETE',path:'user/user/'+uid});
  expect(JSON.stringify(after.logs)).not.toContain(phone);
  expect(after.receipts).toHaveLength(1);
  expect(await call(h)).toMatchObject({status:200,data:{uid,replayed:true}});
  expect((await call(h,other)).status).toBe(409);
  expect((await call()).status).toBe(409);
  expect((await original()).status).toBe(409);
  expect(await state()).toEqual(after);
  const previous=uid;
  await registerUser(info);
  expect(uid).not.toBe(previous);
  expect((await original()).status).toBe(409);
  expect(await call(h,full,base+'/'+previous)).toMatchObject({status:200,data:{uid:previous,replayed:true}});
  expect((await state()).users.find(r=>r.uid===uid)).toMatchObject({phone,status:1,isDel:0});
});
it('requires three explicit capabilities and exact interactive confirmation without changing read or edit permissions',async()=>{
  await registerUser();
  const url=base+'/'+uid;
  expect(requiredAdminPermission('DELETE',url)).toBe(grant);
  expect(requiredAdminPermission('GET',url)).toBe('user.view');
  expect(requiredAdminPermission('PUT',url)).toBe('user.manage');
  const before=await state();
  for(const role of denied) expect((await call(undefined,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  for(const role of [null,'customer']) expect((await call(undefined,role)).status).not.toBe(200);
  for(const p of [base+'/0',base+'/0'+uid,base+'/%31',base+'/2147483648',url+'?uid=1'])
    expect((await call(undefined,full,p)).status).toBe(400);
  const h=headers(crypto.randomUUID());
  for(const extra of [{},{...h,'x-admin-confirmed':'wrong'},{...h,'Sec-Fetch-Site':'cross-site'},
    {...h,'If-Match':'*'},{...h,'x-supplier-id':'4'}] as Record<string,string>[]) expect((await call(extra)).status).toBe(400);
  expect((await call(h,full,url,'{}')).status).toBe(400);
  expect(await state()).toEqual(before);
});
it('protects historical orders, open claims, third-party identities and newly linked users',async()=>{
  await registerUser();
  const h=await preview();
  for(const table of ['store_order','store_cart','user_money','wechat_user','user_recharge','user_extract','capital_flow','user_visit','store_product_log']) {
    await f.exec('insert into '+table+'(uid) values('+uid+')');
    expect((await call(h)).status,table).toBe(409);
    expect(await f.db.execute(sql`select from ${sql.identifier(table)} where uid=${uid}`)).toHaveLength(1);
    await f.exec('truncate '+table);
  }
  await f.exec('insert into "user"(spread_uid) values('+uid+')');
  expect((await call(h)).status).toBe(409);
  expect((await state()).receipts).toHaveLength(0);
});
it.each(['last_time=1','integral=5','now_money=2','brokerage_price=1','status=0','nickname=nickname'])(
  'rejects stale approval after a user change %s',async update=>{
    await registerUser();
    const h=await preview();
    await f.exec('update "user" set '+update);
    const before=await state();
    expect((await call(h)).status).toBe(409);
    expect((await call()).status).toBe(409);
    expect(await state()).toEqual(before);
  });
it('rolls back the user, community identity and receipt on a failed audit',async()=>{
  await registerUser();
  const before=await state(),h=await preview();
  await f.exec("alter table system_log add constraint test_reject check(type<>'user_removal')");
  try {expect((await call(h)).status).toBe(503);expect(await state()).toEqual(before);}
  finally {await f.exec('alter table system_log drop constraint test_reject');}
});

it('mounts the removal confirmation and replays the identical DELETE after a lost response',async()=>{
  await registerUser();
  const account=(await state()).users[0];
  const row={uid,nickname,phone,add_time:account.addTime,status:1};
  const path=base+'/'+uid;
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/UserRemoval.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'user-removal' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'user-removal',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios','vue','element-plus'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: resolve(filename, '..'), contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)((name:string)=>name==='element-plus'
    ? {ElMessage:{success:vi.fn(),error:vi.fn()}}:require(name), module, module.exports);
  const { default: component, http } = module.exports as {
    default: { setup(props: object, context: object): any };
    http: { getUri(config: unknown): string; defaults: { adapter?: (config: any) => Promise<unknown> } };
  };
  const { createRenderer } = require('vue');
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  });

  let view: ReturnType<typeof component.setup>;
  const emit = vi.fn();
  const app = renderer.createApp({ setup() { view = component.setup({row,contextKey:'current'}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:[...full.split(','),'user.view'], menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const sent:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(config.method).toBe('delete');
    expect(http.getUri(config)).toBe(path);
    expect(config.data).toBeUndefined();
    const h:Record<string,string>={};
    for(const name of ['X-Admin-Confirmed','Idempotency-Key','If-Match']) {
      const value=config.headers.get(name);
      if (value!==undefined) h[name]=value;
    }
    sent.push(h);
    const data=await call(h);
    if (sent.length===2) throw Error('synthetic lost response');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.open();
    expect(view.review.value).toMatchObject({uid,nickname,phone_tail:'0001'});
    view.typed.value='0'+uid;
    await view.submit();
    expect(sent).toHaveLength(1);
    view.typed.value=String(uid);
    token='different';
    await view.submit();
    expect(sent).toHaveLength(1);
    token='fixture-session';
    await view.submit();
    expect(sent).toHaveLength(2);
    expect(view.uncertain.value).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    await view.submit();
    expect(sent).toHaveLength(3);
    expect(sent[1]).toStrictEqual(sent[2]);
    expect(sent[0]['Idempotency-Key']).toBe(sent[1]['Idempotency-Key']);
    expect(sent[1]['If-Match']).toMatch(/^"[a-f0-9]{64}"$/);
    expect(emit).toHaveBeenCalledExactlyOnceWith('saved');
    expect(await f.db.select().from(schema.systemLog)).toHaveLength(2);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('fails closed if the runtime can rewrite receipts or the original audit is unavailable',async()=>{
  await registerUser();
  const h=await preview();
  await f.exec('grant update(seal) on cinashop_user_removal.receipt to removal_admin');
  try {expect((await call(h)).status).toBe(503);}
  finally {await f.exec('revoke update(seal) on cinashop_user_removal.receipt from removal_admin');}
  await f.exec("delete from system_log where type='legacy_user_create'");
  const before=await state();
  expect((await call(h)).status).toBe(409);
  expect((await call()).status).toBe(409);
  expect(await state()).toEqual(before);
});

it('rolls back if authority is revoked or an order appears during the audit',async()=>{
  await registerUser();
  const before=await state();
  for(const body of ["update system_role set rules='user.manage' where id=8100",
    'insert into store_order(uid) values('+uid+')']) {
    const h=await preview();
    await f.exec(`create function fixture_late_change() returns trigger language plpgsql security definer as $$
      begin ${body}; return new; end; $$;
      create trigger fixture_late_change after insert on system_log for each row execute function fixture_late_change()`);
    try {
      expect((await call(h)).status).toBe(body.startsWith('update')?ApiErrorCode.ERR_AUTH:409);
      expect(await state()).toEqual(before);
      expect(await f.db.select().from(schema.storeOrder)).toHaveLength(0);
    } finally {await f.exec('drop trigger fixture_late_change on system_log; drop function fixture_late_change()');}
  }
});
