import { sql } from 'drizzle-orm';
import { ADMIN_CITY_CANCELLATION_SQL } from '@/migrations/adminCityCancellation';
import { cancelCityDelivery } from '@/services/admin/AdminCityCancellation';
import { readCityCancellation } from '@/services/admin/AdminCityCancellationInput';
import { AdminCityDeliveryRecordService } from '@/services/admin/AdminCityDeliveryRecordService';
import { checkArchiveCharge } from '@/services/admin/AdminCityCancellationFees';
import { md5 } from '@/utils/jwt';
import { systemLog } from '@/models/schema';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeDeliveryOrder,storeOrder,systemStore,systemSupplier,systemMenus,systemConfig,
  customerCityDeliveryJob,customerCityDeliveryAttempt,customerCityDeliveryBinding,cityDeliveryCallbackEvent,
  cityDeliveryCallbackWatermark,cityDeliveryCallbackOutbox,cityDeliveryReconciliationCase } from '@/models/schema';
import { cityDeliverySubjectHash } from '@/services/delivery/DadaCityDeliveryCallback';
import { CityDeliveryCallbackService } from '@/services/delivery/CityDeliveryCallbackService';
import { DadaCityDeliveryProvider, dadaApiSignature } from '@/services/delivery/DadaCityDeliveryProvider';
import { readCityDeliverySettingsInTx } from '@/services/delivery/CityDeliverySettingsResolver';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const prefix='/adminapi/order/delivery_order/cancelForm/', path=prefix+'3';
const grant='city_delivery_cancel_form.view', view='city_delivery_record.view', both=view+',order.manage', full=both+','+grant;
const cancelGrant='city_delivery_cancel.manage';
const writable=full+','+cancelGrant;
const denied=[grant,view,view+','+grant,'order.manage,'+grant,both,both+',1491,998,city_delivery_archive.manage',full+',config.view'];
const options=[{id:1,reason:'顾客变更地址'},{id:5,reason:'其他'}];
const reply=()=>Response.json({status:'success',code:0,result:options.map(x=>({...x,private:'do-not-return'}))});
const remote = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => reply());
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  f=await adminLegacyHttp([systemLog,storeDeliveryOrder,storeOrder,systemStore,systemSupplier,systemConfig,
    customerCityDeliveryJob,customerCityDeliveryAttempt,customerCityDeliveryBinding,
    cityDeliveryCallbackEvent,cityDeliveryCallbackWatermark,cityDeliveryCallbackOutbox,cityDeliveryReconciliationCase],
    [full,...denied,writable],crypto.randomUUID(),{syntheticCityCipher:true});
  open.mockReturnValue(f.session);
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`create unique index fixture_delivery_id on store_delivery_order(id);
    create unique index test_city_event on city_delivery_callback_event(provider,event_key);
    create unique index test_city_outbox on city_delivery_callback_outbox(event_id);
    create role cancel_owner nologin; create role cancel_admin nologin;
    grant create on database "${db.name}" to cancel_owner;
    grant references on store_delivery_order to cancel_owner;
    grant update on store_order,store_delivery_order,customer_city_delivery_job,customer_city_delivery_attempt,
      customer_city_delivery_binding,city_delivery_callback_event,city_delivery_callback_outbox,
      city_delivery_callback_watermark,city_delivery_reconciliation_case,system_store,system_supplier,system_config to cancel_owner;
    grant select on all tables in schema public to cancel_admin;
    grant update on system_admin,system_role to cancel_admin;
    grant insert on system_log,city_delivery_callback_event,city_delivery_callback_outbox to cancel_admin;
    grant usage on all sequences in schema public to cancel_admin;
    set role cancel_owner;
    ${ADMIN_CITY_CANCELLATION_SQL}
    grant usage on schema cinashop_city_cancel to cancel_admin;
    grant select,insert on all tables in schema cinashop_city_cancel to cancel_admin;
    grant execute on function cinashop_city_cancel.lock_sources() to cancel_admin;
    reset role;`);
  Object.assign(f.env,{DADA_APP_KEY:'fixture-key',DADA_APP_SECRET:'private-secret',DADA_SOURCE_ID:'fixture-source',DADA_CLIENT_ID:'client',
    UU_APP_KEY:'fixture-uu',UU_APP_ID:'uu-id',UU_OPEN_ID:'uu-open',UU_API_TIMESTAMP_UNIT:'seconds',
    CUSTOMER_CITY_UU_ORIGIN_BINDING_CONTRACT:'uu-v3-originId-return-v1'});
  await f.db.insert(systemMenus).values({id:998,apiUrl:'order/delivery_order/cancelForm/:id',access:1,authType:2,methods:'GET',uniqueAuth:grant});
  await f.exec("update system_admin set division_id=1 where id=8107");
},30000);
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v!==null&&typeof v==='object'?
  Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
