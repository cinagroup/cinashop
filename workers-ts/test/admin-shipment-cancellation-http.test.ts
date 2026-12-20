import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { beforeAll,beforeEach,afterAll,expect,it,vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { storeOrderCartInfo,storeOrderRefund,storeOrderRefundPayment,storeOrderFulfillmentBranch,orderWaybillJob,
  storeDeliveryOrder,customerCityDeliveryJob,customerCityDeliveryBinding,storeOrder,systemConfig,systemLog,systemAdmin,systemRole,systemMenus,
  merchantShipmentCallbackEvent as event,merchantShipmentCallbackWatermark as watermark } from '@/models/schema';
import { requiredAdminPermission, AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { kuaidi100TaskSubjectHash } from '@/services/shipping/Kuaidi100MerchantShipmentCallback';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session }=vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const route='/adminapi/order/shipment_cancel_order/', path=route+'5', grant='shipment_cancel.manage';
const base='order.manage,waybill.manage',full=base+','+grant,other=full+',config.view',division=full+',user.view';
const denied=[base,grant,'order.manage,'+grant,'waybill.manage,'+grant,division,base+',910537'];
const task='PRIVATE_TASK',external=331,tracking='PRIVATE_TRACKING',orderNo='local-102',reason='重复预约';
const remoteRow={task_id:task,order_id:external,kuaidi_num:tracking,status:1,amount:'7.50',courier_name:'PRIVATE_NAME'};
const order={id:5,uid:21,totalNum:1,orderId:orderNo,kuaidiTaskId:task,kuaidiOrderId:external,deliveryId:tracking,paid:1,isStockUp:1};
const body=JSON.stringify({order_no:orderNo,cancel_msg:reason}),origin='https://sms.crmeb.net/api/v2/';
const remote=vi.fn<typeof fetch>();
let f:Awaited<ReturnType<typeof adminLegacyHttp>>, quote:typeof remoteRow,lookup:()=>Promise<Response>,cancel:()=>Promise<Response>;
const writes:unknown[]=[],urls:string[]=[];
beforeAll(async()=>{
  f=await adminLegacyHttp([storeOrder,storeOrderCartInfo,storeOrderRefund,storeOrderRefundPayment,
    storeOrderFulfillmentBranch,orderWaybillJob,storeDeliveryOrder,customerCityDeliveryJob,customerCityDeliveryBinding,
    systemConfig,systemLog,event,watermark],[full,other,...denied],crypto.randomUUID(),{syntheticWaybill:true});
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:3}).where(eq(systemAdmin.id,8102+denied.indexOf(division)));
  await f.db.insert(systemMenus).values({id:910537,apiUrl:route.slice(10)+':id',methods:'POST',uniqueAuth:grant,access:1,authType:2});
  vi.stubGlobal('fetch',remote);
  remote.mockImplementation(async(input,init)=>{
    const url=String(input),headers=new Headers(init?.headers);
    urls.push(url);
    if(init?.redirect!=='manual' || !init.signal) throw Error('transport');
    if(url===origin+'user/login' && init.method==='POST' && init.body instanceof FormData &&
      init.body.get('access_key')===f.env.CRMEB_ONEPASS_ACCESS_KEY && init.body.get('secret_key')===f.env.CRMEB_ONEPASS_SECRET_KEY)
      return Response.json({status:200,data:{access_token:'PRIVATE_TOKEN'}});
    if(headers.get('Authorization')!=='Bearer-PRIVATE_TOKEN') throw Error('auth');
    if(url===origin+'shipment/index?kuaidi_num='+tracking+'&page=1&limit=100' && init.method==='GET') return lookup();
    if(url===origin+'shipment/cancel_order' && init.method==='POST' && init.body instanceof FormData) {
      writes.push(Object.fromEntries(init.body.entries()));
      return cancel();
    }
    throw Error('forbidden external request');
  });
},30000);
beforeEach(async()=>{
  vi.stubGlobal('fetch',remote);
  await f.exec('truncate store_order_cart_info,store_order_refund,store_delivery_order,store_order,system_config,system_log,merchant_shipment_callback_event,merchant_shipment_callback_watermark restart identity');
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values({menuName:'config_shippment_open',value:'1'});
  await f.db.insert(storeOrder).values(order);
  await f.db.insert(storeOrderCartInfo).values({oid:5,uid:21,cartId:'5',cartNum:1,productId:30,
    cartInfo:JSON.stringify({oid:5,uid:21,productInfo:{id:30,supplier_id:0}})});
  quote={...remoteRow};
  lookup=async()=>Response.json({status:200,data:{count:1,list:[quote]}});
  cancel=async()=>Response.json({status:200,msg:'PRIVATE_RESULT'});
  writes.length=urls.length=0;
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});
const logs=()=>f.db.select().from(systemLog);
const orders=()=>f.db.select().from(storeOrder);
async function call(key:string,revision?:string,who:string|null=full,raw=body,h:Record<string,string>={},url=path){
  const response=await f.request(url,who,'POST',raw,{'Idempotency-Key':key,
    'X-Admin-Confirmed':['shipment-cancel',5,revision??'preview',key].join(':'),...(revision?{'If-Match':'"'+revision+'"'}:{}),...h});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const text=await response.text();
  expect(text).not.toMatch(/PRIVATE|重复预约|merchant_shipment|system_log|store_order|access_token/iu);
  return JSON.parse(text);
}
async function prepare(){
  const key=crypto.randomUUID(),result=await call(key);
  expect(result).toMatchObject({status:200,data:{request_id:key,id:5,order_id:orderNo,preview:true,amount:'7.50',
    revision:expect.stringMatching(/^[a-f0-9]{64}$/u)}});
  return {key,revision:result.data.revision as string};
}
it('binds merchant task and provider order from the signed SDK, never the mall order number',async()=>{
  const sdk=JSON.parse(readFileSync('audit/express-author-source-binding-20261026.json','utf8')).PHP_sources
    .find((item:{file:string})=>item.file==='crmeb/services/express/storage/Express.php').raw_utf8;
  expect(createHash('sha256').update(sdk).digest('hex')).toBe('e3c1ecf0273b3363a92c2b1f6585256fddd65701e12275930ffad4faea8a13a9');
  expect(sdk.split('\n')[121]).toContain('并不是系统中的订单号');
  const before=await orders(),{key,revision}=await prepare();
  expect(await logs()).toHaveLength(0);
  expect(writes).toEqual([]);
  expect(await call(key,revision)).toMatchObject({status:200,data:{preview:false,state:'accepted',local_cancelled:false,replayed:false}});
  expect((await call(key,revision)).data.replayed).toBe(true);
  expect((await call(crypto.randomUUID())).data.state).toBe('accepted');
  expect((await call(key,revision,other)).status).toBe(409);
  quote.status=99;
  expect((await call(key,revision)).data.state).toBe('cancelled');
  expect(writes).toEqual([{task_id:task,order_id:String(external),cancel_msg:reason}]);
  expect(await orders()).toEqual(before);
  expect(await logs()).toHaveLength(3);
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE|重复预约|local-102/u);
});
it('requires independent platform authority and strict confirmation before any external lookup',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('910537')).not.toContain(grant);
  const key=crypto.randomUUID();
  for (const role of [null,'customer',...denied]) expect((await call(key,undefined,role)).status).not.toBe(200);
  for (const h of ['Origin','Referer','Purpose','X-Supplier-Id','X-Method-Override','X-Admin-Id','If-Match','Idempotency-Key','X-Admin-Confirmed'])
    expect((await call(key,undefined,full,body,{[h]:'bad'})).status,h).toBe(400);
  for(const raw of [body.replace('重复预约',' '),body.replace('{','{"order_no":"local-102",'),
    body.replace('{','{"task_id":"override",'),body.replace('{','{"order_id":"331",')])
    expect((await call(key,undefined,full,raw)).status).toBe(400);
  expect((await call(key,undefined,full,body,{},path+'?x=1')).status).toBe(400);
  await f.db.update(systemConfig).set({value:'0'});
  expect((await call(key)).status).toBe(503);
  expect(urls).toHaveLength(0);
});
it('rejects wrong tenants, split, stale or shipped orders and unverified tasks',async()=>{
  const {key,revision}=await prepare();
  for (const patch of [{supplierId:1},{storeId:1},{merId:2},{paid:0},{pid:33},{isStockUp:0},{refundStatus:1},{status:1}]) {
    await f.db.update(storeOrder).set(patch);
    expect((await call(key,revision)).status).toBe(409);
    await f.db.update(storeOrder).set({...order,merId:0,supplierId:0,storeId:0,pid:0,refundStatus:0,status:0});
  }
  expect((await call(key,revision)).status).toBe(409);
  expect(urls).toHaveLength(4);
  await f.db.insert(storeOrder).values({...order,uid:2,id:6,orderId:'elsewhere',kuaidiTaskId:'different'});
  expect((await call(key)).status).toBe(409);
  expect(writes).toEqual([]);
});
it('checks remote identity, pickup, price, reason, response integrity and post-lookup permission',async()=>{
  const {key,revision}=await prepare();
  for(const patch of [{task_id:'wrong'},{order_id:5},{kuaidi_num:'other'},{amount:'7.555'},{status:10},{amount:'9.00'}]){
    quote={...remoteRow,...patch};
    expect((await call(key,revision)).status).not.toBe(200);
  }
  quote={...remoteRow};
  expect((await call(key,revision,full,body.replace(reason,'换单'))).status).toBe(409);
  for(const response of [Response.json({status:200,data:{count:2,list:[quote,quote]}}),
    new Response('{"status":400,"status":200}'),Response.redirect('https://invalid.example'),new Response('x'.repeat(1048577))]){
    lookup=async()=>response;
    expect((await call(key,revision)).status).toBe(502);
  }
  lookup=async()=>{
    await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
    return Response.json({status:200,data:{count:1,list:[quote]}});
  };
  expect((await call(key,revision)).status).not.toBe(200);
  expect(writes).toEqual([]);
  expect(await logs()).toEqual([]);
});
it('reconciles a lost reply through the list and the authoritative callback without a second cancellation',async()=>{
  const {key,revision}=await prepare();
  cancel=async()=>{throw Error('PRIVATE_TIMEOUT');};
  expect((await call(key,revision)).data.state).toBe('uncertain');
  expect((await call(key,revision)).data.state).toBe('uncertain');
  quote.status=99;
  const subject=kuaidi100TaskSubjectHash(task),digest='a'.repeat(64);
  await f.db.insert(event).values({id:1,taskId:task,providerOrderId:String(external),orderStatus:'99',subjectKeyHash:subject,
    payload:{},eventKey:digest,replayKey:crypto.randomUUID(),payloadHash:digest,status:'APPLIED'});
  await f.db.insert(watermark).values({lastEventId:1,lastEventKey:digest,lastState:'CANCELLED',lastRank:90,terminal:1,
    projectionType:'order_state',subjectKeyHash:subject});
  await f.db.update(storeOrder).set({isStockUp:0});
  expect((await call(key,revision)).data).toMatchObject({state:'cancelled',local_cancelled:true,replayed:true});
  expect(writes).toHaveLength(1);
  expect(await logs()).toHaveLength(2);
});
it('never dispatches before a durable claim and fails closed on modified history',async()=>{
  const {key,revision}=await prepare();
  await f.exec("alter table system_log add constraint no_cancel check (type<>'shipment_cancel')");
  try {
    expect((await call(key,revision)).status).toBe(503);
    expect(writes).toEqual([]);
  } finally {await f.exec('alter table system_log drop constraint no_cancel');}
  cancel=async()=>Response.json({status:400,msg:'PRIVATE_FAILURE'});
  expect((await call(key,revision)).data.state).toBe('rejected');
  await f.db.update(systemLog).set({action:'changed'});
  expect((await call(key,revision)).status).toBe(409);
  expect(writes).toHaveLength(1);
});

