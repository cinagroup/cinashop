import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { storeProduct, systemStore, systemSupplier, systemAttachment, legacyCache, systemAdmin, systemConfig, systemMenus, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { LegacyShareCodeService, parseLegacyShareInput } from '@/services/other/LegacyShareCodeService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));

const root = '/adminapi/agent/promoter/mode/';
const grant='promoter_mode.view', directory='promoter_code.view,user.view,distribution.view,promoter_directory.view';
const noProduct=grant+','+directory, full=noProduct+',product.view', divided=full+',order.view';
const denied=[directory+',product.view',grant,full.replace('promoter_code.view,',''),full.replace('user.view,',''),
  full.replace('promoter_directory.view,',''),full.replace('distribution.view,',''),directory+',672,product.view',divided];
const pwd = 'synthetic-user-password', origin = 'https://shop.example.test';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6JqkAAAAASUVORK5CYII=', 'base64');
const provider = vi.fn(async (request: RequestInfo | URL) => {
  const url = new URL(request instanceof Request ? request.url : String(request));
  if (url.hostname === 'api.weixin.qq.com') {
    if (url.pathname === '/cgi-bin/token') return Response.json({ access_token: 'synthetic-token', expires_in: 7200 });
    if (url.pathname === '/cgi-bin/qrcode/create') return Response.json({ ticket: 'synthetic-ticket',
      url: 'https://weixin.qq.com/q/owned', expire_seconds: 2592000 });
    if (url.pathname === '/wxa/getwxacodeunlimit') return new Response(png, { headers: { 'Content-Type': 'image/png' } });
  }
  if (url.hostname === 'mp.weixin.qq.com' && url.pathname === '/cgi-bin/showqrcode')
    return new Response(png, { headers: { 'Content-Type': 'image/png' } });
  throw Error('Unexpected provider request');
});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, share: LegacyShareCodeService;
const source = new Map<string, string>();
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  const key = crypto.randomUUID();
  const roles = [full,noProduct,...denied];
  f = await adminLegacyHttp([legacyCache, user, systemConfig, storeProduct, systemStore, systemSupplier, systemAttachment], roles, key, { syntheticShareOrigin: true });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values({ id: 672, apiUrl: root + "1", uniqueAuth: grant, methods: 'GET', access: 1, authType: 2, type: 1 });
  await f.db.insert(user).values([{}, { isPromoter: 0 }, { spreadOpen: 0 }, { divisionId: 1 }, { status: 0 }, { isDel: 1 }, {}]
    .map((patch, index) => ({ uid: index + 1, pwd, nickname: '不公开', isPromoter: 1, ...patch })));
  await f.db.insert(storeProduct).values([{id:77,storeName:'春茶',image:'https://cdn.example.test/tea.png',isShow:1,isVerify:1},
    {id:78,storeName:'空白',isShow:1,isVerify:1}]);
  const config = { share_qrcode: 1, spread_share_forever: 0, routine_appId: 'synthetic-mini',
    routine_appsecret: 'synthetic-secret', wechat_appid: 'synthetic-official', wechat_appsecret: 'synthetic-secret' };
  await f.db.insert(systemConfig).values(Object.entries(config).map(([menuName, value]) => ({ menuName, value: JSON.stringify(value) })));
  const env = { APP_KEY: key, PUBLIC_H5_ORIGIN: origin, UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '',
    CONFIG_KV: { get: async () => null, put: async () => {}, delete: async () => {} } } as unknown as Env;
  share = new LegacyShareCodeService(f.session.container, env, provider as typeof fetch);
  const actor = { uid: 1, authVersion: md5(pwd), expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  const input = parseLegacyShareInput('-1', '0', new URLSearchParams());
  source.set('h5', (await share.code(input, actor, false)).wechatUrl);
  source.set('official', (await share.code(input, actor, true)).wechatUrl);
  source.set('routine', await share.routineCode(actor));
  const product = parseLegacyShareInput('0','77',new URLSearchParams());
  const result = await share.code(product,actor,false);
  source.set('product',result.wechatUrl);
  source.set('mini',result.routineUrl);
  source.set('account',(await share.code(product,actor,true)).wechatUrl);
  provider.mockClear();
}, 30000);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

