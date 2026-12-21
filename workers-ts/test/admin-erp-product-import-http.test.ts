import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { erpAuthState, erpConnection, erpCredential, erpOperation } from '@/models/erp';
import { systemAdmin, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { erpCredentialAad, readErpConfig } from '@/services/erp/ErpConnectionPolicy';
import { ErpSecretCodec } from '@/services/erp/ErpSecretCodec';
import { createApp } from '@/app';
import { createToken, md5 } from '@/utils/jwt';
import { legacySaveSchema } from './helpers/adminLegacyProductSave';
import { storeProduct,storeProductAttrValue,storeProductCategory,systemAttachment,storeOrderOutbox } from '@/models/schema';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session, createContainer: () => f.session.container }));
const path='/adminapi/product/import_erp_product', grant='product_erp_import.manage', manage='erp.connection.manage';
const grants=[grant,manage,'product.view','product.manage','attachment.view'];
const full=grants.join(','), division=full+',user.view';
const inherited=grants.filter(g=>g!=='product.view').join(',');
const denied=[...grants.filter(g=>g!=='product.view').map(g=>grants.filter(a=>a!==g).join(',')),grants.slice(1).join(',')+',9101',full+',9102'];
const appKey = 'synthetic_app', appSecret = 'PRIVATE-synthetic-secret', token = 'PRIVATE-synthetic-token';
const id = crypto.randomUUID(), authStateHash = 'a'.repeat(64), hash = 'b'.repeat(64);
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const page = (data: unknown) => Response.json({ code: 0, data });
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No live ERP network'));
  f = await adminLegacyHttp(Object.values(legacySaveSchema), [full, division, inherited, ...denied]);
  session.mockReturnValue(f.session);
  f.env.ERP_CONFIG_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  await f.exec(readFileSync(resolve(import.meta.dirname, '../src/migrations/maintenance/0181_erp_connection_lifecycle.sql'), 'utf8'));
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values([grant, ''].map((uniqueAuth, i) => ({
    id: 9101 + i, type: 1, access: 1, authType: 2, methods: 'POST', apiUrl: 'product/import_erp_product', uniqueAuth,
  })));
  await f.db.insert(storeProductCategory).values({id:1,cateName:'平台分类',isShow:1});
  await f.db.insert(systemAttachment).values([1,2].map(attId=>({
    attId,attDir:'/api/assets/'+attId,attType:'image/png',fileType:1,moduleType:1,imageType:8,
    name:(attId===2?'attachments/supplier/3/':'attachments/admin/1/')+attId+'.png',
    type:attId===2?2:1,relationId:attId===2?3:0,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  vi.mocked(fetch).mockReset().mockRejectedValue(Error('Unexpected provider request'));
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE erp_credential,erp_auth_state,erp_operation,erp_connection,system_store,system_supplier,system_config,system_log,store_product,store_product_attr_value,store_product_attr,store_product_description,store_product_attr_result,store_order_outbox');
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemConfig).values(Object.entries({ erp_open: '1', erp_type: '1', jst_appkey: appKey,
    jst_appsecret: appSecret, jst_default_shopid: '8' }).map(([menuName, value]) => ({ menuName, value: JSON.stringify(value) })));
  const { fingerprint: credentialFingerprint } = await readErpConfig(f.db, f.env);
  const now = Math.floor(Date.now() / 1000), codec = new ErpSecretCodec(f.env);
  const [connection] = await f.db.insert(erpConnection).values({
    id, provider: 'jushuitan', name: 'PRIVATE', state: 'active', revision: 2, appKey, credentialFingerprint,
    capabilityHash: hash, capabilityVersion: 1, rotatedAt: now - 100, createdBy: 8100, updatedBy: 8100,
    createdAt: now - 100, updatedAt: now, scopeRevision: 2, shopObservationHash: hash,
    bindings: [{ providerShopId: 8, storeId: 0, supplierId: 0 }],
  }).returning();
  await f.db.insert(erpAuthState).values({ stateHash: authStateHash, connectionId: id, connectionRevision: 1,
    capabilityVersion: 1, appKey, credentialFingerprint, actorId: 8100, actorAuthVersion: 'd'.repeat(32),
    actorExpiresAt: now + 500, requiredPermission: manage, createdAt: now - 80, expiresAt: now + 60,
    state: 'consumed', codeHash: hash, consumedAt: now - 45 });
  await f.db.insert(erpCredential).values({ connectionId: id, version: 1, appKey, credentialFingerprint,
    accessTokenSealed: await codec.seal(token, erpCredentialAad(connection, 1, 'access')),
    refreshTokenSealed: await codec.seal('PRIVATE-refresh', erpCredentialAad(connection, 1, 'refresh')),
    issuedAt: now - 45, expiresAt: now + 600, refreshAfter: now + 550, authStateHash, shopObservationHash: hash,
    updatedAt: now - 45, state: 'usable' });
});

function body(){return {connection:id,request_id:crypto.randomUUID(),sheet:'\uFEFFSPU\r\n A1 \r\nA1\n\nB2',cate_id:1,cover_id:1};}
function headers(input:ReturnType<typeof body>,version?:string){
  return {'Idempotency-Key':input.request_id,'X-Admin-Confirmed':['erp-product-import',version??'preview',input.request_id].join(':'),
    ...(version?{'If-Match':'"'+version+'"'}:{})};
}
async function decode(response:Response){
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/PRIVATE|SELECT |jst_appsecret|access_token|erp_credential|https:\/\//i);
  return JSON.parse(raw);
}
async function post(input:ReturnType<typeof body>,version?:string,role:string|null=full,extra:Record<string,string>={}){
  return decode(await f.request(path,role,'POST',JSON.stringify(input),{...headers(input,version),...extra}));
}
function items(){
  const base={i_id:'A1',sku_id:'S1',sku_type:'normal',item_type:'成品',stock_disabled:0,enabled:1,
    name:'合成商品',modified:'2026-12-19 10:20:00',unit:'件',sale_price:20,cost_price:5,market_price:25,
    properties_value:'红',sku_code:'001',pic:'https://private.example.test/1.jpg'};
  return [{...base,sku_id:'S2',properties_value:'蓝',sku_code:'002',sale_price:28},base,
    {...base,i_id:'B2',sku_id:'S3',name:'单规格',properties_value:'',sku_code:'003'}];
}
function respond(rows=items(),overrides:Record<string,unknown>={}){
  return page({datas:rows,page_index:1,page_size:100,page_count:1,has_next:false,data_count:rows.length,...overrides});
}
function provider(){
  vi.mocked(fetch).mockImplementation(async()=>respond());
}
async function empty(){
  for(const table of [storeProduct,storeProductAttrValue,systemLog,storeOrderOutbox,erpOperation])
    expect(await f.db.select().from(table)).toEqual([]);
}
it('previews the exact style selection, saves two complete drafts and replays the committed IDs without a second write',async()=>{
  provider();
  const input=body(),preview=await post(input);
  expect(preview).toMatchObject({status:200,data:{preview:true,request_id:input.request_id,
    list:[{style:'A1',variants:[{code:'S1'},{code:'S2'}]},{style:'B2'}]}});
  await empty();
  const [url,options]=vi.mocked(fetch).mock.calls[0];
  expect(url).toBe('https://openapi.jushuitan.com/open/sku/query');
  expect(options).toMatchObject({method:'POST',redirect:'manual'});
  const form=new URLSearchParams(String(options!.body));
  expect(JSON.parse(form.get('biz')!)).toEqual({i_ids:['A1','B2'],page_index:1,page_size:100});
  expect(form.get('access_token')).toBe(token);
  expect(form.get('sign')).toMatch(/^[a-f0-9]{32}$/i);
  const version=preview.data.revision,done=await post(input,version);
  expect(done).toMatchObject({status:200,data:{preview:false,replayed:false}});
  const [a,b]=done.data.product_ids;
  expect(await f.db.select().from(storeProduct).orderBy(storeProduct.id)).toMatchObject([
    {id:a,code:'A1',spu:expect.stringMatching(/^\d{13}$/),stock:0,isShow:0,image:'/api/assets/1',specType:1},
    {id:b,code:'B2',stock:0,isShow:0,specType:0}]);
  expect(await f.db.select().from(storeProductAttrValue).orderBy(storeProductAttrValue.code)).toMatchObject([
    {productId:a,code:'S1',stock:0,barCode:'001'},{productId:a,code:'S2',stock:0},{productId:b,code:'S3',stock:0}]);
  expect(await f.db.select().from(systemLog)).toHaveLength(2);
  expect(await f.db.select().from(storeOrderOutbox)).toHaveLength(2);
  const receipts=await f.db.select().from(erpOperation);
  expect(receipts).toMatchObject([{id:input.request_id,state:'business_committed',kind:'product-sync',businessResult:{productIds:[a,b]}}]);
  expect(JSON.stringify(receipts)).not.toMatch(/PRIVATE|accessToken|secret/i);
  await f.db.update(storeProduct).set({storeName:'后续编辑'}).where(eq(storeProduct.id,a));
  expect((await post(input,version)).data).toEqual({...done.data,replayed:true});
  expect((await post({...input,sheet:'SPU\nB2'},version)).status).toBe(409);
  expect((await post(input,'1'.repeat(64))).status).toBe(409);
  expect((await post(body())).status).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await f.db.select().from(storeProduct).where(eq(storeProduct.id,a))).toMatchObject([{storeName:'后续编辑'}]);
});

