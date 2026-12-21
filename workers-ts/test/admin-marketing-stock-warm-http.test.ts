import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeNewcomer,storeDiscountsProducts,storeDiscounts,storeSeckill,storeBargain,storeCombination,storeIntegral,storeProduct,storeProductAttrValue,
  systemAdmin,systemRole,systemLog,systemMenus } from '@/models/schema';
import { warmCounters } from '@/services/admin/AdminMarketingStockWarm';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/system/hot_product_stock', grant='marketing_stock_warm.manage';
const base='system.manage,product.manage', full=base+','+grant, division=full+',user.view';
const denied=[base,grant,base+',4215',grant+',system.manage',grant+',product.manage',division];
const tables=[storeNewcomer,storeDiscountsProducts,storeDiscounts,storeSeckill,storeBargain,storeCombination,storeIntegral,storeProduct,storeProductAttrValue];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs=()=>f.db.select().from(systemLog);
const headers={'X-Admin-Confirmed':'warm-marketing-stock'};
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected network'));
  f=await adminLegacyHttp([...tables,systemLog],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101+denied.indexOf(division)));
  await f.db.insert(systemMenus).values({id:4215,apiUrl:'system/hot_product_stock',methods:'POST',authType:2,type:1,access:1,uniqueAuth:grant});
},30000);
beforeEach(async()=>{
  await f.db.delete(systemLog);
  for(const table of tables)await f.db.delete(table);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
});
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
async function call(role:string|null=full,body?:string,extra:Record<string,string>={},suffix=''){
  const response=await f.request(path+suffix,role,'POST',body,{...headers,...extra});
  expect(response.headers.get('cache-control')).toContain('no-store');
  return await response.json() as {status:number;msg:string;data?:{rows:number;shared_reads:number;shared_hits:number}};
}

it('requires explicit stock, product and system access on a platform account',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  for(const role of [null,'customer',...denied])expect((await call(role)).status,role??'anonymous').not.toBe(200);
  expect(await logs()).toEqual([]);
});
it('rejects selectors, alternate tenants, and unconfirmed or cross-site requests',async()=>{
  for(const field of ['x-store-id','x-supplier-id','x-admin-id','x-method-override','purpose'])
    expect((await call(full,undefined,{[field]:'1'})).status).not.toBe(200);
  for(const input of ['null','[]','{"type":1}','{"id":3,"id":4}'])expect((await call(full,input)).status).not.toBe(200);
  expect((await call(full,undefined,{},'?id=1')).status).not.toBe(200);
  expect((await call(full,undefined,{'X-Admin-Confirmed':''})).status).not.toBe(200);
  expect((await call(full,undefined,{origin:'https://other.example'})).status).not.toBe(200);
  expect(await logs()).toEqual([]);
});
it('reports an empty catalog without inventing warmed rows',async()=>{
  expect(await call()).toMatchObject({status:200,data:{rows:0}});
});
async function seed(){
  await f.db.insert(storeProduct).values([{id:11,isVerify:1,stock:4},{id:12,isVerify:1,relationId:9,type:1},{id:13,isVerify:0}]);
  for(const table of [storeSeckill,storeBargain,storeCombination,storeIntegral]){
    await f.db.insert(table).values([
      {id:8,productId:11,quota:4,stock:0},{id:9,productId:11,isDel:1},{id:10,productId:11,status:0},
      {id:11,productId:12},{id:12,productId:13},{id:13,productId:11,relationId:4,type:2},
    ]);
  }
  await f.db.insert(storeSeckill).values({id:14,productId:11,isShow:0});
  await f.db.insert(storeProductAttrValue).values([0,1,2,3,4,5].flatMap(type=>[
    {type,productId:type?8:11,stock:3,quota:2,unique:'good000'+type},
    {type,productId:type?8:11,isRetired:1,unique:'gone000'+type},
    {type,productId:9,unique:'hide000'+type},
  ]));
}
it('warms all four catalogues, shares the base rows and leaves every stock and quota untouched',async()=>{
  await seed();
  const snapshot=()=>Promise.all(tables.map(table=>f.db.select().from(table).orderBy(table.id)));
  const before=await snapshot();
  for(const body of [undefined,'{}']){
    const result=await call(full,body);
    expect(result).toMatchObject({status:200,data:{rows:10}});
    expect(Object.keys(result.data!).sort()).toEqual(['rows','shared_hits','shared_reads']);
    expect(result.data!.shared_hits+result.data!.shared_reads).toBeGreaterThan(0);
    expect(await snapshot()).toEqual(before);
  }
  const records=await logs();
  expect(records).toHaveLength(2);
  expect(records[0]).toMatchObject({adminId:8100,method:'POST',type:'marketing_stock_warm',path:path.slice(10)});
  expect(JSON.parse(records[0].action)).toMatchObject({rows:10});
});
it('uses package entry IDs, active newcomer IDs and the base SKU namespace for presale',async()=>{
  await f.db.insert(storeProduct).values([{id:20,isVerify:1,isPresaleProduct:1},{id:21,isVerify:1}]);
  await f.db.insert(storeNewcomer).values([{id:31,productId:21},{id:32,productId:21,isDel:1}]);
  await f.db.insert(storeDiscounts).values([{id:41},{id:42,status:0}]);
  await f.db.insert(storeDiscountsProducts).values([{id:31,discountId:41,productId:21},{id:32,discountId:42,productId:21}]);
  const pairs=[[0,20],[0,21],[5,31],[7,31],[6,20],[5,41],[5,32],[7,32]];
  await f.db.insert(storeProductAttrValue).values(pairs.map(([type,productId],i)=>({type,productId,unique:'warm000'+i})));
  // Two activity links, two products and the first four SKUs.
  expect(await call()).toMatchObject({status:200,data:{rows:8}});
});
it('does not acknowledge a failed audit or revoked role',async()=>{
  await seed();
  await f.db.execute(sql`CREATE FUNCTION reject_warm() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_role SET rules='product.manage' WHERE id=8100; RETURN NEW; END $$`);
  await f.db.execute(sql`CREATE TRIGGER revoke_warm AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION reject_warm()`);
  try{
    expect((await call()).status).not.toBe(200);
    expect(await logs()).toEqual([]);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id,8100)))[0].rules).toBe(full);
  }finally{await f.db.execute(sql`DROP TRIGGER revoke_warm ON system_log`);}
});
it('fails closed on missing stock storage without returning plans or partial totals',async()=>{
  await f.db.execute(sql`ALTER TABLE store_integral RENAME TO absent_integral`);
  try{
    const result=await call();
    expect(result.status).not.toBe(200);
    expect(JSON.stringify(result)).not.toMatch(/store_integral|Plan|shared_hits|SELECT/i);
    expect(await logs()).toEqual([]);
  }finally{await f.db.execute(sql`ALTER TABLE absent_integral RENAME TO store_integral`);}
});

it('requires complete actual counters and refuses the overflow sentinel',()=>{
  const plan={'Actual Rows':50_000,'Actual Loops':1,'Shared Read Blocks':0,'Shared Hit Blocks':7};
  expect(warmCounters([{Plan:plan}])).toEqual({rows:50_000,shared_hits:7,shared_reads:0});
  for(const changed of [{'Actual Rows':50_001},{'Actual Rows':1.5},{'Actual Loops':2},{'Shared Hit Blocks':0},
    {'Shared Read Blocks':-1},{'Shared Hit Blocks':'7'}])
    expect(()=>warmCounters([{Plan:{...plan,...changed}}])).toThrow();
  for(const invalid of [null,[],[{},{}],[{Plan:{}}]])expect(()=>warmCounters(invalid)).toThrow();
});
