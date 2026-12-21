import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import { createContainerFromDb } from '@/lib/di';
import { OrderWaybillJobService,isOrderWaybillJobMessage } from '@/services/waybill/OrderWaybillJobService';
import { INSTALL_QUEUE_WAYBILL, ATTACH_QUEUE_WAYBILL } from '@/migrations/adminQueueWaybill';
import { INSTALL_MANUAL_RETRY } from '@/migrations/adminManualQueueRetry';
import { deliveryService,expressCompany,orderWaybillJob,orderWaybillJobAction,storeOrder as order,storeOrderCartInfo as cart,
  storeOrderInvoice,storeOrderPromotions,storeOrderOutbox as outbox,storeOrderRefund,storeOrderRefundPayment,
  storeOrderStatus,storeOrderWriteoff,supplierFlowingWater as flow,supplierTransactions as trade,
  storeConfig,systemConfig,systemLog,systemMenus,systemSupplier,user,queueList,queueAuxiliary } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {session}=vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const grant='queue_retry.manage';
const grants=[grant,'legacy_runtime.view','system.manage','order.manage','manual_dispatch.manage','order_dispatch.manage'];
const full=grants.join(','),denied=[...grants.map(k=>grants.filter(v=>v!==k).join(',')),full.replace(grant,'900'),full+',user.view'];
const path='/adminapi/queue/again/do_queue/55/7',manifest='12:LOCAL:TEST-12,11:LOCAL:TEST-11';
const wbBase=['legacy_runtime.view','system.manage','order.manage','order_dispatch.manage','order_batch_dispatch.manage','waybill.manage'];
const wbGrants=[...wbBase,grant,'queue_stop.manage'];
const wbAll=wbGrants.join(','),wbDenied=wbGrants.map(key=>wbGrants.filter(v=>v!==key).join(','));
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external calls'));
  f=await adminLegacyHttp([order,cart,storeOrderStatus,storeOrderRefund,storeOrderRefundPayment,storeOrderInvoice,
    storeOrderPromotions,storeOrderWriteoff,systemSupplier,systemLog,user,expressCompany,deliveryService,
    outbox,flow,trade,orderWaybillJob,orderWaybillJobAction,systemConfig,storeConfig,queueList,queueAuxiliary],[full,...denied,wbAll,...wbDenied]);
  session.mockReturnValue(f.session);
  await f.exec(INVOICE_EVIDENCE_SQL);
  await f.db.insert(user).values({uid:77,status:1});
  await f.db.insert(deliveryService).values({id:77,uid:77,type:0,relationId:0,status:1,nickname:'配送样本',phone:'13900000077'});
  await f.db.insert(expressCompany).values({id:1,code:'LOCAL',name:'样本快递',isShow:1,status:1});
  await f.db.insert(systemMenus).values({id:900,type:1,access:1,authType:2,methods:'GET',
    uniqueAuth:grant,apiUrl:'queue/again/do_queue/<id>/<type>'});
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`update system_admin set division_id=1 where id=8108;
    create unique index dispatch_notice on store_order_outbox(event_key);
    create unique index queue_header_key on queue_list(id,type,status);
    create role retry_owner nologin; create role retry_admin nologin;
    grant create on database "${db.name}" to retry_owner;
    grant select,update on queue_list,queue_auxiliary to retry_owner;
    grant select on store_order,order_waybill_job to retry_owner;
    grant insert on order_waybill_job,order_waybill_job_action to retry_admin;
    grant select on all tables in schema public to retry_admin;
    grant update on delivery_service,"user" to retry_admin;
    grant update on system_admin,system_role,store_order,store_order_cart_info,express_company,system_log to retry_admin;
    grant update on order_waybill_job,store_order_outbox,store_order_refund,store_order_refund_payment,store_order_invoice to retry_admin;
    grant update(id) on store_order_status to retry_admin;
    grant insert on store_order_status,store_order_outbox,system_log to retry_admin;
    grant usage on all sequences in schema public to retry_admin;
    begin; set local role retry_owner;
    ${INSTALL_MANUAL_RETRY}
    ${INSTALL_QUEUE_WAYBILL}
    grant select on cinashop_manual_retry.waybill to retry_admin;
    grant execute on function cinashop_manual_retry.link_v1(integer,integer,uuid,text,text,integer[],text[]) to retry_admin;
    grant usage on schema cinashop_manual_retry to retry_admin;
    grant execute on function cinashop_manual_retry.finish_v2(integer,integer,text,text,integer[],integer) to retry_admin;
    reset role;
    ${ATTACH_QUEUE_WAYBILL}
    commit;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec(`truncate cinashop_manual_retry.waybill,order_waybill_job,order_waybill_job_action,system_config,store_order,store_order_cart_info,store_order_status,store_order_outbox,system_log,queue_list,queue_auxiliary restart identity;
    update delivery_service set status=1,phone='13900000077' where uid=77;
    update system_role set rules='${full}' where id=8100;
    insert into queue_list(id,type,status,total_num,surplus_num,finish_time,execute_key,queue_in_value)
      values(55,7,3,3,2,100,'opaque-key','private-payload');
    insert into queue_auxiliary(id,binding_id,type,relation_id,status,add_time,other) values
      (21,55,3,10,1,70,'secret-a'),(22,55,3,11,2,71,'secret-b'),(23,55,3,12,0,72,'secret-c')`);
  for(const id of [10,11,12]){
    await f.db.insert(order).values({id,orderId:'dispatch_'+id,uid:11,paid:1,payTime:11,payType:'yue',
      shippingType:1,supplierAllocationStatus:2,cartId:String(500+id),payPrice:'20.00',totalPrice:'20.00',totalNum:4,
      ...(id===10?{status:1,deliveryType:'express',deliveryCode:'LOCAL',deliveryId:'SENT-10',deliveryName:'样本快递'}:{})});
    await f.db.insert(cart).values({id,oid:id,cartId:String(500+id),uid:11,productId:71,
      settlePrice:'4.00',cartNum:4,splitSurplusNum:4,surplusNum:4,cartInfo:JSON.stringify({id:String(500+id),
        cart_num:4,truePrice:'5.00',sku:{id:1,price:'5.00'},productInfo:{id:71,supplier_id:0}})});
  }
});
async function run(key:string,items?:string,tag?:string,role:string|null=full,extra:Record<string,string>={},url=path){
  await f.exec('set role retry_admin');
  try{
    const response=await f.request(url,role,'GET',undefined,{'Idempotency-Key':key,
      'X-Admin-Confirmed':['queue-retry',55,Number(url.split('/').pop()?.split('?')[0]),tag??(items===undefined?'pending':'review'),key].join(':'),
      ...(items===undefined?{}:{'X-Dispatch-Manifest':items}),...(tag?{'If-Match':'"'+tag+'"'}:{}),...extra});
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const raw=await response.text();
    expect(raw).not.toMatch(/opaque-key|private-payload|secret-|13900000077|虚拟样本|SENT-10|cinashop_manual_retry|queue_auxiliary|system_log/iu);
    return JSON.parse(raw);
  }finally{await f.exec('reset role');}
}
async function state(){
  return {orders:await f.db.select().from(order).orderBy(order.id),jobs:await f.db.select().from(queueList),
    lines:await f.db.select().from(queueAuxiliary).orderBy(queueAuxiliary.id),logs:await f.db.select().from(systemLog),
    notices:await f.db.select().from(outbox),history:await f.db.select().from(storeOrderStatus)};
}
it('retries exactly unexecuted and failed self-operated orders and commits all evidence together',async()=>{
  const before=await state(),key=crypto.randomUUID();
  expect(await run(key)).toMatchObject({status:200,data:{stage:'pending',orders:[
    {id:11,order_id:'dispatch_11'},{id:12,order_id:'dispatch_12'}]}});
  const preview=await run(key,manifest);
  expect(preview).toMatchObject({status:200,data:{stage:'review',orders:[{id:11,delivery_id:'TEST-11'},{id:12,delivery_id:'TEST-12'}]}});
  expect(await state()).toEqual(before);
  const tag=preview.data.revision;
  expect(await run(key,manifest,tag)).toMatchObject({status:200,data:{stage:'complete',order_ids:[11,12],idempotent:false}});
  const saved=await state();
  expect(saved.jobs).toMatchObject([{status:2,surplusNum:0,totalNum:3,queueInValue:'private-payload'}]);
  expect(saved.jobs[0].finishTime).toBeGreaterThan(100);
  expect(saved.jobs[0].againTime).toBe(saved.jobs[0].finishTime);
  expect(saved.orders[0]).toEqual(before.orders[0]);
  expect(saved.lines[0]).toEqual(before.lines[0]);
  for(const i of [1,2]){
    expect(saved.orders[i]).toMatchObject({status:1,deliveryId:'TEST-'+(10+i),deliveryCode:'LOCAL'});
    expect(saved.lines[i]).toEqual({...before.lines[i],status:1,updateTime:saved.jobs[0].finishTime});
  }
  expect(saved.history).toHaveLength(2);
  expect(saved.notices).toHaveLength(2);
  expect(saved.logs).toHaveLength(2);
  expect(JSON.stringify(saved.logs)).not.toMatch(/TEST-|private-payload|opaque-key|secret-/u);
  expect(await run(key,manifest,tag)).toMatchObject({status:200,data:{idempotent:true}});
  expect((await run(crypto.randomUUID(),manifest,tag)).status).toBe(409);
  expect((await run(key,manifest.replace('TEST-11','OTHER'),tag)).status).toBe(409);
  expect(await state()).toEqual(saved);
});
it('rejects ambient authority, indirect grants and unconfirmed or retargeted GET',async()=>{
  const key=crypto.randomUUID();
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path.slice(0,-1)+'8')).toBe(grant);
  expect(requiredAdminPermission('GET',path.slice(0,-1)+'6')).toBeNull();
  for(const role of denied)expect((await run(key,undefined,undefined,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await run(key,undefined,undefined,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect(await (await f.request(path,null)).json()).toMatchObject({status:ApiErrorCode.ERR_LOGIN,data:null});
  const head=await f.request(path,full,'HEAD');
  expect(head.status).toBe(405);
  expect(head.headers.get('cache-control')).toContain('no-store');
  for(const extra of [{'X-Admin-Confirmed':'yes'},{Purpose:'prefetch'},{Origin:'https://other.example'},{'X-Supplier-Id':'1'},
    {'If-Match':'*'},{'Content-Length':'1'}] as Record<string,string>[])
    expect((await run(key,manifest,undefined,full,extra)).status).toBe(400);
  for(const url of [path+'?id=55',path.replace('/55/','/055/'),path.slice(0,-1)+'6',path.slice(0,-1)+'07'])
    expect((await run(key,undefined,undefined,full,{},url)).status).toBe(400);
  for(const items of ['','11:A:A,12:B:a','11:A:B,11:A:C','11:LOCAL:TEST-11',manifest.replace('TEST-11','SENT-10'),manifest+',10:LOCAL:SENT'])
    expect((await run(key,items)).status).not.toBe(200);
  expect((await state()).history).toEqual([]);
});

it.each([
  "update queue_auxiliary set other='modified' where relation_id=10",
  "update queue_auxiliary set status=1 where relation_id=11",
  "update queue_auxiliary set relation_id=12 where relation_id=11",
  "update queue_list set queue_in_value='changed'",
  "insert into queue_list(id,type,status) values(55,3,3)",
  "update store_order set supplier_id=7 where id=10",
  "update store_order set store_id=7 where id=11",
  "update store_order set paid=0 where id=12",
  "update system_role set rules='' where id=8100",
])('rejects stale or ambiguous dispatch before any delivery after %s',async change=>{
  const key=crypto.randomUUID(),preview=await run(key,manifest);
  expect(preview.status).toBe(200);
  await f.exec(change);
  const before=await state();
  expect((await run(key,manifest,preview.data.revision)).status).not.toBe(200);
  expect(await state()).toEqual(before);
});
it('rolls back fulfillment, progress and notifications on an incomplete audit or a changed routine',async()=>{
  const key=crypto.randomUUID(),tag=(await run(key,manifest)).data.revision,before=await state();
  const fn='cinashop_manual_retry.finish_v2(integer,integer,text,text,integer[],integer)';
  await f.exec('grant execute on function '+fn+' to public');
  try{expect((await run(key,manifest,tag)).status).toBe(503);}
  finally{await f.exec('revoke execute on function '+fn+' from public');}
  await f.exec(`create function block_retry() returns trigger language plpgsql as $$
    begin if new.type='manual_queue_retry' then raise exception 'failed'; end if; return new; end $$;
    create trigger reject_retry before insert on system_log for each row execute function block_retry()`);
  try{expect((await run(key,manifest,tag)).status).toBe(503);}
  finally{await f.exec('drop trigger reject_retry on system_log;drop function block_retry()');}
  expect(await state()).toEqual(before);
  expect((await run(key,manifest,tag)).status).toBe(200);
});

it.each([[7,false],[8,false],[8,true],[9,false],[10,false]] as const)('mounts type %i (stop %s), replays a lost receipt and keeps private data out of the URL',async (kind,stop)=>{
  const url=stop?stop8:channelPath(kind),role=kind===8?wbAll:full;
  if(kind===8){await seedWaybill();if(stop)await launch();}
  else if(kind!==7)await channel(kind);
  const row={id:55,type:kind,source:'admin',status:stop?1:3,is_del:0,total_num:3,surplus_num:2,runtime_authority:'legacy_history_only'};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, kind===8?'src/components/QueueWaybill.vue':'src/components/ManualQueueRetry.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'queue-retry' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'queue-retry',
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
  const app = renderer.createApp({ setup() { view = component.setup({row}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:role.split(','), menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());

  const sent:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(config.method).toBe('get');
    expect(http.getUri(config)).toBe(url);
    const headers:Record<string,string>={};
    for(const name of ['Idempotency-Key','X-Admin-Confirmed','If-Match','X-Dispatch-Manifest']){
      const value=config.headers.get(name);
      if(value)headers[name]=value;
    }
    sent.push(headers);
    const data=await run(headers['Idempotency-Key'],undefined,undefined,role,headers,url);
    if(sent.length===(kind===8?2:3))throw Error('lost confirmation');
    return {config,data,status:200,headers:{}};
  };
  try{
    app.mount({});
    if(kind===8){
      await view.check();
      expect(view.review.value?.orders).toHaveLength(2);
      expect(view.review.value.stop).toBe(stop);
      await view.submit();
      expect(view.uncertain.value).toBe(true);
      expect(emit).not.toHaveBeenCalled();
      const saved=await wbState();
      expect(saved.waybills.map(j=>j.status)).toEqual(Array(2).fill(stop?'CLOSED':'PENDING'));
      await view.submit();
      expect(emit).toHaveBeenCalledWith('completed');
      expect(sent).toHaveLength(3);
      expect(sent[1]).toEqual(sent[2]);
      expect(await wbState()).toEqual(saved);
      return;
    }
    await view.load();
    expect(view.draft.value?.entries).toHaveLength(2);
    for(const line of view.draft.value.entries){
      if(kind===9)line.rider='77';
      else if(kind===10)line.content='虚拟样本-'+line.id;
      else {line.code='LOCAL';line.number='TEST-'+line.id;}
    }
    await view.load();
    expect(view.review.value?.orders).toHaveLength(2);
    if(kind===10)expect(view.review.value.orders[0].content).toBe('虚拟样本-11');
    if(kind===9)expect(view.review.value.orders[1]).toMatchObject({delivery_uid:77,delivery_name:'配送样本'});
    await view.submit();
    expect(view.uncertain.value).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    const saved=await state();
    expect(saved.history).toHaveLength(2);
    await view.submit();
    expect(emit).toHaveBeenCalledWith('completed');
    expect(sent).toHaveLength(4);
    expect(sent[2]).toEqual(sent[3]);
    expect(await state()).toEqual(saved);
    token='next-session';
    await expect(view.draft.value.review(view.draft.value.entries)).rejects.toThrow();
    expect(sent).toHaveLength(4);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

function channelPath(kind:number){return path.slice(0,-1)+kind;}
function virtualItem(id:number,content='虚拟样本-'+id){return id+':'+Buffer.from(content).toString('base64url');}
async function channel(kind:number){
  await f.exec(`update queue_list set type=${kind};update queue_auxiliary set type=${kind-4};
    update store_order set delivery_code='',delivery_name='',delivery_id='' where id=10;`);
  if(kind===9){
    await f.exec(`update store_order set shipping_type=3 where id=12;
      update store_order set delivery_type='send',delivery_name='配送样本',delivery_uid=77,delivery_id='13900000077',verify_code='100000000000' where id=10`);
    return '11:77,12:77';
  }
  await f.exec(`update store_order set product_type=case when id=11 then 2 else 3 end;
    update store_order_cart_info set product_type=case when oid=11 then 2 else 3 end;
    update store_order set delivery_type='fictitious',fictitious_content='虚拟样本-10' where id=10`);
  return [virtualItem(11),virtualItem(12)].join(',');
}

it.each([9,10])('fulfills queue type %i without exposing delivery secrets and verifies its exact receipt',async kind=>{
  const key=crypto.randomUUID(),url=channelPath(kind);
  const request=(lines?:string,tag?:string)=>run(key,lines,tag,full,{},url);
  expect(requiredAdminPermission('GET',url)).toBe(grant);
  expect((await request()).status).toBe(409);
  const items=await channel(kind),before=await state();
  expect(await request()).toMatchObject({status:200,data:{type:kind,stage:'pending'}});
  const preview=await request(items);
  expect(preview.status).toBe(200);
  expect(preview.data.orders).toEqual([11,12].map(id=>({id,order_id:'dispatch_'+id,total_num:4,
    ...(kind===9?{delivery_uid:77,delivery_name:'配送样本'}:{delivery_type:'fictitious'})})));
  expect(await state()).toEqual(before);
  const tag=preview.data.revision;
  const result=await request(items,tag);
  expect(result).toMatchObject({status:200,data:{stage:'complete',type:kind,order_ids:[11,12],idempotent:false}});
  const saved=await state();
  expect(saved.jobs[0]).toMatchObject({type:kind,status:2,surplusNum:0});
  expect(saved.lines.map(x=>x.status)).toEqual([1,1,1]);
  expect(saved.orders[0]).toEqual(before.orders[0]);
  expect(saved.lines[0]).toEqual(before.lines[0]);
  for(const order of saved.orders.slice(1)){
    expect(order).toMatchObject(kind===9?{status:1,deliveryType:'send',deliveryUid:77,deliveryId:'13900000077',verifyCode:expect.stringMatching(/^\d{12}$/u)}
      :{status:1,deliveryType:'fictitious',deliveryUid:0,fictitiousContent:'虚拟样本-'+order.id});
    if(kind===9)expect(JSON.stringify([saved.logs,result])).not.toContain(order.verifyCode);
  }
  expect(saved.history).toHaveLength(2);
  expect(saved.notices).toHaveLength(2);
  expect(saved.logs).toHaveLength(2);
  expect(JSON.stringify(saved.logs)).not.toMatch(/13900000077|虚拟样本/u);
  if(kind===9)await f.exec('update delivery_service set status=0');
  expect(await request(items,tag)).toMatchObject({status:200,data:{idempotent:true}});
  expect(await state()).toEqual(saved);
  await f.exec(`update store_order set ${kind===9?"verify_code='123456789012'":"fictitious_content='other'"} where id=11`);
  expect((await request(items,tag)).status).toBe(409);
});

it.each([9,10])('rejects wrong grants, invalid lines and changed assignments on channel %i',async kind=>{
  const key=crypto.randomUUID(),url=channelPath(kind),items=await channel(kind);
  const request=(lines:string,tag?:string)=>run(key,lines,tag,full,{},url);
  expect((await run(key,items,undefined,denied[0],{},url)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await run(key,items,undefined,full,{'X-Admin-Confirmed':'queue-retry:55:7:review:'+key},url)).status).toBe(400);
  for(const invalid of [manifest,items.split(',')[0],items+',12:77',...(kind===9
    ?['11:00,12:77','11:77,12:999','11:77,12:2147483648']
    :['11:_w,12:_w',virtualItem(11,'<x>')+','+virtualItem(12),virtualItem(11,'x'.repeat(501))+','+virtualItem(12)])])
    expect((await request(invalid)).status).not.toBe(200);
  const tag=(await request(items)).data.revision;
  expect(tag).toMatch(/^[a-f0-9]{64}$/u);
  await f.exec(kind===9?"update delivery_service set phone='13900000088'":"update store_order_cart_info set product_type=1 where oid=12");
  const before=await state();
  expect((await request(items,tag)).status).toBe(409);
  expect(await state()).toEqual(before);
  expect(before.history).toEqual([]);
});

const retry8=channelPath(8),stop8='/adminapi/queue/stop/wrong_queue/55';
async function seedWaybill(){
  await f.exec("update store_order set real_name='收件样本',user_address='测试收件地址',user_phone='13900000123';update queue_list set type=8;update queue_auxiliary set type=4");
  const options={open:'1',id:'1',temp_id:'PLATFORM',to_name:'平台仓库',to_tel:'13900000077',to_address:'平台发件地址'};
  await f.db.insert(systemConfig).values(Object.entries(options).map(([k,value])=>({menuName:'config_export_'+k,value,isStore:0})));
}
async function waybill(stop:boolean,key:string,tag?:string,role:string|null=wbAll,extra:Record<string,string>={}){
  return run(key,undefined,tag,role,{'X-Admin-Confirmed':[stop?'queue-stop':'queue-retry',55,8,tag??'pending',key].join(':'),...extra},
    stop?stop8:retry8);
}
async function wbState(){
  return {...await state(),waybills:await f.db.select().from(orderWaybillJob).orderBy(orderWaybillJob.id),
    actions:await f.db.select().from(orderWaybillJobAction),links:await f.db.execute(sql`select * from cinashop_manual_retry.waybill order by job_id`)};
}
async function launch(){
  const key=crypto.randomUUID(),before=await wbState(),preview=await waybill(false,key);
  expect(preview).toMatchObject({status:200,data:{type:8,stage:'review',carrier:'样本快递',orders:[{id:11},{id:12}]}});
  expect(await wbState()).toEqual(before);
  const tag=preview.data.revision;
  const admitted=await waybill(false,key,tag);
  expect(admitted).toMatchObject({status:200,data:{stage:'queued',idempotent:false,jobs:[
    {order_id:11,status:'PENDING'},{order_id:12,status:'PENDING'}]}});
  return {key,tag};
}

it('queues only pending waybills and stops both before issuance, with durable duplicate handling',async()=>{
  await seedWaybill();
  const {key,tag}=await launch(),running=await wbState();
  expect(running.jobs[0]).toMatchObject({status:1,surplusNum:2,finishTime:0});
  expect(running.lines.map(r=>r.status)).toEqual([1,0,0]);
  expect(running.waybills).toHaveLength(2);
  expect(running.history).toEqual([]);
  expect(running.notices).toEqual([]);
  expect(await waybill(false,key,tag)).toMatchObject({status:200,data:{idempotent:true}});
  expect((await waybill(false,crypto.randomUUID())).status).toBe(409);
  expect(await wbState()).toEqual(running);
  const stopKey=crypto.randomUUID(),preview=await waybill(true,stopKey);
  expect(preview).toMatchObject({status:200,data:{stage:'review',orders:[{id:11},{id:12}]}});
  expect(await wbState()).toEqual(running);
  const revision=preview.data.revision;
  expect(await waybill(true,stopKey,revision)).toMatchObject({status:200,data:{idempotent:false,stage:'stopped',order_ids:[11,12]}});
  const stopped=await wbState();
  expect(stopped.waybills.map(j=>j.status)).toEqual(['CLOSED','CLOSED']);
  expect(stopped.jobs[0]).toMatchObject({status:3,surplusNum:2,finishTime:expect.any(Number)});
  expect(stopped.lines.map(r=>r.status)).toEqual([1,2,2]);
  expect(stopped.lines[0]).toEqual(running.lines[0]);
  expect(stopped.orders).toEqual(running.orders);
  expect(stopped.actions).toHaveLength(2);
  expect(JSON.stringify(stopped.logs)).not.toMatch(/PRIVATE|13900000077|平台仓库|secret-|private-payload/u);
  expect(await waybill(true,stopKey,revision)).toMatchObject({status:200,data:{idempotent:true}});
  expect(await waybill(false,key,tag)).toMatchObject({status:200,data:{idempotent:true,jobs:[{status:'CLOSED'},{status:'CLOSED'}]}});
  const consumer=new OrderWaybillJobService(createContainerFromDb(f.db),f.env);
  for(const j of stopped.waybills)
    expect(await consumer.processMessage({action:'processOrderWaybillJob',waybillJobId:j.id,eventKey:j.eventKey})).toBe('closed');
  expect(await wbState()).toEqual(stopped);
  await launch();
  expect((await wbState()).waybills).toHaveLength(4);
});

async function enqueued(){
  const sendBatch=vi.fn().mockResolvedValue(undefined);
  const env={...f.env,CRMEB_ONEPASS_ACCESS_KEY:'fixture-'+crypto.randomUUID(),CRMEB_ONEPASS_SECRET_KEY:'fixture-secret',
    ORDER_QUEUE:{sendBatch} as unknown as typeof f.env.ORDER_QUEUE};
  const consumer=new OrderWaybillJobService(createContainerFromDb(f.db),env);
  expect(await consumer.dispatchPending()).toMatchObject({claimed:2,enqueued:2});
  const messages=sendBatch.mock.calls[0][0].map((item:{body:unknown})=>item.body);
  expect(messages.every(isOrderWaybillJobMessage)).toBe(true);
  let counter=0;
  const fetcher=vi.fn(async (url:URL|RequestInfo)=>Response.json({status:200,data:String(url).endsWith('/v2/user/login')
    ?{access_token:'synthetic-token'}:{kuaidinum:'LOCAL-'+(++counter),label:'https://labels.example/sample.png',task_id:'test-'+counter}}));
  return {consumer,messages,fetcher};
}

it.each([false,true])('commits each actual consumer receipt independently, stop remaining = %s',async stop=>{
  await seedWaybill();
  const {key,tag}=await launch();
  const {consumer,messages,fetcher}=await enqueued();
  const stopKey=crypto.randomUUID(),early=await waybill(true,stopKey);
  expect(early.status).toBe(200);
  expect(await consumer.processMessage(messages[0],fetcher as typeof fetch)).toBe('sent');
  const partial=await wbState();
  expect(partial.jobs[0]).toMatchObject({status:1,surplusNum:1,finishTime:0});
  expect(partial.lines.map(l=>l.status)).toEqual([1,1,0]);
  expect(partial.orders[1]).toMatchObject({deliveryType:'express',deliveryId:'LOCAL-1',isStockUp:1});
  expect(await consumer.processMessage(messages[0],fetcher as typeof fetch)).toBe('already-sent');
  expect((await waybill(true,stopKey,early.data.revision)).status).toBe(409);
  expect(await wbState()).toEqual(partial);
  if(stop){
    const current=await waybill(true,stopKey);
    expect(current).toMatchObject({status:200,data:{orders:[{id:12}]}});
    expect(await waybill(true,stopKey,current.data.revision)).toMatchObject({status:200,data:{stage:'stopped',order_ids:[12]}});
  }
  expect(await consumer.processMessage(messages[1],fetcher as typeof fetch)).toBe(stop?'closed':'sent');
  const final=await wbState();
  expect(final.jobs[0]).toMatchObject({status:stop?3:2,surplusNum:stop?1:0});
  expect(final.jobs[0].finishTime).toBeGreaterThan(0);
  expect(final.lines.map(l=>l.status)).toEqual([1,1,stop?2:1]);
  expect(final.notices).toHaveLength(stop?1:2);
  const urls=fetcher.mock.calls.map(([url])=>String(url));
  expect(urls).toEqual(['https://sms.crmeb.net/api/v2/user/login',
    ...Array(stop?1:2).fill('https://sms.crmeb.net/api/v2/expr/dump')]);
  expect(await waybill(false,key,tag)).toMatchObject({status:200,data:{idempotent:true}});
  expect(await wbState()).toEqual(final);
});

it.each(["update store_order set user_address='different' where id=11",
  "update store_order_cart_info set cart_num=1 where oid=11",
  "update order_waybill_job set sender_name='other' where order_id=11",
  "update queue_list set is_del=1",
])('does not send an unreviewed parcel after %s',async change=>{
  await seedWaybill();await launch();
  const {consumer,messages,fetcher}=await enqueued();
  await f.exec(change);
  expect(await consumer.processMessage(messages[0],fetcher as typeof fetch)).toBe('dead');
  expect(fetcher).not.toHaveBeenCalled();
  expect((await wbState()).notices).toEqual([]);
});

it.each(["status='PROCESSING',attempt_count=1","status='UNKNOWN',attempt_count=1","status='DEAD'",
  "status='RETRYABLE',attempt_count=1","status='ENQUEUING'","provider_reference='already-issued'"])(
  'rejects stopping the whole batch once a job requires reconciliation after %s',async values=>{
    await seedWaybill();await launch();
    const key=crypto.randomUUID(),review=await waybill(true,key);
    await f.exec('update order_waybill_job set '+values+' where order_id=12');
    const before=await wbState();
    expect((await waybill(true,key,review.data.revision)).status).toBe(409);
    expect(await wbState()).toEqual(before);
  });

it('requires route-specific authority and rejects bare, cross-origin, ambiguous and unlinked operations',async()=>{
  await seedWaybill();
  const key=crypto.randomUUID();
  for(const stop of [false,true]){
    const path=stop?stop8:retry8;
    expect(requiredAdminPermission('GET',path)).toBe(stop?'queue_stop.manage':grant);
    expect((await waybill(stop,key,undefined,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await f.request(path,wbAll,'HEAD')).status).toBe(405);
    expect(await (await f.request(path,wbAll)).json()).toMatchObject({status:400});
    for(const [i,role] of wbDenied.entries()){
      if(wbGrants[i]===(stop?grant:'queue_stop.manage'))continue;
      expect((await waybill(stop,key,undefined,role)).status,wbGrants[i]).toBe(ApiErrorCode.ERR_AUTH);
    }
    for(const extra of [{Origin:'https://outside.example'},{'X-Dispatch-Manifest':'11:LOCAL:ONE'},
      {'X-Admin-Confirmed':'wrong'},{'X-Supplier-ID':'1'},{Purpose:'prefetch'}] as Record<string,string>[])
      expect((await waybill(stop,key,undefined,wbAll,extra)).status).toBe(400);
  }
  await f.exec("update queue_list set status=1");
  const before=await wbState();
  expect((await waybill(true,key)).status).toBe(409);
  expect(await wbState()).toEqual(before);
});
it.each([false,true])('rolls back jobs and queue progress when the %s stop receipt fails',async stop=>{
  await seedWaybill();
  if(stop)await launch();
  const key=crypto.randomUUID(),review=await waybill(stop,key),before=await wbState();
  await f.exec(`create function reject_waybill_log() returns trigger language plpgsql as $$
    begin raise exception 'reject'; end $$;
    create trigger fail_log before insert on system_log for each row execute function reject_waybill_log()`);
  try{expect((await waybill(stop,key,review.data.revision)).status).toBe(503);}
  finally{await f.exec('drop trigger fail_log on system_log;drop function reject_waybill_log()');}
  expect(await wbState()).toEqual(before);
});

it('rechecks the selected settings and the protected installation before queuing',async()=>{
  await seedWaybill();
  const key=crypto.randomUUID(),review=await waybill(false,key),before=await wbState();
  await f.exec("update system_config set value='新仓库' where menu_name='config_export_to_name'");
  expect((await waybill(false,key,review.data.revision)).status).toBe(409);
  await f.exec('alter table order_waybill_job disable trigger cinashop_settle_waybill');
  try{expect((await waybill(false,key)).status).toBe(503);}
  finally{await f.exec('alter table order_waybill_job enable trigger cinashop_settle_waybill');}
  expect(await wbState()).toEqual(before);
});

it('does not reopen a waybill explicitly closed without retry after an unknown result',async()=>{
  await seedWaybill();await launch();
  const consumer=new OrderWaybillJobService(createContainerFromDb(f.db),f.env);
  const running=await wbState();
  await f.exec("update order_waybill_job set status='UNKNOWN',attempt_count=1 where order_id=11");
  const first=running.waybills[0];
  await consumer.closeWithoutRetry(first.id,{actorType:'admin',actorId:first.actorId},{
    requestKey:crypto.randomUUID(),reason:'人工核对后关闭此笔面单任务'});
  const key=crypto.randomUUID(),review=await waybill(true,key);
  expect(review).toMatchObject({status:200,data:{orders:[{id:12}]}});
  expect((await waybill(true,key,review.data.revision)).status).toBe(200);
  const before=await wbState();
  expect(before.jobs[0].status).toBe(3);
  expect((await waybill(false,crypto.randomUUID())).status).toBe(409);
  expect(await wbState()).toEqual(before);
});