it('requires live explicit grants, same origin, single-column text and owned local references before provider I/O',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  for(const role of [null,'customer',division,...denied]){
    expect((await post(body(),undefined,role)).status).not.toBe(200);
    expect(fetch,role??'anonymous').not.toHaveBeenCalled();
  }
  const invalidHeaders:Record<string,string>[]=[{'X-Admin-Confirmed':''},{Origin:'https://other.example.test'},{Purpose:'prefetch'},
    {'If-Match':'*'},{'Idempotency-Key':crypto.randomUUID()},{'X-HTTP-Method-Override':'POST'}];
  for(const extra of invalidHeaders){
    expect((await post(body(),undefined,full,extra)).status).not.toBe(200);
    expect(fetch,JSON.stringify(extra)).not.toHaveBeenCalled();
  }
  for(const overrides of [{path:'../local.xlsx'},{cover_id:2},{cate_id:9},{supplier_id:1},{is_show:1},
    ...['A1','SPU\n','SPU\n=A1','SPU\nA,B','SPU\nA\tB','SPU\nhttps://example.test', 'SPU\n'+Array.from({length:11},(_,i)=>'A'+i).join('\n')].map(sheet=>({sheet}))])
    {expect((await post({...body(),...overrides})).status).not.toBe(200);
    expect(fetch,JSON.stringify(overrides)).not.toHaveBeenCalled();}
  expect(fetch).not.toHaveBeenCalled();
  provider();
  expect((await post(body(),undefined,inherited)).data.preview).toBe(true);
  vi.mocked(fetch).mockClear();
  await f.db.update(erpCredential).set({state:'revoked'});
  expect((await post(body())).status).not.toBe(200);
  expect(fetch).not.toHaveBeenCalled();
  await empty();
});

