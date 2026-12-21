import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const formHeaders = { 'Content-Type':'application/x-www-form-urlencoded; charset=utf-8' };
const path = '/adminapi/serve/pay_meal', grant = 'serve_meal_code.manage';
const required = [grant,'express.manage','waybill.manage','serve_account.view','serve_meals.view','sms_account.view','notification.manage'];
const full = required.join(','), division = full + ',order.view', numeric = full.replace(grant, '1702');
const missing = required.map(key => required.filter(k => k !== key).join(','));
const account = '13800000001', root = 'https://sms.crmeb.net/api/';
const quote = { id: 7, title: '短信套餐', num: 300, price: '10.50', type: 'sms' };
const body = { meal_id: 7, price: quote.price, num: quote.num, type: 'sms', pay_type: 'weixin' };
const code_url = 'https://sms.crmeb.net/qr/opaque.png';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const remote = vi.fn<typeof fetch>();
let profile: Record<string,unknown>, packageRow: typeof quote, result: Record<string,unknown>;
let hook: () => Promise<unknown>;
const log = () => f.db.select().from(systemLog).orderBy(systemLog.id);
beforeAll(async () => {
  vi.stubGlobal('fetch',remote);
  f = await adminLegacyHttp([systemLog], [full,division,numeric,...missing]);
  session.mockReturnValue(f.session);
  Object.assign(f.env,{CRMEB_ONEPASS_ACCOUNT:account,CRMEB_ONEPASS_ACCESS_KEY:'synthetic-access',CRMEB_ONEPASS_SECRET_KEY:'synthetic-secret'});
  await f.db.update(systemAdmin).set({divisionId:2}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({ id:1702,type:1,authType:2,access:1,methods:'POST',apiUrl:'serve/pay_meal',uniqueAuth:grant });
},30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  profile = { account, sms:{ open:1 }, query:{ open:1 } };
  packageRow = quote;
  result = { code_url, invalid:Math.floor(Date.now()/1000)+300, ...body, internal:'synthetic-secret' };
  hook = async () => {};
  remote.mockReset().mockImplementation(async url => {
    const ok = (data:unknown) => Response.json({status:200,data});
    if (url === root+'v2/user/login') return ok({access_token:'synthetic-token'});
    if (url === root+'v2/user/info') return ok(profile);
    if (url === root+'meal/list') return ok({count:1,data:[packageRow]});
    if (url === root+'meal/code') {
      await hook();
      return ok(result);
    }
    throw Error('unexpected request');
  });
});
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

async function post(role:string|null = full, data = body, headers:Record<string,string> = {}, id:string = crypto.randomUUID(),
  raw = JSON.stringify(data)) {
  const res = await f.request(path,role,'POST',raw,{
    'Idempotency-Key':id,'X-Admin-Confirmed':['onepass-meal',data.type,data.meal_id,data.num,data.price,data.pay_type,id].join(':'),
    ...headers,
  });
  expect(res.headers.get('cache-control')).toContain('no-store');
  const parsed = await res.json<{status:number;data:unknown}>();
  expect(JSON.stringify(parsed)).not.toMatch(/synthetic|13800000001|internal/);
  return parsed;
}
const calls = () => remote.mock.calls.filter(([url]) => url === root+'meal/code');
it('requires the exact grant, service capabilities, platform session and confirmed selection',async () => {
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  for (const role of [null,'customer',division,numeric,...missing]) expect((await post(role)).status,String(role)).not.toBe(200);
  for (const key of ['X-Admin-Confirmed','Idempotency-Key','X-Supplier-Id','Origin','Purpose','X-HTTP-Method-Override'])
    expect((await post(full,body,{[key]:'wrong'})).status).not.toBe(200);
  for (const raw of [JSON.stringify({...body,price:10.5}),JSON.stringify({...body,price:'0.00'}),JSON.stringify({...body,uid:1}),
    JSON.stringify({...body,pay_type:'cash'}),JSON.stringify(body).replace('{','{"num":300,')])
    expect((await post(full,body,{},undefined,raw)).status).not.toBe(200);
  expect(remote).not.toHaveBeenCalled();
});
it('requires an open matching account and a fresh exact price, quantity and service',async () => {
  for (const sms of [{open:0},{open:1,account:'someone'}]) {
    profile = {account,sms};
    expect((await post()).status).not.toBe(200);
  }
  profile = {account,sms:{open:1}};
  for (const patch of [{id:8},{price:'10.51'},{num:301},{type:'copy'}]) {
    packageRow = {...quote,...patch};
    expect((await post()).status).not.toBe(200);
  }
  expect(calls()).toHaveLength(0);
  expect(await log()).toEqual([]);
});
it('issues only the selected code, journals before sending, and blocks replays across UUIDs',async () => {
  const id = crypto.randomUUID();
  hook = async () => { expect((await log()).map(x=>x.action)).toEqual([expect.stringContaining(':intent:')]); };
  expect(await post(full,body,{},id)).toMatchObject({status:200,data:{code_url,request_id:id,invalid:result.invalid,display_until:result.invalid}});
  const init = calls()[0][1]!;
  expect(init).toMatchObject({method:'POST',redirect:'manual',headers:{Authorization:'Bearer-synthetic-token'}});
  expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({...body,meal_id:'7',num:'300'});
  expect((await post(full,body,{},id)).status).toBe(409);
  expect((await post()).status).toBe(409);
  expect(calls()).toHaveLength(1);
  const rows = await log();
  expect(rows.map(r=>r.action)).toEqual([expect.stringContaining(':intent:'),expect.stringContaining(':issued:')]);
  expect(JSON.stringify(rows)).not.toMatch(/13800000001|synthetic|opaque|paid/);
});
it('does not expose stale, foreign or ambiguous codes or retry uncertain effects',async () => {
  for (const patch of [{code_url:'https://sms.crmeb.net.evil.test/a'},{code_url:'data:image/png;base64,AAAA'},
    {success:false},{price:'1.00'},{account:'other'},{invalid:1},{invalid:'2026-02-31 14:12:10'}]) {
    await f.db.delete(systemLog);
    result = {code_url,...patch};
    expect((await post()).status).not.toBe(200);
    expect(await log()).toHaveLength(1);
  }
  await f.db.delete(systemLog);
  hook = async () => { throw Error('synthetic timeout'); };
  const count = calls().length;
  expect((await post()).status).not.toBe(200);
  expect((await post()).status).toBe(409);
  expect(calls()).toHaveLength(count+1);
});
it('drops results after revocation and retains the outstanding intent',async () => {
  hook = () => f.db.update(systemRole).set({rules:missing[0]}).where(eq(systemRole.id,8100));
  const res = await post();
  expect(res.status).not.toBe(200);
  expect(JSON.stringify(res)).not.toContain(code_url);
  expect(await log()).toHaveLength(1);
});

