import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import type { AppVariables,Env } from '@/env';
import { errorHandler } from '@/middleware/error';
import { erpAuthState,erpConnection,erpCredential,erpOperation } from '@/models/erp';
import { systemAdmin,systemConfig,systemLog,systemMenus,systemRole,systemStore,systemSupplier,storeProduct,storeProductAttrValue,storeProductStockRecord } from '@/models/schema';
import { expressCompany,storeOrder as order,storeOrderCartInfo as cart,storeOrderFulfillmentBranch,
  storeOrderOutbox as outbox,storeOrderRefund,storeOrderStatus as history,orderWaybillJob } from '@/models/schema';
import { reserveRefundQuantities } from '@/services/order/RefundQuantityReservation';
import { erpapiRoutes } from '@/routes/erpapi';
import { ERP_CALLBACK_METHODS,erpCanonical,erpOrderedQuery,erpPushSign,erpPopSign,erpSha256 } from '@/services/erp/ErpProtocol';
import { createToken,md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {session}=vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const manage='erp.connection.manage',secret='erp.connection.secret.read',view='erp.connection.view';
const roles=[manage,secret,view,manage+',user.view',secret+',user.view','9401','9402'];
const directory='/adminapi/erp/connections';
const appKey='synthetic_app',appSecret='PRIVATE-app-secret';
const origin='https://callback.example.test';
const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
const jwt=new Map<string,string>();
let f:Awaited<ReturnType<typeof adminLegacyHttp>>,id:string;
let urls:Record<'stock'|'deliver'|'cancel'|'refund_receive',string>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No live ERP network'));
  f=await adminLegacyHttp([systemConfig,systemStore,systemSupplier,systemLog,storeProduct,storeProductAttrValue,storeProductStockRecord,
    order,cart,storeOrderFulfillmentBranch,outbox,storeOrderRefund,history,orderWaybillJob,expressCompany],roles);
  await f.exec('CREATE UNIQUE INDEX erp_notice ON store_order_outbox(event_key)');
  await f.db.insert(expressCompany).values({id:1,code:'SF',name:'模拟物流',isShow:1,status:1});
  session.mockReturnValue(f.session);
  f.env.ERP_CONFIG_KEY=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  f.env.ERP_CALLBACK_ORIGIN=origin;
  await f.exec(readFileSync(resolve(import.meta.dirname,'../src/migrations/maintenance/0181_erp_connection_lifecycle.sql'),'utf8'));
  await f.db.insert(systemConfig).values(Object.entries({erp_open:'1',erp_type:'1',jst_appkey:appKey,
    jst_appsecret:appSecret,jst_default_shopid:'8'}).map(([menuName,value])=>({menuName,value:JSON.stringify(value)})));
  await f.db.insert(systemMenus).values([manage,secret].map((uniqueAuth,i)=>({
    id:9401+i,type:1,access:1,authType:2,methods:'GET',apiUrl:'erpapi/auth'+(i?'/access_token':''),uniqueAuth,
  })));
  for(const admin of await f.db.select().from(systemAdmin)){
    jwt.set(roles[admin.id-8100],(await createToken(admin.id,'admin',md5(admin.pwd),f.env.APP_KEY)).token);
    if([8103,8104].includes(admin.id))await f.db.update(systemAdmin).set({divisionId:8}).where(eq(systemAdmin.id,admin.id));
  }
  app.use('*',async(c,next)=>{c.set('container',f.session.container);await next();});
  app.route('/erpapi',erpapiRoutes);
  app.onError(errorHandler);
},30000);
afterAll(async()=>{await f?.close();vi.restoreAllMocks();});
beforeEach(async()=>{
  vi.mocked(fetch).mockReset().mockRejectedValue(Error('Unexpected network'));
  await f.exec('TRUNCATE store_order,store_order_cart_info,store_order_outbox,store_order_refund,store_order_status,store_product,store_product_attr_value,store_product_stock_record,erp_operation,erp_credential,erp_auth_state,erp_connection,system_log');
  await f.db.update(systemRole).set({rules:manage}).where(eq(systemRole.id,8100));
  const created=await (await f.request(directory,manage,'POST',JSON.stringify({name:'合成平台'}))).json<any>();
  expect(created).toMatchObject({status:200,data:{capability_once:true,connection:{state:'enrolled',revision:1}}});
  id=created.data.connection.id;
  urls=created.data.callback_urls;
});
async function get(path:string,role?:string,method='GET',extra:Record<string,string>={}){
  const response=await app.request(origin+'/erpapi/'+path,{method,headers:{
    ...(role?{Authorization:'Bearer '+jwt.get(role)}:{}),...extra}},f.env);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  const raw=await response.text();
  if(path.startsWith('auth/call_back?'))expect(response.status).toBe(JSON.parse(raw).code===0?200:JSON.parse(raw).status);
  if(!path.startsWith('auth/access_token?')||role!==secret)expect(raw).not.toContain('PRIVATE');
  return JSON.parse(raw);
}
const auth=(role=manage)=>get('auth?connection='+id,role);
const token=(role=secret)=>get('auth/access_token?connection='+id,role);
async function issue(){
  const result=await auth();
  expect(result).toMatchObject({status:200,data:{'0':{app_key:appKey,charset:'utf-8'}}});
  const params=result.data['0'];
  const url=new URL(result.data.jump_url);
  expect(url.origin+url.pathname).toBe('https://openweb.jushuitan.com/auth');
  expect(Object.fromEntries(url.searchParams)).toStrictEqual({...params,timestamp:String(params.timestamp)});
  expect(params.sign).toBe(erpPopSign(params,appSecret));
  expect(params.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return params.state as string;
}
function callback(state:string,code:string,valid=true){
  const params={app_key:appKey,state,code};
  return get('auth/call_back?'+new URLSearchParams({...params,sign:erpPopSign(params,valid?appSecret:'wrong')}));
}
const success=(suffix:string)=>Response.json({code:0,data:{access_token:'PRIVATE-access-'+suffix,
  refresh_token:'PRIVATE-refresh-'+suffix,expires_in:3600}});
const rows=()=>f.db.select().from(erpCredential);
const connection=async()=>(await f.db.select().from(erpConnection))[0];
const states=()=>f.db.select().from(erpAuthState);
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);