async function seed(provider:'dada'|'uu'='dada') {
  const station=provider==='dada'?1:2,requestKey=crypto.randomUUID();
  await f.exec(`reset role; truncate cinashop_city_cancel.observation,cinashop_city_cancel.receipt,cinashop_city_cancel.intent,system_log,store_order,store_delivery_order,customer_city_delivery_binding,customer_city_delivery_job,
    customer_city_delivery_attempt,city_delivery_callback_event,city_delivery_callback_watermark,
    city_delivery_callback_outbox,city_delivery_reconciliation_case,system_config;
    update system_role set rules='${full}' where id=8100;
    insert into system_config(menu_name,value) values('city_delivery_status','1'),('dada_delivery_status','1'),('uu_delivery_status','1');
    insert into store_order(id,uid,order_id,paid,status,delivery_type,delivery_id,delivery_code)
      values(8,41,'ORIGIN',1,1,'city_delivery','NO-3','${provider}');
    insert into store_delivery_order(id,oid,uid,order_id,delivery_no,station_type,status,fee,receiver_phone)
      values(3,8,41,'SYN-3','NO-3',${station},0,9.70,'13511122222')`);
  const settings=await readCityDeliverySettingsInTx(f.db,f.env);
  const authority={values:settings.values,dada_client_id:f.env.DADA_CLIENT_ID,dada_callback_token:'',uu_callback_token:'',
    timestamp_unit:'seconds',callback_origin:'',uu_binding_contract:'uu-v3-originId-return-v1'};
  const identity={requestedOrderId:8,rootOrderId:8,orderId:8,customerUid:41,storeId:0,supplierId:0};
  const intent={identity,root_store_id:0,cart_ids:[],issue:{provider,provider_order_id:'SYN-3',station:{type:0,relation_id:0}},
    payload:{station_type:station,cargo_weight:'1',delivery_remark:''},settings_revision:settings.snapshot.revision,
    provider_authority_revision:createHmac('sha256',f.env.APP_KEY)
      .update('customer-city-provider-authority-v1\0'+JSON.stringify(canonical(authority))).digest('hex')};
  await f.db.insert(customerCityDeliveryJob).values({...identity,id:1,actorUid:21,serviceId:11,actorAuthVersion:'d'.repeat(32),
    actorExpiresAt:123,scopeKey:'a'.repeat(64),requestKey,requestHash:'b'.repeat(64),provider,providerOrderId:'SYN-3',
    intent,intentHash:createHash('sha256').update(JSON.stringify(canonical(intent))).digest('hex'),status:'ADMITTED',addTime:10,updateTime:11});
  await f.db.insert(customerCityDeliveryAttempt).values({id:2,jobId:1,requestKey,phase:'ACCEPTED',startedTime:10,issuedTime:10,
    updateTime:11,result:{provider_order_id:'SYN-3',delivery_no:'NO-3',distance:100,fee:'9.70'}});
  await f.db.insert(customerCityDeliveryBinding).values({jobId:1,attemptId:2,deliveryOrderId:3,orderId:8,rootOrderId:8,
    customerUid:41,storeId:0,supplierId:0,provider,providerOrderId:'SYN-3',active:1,addTime:11,updateTime:11});
}
beforeEach(async()=>{
  remote.mockReset();
  vi.stubGlobal('fetch',remote);
  expect(globalThis.fetch).toBe(remote);
  await seed();
});

