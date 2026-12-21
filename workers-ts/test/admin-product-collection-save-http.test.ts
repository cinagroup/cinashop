import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemAttachment, systemConfig, systemConfigTab, systemLog, systemMenus, systemRole,
  storeProduct, storeProductCategory, storeProductAttrValue, storeProductDescription, storeOrderOutbox } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { collectionConfirmation } from '../../view/common/productCollection';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { legacySaveSchema } from './helpers/adminLegacyProductSave';

const { open } = vi.hoisted(() => ({open:vi.fn()}));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:open,
}));
const path = '/adminapi/product/crawl/save', saveGrant = 'product_collect_save.manage';
const base = 'product.manage,config.view,product_copy_config.view,product_collect.manage';
const full = base + ',' + saveGrant, other = full + ',user.view', numeric = base + ',183';
const cover = '/api/assets/1', photo = '/api/assets/2';
const item = {store_name:'测试商品',store_info:'真实规格',price:'19.9',stock:3,image:'https://img12.360buyimg.com/p.jpg',
  description:'<script>private-script</script>'};
const multi = { ...item, items:[{value:'颜色',detail:['红','蓝']}], info:{value:[
  {value1:'红',price:'19.90',stock:1,bar_code:'001'}, {value1:'蓝',price:'29.9',stock:2,cost:'18'}]} };
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
let next = item;
const sendBatch = vi.fn(async (_batch:unknown[]) => {});
beforeAll(async () => {
  f = await adminLegacyHttp([...Object.values(legacySaveSchema),systemConfigTab],[full,base,numeric,saveGrant,other]);
  open.mockReturnValue(f.session);
  Object.assign(f.env,{ORDER_QUEUE:{sendBatch},CRMEB_ONEPASS_COPY_ACCESS_KEY:'private-app-key',CRMEB_ONEPASS_COPY_SECRET_KEY:'private-app-secret'});
  vi.spyOn(globalThis,'fetch').mockImplementation(async target => {
    if (target === 'https://api.crmeb.net/api/v2/user/login') return Response.json({status:200,data:{access_token:'private-token'}});
    if (target === 'https://api.crmeb.net/api/v2/copy/goods') return Response.json({status:200,data:next});
    throw Error('Unexpected network');
  });
  await f.db.insert(systemMenus).values({id:183,apiUrl:'product/crawl/save',methods:'POST',authType:2,type:1,access:1,uniqueAuth:saveGrant});
  await f.db.insert(systemConfigTab).values({id:41,engTitle:'copy_product',title:'采集商品配置',status:1});
  await f.db.insert(systemConfig).values({id:292,menuName:'system_product_copy_type',type:'radio',configTabId:41,value:'1',status:1});
  await f.db.insert(storeProductCategory).values({id:1,cateName:'平台分类'});
  await f.db.insert(systemAttachment).values([1,2,3].map(attId => ({
    attId,attDir:'/api/assets/'+attId,attType:'image/png',fileType:1,moduleType:1,imageType:8,
    name:(attId === 3 ? 'attachments/supplier/3/' : 'attachments/admin/1/')+attId+'.png',
    type:attId === 3 ? 2 : 1,relationId:attId === 3 ? 3 : 0,
  })));
},30000);
afterAll(async () => {vi.restoreAllMocks(); await f?.close();});
async function post(body:unknown,role:string|null=full,headers?:Record<string,string>,api=path) {
  const resp = await f.request(api,role,'POST',typeof body === 'string' ? body : JSON.stringify(body),headers);
  expect(resp.headers.get('cache-control')).toContain('private, no-store');
  const raw = await resp.text();
  expect(raw).not.toMatch(/private-|system_log|system_config|<script|SELECT /i);
  return JSON.parse(raw);
}
async function preview(id:number,product=item) {
  next = product;
  const url = 'https://item.jd.com/'+id+'.html', request_id = crypto.randomUUID();
  const response = await post({url,request_id,confirm:collectionConfirmation},full,{},'/adminapi/product/copy');
  expect(response.status).toBe(200);
  vi.mocked(fetch).mockClear();
  return {...response.data,cate_id:[1],slider_image:[cover]};
}
const products = () => f.db.select().from(storeProduct).orderBy(storeProduct.id);
it('checks independent direct authority, provenance, SKU content, headers, category and attachment ownership',async () => {
  expect(requiredAdminPermission('POST',path)).toBe(saveGrant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  const input = await preview(101,multi);
  for (const role of [null,'customer',base,numeric,saveGrant]) expect((await post(input,role)).status).not.toBe(200);
  expect((await post(input,other)).status).toBe(409);
  for (const header of ['x-supplier-id','x-admin-id','sec-fetch-site','x-http-method-override'])
    expect((await post(input,full,{[header]:'other'})).status).toBe(400);
  for (const change of [{is_show:1},{id:10},{supplier_id:1},{product:{...input.product,html:'x'}},{cate_id:[999]},
    {sku_images:[photo]},{slider_image:[input.product.image]},{slider_image:['/api/assets/3']},{sku_images:[cover,'/api/assets/55']}])
    expect((await post({...input,...change})).status,JSON.stringify(change)).toBe(400);
  for (const change of [{request_id:crypto.randomUUID()},{url:'https://item.jd.com/102.html'},
    {product:{...input.product,variants:[{...input.product.variants[0],price:'0.01'},input.product.variants[1]]}}])
    expect((await post({...input,...change})).status).toBe(409);
  expect((await post('{"url":"x","url":"y"}')).status).toBe(400);
  await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
  try { expect((await post(input)).status).not.toBe(200); }
  finally { await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100)); }
  await f.db.update(systemConfig).set({value:'1'});
  expect((await post(input)).status).toBe(409);
  expect(await products()).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect(sendBatch).not.toHaveBeenCalled();
});
it('creates a hidden platform draft with local media, exactly one event and one receipt, never overwrites',async () => {
  const input = {...await preview(102,multi),sku_images:[cover,photo]};
  const result = await post(input);
  expect(result).toMatchObject({status:200,data:{request_id:input.request_id,id:expect.any(Number),replayed:false}});
  const id = result.data.id;
  const list = await products();
  expect(list).toEqual([expect.objectContaining({id,type:0,relationId:0,productType:0,isShow:0,storeName:item.store_name,
    soureLink:input.url,stock:3,image:cover,specType:1})]);
  const skus = await f.db.select().from(storeProductAttrValue).orderBy(storeProductAttrValue.price);
  expect(skus).toMatchObject([{productId:id,price:'19.90',stock:1,image:cover,barCode:'001'},{productId:id,price:'29.90',stock:2,image:photo}]);
  const logs = await f.db.select().from(systemLog);
  expect(logs.filter(r => r.type === 'product_collect_save')).toHaveLength(1);
  expect(JSON.stringify([logs,list,skus,await f.db.select().from(storeProductDescription)])).not.toMatch(/360buyimg|private-/);
  expect(await post(input)).toMatchObject({status:200,data:{id,replayed:true}});
  expect((await post({...input,slider_image:[photo]})).status).toBe(409);
  expect(fetch).not.toHaveBeenCalled();
  expect((await post(await preview(102))).status).toBe(409);
  expect(await products()).toEqual(list);
  expect(await f.db.select().from(storeOrderOutbox)).toHaveLength(1);
  expect(sendBatch).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});