it('rejects partial, mixed, ambiguous and unsupported catalogs, changed prices and lost authority',async()=>{
  const input=body();
  for(const data of [respond(items(),{has_next:true}),respond(items(),{data_count:5}),respond(items().slice(0,2)),
    respond([...items(),{...items()[0],sku_id:'X',i_id:'X'}]),respond([...items(),items()[0]]),
    ...[{enabled:0},{cost_price:1.111},{properties_value:'红'},{sku_type:'combine'},{stock_disabled:1},
      {item_type:'物料'},{batch_enabled:true},{name:'<script>'}].map(change=>respond([{...items()[0],...change},...items().slice(1)]))]){
    vi.mocked(fetch).mockResolvedValueOnce(data);
    expect((await post(input)).status).toBe(503);
  }
  provider();
  const version=(await post(input)).data.revision;
  vi.mocked(fetch).mockResolvedValueOnce(respond([{...items()[0],sale_price:99},...items().slice(1)]));
  expect((await post(input,version)).status).toBe(409);
  vi.mocked(fetch).mockImplementationOnce(async()=>{
    await f.db.update(systemRole).set({rules:'product.view'}).where(eq(systemRole.id,8100));
    return respond();
  });
  expect((await post(input,version)).status).not.toBe(200);
  await empty();
});

