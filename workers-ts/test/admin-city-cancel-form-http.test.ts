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
const denied=[grant,view,view+','+grant,'order.manage,'+grant,both,both+',1491,998,city_delivery_archive.manage',full+',config.view'];
const options=[{id:1,reason:'顾客变更地址'},{id:5,reason:'其他'}];
const reply=()=>Response.json({status:'success',code:0,result:options.map(x=>({...x,private:'do-not-return'}))});
const remote = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => reply());
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  f=await adminLegacyHttp([storeDeliveryOrder,storeOrder,systemStore,systemSupplier,systemConfig,
    customerCityDeliveryJob,customerCityDeliveryAttempt,customerCityDeliveryBinding,
    cityDeliveryCallbackEvent,cityDeliveryCallbackWatermark,cityDeliveryCallbackOutbox,cityDeliveryReconciliationCase],
    [full,...denied],crypto.randomUUID(),{syntheticCityCipher:true});
  open.mockReturnValue(f.session);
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
  await f.exec(`truncate store_order,store_delivery_order,customer_city_delivery_binding,customer_city_delivery_job,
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
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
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
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});

it('persists only bound cancellation queries and blocks a second preflight while projection is pending',async()=>{
  await f.exec(`create unique index test_city_event on city_delivery_callback_event(provider,event_key);
    create unique index test_city_outbox on city_delivery_callback_outbox(event_id)`);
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