it('exchanges one signed callback and keeps the encrypted token outside ordinary management and audit responses',async()=>{
  const state=await issue();
  expect(await states()).toMatchObject([{stateHash:erpSha256(state),state:'issued',actorId:8100,connectionId:id}]);
  expect((await callback(state,'PRIVATE-code',false)).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
  vi.mocked(fetch).mockResolvedValueOnce(success('one'));
  expect(await callback(state,'PRIVATE-code')).toEqual({code:0});
  const [url,options]=vi.mocked(fetch).mock.calls[0];
  expect(url).toBe('https://openapi.jushuitan.com/openWeb/auth/accessToken');
  expect(options).toMatchObject({method:'POST',redirect:'manual'});
  const form=Object.fromEntries(new URLSearchParams(String(options!.body)));
  expect(form).toMatchObject({app_key:appKey,code:'PRIVATE-code',grant_type:'authorization_code',charset:'utf-8'});
  expect(form.sign).toBe(erpPopSign(form,appSecret));
  expect(await states()).toMatchObject([{state:'consumed',exchangeLeaseHash:null,codeHash:erpSha256('PRIVATE-code')}]);
  expect(await rows()).toMatchObject([{version:1,state:'usable',authStateHash:erpSha256(state),
    accessTokenSealed:expect.stringMatching(/^erp:v1:/),refreshTokenSealed:expect.stringMatching(/^erp:v1:/)}]);
  for(const role of [manage,view,'9402'])expect((await token(role)).status).not.toBe(200);
  expect(await token()).toStrictEqual({status:200,msg:'PRIVATE-access-one'});
  expect((await callback(state,'PRIVATE-code')).status).toBe(403);
  expect(fetch).toHaveBeenCalledTimes(1);
  const list=await (await f.request(directory,view)).json<any>();
  expect(list.data.list).toMatchObject([{id,authorized:true}]);
  expect(JSON.stringify([await states(),await rows(),await logs(),list])).not.toMatch(/PRIVATE|cap=/);
  expect((await logs()).map(row=>JSON.parse(row.action).operation)).toEqual(['enroll','authorize']);
});
it('rejects an older outstanding link once another callback for the same revision has committed',async()=>{
  const older=await issue(),newer=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('new')).mockResolvedValueOnce(success('old'));
  expect(await callback(newer,'PRIVATE-new')).toEqual({code:0});
  const before=await rows();
  expect((await callback(older,'PRIVATE-old')).status).toBe(409);
  expect(await rows()).toEqual(before);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await token()).toEqual({status:200,msg:'PRIVATE-access-new'});
});
it('blocks division-scoped management and credential disclosure even with named grants',async()=>{
  for(const role of [roles[3],secret,view,'9401'])expect((await auth(role)).status,role).not.toBe(200);
  expect(await states()).toEqual([]);
  const state=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('one'));
  expect(await callback(state,'PRIVATE-code')).toEqual({code:0});
  expect((await token(roles[4])).status).not.toBe(200);
});
it('rejects a changed state after the provider call and never publishes its credential',async()=>{
  const state=await issue();
  vi.mocked(fetch).mockImplementationOnce(async()=>{
    await f.db.update(erpAuthState).set({codeHash:'c'.repeat(64)}).where(eq(erpAuthState.stateHash,erpSha256(state)));
    return success('drift');
  });
  expect((await callback(state,'PRIVATE-code')).status).toBe(409);
  expect(await rows()).toEqual([]);
  expect(await states()).toMatchObject([{state:'failed',errorCode:'authorization_incomplete'}]);
  expect(await logs()).toHaveLength(1);
});

