import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { legacyCache, systemAdmin, systemConfig, systemMenus, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { LegacyShareCodeService, parseLegacyShareInput } from '@/services/other/LegacyShareCodeService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));

const root = '/adminapi/agent/';
const routes = { h5: root + 'look_h5_code', official: root + 'look_code', routine: root + 'look_xcx_code' };
const grant = 'promoter_code.view', directory = 'user.view,distribution.view,promoter_directory.view';
const full = grant + ',' + directory, divided = full + ',order.view';
const denied = [directory, grant, grant + ',distribution.view,user.view', directory + ',672', divided];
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
  const roles = [full, ...denied];
  f = await adminLegacyHttp([legacyCache, user, systemConfig], roles, key, { syntheticShareOrigin: true });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values({ id: 672, apiUrl: routes.h5, uniqueAuth: grant, methods: 'GET', access: 1, authType: 2, type: 1 });
  await f.db.insert(user).values([{}, { isPromoter: 0 }, { spreadOpen: 0 }, { divisionId: 1 }, { status: 0 }, { isDel: 1 }, {}]
    .map((patch, index) => ({ uid: index + 1, pwd, nickname: '不公开', isPromoter: 1, ...patch })));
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
  provider.mockClear();
}, 30000);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
type Reply = { status: number; msg: string; data: { uid: number; channel: string; url: string; scene_expires_at: number } };
async function read(path: string, role: string | null = full) {
  const res = await f.request(path, role);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<Reply>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/不公开|synthetic-|ticket|descriptor|lshare:|lsc:|[?&]spid=/iu);
  return result;
}
const snapshot = () => f.db.select().from(legacyCache).orderBy(legacyCache.key);
it('needs the direct preview grant and all directory permissions on each admin route', async () => {
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('672')).not.toContain(grant);
  for (const route of Object.values(routes)) {
    expect(requiredAdminPermission('GET', route)).toBe(grant);
    expect(requiredAdminPermission('POST', route)).toBeNull();
    const path = route + '?uid=1';
    expect((await read(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await read(path, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of denied) expect((await read(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), full)).status).toBe(404);
  }
}, 20000);

it('returns only the owner-published channel and resolves real signed images and scenes without writes', async () => {
  const before = await snapshot();
  const tokens = new Set<string>();
  for (const [channel, path] of Object.entries(routes)) {
    const result = await read(path + '?uid=1');
    expect(result.status, result.msg).toBe(200);
    const { data } = result;
    const link = new URL(data.url, origin);
    expect(link.pathname).toBe(new URL(source.get(channel)!, origin).pathname);
    const [, , , , , token, kind] = link.pathname.split('/');
    expect(data).toEqual({ uid: 1, channel, url: data.url, scene_expires_at: channel === 'routine' ? 0 : expect.any(Number) });
    tokens.add(token);
    const image = await share.image(token, kind, link.searchParams);
    expect(image.headers.get('content-type')).toBe(channel === 'h5' ? 'image/gif' : 'image/png');
    expect(await share.scene(token, { uid: 0, authVersion: '', expiresAt: 0 })).toMatchObject({
      type: -1, spid: 1, path: '/pages/index/index?spid=1', h5_origin: origin });
  }
  expect(tokens.size).toBe(3);
  expect(await snapshot()).toEqual(before);
});

it('rejects invalid scope, owner and unpublished codes without generating a new artifact', async () => {
  const before = await snapshot();
  for (const query of ['', '?uid=0', '?uid=1&uid=1', '?uid=01', '?uid=2147483648', '?uid=1&type=-1', '?uid=1&store_id=2'])
    expect((await read(routes.h5 + query)).status).toBe(400);
  for (const uid of [2,3,4,5,6,7,99])
    expect((await read(routes.h5 + '?uid=' + uid)).status).toBe(404);
  for (const path of Object.values(routes)) expect((await read(path + '?uid=7')).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it('fails closed after config drift and rejects replacement artifacts or altered signatures', async () => {
  const path = routes.h5 + '?uid=1';
  const expiry = (await read(path)).data.scene_expires_at;
  expect(expiry).toBeGreaterThan(Math.floor(Date.now() / 1000));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expiry * 1000);
  try {
    await expect(share.publishedPromoterImage(1, 'h5')).rejects.toThrow('未找到该渠道有效的推广码');
  } finally { clock.mockRestore(); }
  await f.db.update(systemConfig).set({ value: '"changed-app"' }).where(eq(systemConfig.menuName, 'routine_appId'));
  expect((await read(path)).status).toBe(404);
  await f.db.update(systemConfig).set({ value: '"synthetic-mini"' }).where(eq(systemConfig.menuName, 'routine_appId'));
  const key = (channel: string) => 'lshare:' + new URL(source.get(channel)!, origin).pathname.split('/')[5];
  const before = await snapshot();
  const h5 = before.find(row => row.key === key('h5'))!;
  const other = before.find(row => row.key === key('official'))!;
  await f.db.update(legacyCache).set({ result: other.result }).where(eq(legacyCache.key, h5.key));
  expect((await read(path)).status).toBe(404);
  const altered = JSON.stringify({ ...JSON.parse(h5.result!), mac: 'a'.repeat(64) });
  await f.db.update(legacyCache).set({ result: altered }).where(eq(legacyCache.key, h5.key));
  expect((await read(path)).status).toBe(400);
  await f.db.update(legacyCache).set({ result: h5.result }).where(eq(legacyCache.key, h5.key));
  expect((await read(path)).status).toBe(200);
});
