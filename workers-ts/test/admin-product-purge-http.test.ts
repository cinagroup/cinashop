import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { sql, getTableName } from 'drizzle-orm';
import * as schema from '@/models/schema';
import { ADMIN_PRODUCT_PURGE_SQL, purgeGuarded, purgeOwned } from '@/migrations/adminProductPurge';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { ApiErrorCode } from '@/utils/errors';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const grant='product_purge.manage', manage='product.manage', full=manage+','+grant;
const denied=[grant,manage,manage+',998','product.view,'+grant,full+',config.view'];
const batchGrant='product_recycle_clear.manage', batchRole=full+',product.view,'+batchGrant;
const prefix='/adminapi/product/product/thorough/',path=prefix+'3';
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const tables=[schema.storeProductCate,schema.storeProductCategoryBrand,schema.systemConfig,schema.storeCouponIssue,schema.storeCouponProduct,schema.storeProductCoupon,
  schema.storeOrderProductCouponReward,schema.storeSeckill,schema.storeCombination,
  schema.storePink,schema.storeBargain,schema.storeIntegral,
  schema.storeActivityRelation,schema.storeProductVirtual,schema.community,
  schema.communityRelevance,schema.systemArticle,schema.storeCouponTemplate,
  schema.storeDiscounts,schema.storeDiscountsProducts,schema.storeIntegralOrder,
  schema.liveGoods,schema.luckPrize,schema.storeNewcomer,
  schema.storeCart,schema.storeOrderCartInfo,schema.storeOrderPromotions,
  schema.storeOrderWriteoff,schema.storeOrderOutbox,schema.outProductWriteReplay,
  schema.storeProduct,schema.storeProductRelation,schema.storeProductAttr,
  schema.storeProductAttrResult,schema.storeProductAttrValue,schema.storeProductSkuRetirementLog,
  schema.storeProductDescription,schema.storeProductStockRecord,schema.storePromotions,
  schema.storePromotionsAuxiliary,schema.storeProductReply,schema.video,
  schema.storeBranchProduct,schema.storeBranchProductAttrValue,schema.userRelation,
  schema.systemVirtualInventoryExport];