async function bind(revision:number){
  return (await f.request(directory+'/'+id+'/bindings',manage,'PUT',JSON.stringify({
    revision,bindings:[{provider_shop_id:8,store_id:0,supplier_id:0}],
  }))).json<any>();
}
it('keeps in-flight codes exclusive without holding the SQL transaction over the exchange',async()=>{
  const first=await issue(),second=await issue();
  let competing:unknown;
  vi.mocked(fetch).mockImplementationOnce(async()=>{
    competing=await callback(second,'PRIVATE-other');
    return success('won');
  });
  expect(await callback(first,'PRIVATE-one')).toEqual({code:0});
  expect(competing).toMatchObject({status:409});
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await token()).toEqual({status:200,msg:'PRIVATE-access-won'});
});
it('requires a new binding for the replacement account and rejects reused codes without an exchange',async()=>{
  const state=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('one'));
  expect(await callback(state,'PRIVATE-initial')).toEqual({code:0});
  expect(await connection()).toMatchObject({revision:2,state:'enrolled',bindings:[]});
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({code:0,data:{shops:[{shop_id:8,shop_name:'平台'}],has_next:false}}));
  expect(await bind(2)).toMatchObject({status:200,data:{connection:{revision:3,state:'active',scope_revision:2}}});
  const fresh=await issue();
  expect((await callback(fresh,'PRIVATE-initial')).status).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(2);
  vi.mocked(fetch).mockResolvedValueOnce(success('two'));
  expect(await callback(fresh,'PRIVATE-next')).toEqual({code:0});
  expect(await connection()).toMatchObject({revision:4,state:'enrolled',bindings:[],scopeRevision:3,shopObservationHash:null});
  expect(await rows()).toMatchObject([{version:2,authStateHash:erpSha256(fresh),shopObservationHash:null}]);
  expect((await bind(3)).status).toBe(409);
  expect(await token()).toEqual({status:200,msg:'PRIVATE-access-two'});
  expect(fetch).toHaveBeenCalledTimes(3);
});
it.each(['role','division','failure','connection','lease'] as const)('does not acknowledge a failed exchange after %s drift',async mode=>{
  const state=await issue();
  const original=await connection();
  vi.mocked(fetch).mockImplementationOnce(async()=>{
    if(mode==='role')await f.db.update(systemRole).set({rules:view}).where(eq(systemRole.id,8100));
    if(mode==='division')await f.db.update(systemAdmin).set({divisionId:5}).where(eq(systemAdmin.id,8100));
    if(mode==='failure')return Response.json({code:0,data:{access_token:'PRIVATE-incomplete'}});
    if(mode==='connection')await f.db.update(erpConnection).set({name:'中途变化'});
    if(mode==='lease')await f.db.update(erpAuthState).set({leaseExpiresAt:Math.floor(Date.now()/1000)+200});
    return success('bad');
  });
  try{
    const result=await callback(state,'PRIVATE-code');
    expect(result.status).toBe(mode==='role'||mode==='division'?403:mode==='failure'?503:409);
    expect(await states()).toMatchObject([{state:'failed',exchangeLeaseHash:null,errorCode:'authorization_incomplete'}]);
    expect(await rows()).toEqual([]);
    expect(await logs()).toHaveLength(1);
    if(mode!=='connection')expect(await connection()).toEqual(original);
  }finally{
    await f.db.update(systemAdmin).set({divisionId:0}).where(eq(systemAdmin.id,8100));
  }
});
it.each(['issued','consumed'] as const)('rolls back downstream changes to an %s authorization record',async phase=>{
  const mutation=phase==='issued'?
    "UPDATE erp_auth_state SET error_code='tampered' WHERE state_hash=NEW.state_hash;":
    "UPDATE erp_auth_state SET code_hash=repeat('1',64) WHERE state='consumed';";
  const table=phase==='issued'?'erp_auth_state':'system_log';
  await f.exec(`CREATE FUNCTION erp_auth_corrupt() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN ${mutation} RETURN NEW; END $$;
    CREATE CONSTRAINT TRIGGER erp_auth_corrupt AFTER INSERT ON ${table}
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_auth_corrupt()`);
  try{
    if(phase==='issued'){
      expect((await auth()).status).toBe(409);
      expect(await states()).toEqual([]);
    }else{
      const state=await issue();
      vi.mocked(fetch).mockResolvedValueOnce(success('bad'));
      expect((await callback(state,'PRIVATE-code')).status).toBe(409);
      expect(await states()).toMatchObject([{state:'failed'}]);
    }
    expect(await rows()).toEqual([]);
    expect(await logs()).toHaveLength(1);
    expect((await connection()).revision).toBe(1);
  }finally{await f.exec(`DROP TRIGGER erp_auth_corrupt ON ${table}; DROP FUNCTION erp_auth_corrupt()`);}
});
it('never returns or binds a credential without its original consumed authorization',async()=>{
  const state=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('one'));
  expect(await callback(state,'PRIVATE-code')).toEqual({code:0});
  await f.db.update(erpAuthState).set({state:'failed',errorCode:'invalidated'});
  expect((await token()).status).toBe(503);
  expect((await bind(2)).status).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(1);
});