async function get(role:string|null=full, url=path, headers:Record<string,string>={}) {
  const res=await f.request(url,role,'GET',undefined,headers);
  expect(res.headers.get('Cache-Control')).toContain('no-store');
  const body=await res.json() as {status:number;data:unknown};
  expect(JSON.stringify(body)).not.toMatch(/private-secret|SYN-3|13511122222|do-not-return|fixture-|SQL|customer_city|intent_hash/);
  return body;
}
async function rows() {
  return Promise.all([f.db.select().from(storeOrder),f.db.select().from(storeDeliveryOrder),
    f.db.select().from(customerCityDeliveryJob),f.db.select().from(customerCityDeliveryBinding),f.db.select().from(customerCityDeliveryAttempt)]);
}
it('reads Dada choices with an empty signed body and no side effects, prices or order disclosure',async()=>{
  const before=await rows();
  expect(await get()).toEqual({status:200,msg:expect.any(String),data:{id:3,provider:'dada',delivery_no:'NO-3',status:0,
    can_submit:false,deduct_fee:null,fields:[{field:'cancel_reason_id',type:'select',required:true,options},
      {field:'cancel_reason',type:'textarea',required:false,maxLength:255}]}});
  expect(await rows()).toEqual(before);
  expect(remote).toHaveBeenCalledOnce();
  const [url,init]=remote.mock.calls[0];
  expect(url).toBe('https://newopen.imdada.cn/api/order/cancel/reasons');
  expect(init).toMatchObject({method:'POST',redirect:'error'});
  const {signature,...fields}=JSON.parse(String(init?.body));
  expect(fields).toEqual({app_key:'fixture-key',source_id:'fixture-source',timestamp:expect.any(Number),body:'',format:'json',v:'1.0'});
  expect(signature).toBe(dadaApiSignature(fields,'private-secret'));
});
it('uses required UU text and a verified pre-pickup watermark, refusing later or pending events',async()=>{
  await seed('uu');
  const subject=cityDeliverySubjectHash('uu','SYN-3');
  await f.exec(`update store_delivery_order set status=2;
    update store_order set delivery_id='13100000000';
    insert into city_delivery_callback_event(id,provider,source,event_key,replay_key,payload_hash,subject_key_hash,client_id,
      provider_order_id,provider_status,provider_update_time,payload,status)
      values(1,'uu','callback',repeat('a',64),'${crypto.randomUUID()}',repeat('b',64),'${subject}','test','SYN-3','3',100,'{}','APPLIED');
    insert into city_delivery_callback_watermark(provider,subject_key_hash,last_event_id,last_event_key,last_state,last_rank,provider_update_time,terminal)
      values('uu','${subject}',1,repeat('a',64),'WAITING_PICKUP',20,100,0);
    insert into city_delivery_callback_outbox(event_id,replay_key,status) select id,replay_key,'COMPLETED' from city_delivery_callback_event`);
  expect(await get()).toMatchObject({status:200,data:{id:3,provider:'uu',can_submit:false,deduct_fee:null,status:2,
    fields:[{field:'cancel_reason',type:'textarea',required:true,maxLength:255}]}});
  await f.exec("update city_delivery_callback_outbox set status='PENDING'");
  expect((await get()).status).toBe(409);
  await f.exec("update city_delivery_callback_outbox set status='COMPLETED';update city_delivery_callback_watermark set terminal=1");
  expect((await get()).status).toBe(409);
  expect(remote).not.toHaveBeenCalled();
});
it('separates explicit authorization from numeric menus, delivery archive, viewing and order management',async()=>{
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for(const role of denied) expect(await get(role),role).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
  for(const role of [null,'customer']) expect((await get(role)).status).not.toBe(200);
  for(const url of [prefix+'0',prefix+'03',prefix+'2147483648',prefix+'%33',path+'?store_id=1'])
    expect((await get(full,url)).status).toBe(400);
  for(const headers of [{'sec-purpose':'prefetch'},{'sec-fetch-site':'cross-site'},{'x-admin-id':'2'}] as Record<string,string>[])
    expect((await get(full,path,headers)).status).toBe(400);
  expect((await f.request(path,full,'HEAD')).status).toBe(405);
  expect(remote).not.toHaveBeenCalled();
});
it('fails closed on inactive attempts, changed ownership, competing shipments and inconsistent results',async()=>{
  for(const update of [
    'update store_order set paid=0','update store_order set uid=42','update store_order set store_id=4',
    'update store_delivery_order set status=3','update store_delivery_order set status=1',
    "update store_order set delivery_id='another-shipment'",
    "update store_delivery_order set delivery_no='other'",'update customer_city_delivery_binding set active=0',
    "update customer_city_delivery_job set status='UNKNOWN'","update customer_city_delivery_attempt set result='{}'",
    "insert into store_delivery_order(id,oid,uid,order_id,station_type) values(4,8,41,'OTHER',2)",
    "update system_config set value='0' where menu_name='dada_delivery_status'",
  ]) {
    await seed();await f.exec(update);
    expect([409,503],update).toContain((await get()).status);
  }
  expect(remote).not.toHaveBeenCalled();
});
it('rejects malformed or contradictory provider choices and rechecks authority after external work',async()=>{
  for(const body of ['{"code":0,"code":0,"status":"success","result":[{"id":1,"reason":"bad"}]}',
    ...[[],[options[0],options[0]],[{id:0,reason:'x'}],[{id:1,reason:'<script>'}],[{id:1,reason:'private-secret'}],[{id:1,reason:'fixture-source'}]]
      .map(result=>JSON.stringify({code:0,status:'success',result})), 'x'.repeat(32769)]) {
    remote.mockResolvedValueOnce(new Response(body));
    expect((await get()).status).toBe(503);
  }
  remote.mockImplementationOnce(async()=>{await f.exec("update store_order set delivery_id='NO-3'");return reply();});
  expect((await get()).status).toBe(409);
  await seed();
  remote.mockImplementationOnce(async()=>{await f.exec('update store_delivery_order set status=3');return reply();});
  expect((await get()).status).toBe(409);
  await seed();
  remote.mockImplementationOnce(async()=>{await f.exec("update system_role set rules='' where id=8100");return reply();});
  expect((await get()).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('mounts the form, copies only a complete reason and drops replies after a login change',async()=>{
  const record={id:3,delivery_no:'NO-3',station_type:1,status:0};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/CityCancelForm.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'city-record' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'city-record',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios', 'vue'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: resolve(filename, '..'), contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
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
  const app = renderer.createApp({ setup() { view = component.setup({record}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session',rules=full;
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:rules.split(','), menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const writeText=vi.fn(async (_text:string)=>{});
  vi.stubGlobal('navigator',{clipboard:{writeText}});
  const sent:string[]=[];
  http.defaults.adapter=async config=>{
    sent.push(config.method+' '+http.getUri(config));
    const data=await get();
    if (sent.length===2) token='changed';
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.load();
    expect(view.choices.value).toEqual(options);
    view.selected.value=5;
    await view.copy();
    expect(writeText).not.toHaveBeenCalled();
    view.note.value='顾客另有安排';
    await view.copy();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('5 · 其他\n顾客另有安排');
    expect(sent).toEqual(['get '+path]);
    await view.load();
    expect(view.choices.value).toBeNull();
    expect(view.message.value).toContain('刷新');
    expect(sent).toEqual(['get '+path,'get '+path]);
    rules=writable;
    const posted:string[]=[];
    http.defaults.adapter=async config=>{
      if(config.method==='get')return {config,data:await get(),status:200,headers:{}};
      posted.push(http.getUri(config));
      const data=await send(config.data);
      return {config,data,status:200,headers:{}};
    };
    await view.load();
    view.selected.value=5;view.note.value='顾客更改地址';
    preflight();
    await view.preview();
    expect(view.review.value).toMatchObject({delivery_no:'NO-3',reason:'其他'});
    await view.submit();
    expect(posted).toEqual([actionPath]);
    view.accepted.value=true;
    view.note.value='用户要求取消';
    expect(view.review.value).toBeUndefined();
    expect(view.accepted.value).toBe(false);
    preflight();
    await view.preview();
    view.accepted.value=true;
    preflight();
    remote.mockResolvedValueOnce(Response.json({status:'success',code:0,result:{}})).mockResolvedValueOnce(detailReply(5));
    await Promise.all([view.submit(),view.submit()]);
    expect(posted).toEqual([actionPath,actionPath,actionPath]);
    expect(view.message.value).toContain('达达查单已确认取消');
    expect(view.message.value).toContain('2.30 元');
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});

it('persists only bound cancellation queries and blocks a second preflight while projection is pending',async()=>{
  const before=await rows();
  const provider=new DadaCityDeliveryProvider(f.env);
  const service=new CityDeliveryCallbackService(f.session.container,f.env);
  const detail=(orderId:string)=>Response.json({status:'success',code:0,result:{orderId,statusCode:5,deductFee:'2.30'}});
  remote.mockResolvedValueOnce(detail('NO-3')).mockResolvedValueOnce(detail('SYN-3'));
  expect(globalThis.fetch).toBe(remote);
  await expect(provider.query('SYN-3')).rejects.toThrow('dada_query_order_mismatch');
  expect(await f.db.select().from(cityDeliveryCallbackEvent)).toHaveLength(0);
  const verified=await provider.queryDetail('SYN-3');
  expect(verified.cancellationFee).toBe('2.30');
  const receipt=await service.receive(verified.event);
  expect(receipt.duplicate).toBe(false);
  expect(await service.receive(verified.event)).toEqual({...receipt,duplicate:true});
  expect(await f.db.select().from(cityDeliveryCallbackEvent)).toMatchObject([
    {source:'query',providerOrderId:'SYN-3',providerStatus:'5',status:'RECEIVED'}]);
  expect(await f.db.select().from(cityDeliveryCallbackOutbox)).toMatchObject([{eventId:receipt.eventId,status:'PENDING'}]);
  expect((await get()).status).toBe(409);
  expect(remote).toHaveBeenCalledTimes(2);
  expect(await rows()).toEqual(before);
});

const requestData=()=>({action:'preview',request_id:crypto.randomUUID(),delivery_no:'NO-3',
  cancel_reason_id:5,cancel_reason:'顾客要求取消配送'});
async function useRole(rules=writable){
  await f.exec(`reset role;update system_role set rules='${rules}' where id=8100;set role cancel_admin`);
  const [admin]=await f.db.execute(sql`select pwd from system_admin where id=8100`);
  const actor={id:8100,authVersion:md5(String(admin.pwd)),expiresAt:Math.floor(Date.now()/1000)+1800};
  return async (data:object)=>{
    expect(globalThis.fetch).toBe(remote);
    const req=new Request('https://fixture.invalid/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    return cancelCityDelivery(f.session.container,f.env,actor,3,await readCityCancellation(req));
  };
}
const detailReply=(statusCode=1)=>Response.json({status:'success',code:0,result:{orderId:'SYN-3',
  statusCode,fetchTime:'',finishTime:'',cancelTime:statusCode===5?'2026-12-20':'',deductFee:statusCode===5?'2.30':0}});
function preflight(){
  remote.mockResolvedValueOnce(reply()).mockResolvedValueOnce(detailReply());
}
async function prepare(){
  const perform=await useRole(), preview=requestData();
  preflight();
  const result=await perform(preview);
  expect(result).toMatchObject({id:3,preview:true,delivery_no:'NO-3',deduct_fee:null,fee_locked:false,reason_label:'其他'});
  if(!result.preview)throw Error('preview expected');
  expect(JSON.stringify(result)).not.toMatch(/SYN-3|13511122222|private-secret|fixture-/);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
  return {perform,confirm:{...preview,action:'confirm',revision:result.revision,expires_at:result.expires_at,accept_actual_fee:true}};
}
it('commits consent before one cancellation, then records an independent terminal query for the existing outbox',async()=>{
  const before=await rows(),{perform,confirm}=await prepare();
  preflight();
  let committed=false;
  remote.mockImplementationOnce(async()=>{
    const [row]=await f.db.execute(sql`select i.actor,i.delivery_id,i.reason_id,i.accepts_actual_fee,
      (select count(*)::int from system_log) as logs from cinashop_city_cancel.intent i`);
    committed=row?.actor===8100 && row.delivery_id===3 && row.reason_id===5 && row.accepts_actual_fee===true && row.logs===1;
    return Response.json({code:0,status:'success',result:{deduct_fee:2.30}});
  }).mockResolvedValueOnce(detailReply(5));
  const result=await perform(confirm);
  expect(committed).toBe(true);
  expect(result).toEqual({id:3,preview:false,request_id:confirm.request_id,replayed:false,may_retry:false,submission:'ACCEPTED',provider_cancelled:true,fee_disputed:false,deduct_fee:'2.30'});
  expect(await perform(confirm)).toEqual({...result,replayed:true});
  expect(remote.mock.calls.map(call=>String(call[0]).split('/api/order/')[1])).toEqual(
    ['cancel/reasons','status/query','cancel/reasons','status/query','formalCancel','status/query']);
  expect(JSON.parse(JSON.parse(String(remote.mock.calls[4][1]?.body)).body)).toEqual({
    order_id:'SYN-3',cancel_reason_id:5,cancel_reason:confirm.cancel_reason});
  expect(await f.db.select().from(cityDeliveryCallbackOutbox)).toHaveLength(1);
  expect(await f.db.select().from(cityDeliveryCallbackEvent)).toMatchObject([{providerStatus:'5',source:'query'}]);
  expect(await rows()).toEqual(before);
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toMatch(/SYN-3|顾客|13511122222|private-secret/);
  const service=new AdminCityDeliveryRecordService(f.session.container);
  expect((await service.detail('3')).record.deduct_fee).toBeNull();
  await expect(checkArchiveCharge(f.db,3,'0.00')).rejects.toMatchObject({code:409});
  // Model the existing asynchronous projection having finished on this attempt.
  await f.exec(`reset role;
    update store_delivery_order set status=-1;
    update store_order set status=0,delivery_type='',delivery_id='',delivery_code='';
    update customer_city_delivery_job set status='CANCELLED';
    update customer_city_delivery_binding set active=0;
    update city_delivery_callback_event set status='APPLIED';
    update city_delivery_callback_outbox set status='COMPLETED';
    insert into city_delivery_callback_watermark(provider,subject_key_hash,last_event_id,last_event_key,last_state,
      last_rank,provider_update_time,terminal)
      select provider,subject_key_hash,id,event_key,'CANCELLED',90,provider_update_time,1 from city_delivery_callback_event;
    set role cancel_admin`);
  expect((await service.detail('3')).record.deduct_fee).toBe('2.30');
  expect((await service.records()).items[0].deduct_fee).toBe('2.30');
  expect(await checkArchiveCharge(f.db,3,'0.00')).toBe('2.30');
  await f.exec('reset role;update customer_city_delivery_binding set attempt_id=22;set role cancel_admin');
  expect((await service.detail('3')).record.deduct_fee).toBeNull();
});

it('refuses overbroad grants, stale authorization, modified reasons and malformed confirmations',async()=>{
  const deniedAction=await useRole(full+',998,1491');
  await expect(deniedAction(requestData())).rejects.toMatchObject({code:ApiErrorCode.ERR_AUTH});
  expect(remote).not.toHaveBeenCalled();
  const {perform,confirm}=await prepare();
  for(const change of [{accept_actual_fee:false},{accept_actual_fee:1},{action:'submit'},{price:0},{cancel_reason:' '},
    {cancel_reason_id:'5'},{request_id:'broken'},{delivery_no:['NO-3']},{expires_at:0}])
    await expect(perform({...confirm,...change})).rejects.toMatchObject({code:400});
  expect(remote).toHaveBeenCalledTimes(2);
  await expect(perform({...confirm,cancel_reason:'不同原因'})).rejects.toMatchObject({code:409});
  await useRole(full);
  await expect(perform(confirm)).rejects.toMatchObject({code:ApiErrorCode.ERR_AUTH});
  expect(remote).toHaveBeenCalledTimes(3);
  expect(await f.db.execute(sql`select * from cinashop_city_cancel.intent`)).toHaveLength(0);
});

it('never sends on a concurrent order change or if the audit grant was lost',async()=>{
  const {perform,confirm}=await prepare();
  preflight();
  await f.exec('reset role; revoke insert on system_log from cancel_admin;set role cancel_admin');
  try {await expect(perform(confirm)).rejects.toMatchObject({code:503});}
  finally {await f.exec('reset role;grant insert on system_log to cancel_admin;set role cancel_admin');}
  remote.mockResolvedValueOnce(reply()).mockImplementationOnce(async()=>{
    await f.exec('reset role;update store_order set refund_status=1;set role cancel_admin');
    return detailReply();
  });
  await expect(perform(confirm)).rejects.toMatchObject({code:409});
  expect(remote).toHaveBeenCalledTimes(6);
  expect(await f.db.execute(sql`select * from cinashop_city_cancel.intent`)).toHaveLength(0);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
});
it('does not resubmit after a transport failure or a missing receipt',async()=>{
  const {perform,confirm}=await prepare();
  preflight();
  remote.mockRejectedValueOnce(Error('secret')).mockResolvedValueOnce(detailReply());
  const data=await perform(confirm);
  expect(data).toMatchObject({submission:'UNKNOWN',deduct_fee:null,may_retry:false});
  expect(await perform(confirm)).toEqual({...data,replayed:true});
  await f.exec('reset role;truncate cinashop_city_cancel.receipt;set role cancel_admin');
  expect(await perform(confirm)).toEqual({...data,replayed:true});
  await expect(perform(requestData())).rejects.toMatchObject({code:409});
  await expect(perform({...confirm,cancel_reason_id:1})).rejects.toMatchObject({code:409});
  expect(remote).toHaveBeenCalledTimes(6);
  expect(await f.db.select().from(cityDeliveryCallbackEvent)).toHaveLength(0);
});

const actionPath='/adminapi/order/delivery_order/cancel/3';
async function send(data:object|string,role:string|null=writable,url=actionPath,headers?:Record<string,string>){
  expect(globalThis.fetch).toBe(remote);
  await f.exec('set role cancel_admin');
  const response=await f.request(url,role,'POST',typeof data==='string'?data:JSON.stringify(data),headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const body=await response.json() as {status:number;data:any};
  expect(JSON.stringify(body)).not.toMatch(/private-secret|SYN-3|13511122222|fixture-|SQL|customer_city|intent_hash/);
  return body;
}

it('enforces the exact authenticated POST and keeps the preview separate from fee consent',async()=>{
  const preview=requestData();
  expect(requiredAdminPermission('POST',actionPath)).toBe(cancelGrant);
  expect(requiredAdminPermission('GET',actionPath)).toBeNull();
  expect((await send(preview,null)).status).not.toBe(200);
  expect((await send(preview,full)).status).toBe(ApiErrorCode.ERR_AUTH);
  for(const url of [actionPath+'?id=3',actionPath+'00?x=1',actionPath.slice(0,-1)+'03'])
    expect((await send(preview,writable,url)).status).toBe(400);
  for(const headers of [{'sec-fetch-site':'cross-site'},{'x-store-id':'1'},{'x-admin-id':'1'},{'content-encoding':'gzip'}] as Record<string,string>[])
    expect((await send(preview,writable,actionPath,headers)).status).toBe(400);
  expect((await send('{"action":"confirm",'+JSON.stringify(preview).slice(1))).status).toBe(400);
  expect(remote).not.toHaveBeenCalled();
  preflight();
  const result=await send(preview);
  expect(result).toMatchObject({status:200,data:{preview:true,deduct_fee:null,fee_locked:false}});
  const {revision,expires_at}=result.data;
  const confirm={...preview,action:'confirm',revision,expires_at,accept_actual_fee:true};
  preflight();
  remote.mockResolvedValueOnce(Response.json({code:0,status:'success',result:{deduct_fee:3}}))
    .mockResolvedValueOnce(detailReply(5));
  const final=await send(confirm);
  expect(final).toMatchObject({status:200,data:{submission:'ACCEPTED',provider_cancelled:true,fee_disputed:true,deduct_fee:null}});
  expect(await send(confirm)).toEqual({...final,data:{...final.data,replayed:true}});
  expect(remote).toHaveBeenCalledTimes(6);
});

it('rejects installation drift and rolls back if a log trigger changes the subject',async()=>{
  const {perform,confirm}=await prepare();
  await f.exec('reset role;grant execute on function cinashop_city_cancel.lock_sources() to public;set role cancel_admin');
  try{await expect(perform(confirm)).rejects.toMatchObject({code:503});}
  finally{await f.exec('reset role;revoke execute on function cinashop_city_cancel.lock_sources() from public;set role cancel_admin');}
  expect(remote).toHaveBeenCalledTimes(2);
  await f.exec(`reset role;
    create function test_city_change() returns trigger language plpgsql security definer as $$
      begin update store_order set refund_status=1;return NEW;end $$;
    create trigger test_city_after_log after insert on system_log for each row execute function test_city_change();
    set role cancel_admin`);
  preflight();
  try{await expect(perform(confirm)).rejects.toMatchObject({code:409});}
  finally{await f.exec('reset role;drop trigger test_city_after_log on system_log;drop function test_city_change()');}
  expect(remote).toHaveBeenCalledTimes(4);
  expect(await f.db.select().from(storeOrder)).toMatchObject([{refundStatus:0}]);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
  expect(await f.db.execute(sql`select * from cinashop_city_cancel.intent`)).toHaveLength(0);
});