beforeAll(async()=>{
  expect(tables.map(getTableName).sort()).toEqual([...purgeOwned,...purgeGuarded].sort());
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external operation'));
  f=await adminLegacyHttp([schema.systemLog,schema.storeProductLabelAuxiliary,...tables],[full,...denied,full+',product.view',batchRole,batchGrant,batchRole+',998',batchRole+',config.view',batchRole+',order.view']);
  open.mockReturnValue(f.session);
  await f.db.insert(schema.systemMenus).values({id:998,apiUrl:'product/product/thorough/:id',access:1,authType:2,methods:'DELETE',uniqueAuth:grant});
  await f.exec(`update system_admin set division_id=1 where id in (8105,8110);
    create role purge_admin nologin;
    ${ADMIN_PRODUCT_PURGE_SQL}
    grant usage on schema cinashop_product_purge to purge_admin;
    grant execute on function cinashop_product_purge.fence(),cinashop_product_purge.label_bound(integer) to purge_admin;
    grant select,insert on cinashop_product_purge.receipt to purge_admin;
    grant select,update on system_admin,system_role to purge_admin;
    grant select on system_menus,${purgeGuarded.join(',')} to purge_admin;
    grant select,delete on ${purgeOwned.join(',')} to purge_admin;
    grant select,insert on system_log to purge_admin;
    grant usage on sequence system_log_id_seq to purge_admin;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec(`truncate ${[...purgeOwned,...purgeGuarded].join(',')},cinashop_product_purge.receipt,system_log,store_product_label_auxiliary;
    update system_role set rules='${full}' where id=8100;
    insert into store_product(id,store_name,spu,is_show,is_del) values(3,'清理测试','SAMPLE',0,1),(4,'保留','OTHER',0,1);
    update store_product set is_sold=1 where id=3;
    insert into store_product_attr_value(id,product_id,type,"unique") values(11,3,0,'BASE'),(12,3,1,'ACTIVITY'),(13,4,0,'KEEP');
    insert into store_product_description(product_id,type,description) values(3,0,'private-data'),(3,1,'activity'),(4,0,'keep');
    insert into store_product_relation(product_id,type,relation_id) values(3,1,9),(4,2,12);
    insert into store_product_attr(product_id) values(3);
    insert into store_product_attr_result(product_id) values(3);
    insert into store_product_coupon(product_id) values(3);`);
});
function headers(key:string,revision?:string) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['product-purge',3,revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function call(h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full,url=path,body?:string) {
  await f.exec('set role purge_admin');
  try {
    const res=await f.request(url,role,'DELETE',body,h);
    expect(res.headers.get('cache-control')).toContain('private, no-store');
    const text=await res.text();
    expect(text).not.toMatch(/private-data|cinashop_product_purge|system_log|store_product_attr/i);
    return JSON.parse(text);
  } finally {await f.exec('reset role');}
}
async function preview() {
  const key=crypto.randomUUID(),result=await call(headers(key));
  expect(result).toEqual({status:200,msg:expect.any(String),data:{id:3,store_name:'清理测试',spu:'SAMPLE',
    preview:true,sku_count:1,request_id:key,revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  return headers(key,result.data.revision);
}
async function intact() {
  for (const table of purgeOwned) {
    const [r]=await f.db.execute(sql`select count(*)::int as n from ${sql.identifier(table)}
       where ${sql.identifier(table==='store_product'?'id':'product_id')}=3`);
    expect(r.n,table).toBe(['store_product_description','store_product_attr_value'].includes(table)?2:1);
  }
  expect(await f.db.execute(sql`select from cinashop_product_purge.receipt`)).toHaveLength(0);
  expect(await f.db.select().from(schema.systemLog)).toHaveLength(0);
}

it('previews and deletes only the confirmed platform rows, keeping activity and sibling data',async()=>{
  const h=await preview();
  await intact();
  expect(await call(h)).toMatchObject({status:200,data:{id:3,preview:false,deleted:true,replayed:false}});
  expect(await call(h)).toMatchObject({status:200,data:{id:3,deleted:true,replayed:true}});
  for (const name of purgeOwned) {
    const rows=await f.db.execute(sql`select * from ${sql.identifier(name)}
      where ${sql.identifier(name==='store_product'?'id':'product_id')}=3`);
    if (['store_product_attr_value','store_product_description'].includes(name)) expect(rows.map(row=>[row.type,row.description??String(row.unique).trim()])).toEqual([[1,name==='store_product_description'?'activity':'ACTIVITY']]);
    else expect(rows,name).toHaveLength(0);
  }
  expect(await f.db.select().from(schema.storeProduct)).toMatchObject([{id:4,storeName:'保留'}]);
  expect((await f.db.execute(sql`select counts from cinashop_product_purge.receipt`)).map(r=>r.counts)).toEqual([[1,1,1,1,1,1,1]]);
  expect(await f.db.select().from(schema.systemLog)).toMatchObject([{adminId:8100,method:'DELETE',type:'product_purge'}]);
  expect((await call(h,full+',product.view')).status).toBe(409);
  expect((await call()).status).toBe(409);
  await f.exec('insert into store_product(id,is_show,is_del) values(3,0,1)');
  expect((await call(h)).status).toBe(409);
});
it('requires both specific grants, exact IDs, explicit intent and a platform session',async()=>{
  expect(requiredAdminPermission('DELETE',path)).toBe(grant);
  for(const role of denied) expect((await call(undefined,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  for(const role of [null,'customer']) expect((await call(undefined,role)).status).not.toBe(200);
  for(const url of [prefix+'0',prefix+'03',prefix+'%33',prefix+'2147483648',path+'?id=3'])
    expect((await call(undefined,full,url)).status).toBe(400);
  const h=headers(crypto.randomUUID());
  for(const extra of [{},{...h,'x-admin-confirmed':'wrong'},{...h,'Sec-Fetch-Site':'cross-site'},
    {...h,'If-Match':'*'},{...h,'x-supplier-id':'4'}] as Record<string,string>[]) expect((await call(extra)).status).toBe(400);
  expect((await call(h,full,path,'{}')).status).toBe(400);
  await intact();
});
it('rejects an active, non-platform or referenced root before issuing a version',async()=>{
  for(const fields of ['is_del=0','is_show=1','type=2,relation_id=5','pid=4','product_type=1','stock=2','sales=1']) {
    await f.exec('update store_product set '+fields+' where id=3');
    expect((await call()).status,fields).toBe(409);
    await f.exec('update store_product set is_del=1,is_show=0,type=0,relation_id=0,pid=0,product_type=0,stock=0,sales=0 where id=3');
  }
  await f.exec("insert into system_config(menu_name,value) values('erp_open','1')");
  expect((await call()).status).toBe(409);
  await f.exec("delete from system_config;insert into video(product_id) values('13,30')");
  await preview();
  await f.exec("update video set product_id='13,3'");
  expect((await call()).status).toBe(409);
  await intact();
});
it('binds a preview to its session, SKU revisions, product links and the new reference set',async()=>{
  const h=await preview();
  expect((await call(h,full+',product.view')).status).toBe(409);
  await f.exec('update store_product_attr_value set price=price where id=11');
  expect((await call(h)).status).toBe(409);
  const second=await preview();
  await f.exec('insert into store_cart(product_id) values(3)');
  expect((await call(second)).status).toBe(409);
  await f.exec('delete from store_cart;update store_product set pid=3 where id=4');
  expect((await call(second)).status).toBe(409);
  await f.exec('update store_product set pid=0 where id=4;update system_role set rules=\'product.manage\' where id=8100');
  expect((await call(second)).status).toBe(ApiErrorCode.ERR_AUTH);
  await intact();
});
it('rolls back all seven sets and the receipt on an audit failure',async()=>{
  const h=await preview();
  await f.exec("alter table system_log add constraint test_reject check(type<>'product_purge')");
  try {expect((await call(h)).status).toBe(503);await intact();}
  finally {await f.exec('alter table system_log drop constraint test_reject');}
});

it('protects existing order and inventory records and rejects live campaigns',async()=>{
  for(const table of ['store_order_cart_info','store_product_stock_record','store_seckill']) {
    await f.exec('insert into '+table+'(product_id) values(3)');
    expect((await call()).status,table).toBe(409);
    expect(await f.db.execute(sql`select from ${sql.identifier(table)} where product_id=3`)).toHaveLength(1);
    await f.exec('truncate '+table);
  }
  await intact();
});
it.each(['DELETE','GET'])('mounts the purge confirmation and replays the identical %s after a lost response',async method=>{
  const bulk=method==='GET';
  const row={id:3,store_name:'清理测试',type:0,relation_id:0,product_type:0,is_show:0,is_del:1};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, bulk?'src/components/ProductRecycleClear.vue':'src/components/ProductPurge.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'product-purge' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'product-purge',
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
    userInfo:{ id:bulk?8107:8100, level:1, division_id:0 }, uniqueAuth:bulk?batchRole.split(','):[...full.split(','),'product.view'], menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const sent:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(config.method).toBe(method.toLowerCase());
    expect(http.getUri(config)).toBe(bulk?clearUrl:path);
    expect(config.data).toBeUndefined();
    const h:Record<string,string>={};
    for(const name of ['X-Admin-Confirmed','Idempotency-Key','If-Match']) {
      const value=config.headers.get(name);
      if (value!==undefined) h[name]=value;
    }
    sent.push(h);
    const data=bulk?await batch(h):await call(h);
    if (sent.length===2) throw Error('synthetic lost response');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.open();
    if (bulk) expect(view.review.value).toMatchObject({list:[{id:3,store_name:row.store_name,sku_count:1},{id:4,sku_count:1}],confirmation:'3,4'});
    else expect(view.review.value).toMatchObject({id:3,store_name:row.store_name,sku_count:1});
    view.typed.value=bulk?'3':'03';
    await view.submit();
    expect(sent).toHaveLength(1);
    view.typed.value=bulk?'3,4':'3';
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
    expect(await f.db.select().from(schema.systemLog)).toHaveLength(1);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('refuses cascade rules and unexpected runtime access to immutable receipts',async()=>{
  await f.exec(`create unique index if not exists fixture_purge_id on store_product(id);
    create table protected_history(pid integer references store_product(id) on delete cascade);
    insert into protected_history values(3)`);
  try {
    expect((await call()).status).toBe(503);
    await intact();
  } finally {await f.exec('drop table protected_history');}
  const h=await preview();
  await f.exec('grant update on cinashop_product_purge.receipt to purge_admin');
  try {expect((await call(h)).status).toBe(503);await intact();}
  finally {await f.exec('revoke update on cinashop_product_purge.receipt from purge_admin');}
});
it('rolls back when the audit revokes the grant or a late dependency appears',async()=>{
  for (const body of ["update system_role set rules='product.manage' where id=8100",
      "insert into store_cart(product_id) values(3)"]) {
    const h=await preview();
    await f.exec(`create function fixture_late_change() returns trigger language plpgsql security definer as $$
      begin ${body}; return new; end; $$;
      create trigger fixture_late_change after insert on system_log for each row execute function fixture_late_change()`);
    try {
      expect((await call(h)).status).toBe(body.startsWith('update')?ApiErrorCode.ERR_AUTH:409);
      await intact();
      expect(await f.db.select().from(schema.storeCart)).toHaveLength(0);
    } finally {await f.exec('drop trigger fixture_late_change on system_log;drop function fixture_late_change()');}
  }
});

const clearUrl='/adminapi/system/clear/recycle';
function batchHeaders(key:string,revision?:string) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['clear-recycle',revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function batch(h:Record<string,string>=batchHeaders(crypto.randomUUID()),role:string|null=batchRole,url=clearUrl,method='GET') {
  await f.exec('set role purge_admin');
  try {
    const res=await f.request(url,role,method,undefined,h);
    expect(res.headers.get('cache-control')).toContain('no-store');
    if (method==='HEAD') return {status:res.status};
    const text=await res.text();
    expect(text).not.toMatch(/private-data|cinashop_product_purge|system_log|store_product_attr|outside-owner/i);
    return JSON.parse(text);
  } finally {await f.exec('reset role');}
}
async function batchReview(){
  const key=crypto.randomUUID(),result=await batch(batchHeaders(key));
  expect(result).toMatchObject({status:200,data:{preview:true,request_id:key,revision:expect.stringMatching(/^[a-f0-9]{64}$/),list:[
    {id:3,store_name:'清理测试',spu:'SAMPLE',sku_count:1},{id:4,store_name:'保留',spu:'OTHER',sku_count:1}]}});
  return batchHeaders(key,result.data.revision);
}
const batchState=async()=>{
  const result=[];
  for(const table of purgeOwned)
    result.push(Array.from(await f.db.execute(sql`select * from ${sql.identifier(table)} t order by to_jsonb(t)::text`)));
  return [result,await f.db.select().from(schema.systemLog),
    Array.from(await f.db.execute(sql`select * from cinashop_product_purge.receipt order by product_id`))];
};
it('clears the reviewed platform recycle bin once, leaving other owners, live products and activity data intact',async()=>{
  await f.exec(`insert into store_product(id,store_name,is_del,type,relation_id) values
    (7,'outside-owner',1,1,9),(8,'outside-owner',1,2,8),(9,'active',0,0,0)`);
  const before=await batchState(),h=await batchReview();
  expect(await batchState()).toEqual(before);
  expect(await batch(h)).toMatchObject({status:200,data:{preview:false,ids:[3,4],deleted:true,replayed:false}});
  expect(await f.db.select({id:schema.storeProduct.id}).from(schema.storeProduct).orderBy(schema.storeProduct.id))
    .toEqual([{id:7},{id:8},{id:9}]);
  for(const table of purgeOwned.slice(0,-1)){
    const rows=await f.db.execute(sql`select * from ${sql.identifier(table)}`);
    if(['store_product_attr_value','store_product_description'].includes(table))
      expect(Array.from(rows)).toMatchObject([{product_id:3,type:1}]);
    else expect(rows).toHaveLength(0);
  }
  expect(await f.db.select().from(schema.systemLog)).toMatchObject([{adminId:8107,path:'system/clear/recycle',method:'GET'}]);
  expect(await f.db.execute(sql`select * from cinashop_product_purge.receipt`)).toHaveLength(2);
  expect(await batch()).toMatchObject({status:200,data:{preview:true,list:[],revision:null}});
  await f.exec("insert into store_product(id,store_name,is_del,is_show) values(10,'later',1,0)");
  const after=await batchState();
  expect(await batch(h)).toMatchObject({status:200,data:{ids:[3,4],replayed:true}});
  expect((await batch(h,batchRole+',order.view')).status).toBe(409);
  expect((await batch(batchHeaders(crypto.randomUUID(),h['If-Match']!.slice(1,-1)))).status).toBe(409);
  expect((await call(headers(h['Idempotency-Key'],h['If-Match']!.slice(1,-1)))).status).toBe(409);
  expect(await batchState()).toEqual(after);
});
it('requires the exact interactive GET, direct clear and product grants and an unchanged complete selection',async()=>{
  expect(requiredAdminPermission('GET',clearUrl)).toBe(batchGrant);
  expect(requiredAdminPermission('GET','/adminapi/system/clear/order')).toBeNull();
  const h=await batchReview(),before=await batchState();
  for(const role of [null,full,full+',product.view',batchGrant,batchRole+',998',batchRole+',config.view']){
    expect((await batch(undefined,role)).status).not.toBe(200);
    expect((await batch(h,role)).status).not.toBe(200);
  }
  const rejectedHeaders:Record<string,string>[]=[{'X-Admin-Confirmed':'yes'},{'If-Match':'*'},{'X-Store-Id':'1'},
    {'Purpose':'prefetch'},{Origin:'https://foreign.invalid'},{'X-HTTP-Method-Override':'DELETE'}];
  for (const extra of rejectedHeaders)
    expect((await batch({...h,...extra})).status).not.toBe(200);
  expect((await batch(h,batchRole,clearUrl,'HEAD')).status).toBe(405);
  expect((await batch(h,batchRole,clearUrl+'?id=3')).status).not.toBe(200);
  for (const type of ['order','temp','system','category','store','kefu','article','wechat','attachment','user','%72ecycle'])
    expect((await batch(h,batchRole,'/adminapi/system/clear/'+type)).status).toBe(501);
  expect(await batchState()).toEqual(before);
  await f.exec("insert into store_product(id,store_name,is_del,is_show) values(10,'later',1,0)");
  const after=await batchState();
  expect((await batch(h)).status).toBe(409);
  expect(await batchState()).toEqual(after);
  await f.exec('delete from store_product where id=10; update store_product_description set description=description where product_id=4');
  expect((await batch(h)).status).toBe(409);
  await intact();
});
it('blocks an entire batch on any dependency, ERP, oversized selection or late reference, with no partial deletion',async()=>{
  const h=await batchReview();
  for (const [setup,undo] of [
    ["insert into system_config(menu_name,value) values('erp_open','1')",'truncate system_config'],
    ['insert into store_cart(product_id) values(4)','truncate store_cart'],
    ['update store_product set sales=1 where id=4','update store_product set sales=0 where id=4'],
    ["insert into store_product(id,is_show,is_del) select n,0,1 from generate_series(20,28) n",'delete from store_product where id>=20'],
  ]) {
    await f.exec(setup);
    const before=await batchState();
    expect((await batch()).status).toBe(409);
    expect((await batch(h)).status).toBe(409);
    expect(await batchState()).toEqual(before);
    await f.exec(undo);
  }
  const current=await batchReview();
  await f.exec(`create function fixture_batch_late() returns trigger language plpgsql security definer as $$
    begin insert into store_cart(product_id) values(3); return new; end; $$;
    create trigger fixture_batch_late after insert on system_log for each row execute function fixture_batch_late()`);
  try {
    const before=await batchState();
    expect((await batch(current)).status).toBe(409);
    expect(await batchState()).toEqual(before);
    expect(await f.db.select().from(schema.storeCart)).toHaveLength(0);
  } finally {await f.exec('drop trigger fixture_batch_late on system_log;drop function fixture_batch_late()');}
});

it('rejects retained legacy category, brand and label links in both purge paths without granting auxiliary reads',async()=>{
  const single=await preview(),many=await batchReview();
  const [access]=await f.db.execute(sql`select has_column_privilege('purge_admin',
    'public.store_product_label_auxiliary','product_id','SELECT') as allowed`);
  expect(access.allowed).toBe(false);
  for(const table of ['store_product_cate','store_product_category_brand','store_product_label_auxiliary']) {
    await f.exec('insert into '+table+'(product_id) values(3)');
    try {
      const before=await batchState();
      expect((await call()).status,table).toBe(409);
      expect((await call(single)).status,table).toBe(409);
      expect((await batch()).status,table).toBe(409);
      expect((await batch(many)).status,table).toBe(409);
      expect(await batchState()).toEqual(before);
      expect(await f.db.execute(sql`select from ${sql.identifier(table)} where product_id=3`)).toHaveLength(1);
    } finally {await f.exec('truncate '+table);}
  }
  await f.exec('revoke execute on function cinashop_product_purge.label_bound(integer) from purge_admin');
  try {
    expect((await batch(many)).status).toBe(503);
    expect((await call(single)).status).toBe(503);
    await intact();
  } finally {await f.exec('grant execute on function cinashop_product_purge.label_bound(integer) to purge_admin');}
});

it('signs the entire ten-product batch and fails closed on an incomplete set of retained receipts',async()=>{
  await f.exec("insert into store_product(id,is_show,is_del) select n,0,1 from generate_series(20,27) n");
  const review=await batch();
  const ids=[3,4,20,21,22,23,24,25,26,27];
  expect(review.data.list.map((p:{id:number})=>p.id)).toEqual(ids);
  const h=batchHeaders(review.data.request_id,review.data.revision);
  expect(await batch(h)).toMatchObject({status:200,data:{ids,replayed:false}});
  expect(await batch(h)).toMatchObject({status:200,data:{ids,replayed:true}});
  expect(await f.db.execute(sql`select from cinashop_product_purge.receipt`)).toHaveLength(10);
  // Only the synthetic fixture owner can simulate missing historical evidence.
  await f.exec('delete from cinashop_product_purge.receipt where product_id=24');
  const before=await batchState();
  expect((await batch(h)).status).toBe(409);
  expect(await batchState()).toEqual(before);
});