async function authorizeShop(){
  const state=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('linked'));
  expect(await callback(state,'PRIVATE-grant')).toEqual({code:0});
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({code:0,data:{shops:[{shop_id:8,shop_name:'平台'}],has_next:false}}));
  expect(await bind(2)).toMatchObject({status:200,data:{connection:{revision:3,state:'active'}}});
  vi.mocked(fetch).mockClear();
}
async function enrollStock(){
  await authorizeShop();
  await f.db.insert(storeProduct).values({id:10,code:'T1',isShow:0,stock:0});
  await f.db.insert(storeProductAttrValue).values({id:10,productId:10,unique:'test0010',code:'P10',stock:0});
}
function inventory(){
  return Response.json({code:0,data:{has_next:false,inventorys:[{sku_id:'P10',qty:7,order_lock:2,ts:10,
    virtual_qty:0,purchase_qty:0,in_qty:0,return_qty:0,lock_qty:0,customize_qty_1:0,customize_qty_2:0,customize_qty_3:0}]}});
}
function push(){
  return signedPush('stock',{datas:[{shop_id:8,sku_id:'P10',qty:5}]});
}
async function signedPush(kind:keyof typeof ERP_CALLBACK_METHODS,payload:object){
  const url=new URL(urls[kind==='refund-receive'?'refund_receive':kind]);
  for(const [key,value] of Object.entries({method:ERP_CALLBACK_METHODS[kind],partnerid:'erp',ts:String(Math.floor(Date.now()/1000))}))
    url.searchParams.set(key,value);
  url.searchParams.set('sign',erpPushSign(erpOrderedQuery(url.href)));
  const result=await app.request(url.href,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload)},f.env);
  const raw=await result.text();
  expect(raw).not.toMatch(/PRIVATE|cap=|SELECT |auth_state/i);
  return {status:result.status,body:JSON.parse(raw)};
}
it('uses the enrolled callback capability and bound credential to commit real stock exactly once',async()=>{
  await enrollStock();
  vi.mocked(fetch).mockImplementation(async()=>inventory());
  expect(await push()).toStrictEqual({status:200,body:{code:'0',msg:'执行成功'}});
  expect(await push()).toStrictEqual({status:200,body:{code:'0',msg:'执行成功'}});
  expect(await f.db.select().from(storeProduct)).toMatchObject([{stock:5,isShow:0}]);
  expect(await f.db.select().from(storeProductStockRecord)).toMatchObject([{productId:10,number:5}]);
  expect(await f.db.select().from(erpOperation)).toMatchObject([{kind:'stock',state:'business_committed',businessResult:{updated:1}}]);
  for(const [url,init] of vi.mocked(fetch).mock.calls){
    expect(url).toBe('https://openapi.jushuitan.com/open/inventory/query');
    expect(new URLSearchParams(String(init?.body)).get('access_token')).toBe('PRIVATE-access-linked');
  }
  await f.db.update(erpAuthState).set({state:'failed',errorCode:'authorization_incomplete'});
  expect((await push()).status).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await f.db.select().from(storeProductStockRecord)).toHaveLength(1);
});
it.each(['invalid','changed','late'] as const)('rejects authorization drift (%s) before acknowledging the stock push',async phase=>{
  await enrollStock();
  if(phase==='invalid')await f.db.update(erpAuthState).set({state:'failed',errorCode:'authorization_incomplete'});
  if(phase==='late')await f.exec(`CREATE FUNCTION change_stock_grant() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE erp_auth_state SET code_hash=repeat('c',64); RETURN NEW; END $$;
    CREATE CONSTRAINT TRIGGER change_grant AFTER UPDATE ON store_product DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION change_stock_grant()`);
  vi.mocked(fetch).mockImplementationOnce(async()=>{
    if(phase==='changed')await f.db.update(erpAuthState).set({codeHash:'b'.repeat(64)});
    return inventory();
  });
  try{
    expect((await push()).status).toBe(phase==='invalid'?503:409);
    expect(fetch).toHaveBeenCalledTimes(phase==='invalid'?0:1);
    expect(await f.db.select().from(storeProduct)).toMatchObject([{stock:0}]);
    expect(await f.db.select().from(storeProductAttrValue)).toMatchObject([{stock:0}]);
    expect(await f.db.select().from(storeProductStockRecord)).toEqual([]);
    const receipts=await f.db.select().from(erpOperation);
    if(phase==='late'){
      expect(receipts).toMatchObject([{state:'observed',businessResult:null}]);
      expect((await states())[0].codeHash).toBe(erpSha256('PRIVATE-grant'));
    }else expect(receipts).toEqual([]);
  }finally{
    if(phase==='late')await f.exec('DROP TRIGGER change_grant ON store_product; DROP FUNCTION change_stock_grant()');
  }
});

