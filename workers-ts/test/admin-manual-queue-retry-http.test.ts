import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import { INSTALL_MANUAL_RETRY } from '@/migrations/adminManualQueueRetry';
import { deliveryService,expressCompany,orderWaybillJob,storeOrder as order,storeOrderCartInfo as cart,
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
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external calls'));
  f=await adminLegacyHttp([order,cart,storeOrderStatus,storeOrderRefund,storeOrderRefundPayment,storeOrderInvoice,
    storeOrderPromotions,storeOrderWriteoff,systemSupplier,systemLog,user,expressCompany,deliveryService,
    outbox,flow,trade,orderWaybillJob,systemConfig,storeConfig,queueList,queueAuxiliary],[full,...denied]);
  session.mockReturnValue(f.session);
  await f.exec(INVOICE_EVIDENCE_SQL);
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
    grant select on store_order to retry_owner;
    grant select on all tables in schema public to retry_admin;
    grant update on system_admin,system_role,store_order,store_order_cart_info,express_company,system_log to retry_admin;
    grant update on order_waybill_job,store_order_outbox,store_order_refund,store_order_refund_payment,store_order_invoice to retry_admin;
    grant update(id) on store_order_status to retry_admin;
    grant insert on store_order_status,store_order_outbox,system_log to retry_admin;
    grant usage on all sequences in schema public to retry_admin;
    begin; set local role retry_owner;
    ${INSTALL_MANUAL_RETRY}
    grant usage on schema cinashop_manual_retry to retry_admin;
    grant execute on function cinashop_manual_retry.finish_v1(integer,text,text,integer[],integer) to retry_admin;
    commit;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec(`truncate store_order,store_order_cart_info,store_order_status,store_order_outbox,system_log,queue_list,queue_auxiliary restart identity;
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
      'X-Admin-Confirmed':['queue-retry',55,7,tag??(items===undefined?'pending':'review'),key].join(':'),
      ...(items===undefined?{}:{'X-Dispatch-Manifest':items}),...(tag?{'If-Match':'"'+tag+'"'}:{}),...extra});
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const raw=await response.text();
    expect(raw).not.toMatch(/opaque-key|private-payload|secret-|SENT-10|cinashop_manual_retry|queue_auxiliary|system_log/iu);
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
  expect(requiredAdminPermission('GET',path.slice(0,-1)+'8')).toBeNull();
  for(const role of denied)expect((await run(key,undefined,undefined,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await run(key,undefined,undefined,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect(await (await f.request(path,null)).json()).toMatchObject({status:ApiErrorCode.ERR_LOGIN,data:null});
  const head=await f.request(path,full,'HEAD');
  expect(head.status).toBe(405);
  expect(head.headers.get('cache-control')).toContain('no-store');
  for(const extra of [{'X-Admin-Confirmed':'yes'},{Purpose:'prefetch'},{Origin:'https://other.example'},{'X-Supplier-Id':'1'},
    {'If-Match':'*'},{'Content-Length':'1'}] as Record<string,string>[])
    expect((await run(key,manifest,undefined,full,extra)).status).toBe(400);
  for(const url of [path+'?id=55',path.replace('/55/','/055/'),path.slice(0,-1)+'8',path.slice(0,-1)+'07'])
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
  const fn='cinashop_manual_retry.finish_v1(integer,text,text,integer[],integer)';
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

it('mounts the retry dialog, preserves a lost receipt and never places tracking data in the URL',async()=>{
  const row={id:55,type:7,source:'admin',status:3,is_del:0,total_num:3,surplus_num:2,runtime_authority:'legacy_history_only'};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/ManualQueueRetry.vue');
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
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());

  const sent:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(config.method).toBe('get');
    expect(http.getUri(config)).toBe(path);
    const headers:Record<string,string>={};
    for(const name of ['Idempotency-Key','X-Admin-Confirmed','If-Match','X-Dispatch-Manifest']){
      const value=config.headers.get(name);
      if(value)headers[name]=value;
    }
    sent.push(headers);
    const data=await run(headers['Idempotency-Key'],undefined,undefined,full,headers);
    if(sent.length===3)throw Error('lost confirmation');
    return {config,data,status:200,headers:{}};
  };
  try{
    app.mount({});
    await view.load();
    expect(view.draft.value?.entries).toHaveLength(2);
    for(const line of view.draft.value.entries){line.code='LOCAL';line.number='TEST-'+line.id;}
    await view.load();
    expect(view.review.value?.orders).toHaveLength(2);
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