const query = '?uid=1&channel=h5&product_id=77';
const snapshot = () => f.db.select().from(legacyCache).orderBy(legacyCache.key);
async function read(input:string,role:string|null=full,headers?:Record<string,string>){
  const response = await f.request(root+input,role,'GET',undefined,headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/不公开|synthetic-|ticket|descriptor|lshare:|lsc:|[?&]spid=/iu);
  return JSON.parse(raw);
}
async function original(key:string) {
  const url=new URL(source.get(key)!,origin);
  const [token,kind]=url.pathname.split('/').slice(-2);
  const image=await share.image(token,kind,url.searchParams);
  return 'data:'+image.headers.get('content-type')+';base64,'+Buffer.from(await image.arrayBuffer()).toString('base64');
}

it('resolves the exact owner-published product landing, posters and personal codes without publication',async()=>{
  const before=await snapshot();
  const result=await read('1'+query);
  const token=new URL(source.get('product')!,origin).pathname.split('/').at(-2)!;
  expect(result).toMatchObject({status:200,data:{type:1,product_id:77,uid:1,channel:'h5',name:'春茶',
    link:origin+'/#/pages/share/landing?q='+token,scene_expires_at:expect.any(Number)}});
  expect(result.data.code).toBeUndefined();
  expect(await share.scene(token,{uid:0,authVersion:'',expiresAt:0})).toMatchObject({type:0,id:77,spid:1});
  for(const [channel,key] of [['h5','product'],['official','account'],['routine','mini']]){
    const poster=await read('2'+query.replace('h5',channel));
    expect(poster).toMatchObject({status:200,data:{type:2,uid:1,channel,product_id:77,name:'春茶',
      cover:'https://cdn.example.test/tea.png',code:await original(key)}});
    expect(poster.data.link).toBeUndefined();
    const personal=await read('3?uid=1&channel='+channel,noProduct);
    expect(personal).toMatchObject({status:200,data:{type:3,uid:1,channel,code:await original(channel)}});
    expect(personal.data.product_id).toBeUndefined();
  }
  expect(await snapshot()).toEqual(before);
});

it('requires the full live directory grants, account scope and product permission',async()=>{
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('672')).not.toContain(grant);
  for (const type of ['1','2','3',':type']) {
    expect(requiredAdminPermission('GET',root+type)).toBe(grant);
    expect(requiredAdminPermission('POST',root+type)).toBeNull();
  }
  expect(requiredAdminPermission('GET',root+'01')).toBeNull();
  expect((await read('1'+query,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('1'+query,'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  for(const role of [...denied,noProduct])expect((await read('1'+query,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
});
it('refuses ambiguous queries, other owners and unpublished product codes',async()=>{
  const before=await snapshot();
  for(const input of ['3'+query,'1'+query+'&product_id=77','1'+query+'&type=3','1'+query.replace('h5','official'),
    '1?uid=1&channel=h5','3?uid=1&channel=unknown','3?uid=01&channel=h5','2'+query.replace('77','00')])
    expect((await read(input)).status,input).toBe(400);
  expect((await read('1'+query,full,{'x-store-id':'1'})).status).toBe(400);
  for(const uid of [2,3,4,5,6,7])expect((await read('3?uid='+uid+'&channel=h5')).status).toBe(404);
  expect((await read('2'+query.replace('77','78'))).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});
it('rechecks deactivation, product visibility, application rotation and signed records',async()=>{
  for(const [change,restore] of [
    ['update store_product set is_show=0','update store_product set is_show=1'],
    ['update "user" set spread_open=0 where uid=1','update "user" set spread_open=1 where uid=1'],
    ["update system_config set value='rotated' where menu_name='routine_appId'",
      "update system_config set value='synthetic-mini' where menu_name='routine_appId'"],
  ]){
    await f.exec(change);
    try { expect((await read('1'+query)).status).toBe(404); }
    finally { await f.exec(restore); }
  }
  const before=await snapshot();
  const token=new URL(source.get('product')!,origin).pathname.split('/').at(-2)!;
  const row=before.find(entry=>entry.key.startsWith('lsc:') && entry.result?.includes(token))!;
  await f.db.update(legacyCache).set({result:row.result!.replace('"uid":1','"uid":2')}).where(eq(legacyCache.key,row.key));
  expect((await read('1'+query)).status).toBe(400);
});