it('binds the verified legacy directory page and returns only the selected shop projection',async()=>{
  const state=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('binding'));
  expect(await callback(state,'PRIVATE-code')).toEqual({code:0});
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({code:0,data:{
    datas:[{shop_id:'8',shop_name:' 平台 ',contact:'PRIVATE-owner'}],has_next:false,
  }}));
  const result=await bind(2);
  expect(result).toMatchObject({status:200,data:{connection:{revision:3,state:'active'}}});
  expect(result.data.shops).toStrictEqual([{shopId:8,name:'平台'}]);
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  const saved=await connection();
  expect(saved.bindings).toStrictEqual([{providerShopId:8,storeId:0,supplierId:0}]);
  expect(saved.shopObservationHash).toBe(erpSha256(erpCanonical(result.data.shops)));
  expect(await rows()).toMatchObject([{shopObservationHash:saved.shopObservationHash}]);
});
const selected={shop_id:8,shop_name:'平台'};
it.each([
  ['ambiguous',{shops:[selected],datas:[selected]},503],
  ['incomplete',{shops:[selected],has_next:true},503],
  ['invalid pagination',{shops:[selected],has_next:'false'},503],
  ['duplicate',{shops:[selected,selected]},503],
  ['unselected',{shops:[{...selected,shop_id:88}]},503],
  ['missing',{shops:[]},403],
  ['blank',{shops:[{...selected,shop_name:'  '}]},503],
  ['markup',{shops:[{...selected,shop_name:'<b>平台</b>'}]},503],
  ['access token',{shops:[{...selected,shop_name:'平台 PRIVATE-access-binding'}]},503],
  ['app secret',{shops:[{...selected,shop_name:appSecret}]},503],
] as const)('refuses unsafe shop observations (%s) before writing the binding',async(_,data,status)=>{
  const state=await issue();
  vi.mocked(fetch).mockResolvedValueOnce(success('binding'));
  expect(await callback(state,'PRIVATE-code')).toEqual({code:0});
  const before=[await connection(),await rows(),await logs()];
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({code:0,data}));
  const result=await bind(2);
  expect(result.status).toBe(status);
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  expect([await connection(),await rows(),await logs()]).toStrictEqual(before);
});