it.each(['lost','rejected','timeout'])('executes the mounted order panel for %s without resubmitting',async scenario=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/AdminShipmentCancellation.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'shipment-cancel' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'shipment-cancel',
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
  const app = renderer.createApp({ setup() { view = component.setup({id:5,orderNo}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:(full+',attachment.view').split(','), menus:[],
  }) });

vi.stubGlobal('window',new EventTarget());
  const sent:string[]=[];
  http.defaults.adapter=async config=>{
    const h=config.headers,uri=http.getUri(config);
    sent.push(config.data);
    const res=await f.request(uri,full,config.method.toUpperCase(),config.data,{
      'Idempotency-Key':h['Idempotency-Key'],'X-Admin-Confirmed':h['X-Admin-Confirmed'],
      ...(h['If-Match']?{'If-Match':h['If-Match']}:{}),
    });
    const data=await res.json();
    if (sent.length===2 && scenario==='lost') throw Error('lost receipt');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    view.reason.value=reason;
    await view.run('preview');
    expect(view.review.value.amount).toBe('7.50');
    view.confirmation.value='wrong';
    await view.run('commit');
    expect(writes).toHaveLength(0);
    view.confirmation.value=orderNo;
    if (scenario==='rejected') cancel=async()=>Response.json({status:400});
    if (scenario==='timeout') cancel=async()=>{throw Error('network timeout');};
    await Promise.all([view.run('commit'),view.run('commit')]);
    const message=scenario==='lost'?'未核实':scenario==='rejected'?'拒绝':'暂未确认';
    expect(view.notice.value).toContain(message);
    await view.run('commit');
    if (scenario==='lost') quote.status=99;
    await view.run('lookup');
    expect(view.notice.value).toContain(scenario==='lost'?'已确认取消':message);
    if (scenario==='lost') expect(view.notice.value).toContain('等待寄件回调');
    expect(sent).toEqual([body,body,JSON.stringify({order_no:orderNo})]);
    expect(writes).toHaveLength(1);
    token='changed';
    await view.run('lookup');
    expect(sent).toHaveLength(3);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('rolls back order changes induced by an audit trigger before sending to the carrier',async()=>{
  const {key,revision}=await prepare();
  await f.exec(`create function drift() returns trigger language plpgsql as $$
    begin update store_order set status=1 where id=5; return new; end $$;
    create trigger drift_on_log after insert on system_log for each row execute function drift()`);
  try {
    expect((await call(key,revision)).status).toBe(409);
    expect(writes).toEqual([]);
    expect(await logs()).toEqual([]);
    expect((await orders())[0].status).toBe(0);
  } finally { await f.exec('drop trigger drift_on_log on system_log; drop function drift()'); }
});
it('preserves the dispatch record when permissions change during the outbound request',async()=>{
  const {key,revision}=await prepare();
  cancel=async()=>{
    await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
    return Response.json({status:200});
  };
  expect((await call(key,revision)).status).not.toBe(200);
  expect(await logs()).toHaveLength(1);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  quote.status=99;
  expect((await call(key,revision)).data.state).toBe('cancelled');
  expect(writes).toHaveLength(1);
});
it('allows only status checks after an explicit rejection, including with a fresh lookup key',async()=>{
  const {key,revision}=await prepare();
  cancel=async()=>Response.json({status:400,msg:'PRIVATE_REJECT'});
  expect((await call(key,revision)).data.state).toBe('rejected');
  const lookupKey=crypto.randomUUID();
  expect((await call(lookupKey,undefined,full,JSON.stringify({order_no:orderNo}),
    {'X-Admin-Confirmed':'shipment-cancel:5:lookup:'+lookupKey})).data.state).toBe('rejected');
  expect(writes).toHaveLength(1);
});

it('excludes delegated items, conflicting refund records and local delivery attempts before lookup',async()=>{
  const key=crypto.randomUUID();
  await f.db.update(storeOrderCartInfo).set({cartInfo:'{"productInfo":{"supplier_id":13}}'});
  expect((await call(key)).status).not.toBe(200);
  await f.db.update(storeOrderCartInfo).set({cartInfo:'{"productInfo":{"id":30}}'});
  await f.db.insert(storeOrderRefund).values({storeOrderId:5,orderId:'related'});
  expect((await call(key)).status).toBe(409);
  await f.db.delete(storeOrderRefund);
  await f.db.insert(storeDeliveryOrder).values({oid:5,orderId:orderNo,stationType:1});
  expect((await call(key)).status).toBe(409);
  expect(urls).toEqual([]);
});