it('rolls back both products, audit and effects on a late receipt trigger and blocks a recycled SKU',async()=>{
  provider();
  const input=body(),version=(await post(input)).data.revision;
  await f.exec(`CREATE FUNCTION change_first_import() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_product SET store_name='被篡改' WHERE code='A1'; RETURN NEW; END $$;
    CREATE TRIGGER change_first AFTER INSERT ON erp_operation FOR EACH ROW EXECUTE FUNCTION change_first_import()`);
  try {expect((await post(input,version)).status).toBe(409);}
  finally {await f.exec('DROP TRIGGER change_first ON erp_operation; DROP FUNCTION change_first_import()');}
  await empty();
  await f.db.insert(storeProduct).values({id:9000,isDel:1,storeName:'已回收'});
  await f.db.insert(storeProductAttrValue).values({id:9000,productId:9000,code:'S3',unique:'oldsku01'});
  expect((await post(input,version)).status).toBe(409);
  expect(await f.db.select().from(storeProduct)).toHaveLength(1);
  expect(await f.db.select().from(erpOperation)).toEqual([]);
});

it('executes confirmed ERP GETs through the real admin guard without accepting prefetch or a POST preview',async()=>{
  const app=createApp();

  const [admin]=await f.db.select().from(systemAdmin).where(eq(systemAdmin.id,8100));
  const jwt=await createToken(admin.id,'admin',md5(admin.pwd),f.env.APP_KEY);
  const input=body();
  const url='/erpapi/product/syncProduct?'+new URLSearchParams({connection:id,request_id:input.request_id,spu_str:'A1,B2',cate_id:'1',cover_id:'1'});
  const get=async(version?:string,extra={},suffix='')=>decode(await app.request(url+suffix,
    {headers:{Authorization:'Bearer '+jwt.token,...headers(input,version),...extra}},f.env));
  expect((await get(undefined,{Purpose:'prefetch'})).status).not.toBe(200);
  expect((await get(undefined,{},'&cate_id=1')).status).not.toBe(200);
  expect(fetch).not.toHaveBeenCalled();
  provider();
  vi.mocked(fetch).mockResolvedValueOnce(respond(items(),{shop_id:11}));
  expect((await get()).status).toBe(503);
  vi.mocked(fetch).mockResolvedValueOnce(respond(items(),{shop_id:8,app_key:appKey}));
  const preview=await get();
  expect(preview).toMatchObject({status:200,data:{preview:true}});
  expect((await post(input,preview.data.revision)).status).toBe(409);
  const done=await get(preview.data.revision);
  expect(done).toMatchObject({status:200,data:{preview:false,replayed:false}});
  expect((await get(preview.data.revision)).data).toEqual({...done.data,replayed:true});
  await f.db.update(erpConnection).set({revision:3,capabilityVersion:2,capabilityHash:'9'.repeat(64)});
  expect((await get(preview.data.revision)).data).toEqual({...done.data,replayed:true});
  await f.db.update(erpAuthState).set({codeHash:'e'.repeat(64)});
  vi.mocked(fetch).mockClear();
  expect((await get(preview.data.revision)).status).toBe(409);
  expect(fetch).not.toHaveBeenCalled();
  expect(await f.db.select().from(storeProduct)).toHaveLength(2);
});