it('rejects hidden and supplier categories, and rolls back a late attachment reassignment',async () => {
  const input = await preview(104);
  await f.db.insert(storeProductCategory).values([{id:2,isShow:0},{id:3,type:2,relationId:3}]);
  for (const id of [2,3]) expect((await post({...input,cate_id:[id]})).status).toBe(400);
  const before = await products();
  await f.exec(`CREATE FUNCTION move_cover() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE system_attachment SET relation_id=3, type=2 WHERE att_id=1; RETURN NEW; END $$;
    CREATE TRIGGER move_cover AFTER INSERT ON system_log FOR EACH ROW WHEN (NEW.type='product_collect_save') EXECUTE FUNCTION move_cover();`);
  try { expect((await post(input)).status).toBe(409); }
  finally { await f.exec('DROP TRIGGER move_cover ON system_log; DROP FUNCTION move_cover()'); }
  expect(await products()).toEqual(before);
  expect(await f.db.select().from(systemAttachment).where(eq(systemAttachment.attId,1))).toMatchObject([{type:1,relationId:0}]);
  expect(fetch).not.toHaveBeenCalled();
});
it('rolls back a mutation at receipt insertion, then retries the single SKU through the real Admin client',async () => {
  const input = await preview(103);
  const before = await products(), logs = await f.db.select().from(systemLog), events = await f.db.select().from(storeOrderOutbox);
  await f.exec(`CREATE FUNCTION change_draft() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE store_product SET is_show=1 WHERE soure_link='https://item.jd.com/103.html'; RETURN NEW; END $$;
    CREATE TRIGGER change_draft AFTER INSERT ON system_log FOR EACH ROW WHEN (NEW.type='product_collect_save') EXECUTE FUNCTION change_draft();`);
  try { expect((await post(input)).status).toBe(409); }
  finally { await f.exec('DROP TRIGGER change_draft ON system_log; DROP FUNCTION change_draft()'); }
  expect(await products()).toEqual(before);
  expect(await f.db.select().from(systemLog)).toEqual(logs);
  expect(await f.db.select().from(storeOrderOutbox)).toEqual(events);
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/productCollectionSave.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {saveCollectedProduct(body:unknown):Promise<unknown>}};
  let session = 'one', mismatch = false, swap = false;
  vi.stubGlobal('localStorage',{getItem:()=>session});
  try {
    new Function('module','require',bundle.outputFiles[0].text)(module,(name:string) => {
      if (name === '@/utils/auth') return {getToken:()=>session};
      expect(name).toBe('@/utils/request');
      return {post:(api:string,body:unknown)=>{expect('/adminapi'+api).toBe(path); return post(body);},
        getData:async (pending:ReturnType<typeof post>)=>{
          const response = await pending;
          expect(response.status).toBe(200);
          if (swap) session = 'two';
          return mismatch ? {...response.data,request_id:'other'} : response.data;
        }};
    });
    const {saveCollectedProduct} = module.exports;
    expect(await saveCollectedProduct(input)).toMatchObject({request_id:input.request_id,replayed:false});
    mismatch = true;
    await expect(saveCollectedProduct(input)).rejects.toThrow('保存结果与请求不符');
    mismatch = false; swap = true;
    await expect(saveCollectedProduct(input)).rejects.toThrow('保存会话已变化');
    expect((await products()).at(-1)).toMatchObject({stock:3,specType:0,isShow:0,soureLink:input.url});
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('runs the catalog preview and retries an interrupted save through Vue, Axios and the live handlers', async () => {
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/ProductCrawl.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'product-crawl' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'product-crawl',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios', 'vue', 'element-plus'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: resolve(filename, '..'), contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)((name: string) =>
    name === 'element-plus' ? { ElMessage: { success: vi.fn() } } : require(name), module, module.exports);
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
  const app = renderer.createApp({ setup() { view = component.setup({canSave:true,canBrowse:true,options:[],erpEnabled:false}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });
  vi.stubGlobal('window',new EventTarget());
  const writes:string[] = [], calls:string[] = [];
  const url='https://item.jd.com/123456789.html';
  next = multi;
  vi.mocked(fetch).mockClear();
  const before = await products();
  http.defaults.adapter = async config => {
    const uri = http.getUri(config);
    calls.push(uri);
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    expect(config.method).toBe('post');
    const data = await post(config.data,full,{},uri);
    if (uri === path) {
      writes.push(config.data);
      if (writes.length===1) throw Error('Synthetic lost receipt');
    }
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    view.begin();
    view.url.value=url;
    await view.collect();
    expect(fetch).not.toHaveBeenCalled();
    view.confirmed.value=true;
    await view.collect();
    expect(view.preview.value?.summary).toEqual({platform:'jd',sku_count:2,lowest_price:'19.90',highest_price:'29.90',stock_total:3});
    await view.collect();
    expect(await products()).toEqual(before);
    view.categories.value=[1];
    view.images.value='1,2';
    await view.save();
    expect(view.pending.value).not.toBeNull();
    expect(await products()).toHaveLength(before.length+1);
    view.images.value='3';
    await view.save();
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual(writes[1]);
    const rows=await products();
    expect(rows).toHaveLength(before.length+1);
    expect(rows.at(-1)).toMatchObject({soureLink:url,stock:3,isShow:0,image:cover});
    expect(emit).toHaveBeenCalledExactlyOnceWith('saved');
    view.begin();
    view.url.value=url;
    view.confirmed.value=true;
    token='another-account';
    await view.collect();
    expect(view.opened.value).toBe(false);
    expect(calls).toEqual(['/adminapi/product/crawl',path,path]);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});
