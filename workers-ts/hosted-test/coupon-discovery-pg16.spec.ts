import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { errorHandler } from '../src/middleware/error';
import { storeCouponIssue, systemConfig } from '../src/models/schema';
import { v2Routes } from '../src/routes/v2';
import { createToken, md5 } from '../src/utils/jwt';
import * as tokenCache from '../src/utils/cache';
import { openHostedQrDatabase } from './qr-pg16-database';

let container: Awaited<ReturnType<typeof openHostedQrDatabase>>;
beforeAll(async () => { container = await openHostedQrDatabase(); });
afterAll(async () => { vi.useRealTimers(); vi.restoreAllMocks(); await container?.db.$client.end({ timeout: 5 }); });

type Issue = typeof storeCouponIssue.$inferInsert;
type Notice = { id: number; type: number; coupon_type: number; receive_type: number; coupon_title: string;
  coupon_price: number; use_min_price: number; coupon_time: number; start_time: string | number; end_time: string | number; product_id: string };
type Discovery = { list: Notice[]; image: string; show?: number };

it('serves actual read-only daily and newcomer GETs with Shanghai boundaries, authenticated membership, and no issuance', async () => {
  const db = container.db.$client, key = randomUUID(), env = { APP_KEY: key } as Env;
  // Mock only Date, not timers/SQL or Hono/Auth/JWT. Use a distant synthetic
  // date so fixtures from other hosted suites never share today's additions.
  const start = new Date('2030-08-24T16:00:00.000Z'), end = new Date('2030-08-25T16:00:00.000Z');
  const stamp = Math.floor(start.getTime()/1000), day = 86400, at = stamp + 3600;
  vi.setSystemTime(new Date(at*1000));
  const fetchGuard = vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No outbound I/O for coupon discovery'));
  const clearTokenGuard = vi.spyOn(tokenCache,'clearToken');
  const users: number[] = [], issues: number[] = [], configs: number[] = [], products: number[] = [];
  const app = new Hono<{Bindings: Env; Variables: AppVariables}>();
  app.use('*', async (c,next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/api/v2', v2Routes);

  async function member(index: number, first: boolean, paid = 0, permanent = 0, until = 0) {
    const [row] = await db`INSERT INTO public."user"(account,pwd,status,is_del,add_time,last_time,is_money_level,is_ever_level,overdue_time)
      VALUES (${key.slice(0,25)+'-'+index},'synthetic-discovery',1,0,${stamp-100},${first ? stamp-100 : stamp-10},${paid},${permanent},${until}) RETURNING uid,pwd`;
    users.push(row.uid as number);
    return {uid: row.uid as number, token: (await createToken(row.uid,'api',md5(row.pwd),key)).token};
  }
  async function issue(name: string, extra: Partial<Issue> = {}) {
    const [row] = await container.db.insert(storeCouponIssue).values({
      couponTitle: name, category:1, couponType:0, type:1, couponPrice:'5.50', useMinPrice:'10.25', receiveType:1,
      status:1,isDel:0,day:7,totalCount:5,remainCount:5,sort:2_000_000_000,addTime:at, ...extra,
    }).returning({id:storeCouponIssue.id});
    issues.push(row.id); return row.id;
  }
  async function config(value: string, scope = 0) {
    const [row] = await container.db.insert(systemConfig).values({
      menuName:'member_card_status',value,isStore:scope,sort:2147483647,
    }).returning({id:systemConfig.id});
    configs.push(row.id); return row.id;
  }
  async function request(endpoint: string, token = '', headers?: Record<string,string>) {
    const response = await app.request('/api/v2/'+endpoint,{headers:headers ?? (token ? {Authorization:'Bearer '+token} : {})},env);
    expect(response.status).toBe(200);
    return { response, body:await response.json<{status:number; data:Discovery | null; msg:string}>() };
  }
  function privateHeaders(response: Response) {
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('pragma')).toBe('no-cache');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  }
  async function read(endpoint: string, token = '', headers?: Record<string,string>) {
    const {response,body} = await request(endpoint,token,headers);
    expect(body.status,JSON.stringify(body)).toBe(200);
    privateHeaders(response);
    expect(body.data?.image).toBe('');
    return body.data!;
  }
  async function rejected(endpoint: string, headers: Record<string,string>) {
    const {response,body} = await request(endpoint,'',headers);
    privateHeaders(response);
    expect([410000,410001,410002]).toContain(body.status);
    expect(body.data).toBeNull(); // Never publish the wider tokenless guest list.
  }
  const ids = (data: Discovery) => data.list.map(row => row.id);
  const find = (data: Discovery,id:number) => data.list.find(row => row.id===id)!;
  try {
    const normal = await member(0,false), fresh = await member(1,true),
      annual = await member(2,false,1,0,stamp+3*day), forever = await member(3,false,0,1,0),
      expired = await member(4,false,1,0,at-1);
    // Imported PHP configuration commonly stores JSON-encoded scalar text.
    await config('"1"');
    // A same-named tenant setting must not override the platform switch.
    await config('0',1);
    const ordinary:number[] = [];
    for(let i=0;i<12;i++) ordinary.push(await issue('当日券'+i,i===11 ? {
      type:2,couponPrice:'85.00',useMinPrice:'88.00',couponType:3,day:0,startTime:start,
      endTime:new Date(end.getTime()+day*1000),useEndTime:new Date(end.getTime()+day*1000),
    } : {}));
    const exactBeginning = await issue('上海零时新增但尚不可领取',{
      sort:2_000_000_001,addTime:stamp,remainCount:0,
      startTime:new Date((stamp+day*2)*1000),endTime:new Date((stamp+day*3)*1000),
    });
    // Source daily selection is enabled today's additions, not an issuance
    // or claim/stock-admission verdict. The centre remains separate authority.
    const memberDaily = await issue('付费会员当日券',{receiveType:4,category:2,sort:2_000_000_002});
    await issue('前一日',{addTime:stamp-1,sort:2147483647});
    const exactEnd = await issue('上海次日零时',{addTime:stamp+day,sort:2147483647});
    await issue('禁用当日',{status:0,sort:2147483647});
    await issue('已删除当日',{isDel:1,sort:2147483647});
    await issue('赠送当日',{receiveType:3,sort:2147483647});
    const newRelative = await issue('新客相对有效期',{
      receiveType:2,couponType:2,day:5,addTime:stamp-2*day,couponPrice:'12.25',useMinPrice:'20.50',
    });
    const [product] = await db`INSERT INTO public.store_product(store_name) VALUES ('Synthetic discovery relation') RETURNING id`;
    products.push(product.id as number);
    await db`INSERT INTO public.store_coupon_product(coupon_id,product_id) VALUES (${newRelative},${product.id})`;
    const newFixed = await issue('新客固定有效期',{receiveType:2,day:0,startTime:start,
      endTime:end,useEndTime:new Date((stamp+day*2)*1000),addTime:stamp-2*day});
    const newPermanent = await issue('不限量新客券',{receiveType:2,isPermanent:1,remainCount:0,addTime:stamp-2*day});
    await issue('禁用新客',{receiveType:2,status:0});
    await issue('删除新客',{receiveType:2,isDel:1});
    await issue('领完新客',{receiveType:2,remainCount:0,isPermanent:0});
    await issue('发放期已结束',{receiveType:2,startTime:new Date((stamp-day*3)*1000),endTime:new Date((stamp-day)*1000)});
    await issue('未来发放的新客券',{receiveType:2,startTime:end,endTime:new Date((stamp+day*2)*1000)});
    await issue('已失去用券期的新客券',{receiveType:2,day:0,useEndTime:new Date((stamp-1)*1000)});
    const [owned] = await db`INSERT INTO public.store_coupon_user(uid,issue_coupon_id,status,coupon_title)
      VALUES (${normal.uid},${ordinary[0]},1,'synthetic owned prior') RETURNING id`;
    await db`INSERT INTO public.store_coupon_issue_user(uid,issue_coupon_id,add_time) VALUES (${normal.uid},${ordinary[0]},${stamp-1})`;
    const inventory = async () => ({
      issues: await db`SELECT id,total_count,remain_count,status,is_del FROM public.store_coupon_issue WHERE id=ANY(${db.array(issues)}::int[]) ORDER BY id`,
      owned: await db`SELECT id,uid,issue_coupon_id,status FROM public.store_coupon_user
        WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY id`,
      grants: await db`SELECT uid,issue_coupon_id,add_time FROM public.store_coupon_issue_user
        WHERE uid=ANY(${db.array(users)}::int[]) ORDER BY uid,issue_coupon_id,add_time`,
    });
    const before = await inventory();
    const newest = [...ordinary].reverse();
    const publicOrder = [memberDaily,exactBeginning,...newest.slice(0,8)], normalOrder = [exactBeginning,...newest.slice(0,9)];
    const guest = await read('get_today_coupon');
    expect(ids(guest)).toEqual(publicOrder);
    expect(guest).not.toHaveProperty('show');
    expect(find(guest,ordinary[11])).toMatchObject({
      coupon_title:'当日券11',type:3,coupon_type:2,coupon_price:85,use_min_price:88,coupon_time:0,
      start_time:'2030-08-25',end_time:'2030-08-27',
    });
    expect(find(guest,ordinary[10])).toMatchObject({type:0,coupon_type:1,coupon_price:5.5,use_min_price:10.25,coupon_time:7,start_time:0,end_time:0});
    expect(find(guest,exactBeginning)).toMatchObject({remain_count:0,start_time:'2030-08-27'});
    expect(ids(await read('get_today_coupon',normal.token))).toEqual(normalOrder);
    // Both existing spellings and legacy compact raw JWT remain usable.
    expect(ids(await read('get_today_coupon','',{'Authori-zation':'Bearer '+normal.token}))).toEqual(normalOrder);
    expect(ids(await read('get_today_coupon','',{Authorization:normal.token}))).toEqual(normalOrder);
    expect(ids(await read('get_today_coupon','',{Authorization:'Bearer '+normal.token,'Authori-zation':normal.token}))).toEqual(normalOrder);
    const stale = (await createToken(normal.uid,'api',md5('synthetic stale password'),key)).token;
    const invalidCredentials: Array<Record<string,string>> = [
      {Authorization:''}, {'Authori-zation':''}, {Authorization:'Bearer'}, {'Authori-zation':'Bearer null'},
      {Authorization:'Basic irrelevant'}, {'Authori-zation':'Bearer invalid-token'},
      {Authorization:'Bearer '+stale}, {'Authori-zation':'Bearer '+stale},
      {Authorization:'Bearer '+normal.token+', Bearer '+normal.token},
      {Authorization:'Bearer '+normal.token,'Authori-zation':'Bearer '+annual.token},
      {Authorization:'Bearer '+normal.token,'Authori-zation':''},
    ];
    for(const headers of invalidCredentials) {
      await rejected('get_today_coupon',headers);
      await rejected('new_coupon',headers);
    }
    vi.setSystemTime(new Date((at+8*day)*1000));
    await rejected('get_today_coupon',{Authorization:'Bearer '+normal.token});
    await rejected('new_coupon',{'Authori-zation':'Bearer '+fresh.token});
    vi.setSystemTime(new Date(at*1000));
    expect(ids(await read('get_today_coupon',annual.token))).toEqual(publicOrder);
    expect(ids(await read('get_today_coupon',forever.token))).toEqual(publicOrder);
    expect(ids(await read('get_today_coupon',expired.token))).toEqual(normalOrder);
    expect(ids(await read('get_today_coupon?uid='+annual.uid,normal.token))).toEqual(normalOrder);
    expect(ids(await read('get_today_coupon?uid='+normal.uid))).toEqual(publicOrder);
    // A disabled platform configuration suppresses paid-actor type-4 cards
    // but preserves the original public (uid=0) catalogue behavior.
    await config('"0"');
    expect(ids(await read('get_today_coupon',annual.token))).toEqual(normalOrder);
    expect(ids(await read('get_today_coupon',forever.token))).toEqual(normalOrder);
    expect(ids(await read('get_today_coupon'))).toEqual(publicOrder);

    const newcomer = await read('new_coupon',fresh.token);
    expect(newcomer.show).toBe(1);
    expect(ids(newcomer).filter(id=>issues.includes(id))).toEqual([newPermanent,newFixed,newRelative]);
    expect(find(newcomer,newRelative)).toMatchObject({
      type:2,coupon_type:1,coupon_price:12.25,use_min_price:20.5,coupon_time:5,start_time:0,end_time:0,product_id:String(product.id),receive_type:2,
    });
    expect(find(newcomer,newFixed)).toMatchObject({coupon_time:0,start_time:'2030-08-25',end_time:'2030-08-26'});
    const older = await read('new_coupon?uid='+fresh.uid,normal.token);
    expect(older.show).toBe(0); expect(ids(older)).toEqual(ids(newcomer));
    await rejected('new_coupon',{});
    expect((await request('new_coupon?uid='+fresh.uid)).body.status).not.toBe(200);
    expect((await request('new_coupon','invalid-token')).body.status).not.toBe(200);
    await db`UPDATE public."user" SET last_time=${at} WHERE uid=${fresh.uid}`;
    expect((await read('new_coupon',fresh.token)).show).toBe(0);
    vi.setSystemTime(new Date(end.getTime()-1000));
    expect(ids(await read('get_today_coupon'))).toEqual(publicOrder);
    vi.setSystemTime(end);
    expect(ids(await read('get_today_coupon'))).toEqual([exactEnd]);
    expect(await inventory()).toEqual(before);
    expect(before.owned.map(row=>row.id)).toEqual([owned.id]);
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(clearTokenGuard).not.toHaveBeenCalled();
  } finally {
    if (users.length) {
      await db`DELETE FROM public.store_coupon_issue_user WHERE uid=ANY(${db.array(users)}::int[])`;
      await db`DELETE FROM public.store_coupon_user WHERE uid=ANY(${db.array(users)}::int[])`;
      await db`DELETE FROM public."user" WHERE uid=ANY(${db.array(users)}::int[])`;
    }
    if(issues.length) {
      await db`DELETE FROM public.store_coupon_product WHERE coupon_id=ANY(${db.array(issues)}::int[])`;
      await db`DELETE FROM public.store_coupon_issue WHERE id=ANY(${db.array(issues)}::int[])`;
    }
    if(products.length) await db`DELETE FROM public.store_product WHERE id=ANY(${db.array(products)}::int[])`;
    if(configs.length) await db`DELETE FROM public.system_config WHERE id=ANY(${db.array(configs)}::int[])`;
    vi.useRealTimers(); fetchGuard.mockRestore(); clearTokenGuard.mockRestore();
  }
});
