import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { systemConfig } from '../src/models/schema';
import { v1Routes } from '../src/routes/v1';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.restoreAllMocks(); await container?.db.$client.end({timeout:5}); });

interface PickupStore {
  id: number; name: string; introduction: string; phone: string; address: string; detailed_address: string;
  image: string; latitude: string; longitude: string; valid_time: string; day_time: string;
  distance?: number; range?: string | number;
}
type LegacyList = { list: { list: PickupStore[]; count: number }; tengxun_map_key: string; site_logo: string };

it('discovers proximity only within the authoritative eligible pickup catalogue and preserves legacy flat/manual reads', async () => {
  const db = container.db.$client, key = randomUUID();
  // The legacy store directory still consults its existing config cache.
  // A synthetic local cache allows its real SQL fallback without a provider;
  // the checkout-specific route must never need this binding at all.
  const cache = new Map<string,string>();
  let cacheCalls = 0;
  const env = {APP_KEY:key,CONFIG_KV:{
    get:async (name:string) => {cacheCalls++; return cache.get(name) ?? null;},
    put:async (name:string,value:string) => {cacheCalls++; cache.set(name,value);},
    delete:async (name:string) => {cacheCalls++; cache.delete(name);},
  }} as unknown as Env;
  const outbound = vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No outbound map/geocoding I/O'));
  const stores: number[] = [], configs: number[] = [];
  const app = new Hono<{Bindings:Env;Variables:AppVariables}>();
  app.use('*', async (c,next) => {c.set('container',container); await next();});
  app.onError(errorHandler); app.route('/api',v1Routes);

  async function store(name:string, latitude:string, longitude:string, extra: {isStore?:number;isShow?:number;isDel?:number} = {}) {
    // QR PG16 intentionally installs the pickup identity migration (0063),
    // not the unrelated later city-delivery migration (0173). Bind only its
    // actual fixture columns; a model-wide INSERT emits later optional columns.
    const [row] = await db`INSERT INTO public.system_store
      (erp_shop_id,name,introduction,phone,address,detailed_address,latitude,longitude,valid_time,day_time,
       is_store,is_show,is_del,bank_code,bank_address,alipay_account,wechat,wechat_qrcode_url,alipay_qrcode_url)
      VALUES (${9533},${'pickup-'+key.slice(0,8)+'-'+name},${'synthetic shop information'},
        ${'13800000000'},${'synthetic area'},${'synthetic detail'},${latitude},${longitude},${'09:00-17:00'},${'Mon-Sun'},
        ${extra.isStore ?? 1},${extra.isShow ?? 1},${extra.isDel ?? 0},${'synthetic-private-bank'},
        ${'synthetic-private-address'},${'synthetic-private-account'},${'private'},${'private-image'},${'private-image'}) RETURNING id`;
    const id = row.id as number;
    stores.push(id); return id;
  }
  async function enable(name:string) {
    const [row] = await container.db.insert(systemConfig).values({
      menuName:name,value:'1',isStore:0,sort:2147483647,
    }).returning({id:systemConfig.id});
    configs.push(row.id);
  }
  async function request<T>(path:string, privateLocation = false) {
    const response = await app.request('/api/'+path, {headers:{'Form-type':'h5'}}, env);
    expect(response.status,path).toBe(200);
    if (privateLocation) {
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    }
    return response.json<{status:number;msg:string;data:T}>();
  }
  async function ok<T>(path:string, privateLocation = false) {
    const response = await request<T>(path,privateLocation);
    expect(response.status,path+': '+response.msg).toBe(200);
    return response.data;
  }
  const fixture = (rows:PickupStore[]) => rows.filter(row=>stores.includes(row.id));
  const ids = (rows:PickupStore[]) => fixture(rows).map(row=>row.id);
  const bare = ({distance,range,...row}:PickupStore) => row;
  try {
    await enable('station_open'); await enable('store_func_status');
    const far = await store('far','0','0.02');
    const malformed = await store('bad','not-a-coordinate','0');
    const tie1 = await store('east','0','0.009');
    const tie2 = await store('south','-0.009','0');
    const inside = await store('west','0','-0.00899');
    const zero = await store('zero','0','0');
    const beyond = await store('beyond','0.01169','0');
    const empty = await store('empty','','0');
    const invalidLat = await store('bad-lat','91','0');
    const invalidLng = await store('bad-lng','0','181');
    const nonpickup = await store('nonpickup','0','0',{isStore:0});
    const hidden = await store('hidden','0','0',{isShow:0});
    const deleted = await store('deleted','0','0',{isDel:1});
    const eligible = [far,malformed,tie1,tie2,inside,zero,beyond,empty,invalidLat,invalidLng];
    const inventory = async () => ({
      stores:await db`SELECT row_to_json(s) AS row FROM public.system_store AS s WHERE id=ANY(${db.array(stores)}::int[]) ORDER BY id`,
      config:await db`SELECT row_to_json(c) AS row FROM public.system_config AS c WHERE id=ANY(${db.array(configs)}::int[]) ORDER BY id`,
    });
    const before = await inventory();

    const manual = await ok<PickupStore[]>('store/list');
    expect(ids(manual)).toEqual(eligible);
    expect(manual.map(row=>row.id)).toEqual(manual.map(row=>row.id).sort((a,b)=>a-b));
    const keys = ['address','day_time','detailed_address','id','image','introduction','latitude','longitude','name','phone','valid_time'];
    for (const row of manual) expect(Object.keys(row).sort()).toEqual(keys);
    expect(fixture(manual).find(row=>row.id===zero)).toMatchObject({
      introduction:'synthetic shop information',address:'synthetic area',detailed_address:'synthetic detail',
      valid_time:'09:00-17:00',day_time:'Mon-Sun',
    });
    expect(await ok('store/list?page=2&is_store=0')).toEqual(manual);

    const near = await ok<PickupStore[]>('store/list?latitude=0&longitude=0',true);
    expect(fixture(near).map(row=>[row.id,row.distance,row.range])).toEqual([
      [zero,0,'0m'],[inside,999,'999m'],[tie1,1000,'1.0km'],[tie2,1000,'1.0km'],[beyond,1299,'1.2km'],[far,2223,'2.2km'],
      [malformed,undefined,undefined],[empty,undefined,undefined],[invalidLat,undefined,undefined],[invalidLng,undefined,undefined],
    ]);
    // This is the very same admitted set and exact flat values. A proximity
    // read cannot add or remove a pickup option, nor reveal private fields.
    expect(near.map(bare).sort((a,b)=>a.id-b.id)).toEqual(manual);
    for (const row of near) expect(Object.keys(row).sort()).toEqual(row.distance===undefined?keys:[...keys,'distance','range'].sort());
    expect(near.some(row=>[nonpickup,hidden,deleted].includes(row.id))).toBe(false);
    const signed = await ok<PickupStore[]>('store/list?latitude=-0.009&longitude=%2B0',true);
    expect(fixture(signed).find(row=>row.id===tie2)).toMatchObject({distance:0,range:'0m'});
    expect(signed.map(bare).sort((a,b)=>a.id-b.id)).toEqual(manual);
    for (const query of [
      'latitude=0','longitude=0','latitude=&longitude=0','latitude=0&longitude=',
      'latitude=91&longitude=0','latitude=0&longitude=-180.1','latitude=NaN&longitude=0','latitude=0&longitude=1e-5',
      'latitude=90.000000000000000001&longitude=0','latitude=0&longitude=-180.000000000000000001',
      'latitude=0&latitude=1&longitude=0','latitude=0&longitude=0&longitude=0',
      'latitude%5B%5D=0&longitude%5B%5D=0','LATITUDE=0&LONGITUDE=0','latitude=%200&longitude=0','latitude=0%0A&longitude=0',
    ]) {
      const result=await request<null>('store/list?'+query,true);
      expect(result.status,query).toBe(400); expect(result.data).toBeNull();
    }

    expect(cacheCalls).toBe(0);
    // Independently exercise the original legacy routes: their pagination,
    // opt-in pickup filter, wrapper/range shapes and descending tie-break are
    // intentionally NOT changed by the checkout-only extension.
    const legacy = await ok<LegacyList>('store_list?limit=100');
    expect(Object.keys(legacy).sort()).toEqual(['list','site_logo','tengxun_map_key']);
    expect(typeof legacy.site_logo).toBe('string'); expect(typeof legacy.tengxun_map_key).toBe('string');
    expect(ids(legacy.list.list)).toEqual([...eligible,nonpickup].sort((a,b)=>b-a));
    expect(legacy.list.list.find(row=>row.id===zero)).toHaveProperty('range','0');
    expect(legacy.list.list.find(row=>row.id===zero)).not.toHaveProperty('distance');
    const legacyPickup = await ok<LegacyList>('store_list?is_store=2&limit=100&latitude=0&longitude=0');
    expect(legacyPickup.list.count).toBe(manual.length);
    expect(fixture(legacyPickup.list.list).map(row=>[row.id,row.distance,row.range])).toEqual([
      [zero,0,'0m'],[inside,999,'999m'],[tie2,1000,'1.0km'],[tie1,1000,'1.0km'],[beyond,1299,'1.2km'],[far,2223,'2.2km'],
      [invalidLng,undefined,'0'],[invalidLat,undefined,'0'],[empty,undefined,'0'],[malformed,undefined,'0'],
    ]);
    // Existing one-coordinate legacy calls still get the no-distance mode.
    const legacyPartial = await ok<LegacyList>('store_list?is_store=2&limit=100&latitude=0');
    expect(ids(legacyPartial.list.list)).toEqual([...eligible].reverse());
    expect(legacyPartial.list.list.find(row=>row.id===zero)).not.toHaveProperty('distance');
    const nearby = await ok<PickupStore[]>('nearby_store?limit=100&latitude=0&longitude=0');
    expect(fixture(nearby).find(row=>row.id===nonpickup)).toMatchObject({distance:0,range:'0.0'});
    expect(fixture(nearby).find(row=>row.id===inside)).toMatchObject({distance:999,range:'0.9'});
    expect(fixture(nearby).find(row=>row.id===malformed)).toMatchObject({range:0});
    expect(ids(nearby).some(id=>id===hidden||id===deleted)).toBe(false);
    const afterLegacyCacheCalls = cacheCalls;
    expect(afterLegacyCacheCalls).toBeGreaterThan(0);
    expect(await ok<PickupStore[]>('store/list')).toEqual(manual);
    expect(cacheCalls).toBe(afterLegacyCacheCalls);
    expect(await inventory()).toEqual(before);
    expect(outbound).not.toHaveBeenCalled();
  } finally {
    if (stores.length) await db`DELETE FROM public.system_store WHERE id=ANY(${db.array(stores)}::int[])`;
    if (configs.length) await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
    outbound.mockRestore();
  }
});