type OrderPush='deliver'|'cancel'|'refund-receive';
async function orderPush(kind:OrderPush){
  await authorizeShop();
  const so_id='parcel_21',o_id=1021,items=[{sku_id:'SAMPLE',outer_oi_id:'row-A',qty:2}];
  const body={l_id:'TEST-21',lc_id:'SF',logistics_company:'模拟物流',so_id,o_id,items};
  const observed={...body,status:'sent',shop_id:8,ts:1};
  const returned=kind==='refund-receive';
  await f.db.insert(order).values({id:21,orderId:so_id,erpId:o_id,erpOrderId:so_id,uid:11,paid:1,
    payTime:101,payType:'yue',shippingType:1,supplierAllocationStatus:2,
    cartId:'521',payPrice:'20.00',totalPrice:'20.00',totalNum:2,
    ...(returned?{status:1,deliveryType:'express',deliveryId:body.l_id,deliveryName:body.logistics_company,
      deliveryCode:body.lc_id,refundStatus:1,refundType:4}:{})});
  await f.db.insert(cart).values({id:21,oid:21,uid:11,productId:71,cartId:'521',
    skuUnique:'row-A',cartNum:2,splitSurplusNum:2,surplusNum:2,
    cartInfo:JSON.stringify({id:'521',cart_num:2,product_attr_unique:'row-A',
      productInfo:{id:71,supplier_id:0,attrInfo:{code:'SAMPLE'}}})});
  const warehouse={action_name:'确认收货',outer_as_id:'after-21',so_id,o_id,shop_id:8,as_id:2021,items:[{...items[0],qty:1}]};
  if(returned){
    const cartInfo=await f.db.transaction(tx=>reserveRefundQuantities(tx as unknown as typeof f.db,
      {id:21,uid:11},[{cartId:521,cartNum:1}]));
    await f.db.insert(storeOrderRefund).values({id:21,storeOrderId:21,orderId:warehouse.outer_as_id,uid:11,applyType:2,refundType:5,
      refundNum:1,applyPrice:'10.00',refundPrice:'10.00',refundExpress:'BY-USER-21',cartInfo});
  }
  const cancelled={so_id,o_id,shop_id:8,ts:4,status:'Cancelled',items};
  vi.mocked(fetch).mockImplementation(async url=>{
    if(url==='https://openapi.jushuitan.com/open/orders/single/query')
      return Response.json({code:0,data:{has_next:false,orders:[kind==='cancel'?cancelled:observed]}});
    if(returned && url==='https://openapi.jushuitan.com/open/aftersale/received/query')
      return Response.json({code:0,data:{has_next:false,datas:[{...warehouse,status:'received',io_id:3021,ts:2}]}});
    throw Error('Unexpected provider request');
  });
  return ()=>signedPush(kind,kind==='deliver'?body:returned?warehouse:{so_id});
}
async function orderState(){
  return {orders:await f.db.select().from(order),lines:await f.db.select().from(cart),refunds:await f.db.select().from(storeOrderRefund),
    events:await f.db.select().from(outbox),history:await f.db.select().from(history).orderBy(history.id),operations:await f.db.select().from(erpOperation)};
}
it.each(['deliver','cancel','refund-receive'] as const)('uses the active shop for %s, preserves exact replay and denies invalidated grants',async kind=>{
  const send=await orderPush(kind),before=await orderState();
  const result=await send(),after=await orderState();
  expect(JSON.stringify(result)).not.toMatch(/SAMPLE|parcel_21|after-21|row-A/);
  expect(after.operations).toMatchObject([{kind,connectionId:id,scope:{activeOrderId:21,providerShopId:8},
    paymentAdmissionId:null,leaseHash:null,attemptCount:1}]);
  if(kind==='deliver'){
    expect(result).toEqual({status:200,body:{status:200,msg:'ok'}});
    expect(after.orders).toMatchObject([{status:1,deliveryId:'TEST-21',deliveryCode:'SF'}]);
    expect(after.events).toMatchObject([{eventKey:'order.delivery.notice:21',status:'PENDING'}]);
    expect(after.history).toMatchObject([{changeType:'delivery_goods'},{changeType:'erp_delivery'}]);
    expect(after.operations).toMatchObject([{state:'business_committed',businessResult:{completed:true,orderId:21}}]);
  }else{
    const cancel=kind==='cancel';
    expect(result).toMatchObject({status:503,body:{code:503,operation:{state:'observed',result:null,
      error_code:cancel?'pending_cancellation_review':'pending_refund_review'}}});
    expect(after.history).toMatchObject([{changeType:cancel?'erp_cancel_review':'erp_return_received'}]);
    expect({...after,operations:[],history:[]}).toStrictEqual(before);
  }
  expect(await send()).toStrictEqual(result);
  await f.db.update(erpAuthState).set({state:'failed',errorCode:'invalidated'});
  expect((await send()).status).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(kind==='refund-receive'?4:2);
  expect(await orderState()).toStrictEqual(after);
});
it.each(['claim','release','retry','authorization'] as const)('rolls back deferred receipt changes during %s',async phase=>{
  await enrollStock();
  vi.mocked(fetch).mockImplementation(async()=>inventory());
  const inserting=phase==='claim'||phase==='authorization';
  const send=()=>signedPush('stock',{datas:[{shop_id:8,sku_id:'P10',qty:inserting?5:3}]});
  if(phase==='retry')expect((await send()).status).toBe(503);
  const read=async()=>[await f.db.select().from(erpOperation),await f.db.select().from(storeProductStockRecord),
    await f.db.select().from(storeProduct),await f.db.select().from(storeProductAttrValue),await states()];
  const before=await read();
  await f.exec(`CREATE FUNCTION alter_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN ${phase==='authorization'?"UPDATE erp_auth_state SET code_hash=repeat('c',64)":
      'UPDATE erp_operation SET credential_version=credential_version+1 WHERE id=NEW.id'}; RETURN NEW; END $$;
    CREATE CONSTRAINT TRIGGER late_receipt AFTER ${inserting?'INSERT':'UPDATE'} ON erp_operation DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW ${inserting?'':'WHEN (OLD.lease_hash IS DISTINCT FROM NEW.lease_hash AND NEW.lease_hash IS '+(phase==='retry'?'NOT ':'')+'NULL)'}
    EXECUTE FUNCTION alter_receipt()`);
  try{
    expect((await send()).status).toBe(409);
    if(phase==='release'){
      expect(await f.db.select().from(erpOperation)).toMatchObject([{state:'observed',credentialVersion:1,
        errorCode:null,leaseHash:expect.any(String)}]);
      expect((await read()).slice(1)).toStrictEqual(before.slice(1));
    }else expect(await read()).toStrictEqual(before);
  }finally{await f.exec('DROP TRIGGER late_receipt ON erp_operation; DROP FUNCTION alter_receipt()');}
});

