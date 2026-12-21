import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeProduct as product, storeProductAttrValue as sku, systemAttachment as attachment,
  systemAdmin, systemRole, systemMenus, liveGoods, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { livePanel } from './helpers/adminLivePanel';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const grant='live_goods_author.manage', live='live_broadcast.manage', view='product.view';
const author=[live,grant,view].join(','), manager=[live,grant,'product.manage'].join(',');
const restricted=[live,grant,view,[live,view].join(','),[live,grant].join(','),[grant,view].join(','),[live,view,700].join(',')];
const route='/adminapi/live/goods/create';
const network=vi.fn();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async()=>{
  vi.stubGlobal('fetch',network);
  f=await adminLegacyHttp([product,sku,attachment,liveGoods,systemLog],[author,manager,...restricted]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:700,uniqueAuth:grant,methods:'POST',apiUrl:'live/goods/create',access:1,type:1,authType:2});
},30000);

beforeEach(async()=>{
  await f.exec('TRUNCATE store_product,store_product_attr_value,system_attachment,live_goods,system_log');
  await f.db.update(systemAdmin).set({divisionId:0,level:1}).where(eq(systemAdmin.id,8100));
  await f.db.update(systemRole).set({rules:author}).where(eq(systemRole.id,8100));
  await f.db.insert(attachment).values({attId:71,imageType:8,name:'attachments/admin/1/PRIVATE.png',attType:'image/png',attDir:'/api/assets/71'});
  await f.db.insert(product).values([11,12,13].map(id=>({id,isVerify:1,isShow:1,stock:10,
    price:'16.98',otPrice:id===13?'30.00':'0.00',specType:id===12?1:0,cost:'12.34',image:'/api/assets/71',
    storeName:id===11?'一二三四五六七八九十一二三四五':'普通商品'+id})));
  await f.db.insert(sku).values([11,13].map(id=>({productId:id,unique:'BASE00'+id,suk:'默认',
    price:'16.98',otPrice:id===13?'30.00':'0.00',stock:10})));
  await f.db.insert(sku).values(['100.00','9.99','0.01','0.02','0.03'].map((price,i)=>({
    productId:12,unique:'SKU0000'+i,suk:'颜色'+i,price,stock:i===2?0:1,type:i===3?1:0,isRetired:i===4?1:0,
  })));
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function generate(ids:unknown[]=[11],who:string|null=author,body=JSON.stringify({product_ids:ids}),
  extra:Record<string,string>={},suffix='') {
  const response=await f.request(route+suffix,who,'POST',body,{'X-Admin-Confirmed':'live-draft:'+ids.join('/'),...extra});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/PRIVATE|attachments\/admin|store_product|12\.34|SKU000|cost_price|select /i);
  return JSON.parse(raw);
}

it('generates ordered fixed, range and discounted prices with a signed platform cover without writing or sending',async()=>{
  const before=await f.db.select().from(product);
  const response=await generate([13,11,12]);
  expect(response.status).toBe(200);
  expect(response.data.count).toBe(3);
  expect(response.data.list).toMatchObject([
    {product_id:13,price_type:3,price:'30.00',price2:'16.98'},
    {product_id:11,price_type:1,price:'16.98',name:'一二三四五六七八九十一二三四'},
    {product_id:12,price_type:2,price:'9.99',price2:'100.00'},
  ]);
  expect(response.data.list[1]).not.toHaveProperty('price2');
  for (const row of response.data.list) {
    expect(row.cover_img).toBe('/api/assets/71');
    expect(row.preview).toMatch(/^\/api\/assets\/71\?expires=\d+&signature=[\w-]+$/);
    expect(row.url).toBe('pages/goods_details/index?id='+row.product_id);
    expect(row.revision).toMatch(/^[0-9a-f]{64}$/);
  }
  expect((await generate([12],manager)).data.list[0].revision).toBe(response.data.list[2].revision);
  expect(await f.db.select().from(product)).toEqual(before);
  expect(await f.db.select().from(liveGoods)).toEqual([]);
  expect(await f.db.select().from(systemLog)).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});

it('recomputes when the offer or source cover changes and never uses inactive stock',async()=>{
  const draft=async()=> (await generate([12])).data.list[0];
  const first=await draft();
  await f.db.update(sku).set({stock:0}).where(eq(sku.unique,'SKU00000'));
  const one=await draft();
  expect(one).toMatchObject({price_type:1,price:'9.99'});
  expect(one.revision).not.toBe(first.revision);
  await f.db.update(attachment).set({name:'attachments/admin/1/changed.png'});
  expect((await draft()).revision).not.toBe(one.revision);
  await f.db.update(sku).set({stock:0});
  expect((await generate([12])).status).toBe(409);
});

it('denies numeric menus, missing grants, changed roles, other principals and divisions',async()=>{
  expect(requiredAdminPermission('POST',route)).toBe(grant);
  expect(requiredAdminPermission('GET',route)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('700')).not.toContain(grant);
  for(const who of [...restricted,null,'customer']) expect((await generate([11],who)).status).not.toBe(200);
  await f.db.update(systemRole).set({rules:live}).where(eq(systemRole.id,8100));
  expect((await generate()).status).not.toBe(200);
  await f.db.update(systemAdmin).set({level:0}).where(eq(systemAdmin.id,8100));
  expect((await generate()).status).toBe(200);
  await f.db.update(systemAdmin).set({divisionId:8}).where(eq(systemAdmin.id,8100));
  expect((await generate()).status).not.toBe(200);
});

it('rejects duplicate keys, invalid ids, external targets and identity overrides',async()=>{
  for(const ids of [[],[11,11],['11'],[0],[-1],[2147483648],Array.from({length:21},(_,i)=>i+1)])
    expect((await generate(ids)).status).toBe(400);
  for(const body of ['{"product_ids":[11],"product_ids":[12]}','{"product_ids":[11],"price":12}',
    '{"product_ids":[11],"url":"https://elsewhere.example/"}',' '.repeat(1024)+'{}'])
    expect((await generate([11],author,body)).status).not.toBe(200);
  for(const [name,value] of [['X-Admin-Confirmed','live-draft:12'],['X-Supplier-Id','4'],['Origin','https://elsewhere.example']])
    expect((await generate([11],author,undefined,{[name]:value})).status).toBe(400);
  expect((await generate([11],author,undefined,{},'?id=11')).status).toBe(400);
});

it.each([{pid:9},{merId:2},{relationId:3},{type:2},{isShow:0},{isDel:1},{isVerify:0},{autoOffTime:1},
  {isVipProduct:1},{isPresaleProduct:1},{storeName:' '},
  {image:'https://elsewhere.example/a.png'},{image:'/api/assets/72'},{specType:2},{stock:0}])
('fails a whole batch on ineligible product %j',async patch=>{
  await f.db.update(product).set(patch).where(eq(product.id,11));
  const response=await generate([13,11]);
  expect(response.status).toBe(409);
  expect(response.data?.list).toBeUndefined();
});
it.each([{price:'0.00'},{price:'100000000.00'},{stock:0},{isRetired:1},{unique:'A B'},{suk:' '}])
('does not fall back to a catalogue price when the default SKU is ineligible %j',async patch=>{
  await f.db.update(sku).set(patch).where(eq(sku.productId,11));
  expect((await generate()).status).toBe(409);
});
it('rejects supplier-owned covers and ambiguous ordinary SKU identities',async()=>{
  await f.db.update(sku).set({suk:'颜色0'}).where(eq(sku.unique,'SKU00001'));
  expect((await generate([12])).status).toBe(409);
  await f.db.update(attachment).set({type:4,relationId:7,name:'attachments/supplier/7/PRIVATE.png'});
  expect((await generate()).status).toBe(409);
});

it('mounts the Vue generation dialog and drops stale results after edits, permission or session changes',async()=>{
  const {mount,http,close,sessionToken,auth}=await livePanel([live,grant,view]);
  let calls=0, during=()=>{};
  try {
    http.defaults.adapter=async config=>{
      const url=http.getUri(config);
      if (url!==route) return {config,data:{status:200,data:{list:[],count:0}},status:200,headers:{}};
      calls++;
      expect(config.headers['Authori-zation']).toBe('Bearer '+sessionToken.value);
      const response=await f.request(url,author,config.method.toUpperCase(),config.data,{
        'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],
      });
      during();
      return {config,data:await response.json(),status:response.status,headers:{}};
    };
    const panel=mount();
    panel.draftOpen.value=true;
    panel.draftInput.value='13， 12,11';
    await panel.generateDrafts();
    expect(panel.drafts.value.map(x=>x.product_id)).toEqual([13,12,11]);
    during=()=>panel.resetDrafts(false);
    await panel.generateDrafts();
    expect(panel.drafts.value).toEqual([]);
    during=()=>{auth.uniqueAuth=[live];};
    await panel.generateDrafts();
    expect(panel.drafts.value).toEqual([]);
    auth.uniqueAuth=[live,grant,view];
    during=()=>{sessionToken.value='changed';};
    await panel.generateDrafts();
    expect(panel.drafts.value).toEqual([]);
    expect(calls).toBe(4);
  } finally {close();}
});