it('submits a single-column file through the actual Vue client and retries only the identical confirmation',async()=>{
  provider();
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/ProductErpImport.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'product-erp-import' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'product-erp-import',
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
  const app = renderer.createApp({ setup() { view = component.setup({options:[],contextKey:'current'}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:grants, menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const sent:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(config.method).toBe('post');
    expect(http.getUri(config)).toBe(path);
    expect(JSON.parse(config.data)).toMatchObject({connection:id,cate_id:1,cover_id:1});
    const h:Record<string,string>={};
    for(const name of ['X-Admin-Confirmed','Idempotency-Key','If-Match']) {
      const value=config.headers.get(name);
      if (value!==undefined) h[name]=value;
    }
    sent.push({...h,body:config.data});
    const data=await decode(await f.request(path,full,'POST',config.data,h));
    if (sent.length===2) throw Error('synthetic lost response');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    view.open.value=true;
    view.file.value=new Blob(['款式编码\r\n A1 \nA1\nB2']);
    view.connection.value=id;
    view.cover.value=view.category.value=1;
    await view.review();
    expect(view.preview.value).toMatchObject({confirmation:'A1,B2'});
    expect(view.rows.value).toHaveLength(3);
    view.typed.value='A1';
    await view.save();
    expect(sent).toHaveLength(1);
    view.typed.value='A1,B2';
    token='changed';
    await view.save();
    expect(sent).toHaveLength(1);
    token='fixture-session';
    await view.save();
    expect(sent).toHaveLength(2);
    expect(view.error.value).toContain('重试');
    expect(emit).not.toHaveBeenCalled();
    await view.save();
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual(sent[2]);
    expect(emit).toHaveBeenCalledWith('saved');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await f.db.select().from(storeProduct)).toHaveLength(2);
  }finally{app.unmount();vi.unstubAllGlobals();}
});

it('rechecks connection ownership and the exact binding revision before preview, commit and replay',async()=>{
  const input=body();
  const platform={providerShopId:8,storeId:0,supplierId:0};
  await f.db.update(erpConnection).set({bindings:[platform,{...platform,supplierId:8}]});
  expect((await post(input)).status).not.toBe(200);
  expect(fetch).not.toHaveBeenCalled();
  await f.db.update(erpConnection).set({bindings:[platform]});
  provider();
  vi.mocked(fetch).mockImplementationOnce(async()=>{
    await f.db.update(erpConnection).set({revision:3});
    return respond();
  });
  expect((await post(input)).status).toBe(409);
  const version=(await post(input)).data.revision;
  await f.db.update(erpConnection).set({scopeRevision:3});
  expect((await post(input,version)).status).toBe(409);
  await empty();
  const fresh=(await post(input)).data.revision;
  expect((await post(input,fresh)).data.product_ids).toHaveLength(2);
  await f.db.update(systemRole).set({rules:'product.manage'}).where(eq(systemRole.id,8100));
  vi.mocked(fetch).mockClear();
  expect((await post(input,fresh)).status).not.toBe(200);
  expect(fetch).not.toHaveBeenCalled();
  expect(await f.db.select().from(erpOperation)).toHaveLength(1);
});

it('binds a preview to the consumed authorization and refuses a revoked one before catalog I/O',async()=>{
  provider();
  const input=body(),version=(await post(input)).data.revision;
  await f.db.update(erpAuthState).set({codeHash:'c'.repeat(64)});
  expect((await post(input,version)).status).toBe(409);
  await empty();
  vi.mocked(fetch).mockClear();
  await f.db.update(erpAuthState).set({state:'failed',errorCode:'authorization_incomplete'});
  expect((await post(input)).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
  await empty();
});

it.each(['scope','credential','authorization'] as const)('denies replay across a changed ERP %s even with the original request and version',async field=>{
  provider();
  const input=body(),version=(await post(input)).data.revision,done=await post(input,version);
  expect(done.data.product_ids).toHaveLength(2);
  const before=await f.db.select().from(erpOperation);
  vi.mocked(fetch).mockClear();
  if(field==='scope')await f.db.update(erpConnection).set({scopeRevision:3});
  if(field==='credential')await f.db.update(erpCredential).set({version:2});
  if(field==='authorization')await f.db.update(erpAuthState).set({codeHash:'f'.repeat(64)});
  expect(await post(input,version)).toMatchObject({status:409,data:null});
  expect(fetch).not.toHaveBeenCalled();
  expect(await f.db.select().from(erpOperation)).toStrictEqual(before);
  expect(await f.db.select().from(storeProduct)).toHaveLength(2);
});
it.each(['foreign-shop','wrong-app','row-shop','row-app','name','barcode','sku','option','unit','modified'] as const)(
  'rejects untrusted ERP catalog projections (%s) before preview or confirmation',async field=>{
    const input=body();
    const response=()=>{
      const rows=items();
      const change={name:{name:'商品 '+token},barcode:{sku_code:appSecret},sku:{sku_id:token},option:{properties_value:token},
        unit:{unit:appSecret},modified:{modified:token},'row-shop':{shop_id:9},'row-app':{app_key:'foreign'},
        'foreign-shop':{},'wrong-app':{}}[field];
      Object.assign(rows[2],change);
      return respond(rows,field==='foreign-shop'?{shop_id:9}:field==='wrong-app'?{app_key:'foreign'}:{});
    };
    vi.mocked(fetch).mockResolvedValueOnce(response()).mockResolvedValueOnce(respond()).mockResolvedValueOnce(response());
    expect((await post(input)).status).toBe(503);
    const preview=await post(input);
    expect((await post(input,preview.data.revision)).status).toBe(503);
    await empty();
  });

it('compares exact provider cents before preview and confirmation on both import surfaces', async () => {
  const app=createApp(), input=body();
  const [admin]=await f.db.select().from(systemAdmin).where(eq(systemAdmin.id,8100));
  const jwt=await createToken(admin.id,'admin',md5(admin.pwd),f.env.APP_KEY);
  const url='/erpapi/product/syncProduct?'+new URLSearchParams({connection:id,request_id:input.request_id,spu_str:'A1,B2',cate_id:'1',cover_id:'1'});
  const get=async(version?:string)=>decode(await app.request(url,
    {headers:{Authorization:'Bearer '+jwt.token,...headers(input,version)}},f.env));
  const raw=(await respond().text()).replace('"sale_price":28','"sale_price":28.01')
    .replace('"cost_price":5','"cost_price":5.21').replace('"market_price":25','"market_price":25.99');
  function reply(text:string) {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(text,{headers:{'Content-Type':'application/json'}}));
  }
  for(const send of [(version?:string)=>post(input,version),get]){
    reply(raw.replace('28.01','280100e-4').replace('5.21','5.21000'));
    const preview=await send();
    expect(preview).toMatchObject({status:200,data:{preview:true,list:[{variants:[{},
      {price:'28.01',cost:'5.21',market:'25.99'}]},{}]}});
    for (const changed of [raw.replace('28.01','28.010000000000000001'),
      raw.replace('5.21','52099999999999999999e-19'),
      raw.replace('"market_price":25.99','"market_\\u0070rice":25.98999999999999999999')]) {
      expect(JSON.parse(changed)).toEqual(JSON.parse(raw));
      reply(changed);
      expect((await send()).status).toBe(503);
      reply(changed);
      expect((await send(preview.data.revision)).status).toBe(503);
      await empty();
    }
    if (send === get) {
      reply(raw);
      expect(await get(preview.data.revision)).toMatchObject({status:200,data:{preview:false,replayed:false}});
      const [saved] = await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.code,'S2'));
      expect(saved).toMatchObject({price:'28.01',cost:'5.21',otPrice:'25.99'});
      expect(await f.db.select().from(erpOperation)).toHaveLength(1);
    }
  }
});