async function change(operation:'rotate'|'disable'|'revoke',revision:number){
  const input={revision,...(operation==='revoke'?{reason:'合成撤回'}:{})};
  return (await f.request(directory+'/'+id+'/'+operation,manage,'POST',JSON.stringify(input))).json<any>();
}
async function listed(){
  const result=await (await f.request(directory,view)).json<any>();
  expect(result.status).toBe(200);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|cap=/);
  return result.data.list[0];
}
it('rotates all four URLs without losing the grant or duplicating a committed stock adjustment',async()=>{
  await enrollStock();
  vi.mocked(fetch).mockImplementation(async()=>inventory());
  expect((await push()).status).toBe(200);
  const original=await rows();
  const rotated=await change('rotate',3);
  expect(rotated.status).toBe(200);
  expect(rotated.data.connection).toStrictEqual(await listed());
  expect(rotated.data.connection).toMatchObject({revision:4,capability_version:2,authorized:true,needs_reauth:false});
  for(const key of Object.keys(urls) as (keyof typeof urls)[]){
    const before=new URL(urls[key]),after=new URL(rotated.data.callback_urls[key]);
    expect(after.pathname).toBe(before.pathname);
    expect(after.searchParams.get('cap')).not.toBe(before.searchParams.get('cap'));
  }
  expect((await push()).status).toBe(403);
  expect(fetch).toHaveBeenCalledTimes(1);
  urls=rotated.data.callback_urls;
  expect((await push()).status).toBe(200);
  expect(await rows()).toStrictEqual(original);
  expect(await f.db.select().from(storeProductStockRecord)).toHaveLength(1);
  const disabled=await change('disable',4);
  expect(disabled.data.connection).toStrictEqual(await listed());
  expect((await push()).status).toBe(403);
  expect((await token()).status).toBe(403);
  const revoked=await change('revoke',5);
  expect(revoked.data.connection).toStrictEqual(await listed());
  expect(revoked.data.connection).toMatchObject({revision:6,state:'revoked',authorized:false});
  expect(await rows()).toMatchObject([{state:'revoked'}]);
  expect((await push()).status).toBe(403);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it.each(['revoke','rotate'] as const)('rolls back a credential changed by the %s audit',async operation=>{
  await authorizeShop();
  const snapshot=async()=>[await connection(),await rows(),await logs()];
  const before=await snapshot();
  await f.exec(`CREATE FUNCTION alter_erp_credential() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE erp_credential SET state='usable',version=version+1; RETURN NEW; END $$;
    CREATE TRIGGER alter_credential_on_log AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_erp_credential()`);
  try{
    expect((await change(operation,3)).status).toBe(409);
    expect(await snapshot()).toStrictEqual(before);
  }finally{await f.exec('DROP TRIGGER alter_credential_on_log ON system_log; DROP FUNCTION alter_erp_credential()');}
});

it('allows revocation before authorization',async()=>{
  const rotated=await change('rotate',1);
  expect(rotated.data.connection).toStrictEqual(await listed());
  expect(rotated.data.connection).toMatchObject({authorized:false,needs_reauth:true,expires_at:null});
  expect((await change('revoke',2)).data.connection).toStrictEqual(await listed());
  expect(await rows()).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});
it('can still revoke a connection after loss of its grant',async()=>{
  await authorizeShop();
  await f.db.update(erpAuthState).set({state:'failed',errorCode:'invalidated'});
  const revoked=await change('revoke',3);
  expect(revoked.data.connection).toStrictEqual(await listed());
  expect(revoked.data.connection).toMatchObject({state:'revoked',authorized:false});
  expect(await rows()).toMatchObject([{state:'revoked'}]);
  expect(fetch).not.toHaveBeenCalled();
});

async function delayedMapping(kind:OrderPush){
  const send=await orderPush(kind);
  await f.db.update(order).set({erpId:0,erpOrderId:''});
  const first=await send();
  expect(first).toMatchObject({status:503,body:{operation:{kind,error_code:'pending_order_mapping',result:null}}});
  expect((await send()).body.operation.operation_id).toBe(first.body.operation.operation_id);
  const {operations,history,events}=await orderState();
  expect(operations).toMatchObject([{state:'observed',attemptCount:2,scope:{},leaseHash:null,errorCode:'pending_order_mapping'}]);
  expect(history).toEqual([]);
  expect(events).toEqual([]);
  await f.db.update(order).set({erpId:1021,erpOrderId:'parcel_21'});
  return {send,original:operations[0]};
}
it('ships once after late ERP mapping and keeps the unassigned observation byte-for-byte intact',async()=>{
  const {send,original}=await delayedMapping('deliver');
  const result=await send();
  expect(result).toStrictEqual({status:200,body:{status:200,msg:'ok'}});
  const after=await orderState();
  expect(after.operations).toHaveLength(2);
  expect(after.operations).toContainEqual(original);
  const shipment=after.operations.find(o=>o.id!==original.id)!;
  expect(shipment).toMatchObject({state:'business_committed',scope:{activeOrderId:21},paymentAdmissionId:null,
    businessKey:'mapped:'+original.businessKey,providerFacts:{mappingHash:erpSha256(erpCanonical(original))}});
  expect(after.history).toMatchObject([{changeType:'delivery_goods'},{changeType:'erp_delivery',changeMessage:shipment.id}]);
  expect(after.events).toMatchObject([{eventKey:'order.delivery.notice:21'}]);
  expect(await send()).toStrictEqual(result);
  expect(await orderState()).toStrictEqual(after);
  await f.db.update(erpOperation).set({attemptCount:3}).where(eq(erpOperation.id,original.id));
  expect((await send()).status).toBe(409);
  expect((await orderState()).events).toStrictEqual(after.events);
});
it.each(['buyer','amount','cart','leased','exhausted','revision','missing'] as const)(
  'does not ship after late ERP mapping with divergent evidence (%s)',async mode=>{
    const {send,original}=await delayedMapping('deliver');
    if(mode==='buyer'){
      await f.db.update(order).set({uid:22});
      await f.db.update(cart).set({uid:22});
    }
    if(mode==='amount')await f.db.update(order).set({payPrice:'19.00'});
    if(mode==='cart')await f.db.update(cart).set({id:99});
    if(mode==='leased')await f.db.update(erpOperation).set({leaseHash:'a'.repeat(64),leaseExpiresAt:original.updatedAt+120,errorCode:null});
    if(mode==='exhausted')await f.db.update(erpOperation).set({attemptCount:100});
    if(mode==='revision')await f.db.update(erpOperation).set({scopeRevision:original.scopeRevision+1});
    if(mode==='missing'){
      await f.db.delete(erpOperation);
      const {localOrderHash,...facts}=original.providerFacts!;
      await f.db.insert(erpOperation).values({...original,providerFacts:facts,observationHash:erpSha256(erpCanonical(facts))});
    }
    const before=await orderState();
    expect((await send()).status).toBe(409);
    expect(await orderState()).toStrictEqual(before);
  });
it('rolls back shipment if the original observation changes during late ERP mapping',async()=>{
  const {send}=await delayedMapping('deliver'),before=await orderState();
  await f.exec(`CREATE FUNCTION change_original() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE erp_operation SET attempt_count=3 WHERE error_code='pending_order_mapping'; RETURN NEW; END $$;
    CREATE TRIGGER alter_original AFTER INSERT ON store_order_status FOR EACH ROW EXECUTE FUNCTION change_original()`);
  try{
    expect((await send()).status).toBe(409);
    expect(await orderState()).toStrictEqual(before);
  }finally{await f.exec('DROP TRIGGER alter_original ON store_order_status; DROP FUNCTION change_original()');}
});

it.each(['cancel','refund-receive'] as const)('records a single %s review after late ERP mapping without touching the settlement',async kind=>{
  const {send,original}=await delayedMapping(kind);
  const before=await orderState(), result=await send(),after=await orderState(),cancel=kind==='cancel';
  expect(result).toMatchObject({status:503,body:{operation:{kind,state:'observed',completed_at:null,result:null,
    error_code:cancel?'pending_cancellation_review':'pending_refund_review'}}});
  expect(after.operations).toHaveLength(2);
  expect(after.operations).toContainEqual(original);
  const review=after.operations.find(row=>row.id!==original.id)!;
  expect(review).toMatchObject({id:result.body.operation.operation_id,scope:{activeOrderId:21},paymentAdmissionId:null,
    businessKey:'mapped:'+original.businessKey,providerFacts:{mappingHash:erpSha256(erpCanonical(original))}});
  expect(after.history).toMatchObject([{changeType:cancel?'erp_cancel_review':'erp_return_received',
    changeMessage:expect.stringContaining(review.id)}]);
  expect({...after,history:[],operations:before.operations}).toStrictEqual(before);
  expect(await send()).toStrictEqual(result);
  expect(await orderState()).toStrictEqual(after);
  await f.db.update(order).set({erpId:0,erpOrderId:''});
  const unlinked=await orderState();
  expect((await send()).status).toBe(409);
  expect(await orderState()).toStrictEqual(unlinked);
});
it.each(['cancel','refund-receive'] as const)('refuses a changed %s candidate and rolls back a corrupted original during late ERP mapping',async kind=>{
  const {send}=await delayedMapping(kind);
  if(kind==='cancel')await f.db.update(order).set({payPrice:'18.00'});
  else await f.db.update(storeOrderRefund).set({refundExpress:'another-return'});
  const changed=await orderState();
  expect((await send()).status).toBe(409);
  expect(await orderState()).toStrictEqual(changed);
  if(kind==='cancel')await f.db.update(order).set({payPrice:'20.00'});
  else await f.db.update(storeOrderRefund).set({refundExpress:'BY-USER-21'});
  const original=await orderState();
  await f.exec(`CREATE FUNCTION change_review_parent() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE erp_operation SET attempt_count=3 WHERE error_code='pending_order_mapping'; RETURN NEW; END $$;
    CREATE TRIGGER alter_review_parent AFTER INSERT ON store_order_status FOR EACH ROW EXECUTE FUNCTION change_review_parent()`);
  try{
    expect((await send()).status).toBe(409);
    expect(await orderState()).toStrictEqual(original);
  }finally{await f.exec('DROP TRIGGER alter_review_parent ON store_order_status; DROP FUNCTION change_review_parent()');}
});
