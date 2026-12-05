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

interface Region {
  id: number; value: number; pid: number; level: number; label: string; children?: [];
}
interface Address {
  id: number; uid: number; real_name: string; phone: string; province: string; city: string;
  district: string; street: string; city_id: number; detail: string; is_default: number; is_del: number;
  post_code: number; longitude: string; latitude: string;
  city_list?: Array<{ id: number; value: number; label: string; pid: number }>;
}

it('serves authoritative three/four-level city chains and preserves signed address ownership, default transitions and leaf integrity', async () => {
  const db = container.db.$client, stamp = randomUUID().slice(0, 12), env = { APP_KEY: randomUUID() } as Env;
  const outbound = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external I/O for synthetic address book'));
  const users: number[] = [], regions: number[] = [];
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/api', v1Routes);
  async function member(role: string) {
    const [row] = await db`INSERT INTO public."user"(account,pwd,status,is_del)
      VALUES (${'address-'+stamp+'-'+role},'synthetic-address-book',1,0) RETURNING uid,pwd`;
    const uid = row.uid as number;
    users.push(uid);
    return { uid, token: (await createToken(uid, 'api', md5(row.pwd), env.APP_KEY)).token };
  }
  async function area(label: string, level: number, parentId: number, path: string) {
    const [row] = await db`INSERT INTO public.city_area(name,level,parent_id,path,type)
      VALUES (${label},${level},${parentId},${path},${['','province','city','district','street'][level]}) RETURNING id`;
    const id = row.id as number;
    regions.push(id);
    return id;
  }
  async function request<T>(path: string, token = '', body?: Record<string, unknown>, client = 'pc') {
    const response = await app.request('/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Form-type': client, ...(token ? { 'Authori-zation': 'Bearer ' + token } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }, env);
    expect(response.status).toBe(200);
    const result = await response.json<{ status: number; msg: string; data: T }>();
    // Address controller functions attach the private no-store policy
    // before ownership checks. Missing-auth middleware errors happen earlier.
    if (token && path.startsWith('address/')) expect(response.headers.get('cache-control')).toBe('private, no-store');
    return result;
  }
  async function ok<T>(path: string, token = '', body?: Record<string, unknown>, client = 'pc') {
    const result = await request<T>(path, token, body, client);
    expect(result.status, path + ': ' + result.msg).toBe(200);
    return result.data;
  }
  async function reject(path: string, status: number, token = '', body?: Record<string, unknown>) {
    const result = await request<null>(path, token, body);
    expect(result.status, path + ': ' + result.msg).toBe(status);
    expect(result.data).toBeNull();
  }
  try {
    const owner = await member('A'), other = await member('B');
    const province = '测试直辖市-' + stamp, district = '测试区-' + stamp, street = '测试街道-' + stamp;
    const p = await area(province, 1, 0, '/');
    const c = await area(province, 2, p, `/${p}/`); // same label, distinct database identity
    const d = await area(district, 3, c, `/${p}/${c}/`);
    const leaf = await area(street, 4, d, `/${p}/${c}/${d}/`);
    const ordinaryProvince = '测试省-' + stamp, ordinaryCity = '测试市-' + stamp, ordinaryDistrict = '测试县-' + stamp;
    const p2 = await area(ordinaryProvince, 1, 0, '/');
    const c2 = await area(ordinaryCity, 2, p2, `/${p2}/`);
    const d2 = await area(ordinaryDistrict, 3, c2, `/${p2}/${c2}/`);
    // A child with a foreign materialized ancestry must not be accepted as
    // a saved shipping region even when its name and parent_id match.
    const brokenStreet = '测试坏路径-' + stamp;
    const broken = await area(brokenStreet, 4, d, `/${p2}/${c2}/${d2}/`);
    const expected = (id: number, pid: number, level: number, label: string, expandable: boolean) =>
      expect.objectContaining({ id, value: id, pid, level, label, ...(expandable ? { children: [] } : {}) });
    for (const client of ['pc','h5']) {
      const city = (pid: number) => client === 'pc' ? ok<Region[]>('pc/get_city/' + pid, owner.token) : ok<Region[]>('city?pid=' + pid, '', undefined, 'h5');
      expect(await city(0)).toEqual(expect.arrayContaining([expected(p,0,1,province,true),expected(p2,0,1,ordinaryProvince,true)]));
      expect(await city(p)).toEqual([expected(c,p,2,province,true)]);
      expect(await city(c)).toEqual([expected(d,c,3,district,true)]);
      const streets = await city(d);
      expect(streets).toEqual(expect.arrayContaining([expected(leaf,d,4,street,false),expected(broken,d,4,brokenStreet,false)]));
      expect(streets.find(row => row.id === leaf)).not.toHaveProperty('children');
      expect(await city(leaf)).toEqual([]);
      expect(await city(p2)).toEqual([expected(c2,p2,2,ordinaryCity,true)]);
      const terminal = await city(c2);
      expect(terminal).toEqual([expected(d2,c2,3,ordinaryDistrict,false)]);
      expect(terminal[0]).not.toHaveProperty('children');
      expect(await city(d2)).toEqual([]);
    }
    await reject('pc/get_city/-1',400,owner.token);
    // The public compatibility route treats an unparseable negative parent as root.
    expect(await ok<Region[]>('city?pid=-1')).toEqual(expect.arrayContaining([expected(p,0,1,province,true)]));
    await reject('city?pid=2147483648',400);
    const fields = { real_name: '测试收件人甲', phone: '13800000000', detail: '测试门牌',
      province, city: province, district, street, city_id: leaf, is_default: 1,
      post_code: 123456, longitude: '120.01', latitude: '30.01' };
    const ordinary = { ...fields, province: ordinaryProvince, city: ordinaryCity, district: ordinaryDistrict,
      street: '', city_id: d2, is_default: 0, post_code: 0, longitude: '', latitude: '' };
    // Guest attempts cannot read or create a row.
    await reject('address/list',410000); await reject('address/edit',410000,'',fields);
    const a = (await ok<{ id: number }>('address/edit',owner.token,{ ...fields, uid: other.uid })).id;
    const a2 = (await ok<{ id: number }>('address/edit',owner.token,ordinary,'h5')).id;
    const b = (await ok<{ id: number }>('address/edit',other.token,{...fields,real_name:'测试收件人乙',uid:owner.uid})).id;
    const list = (token: string) => ok<Address[]>('address/list',token);
    const detail = (id: number, token: string) => ok<Address>('address/detail/' + id,token);
    const defaults = (token: string) => ok<Address | []>('address/default',token);
    expect((await list(owner.token)).map(row => [row.id,row.uid,row.is_default])).toEqual([[a,owner.uid,1],[a2,owner.uid,0]]);
    expect((await list(other.token)).map(row => [row.id,row.uid,row.is_default])).toEqual([[b,other.uid,1]]);
    expect(await detail(a,owner.token)).toMatchObject({ ...fields,id:a,uid:owner.uid,is_del:0,city_list:[
      { id:p,value:p,label:province,pid:0 },{ id:c,value:c,label:province,pid:p },
      { id:d,value:d,label:district,pid:c },{ id:leaf,value:leaf,label:street,pid:d },
    ]});
    expect(await detail(a2,owner.token)).toMatchObject({ ...ordinary,id:a2,uid:owner.uid,
      city_list:[{ id:p2,value:p2,label:ordinaryProvince,pid:0 },{ id:c2,value:c2,label:ordinaryCity,pid:p2 },
        { id:d2,value:d2,label:ordinaryDistrict,pid:c2 }] });
    expect(await defaults(owner.token)).toMatchObject({ id:a,city_id:leaf,street,is_default:1 });
    expect(await defaults(other.token)).toMatchObject({ id:b,uid:other.uid,is_default:1 });
    const snapshot = () => db`SELECT id,uid,real_name,phone,province,city,district,street,city_id,detail,post_code,longitude,latitude,is_default,is_del
      FROM public.user_address WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`;
    const initial = await snapshot();
    // Signed actor B cannot act on A, even with A's claimed uid. B's own
    // default is not cleared on the foreign default request.
    await reject('address/detail/'+a,404,other.token);
    await reject('address/edit',404,other.token,{ ...fields,id:a,uid:owner.uid,detail:'不得覆盖' });
    await reject('address/default/set',404,other.token,{ id:a,uid:owner.uid });
    await reject('address/del',404,other.token,{ id:a,uid:owner.uid });
    await reject('address/detail/'+a,410000); await reject('address/default/set',410000,'',{ id:a });
    await reject('address/del',410000,'',{ id:a });
    for (const patch of [
      { street:'不存在-'+stamp }, { city_id:d }, { city_id:d2 }, { street:brokenStreet,city_id:broken },
      { district:ordinaryDistrict,city_id:d2 },
    ]) {
      await reject('address/edit',400,owner.token,{ ...fields,...patch,detail:'不得插入' });
      await reject('address/edit',400,owner.token,{ ...fields,...patch,id:a,detail:'不得覆盖' });
    }
    expect(await snapshot()).toEqual(initial);
    expect(await ok<null>('address/default/set',owner.token,{id:a2})).toBeNull();
    expect(await defaults(owner.token)).toMatchObject({id:a2,city_id:d2,street:'',is_default:1});
    expect(await detail(a,owner.token)).toMatchObject({id:a,is_default:0});
    expect(await defaults(other.token)).toMatchObject({id:b,is_default:1});
    const concurrent = await Promise.all([ok<null>('address/default/set',owner.token,{id:a}),
      ok<null>('address/default/set',owner.token,{id:a2})]);
    expect(concurrent).toEqual([null,null]);
    expect((await list(owner.token)).filter(row => row.is_default === 1)).toHaveLength(1);
    expect(await defaults(other.token)).toMatchObject({id:b,is_default:1});

    // Authorial edit accepts the historical nested region shape and the
    // explicit default flag, then preserves the flag on an omitted-default edit.
    const nested = { id:a,real_name:fields.real_name,phone:fields.phone,detail:'修改测试门牌',
      address:{province,city:province,district,street,city_id:leaf},
      post_code:fields.post_code,longitude:fields.longitude,latitude:fields.latitude };
    expect(await ok<{id:number}>('address/edit',owner.token,{...nested,is_default:1},'h5')).toEqual({id:a});
    expect(await ok<{id:number}>('address/edit',owner.token,{...nested,detail:'再次修改'})).toEqual({id:a});
    expect(await detail(a,owner.token)).toMatchObject({ ...fields,id:a,uid:owner.uid,detail:'再次修改' });
    expect(await defaults(owner.token)).toMatchObject({id:a,is_default:1});
    expect(await detail(a2,owner.token)).toMatchObject({id:a2,is_default:0});
    expect(await defaults(other.token)).toMatchObject({id:b,uid:other.uid,is_default:1});
    expect(await ok<null>('address/del',owner.token,{ id:a })).toBeNull();
    expect(await defaults(owner.token)).toEqual([]); // No invented replacement default.
    expect((await list(owner.token)).map(row => row.id)).toEqual([a2]);
    expect((await list(other.token)).map(row => row.id)).toEqual([b]);
    expect(await db`SELECT uid,city_id,street,is_del,is_default FROM public.user_address WHERE id=${a}`).toEqual([
      {uid:owner.uid,city_id:leaf,street,is_del:1,is_default:0},
    ]);
    await reject('address/detail/'+a,404,owner.token);
    await reject('address/default/set',404,owner.token,{id:a});
    expect(await ok<null>('address/default/set',owner.token,{id:a2})).toBeNull();
    expect(await defaults(owner.token)).toMatchObject({id:a2,is_default:1});
    expect(await defaults(other.token)).toMatchObject({id:b,is_default:1});
    expect(outbound).not.toHaveBeenCalled();
  } finally {
    if (users.length) {
      await db`DELETE FROM public.user_address WHERE uid=ANY(${db.array(users)}::int[])`;
      await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    }
    if (regions.length) await db`DELETE FROM public.city_area WHERE id=ANY(${db.array(regions)}::int[])`;
  }
});
