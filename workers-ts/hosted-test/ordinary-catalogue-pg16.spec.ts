import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { v1Routes } from '../src/routes/v1';
import { createToken, md5 } from '../src/utils/jwt';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({ timeout: 5 }); });

it('uses product scope, live keyword and separate relation groups on the actual public catalogue GETs; projects persisted facet fields', async () => {
  const db = container.db.$client, key = randomUUID(), env = { APP_KEY: key } as Env;
  const fetchGuard = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No outbound I/O for ordinary catalogue'));
  const allProducts: number[] = [], allBrands: number[] = [], allLabels: number[] = [], categories: number[] = [], users: number[] = [];
  const keyword = key + '-matching';
  async function brand(name: string) {
    const [row] = await db`INSERT INTO public.store_brand(brand_name,is_show,is_del) VALUES (${name},1,0) RETURNING id`;
    allBrands.push(row.id as number); return row.id as number;
  }
  async function label(name: string) {
    const [row] = await db`INSERT INTO public.store_product_label(label_name,status,is_show) VALUES (${name},1,1) RETURNING id`;
    allLabels.push(row.id as number); return row.id as number;
  }
  async function category(name: string, pid = 0, level = 0) {
    const [row] = await db`INSERT INTO public.store_product_category(cate_name,pid,level,type,relation_id,is_show)
      VALUES (${name},${pid},${level},0,0,1) RETURNING id`;
    categories.push(row.id as number); return row.id as number;
  }
  async function product(name: string, brandId: number, labelIds: number[], sort: number, show = 1, vip = 0) {
    const [row] = await db`INSERT INTO public.store_product(store_name,brand_id,store_label_id,is_show,is_del,is_verify,
      is_vip_product,product_type,type,relation_id,pid,price,stock,sort,activity)
      VALUES (${name},${brandId},${labelIds.join(',')},${show},0,1,${vip},0,0,0,0,10,8,${sort},'0') RETURNING id`;
    const id = row.id as number; allProducts.push(id); return id;
  }
  async function relate(productId: number, type: number, relationId: number) {
    await db`INSERT INTO public.store_product_relation(product_id,type,relation_id) VALUES (${productId},${type},${relationId})`;
  }
  async function member(paid: number) {
    const [row] = await db`INSERT INTO public."user"(account,pwd,status,is_del,is_money_level)
      VALUES (${key.slice(0,27)+'-'+paid},'catalogue-synthetic',1,0,${paid}) RETURNING uid,pwd`;
    users.push(row.uid as number);
    return { uid: row.uid as number, token: (await createToken(row.uid,'api',md5(row.pwd),key)).token };
  }
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/api', v1Routes);
  type Body = { status: number; msg: string; data: any };
  async function response(path: string, query: Record<string, string | number> | URLSearchParams = {}, token = '') {
    const params = query instanceof URLSearchParams ? query : new URLSearchParams(Object.entries(query).map(([k,v]) => [k,String(v)]));
    return app.request('/api/'+path+'?'+params, { headers: token ? { Authorization: 'Bearer '+token } : {} }, env);
  }
  async function read(path: string, query: Record<string,string|number> = {}, token = '') {
    const raw = await response(path, query, token), body = await raw.json<Body>();
    expect(raw.status).toBe(200);
    expect(body.status, JSON.stringify(body)).toBe(200);
    expect(raw.headers.get('cache-control')).toBe('private, no-store');
    return body.data;
  }
  const rowIds = (rows: { id: number }[]) => rows.map(row => row.id);
  const sorted = (ids: number[]) => [...ids].sort((a,b) => a-b);
  try {
    const bA = await brand('普通品牌甲'), bB = await brand('普通品牌乙'), bOutside = await brand('范围外品牌'),
      bHidden = await brand('隐藏商品品牌'), bVip = await brand('专属商品品牌');
    const l1 = await label('关系标签甲'), l2 = await label('关系标签乙'), stale = await label('仅商品列标签'),
      lOutside = await label('范围外商品标签'), lHidden = await label('隐藏商品标签'), lVip = await label('专属商品标签');
    const root = await category('普通分类'), child = await category('普通子类', root, 1), otherCategory = await category('范围外分类');
    const a = await product(keyword+'-a',bA,[stale],2_000_000_010);
    const b = await product(keyword+'-b',bB,[l2],2_000_000_010);
    const c = await product(keyword+'-c',bA,[l1],2_000_000_010);
    const nonKeyword = await product(key+'-different',bB,[lOutside],2_000_000_010);
    const wrongRelation = await product(keyword+'-wrong-type',bA,[l1],2_000_000_010);
    const outside = await product(keyword+'-outside',bOutside,[lOutside],2_000_000_010);
    const otherCate = await product(keyword+'-other-category',bOutside,[lOutside],2_000_000_010);
    const hidden = await product(keyword+'-hidden',bHidden,[lHidden],2_000_000_011,0);
    const vip = await product(keyword+'-vip',bVip,[lVip],2_000_000_011,1,1);
    for (const id of allProducts) await relate(id,1,id === otherCate ? otherCategory : child);
    for (const id of [a,b,nonKeyword,wrongRelation,outside,otherCate,hidden,vip]) await relate(id,2,bA);
    await relate(c,2,bB);
    for (const id of [a,c,nonKeyword,outside,otherCate,hidden]) await relate(id,3,l1);
    for (const id of [b,vip]) await relate(id,3,l2);
    await relate(wrongRelation,4,l1);
    // Repeated relation evidence must not duplicate result rows or count.
    await relate(a,3,l1);
    const ordinary = await member(0), paid = await member(1);
    const explicit = [b,a,c,nonKeyword,wrongRelation,otherCate,hidden,vip].join(',');
    const base = { productId: explicit, keyword, cid:root, sid:child };
    const fac = await read('search/filter', base);
    expect(sorted(rowIds(fac.brand))).toEqual(sorted([bA,bB]));
    expect(sorted(rowIds(fac.store_label))).toEqual(sorted([l1,l2,stale]));
    expect(fac.brand).toEqual(expect.arrayContaining([{id:bA,brand_name:'普通品牌甲'},{id:bB,brand_name:'普通品牌乙'}]));
    expect(fac.store_label).toContainEqual(expect.objectContaining({id:stale,label_name:'仅商品列标签'}));
    expect(fac.promotions).toEqual([]);
    expect(await read('search/filter',{...base,productId:explicit,ids:explicit})).toEqual(fac);
    // Projection retains the persisted display fields, not the relation IDs.
    const filters = { ...base, brand_id: bA, store_label_id: [l1,l2].join(','), limit:1 };
    const first = await read('products',{...filters,page:1});
    const second = await read('products',{...filters,page:2});
    expect(first.count).toBe(2); expect(second.count).toBe(2);
    expect(rowIds(first.list)).toEqual([b]); expect(rowIds(second.list)).toEqual([a]);
    expect(first.list[0]).toMatchObject({brand_id:bB,brand_name:'普通品牌乙',store_label_id:String(l2)});
    expect(second.list[0]).toMatchObject({brand_id:bA,store_label_id:String(stale)});
    expect(rowIds(second.list[0].store_label)).toEqual([stale]);
    const dual = { ...base, productId:explicit, ids:explicit, brand_id:[bA,bB].join(','), store_label_id:[l2,l1].join(','), limit:2 };
    const page1 = await read('products',{...dual,page:1}), page2 = await read('products',{...dual,page:2});
    expect(page1.count).toBe(3); expect(page2.count).toBe(3);
    expect(rowIds(page1.list)).toEqual([b,a]); expect(rowIds(page2.list)).toEqual([c]);
    // Tied prices still have a deterministic cross-page order.
    const price1 = await read('products',{...dual,page:1,priceOrder:'asc'}), price2 = await read('products',{...dual,page:2,priceOrder:'asc'});
    expect(rowIds(price1.list)).toEqual([c,b]); expect(rowIds(price2.list)).toEqual([a]);
    expect((await read('products',{...base,store_label_id:stale})).list).toEqual([]);
    expect(rowIds((await read('products',{...base,brandId:bB})).list)).toEqual([c]);
    expect(rowIds((await read('products',{ids:explicit,keyword,cid:root})).list)).toEqual([b,a,c,wrongRelation]);
    expect(rowIds((await read('products',{ids:explicit,cid:root})).list)).toEqual([b,a,c,nonKeyword,wrongRelation]);
    // The keyword history cache includes matching products outside the explicit
    // ID set. It is persisted but does not control ordinary result membership.
    const history = await db`SELECT uid,result FROM public.user_search WHERE keyword=${keyword} AND uid=0`;
    expect(history).toHaveLength(1); expect(JSON.parse(history[0].result)).toContain(outside);
    const fromKeyword = await read('products',{keyword,cid:root,limit:100});
    expect(rowIds(fromKeyword.list)).toContain(outside);
    expect(rowIds(fromKeyword.list)).not.toContain(hidden);
    expect(rowIds(fromKeyword.list)).not.toContain(vip);
    const unrestricted = await read('products',{limit:100});
    expect(rowIds(unrestricted.list)).toEqual(expect.arrayContaining([a,b,c,wrongRelation,nonKeyword,outside,otherCate]));
    expect(rowIds(unrestricted.list)).not.toContain(hidden);
    expect(rowIds(unrestricted.list)).not.toContain(vip);
    expect(rowIds((await read('products',base,ordinary.token)).list)).toEqual([b,a,c,wrongRelation]);
    expect(await read('search/filter',base,ordinary.token)).toEqual(fac);
    const paidPage = await read('products',{...dual,limit:10},paid.token);
    expect(paidPage.count).toBe(4); expect(rowIds(paidPage.list)).toEqual([b,a,c,vip]);
    expect(sorted(rowIds((await read('search/filter',base,paid.token)).brand))).toEqual(sorted([bA,bB,bVip]));
    expect(sorted(rowIds((await read('search/filter',base,paid.token)).store_label))).toEqual(sorted([l1,l2,stale,lVip]));
    expect(rowIds((await read('products',{...base,uid:paid.uid})).list)).not.toContain(vip);
    for (const endpoint of ['products','search/filter']) {
      for (const query of [
        'ids=', 'ids=0', 'productId=bad', 'ids=1e2', 'ids=2147483648', 'ids=1,,2',
        'brand_id=abc', 'brand_id=1,0', 'brand_id=1&brand_id=2', 'store_label_id=1&store_label_id=1',
        'store_label_id=1.5', 'ids[]=1', 'brand_id[0]=1', 'store_label_id[]=1', 'ids=1&productId=2', 'brandId=1&brand_id=2', 'ids=1&ids=2',
        'ids='+Array.from({length:101},(_,i)=>i+1).join(','),
      ]) {
        const raw = await response(endpoint,new URLSearchParams(query));
        const body = await raw.json<Body>();
        expect(body.status,query).toBe(400); expect(body.data).toBeNull();
      }
    }
    expect(await read('products',{ids:'2147483647'})).toEqual({list:[],count:0});
    expect(await read('search/filter',{productId:'2147483647'})).toEqual({brand:[],store_label:[],promotions:[]});
    expect(fetchGuard).not.toHaveBeenCalled();
  } finally {
    await db`DELETE FROM public.user_search WHERE keyword=${keyword}`;
    if (allProducts.length) {
      await db`DELETE FROM public.store_product_relation WHERE product_id=ANY(${db.array(allProducts)}::int[])`;
      await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(allProducts)}::int[])`;
    }
    if (allLabels.length) await db`DELETE FROM public.store_product_label WHERE id=ANY(${db.array(allLabels)}::int[])`;
    if (allBrands.length) await db`DELETE FROM public.store_brand WHERE id=ANY(${db.array(allBrands)}::int[])`;
    if (categories.length) await db`DELETE FROM public.store_product_category WHERE id=ANY(${db.array(categories)}::int[])`;
    if (users.length) await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
  }
});