it.each(['intent','issued'])('requires durable %s evidence before exposing any code',async phase => {
  await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT receipt CHECK(action NOT LIKE '%:"+phase+":%')"));
  try {
    const res = await post();
    expect(res.status).not.toBe(200);
    expect(JSON.stringify(res)).not.toContain(code_url);
    expect(calls()).toHaveLength(phase === 'intent' ? 0 : 1);
    expect(await log()).toHaveLength(phase === 'intent' ? 0 : 1);
  } finally { await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT receipt')); }
});
it('binds both delivery query spellings to one account scope and caps local display without provider expiry',async () => {
  const now = Math.floor(Date.now()/1000);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  result = { code_url:png };
  packageRow = {...quote,type:'expr_query'};
  const res = await post(full,{...body,type:'expr_query'});
  expect(res).toMatchObject({status:200,data:{code_url:png}});
  expect((res.data as {display_until:number}).display_until).toBeGreaterThanOrEqual(now+120);
  expect((res.data as {display_until:number}).display_until).toBeLessThanOrEqual(Math.floor(Date.now()/1000)+120);
  packageRow = {...quote,type:'query'};
  expect((await post(full,{...body,type:'query'})).status).toBe(409);
  expect(calls()).toHaveLength(1);
});

it('accepts the old form contract and binds the confirmed channel across encodings',async () => {
  const selection = {...body,pay_type:'alipay'};
  const raw = 'meal_id=7&price=10%2E50&num=300&type=sms&pay_type=alipay';
  result = {code_url,pay_type:'alipay'};
  expect((await post(full,body,formHeaders,undefined,raw)).status).not.toBe(200);
  expect(remote).not.toHaveBeenCalled();
  const res = await post(full,selection,formHeaders,undefined,raw);
  expect(res).toMatchObject({status:200,data:{code_url}});
  expect(Object.fromEntries(calls()[0][1]?.body as URLSearchParams)).toEqual({...selection,meal_id:'7',num:'300'});
  expect((await post()).status).toBe(409);
  expect(calls()).toHaveLength(1);
});
it('rejects ambiguous, invalid and compressed forms before any provider call',async () => {
  const raw = 'meal_id=7&price=10.50&num=300&type=sms&pay_type=weixin';
  for (const value of [raw+'&%6eum=300',raw+'&',raw+'&uid=2',raw+'%',raw.replace('7','07'),
    raw.replace('300','3e2'),raw.replace('7','9007199254740993'),raw.replace('=7','=+7'),'?'+raw])
    expect((await post(full,body,formHeaders,undefined,value)).status).not.toBe(200);
  expect((await post(full,body,{...formHeaders,'Content-Encoding':'gzip'},undefined,raw)).status).not.toBe(200);
  expect(remote).not.toHaveBeenCalled();
});
