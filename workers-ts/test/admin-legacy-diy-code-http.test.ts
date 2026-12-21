import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemAdmin, systemConfig, systemDise as page, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { DiyHomeCompatibilityService } from '@/services/content/DiyHomeCompatibilityService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/diy/get_routine_code/';
const grant = 'diy_preview.manage', manage = 'dise.manage', author = grant + ',' + manage;
const division = author + ',order.view', merchant = author + ',config.view';
const denied = [division, merchant, grant, manage, manage + ',1286', manage + ',1287', grant + ',dise.view'];
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const image = () => new Response(Uint8Array.from(atob(png), c => c.charCodeAt(0)), { headers: { 'Content-Type': 'image/png' } });
const value = JSON.stringify([{ name: 'titles', titleConfig: { value: 'PRIVATE-title' }, timestamp: 5 }]);
const target = { id: 5, isShow: 1, isDiy: 1, status: 0, type: 2, templateName: '', title: 'PRIVATE-5', value };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([page, systemConfig], [author, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 8102));
  const menu = { type: 1, authType: 2, access: 1, apiUrl: 'diy/get_routine_code/<id>', methods: 'GET' };
  await f.db.insert(systemMenus).values([{ ...menu, id: 1286 }, { ...menu, id: 1287, uniqueAuth: grant }]);
}, 30000);
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  vi.mocked(fetch).mockReset().mockRejectedValue(Error('No network'));
  await f.db.update(systemRole).set({ rules: author }).where(eq(systemRole.id, 8100));
  await f.db.delete(page);
  await f.db.insert(page).values([{ ...target, id: 1, status: 1, type: 1, title: 'PRIVATE-home', templateName: 'default' }, target]);
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values([{ menuName: 'routine_appId', value: 'synthetic-app' },
    { menuName: 'routine_appsecret', value: 'synthetic-secret' }]);
});
afterEach(() => { expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

function provider(reply: () => Promise<Response>) {
  const calls: Request[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const req = new Request(input, init);
    calls.push(req);
    if (new URL(req.url).pathname === '/cgi-bin/token')
      return Response.json({ access_token: 'synthetic-token-' + calls.length, expires_in: 7200 });
    return reply();
  });
  return calls;
}
async function get(id = '5', role: string | null = author, headers?: Record<string, string>) {
  const r = await f.request(base + id, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const result = await r.json<{ status: number; data: { id: number; url: string } | null }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|synthetic|api\.weixin|system_dise|system_config|SQL|access_token/iu);
  if (result.status !== 200) expect(result.data).toBeNull();
  if ([409, 503].includes(result.status)) expect(r.status).toBe(result.status);
  return result;
}
it('requires an explicit platform preview grant and management, including when legacy menu 1286 is present', async () => {
  for (const id of ['5', ':id']) {
    expect(requiredAdminPermission('GET', base + id)).toBe(grant);
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, base + id)).toBeNull();
  }
  const permissions = new AdminPermissionService(f.session.container);
  for (const menu of ['1286', '1287']) expect(await permissions.resolveRulePermissionKeys(menu)).not.toContain(grant);
  for (const role of [null, 'customer', ...denied]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await get('5', role)).status, String(role)).toBe(expected);
  }
  expect((await f.request('/api/admin/diy/get_routine_code/5', author)).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
it('rejects ambiguous requests, prefetch and method overrides before contacting WeChat', async () => {
  for (const id of ['0', '-1', '05', '%35', '2147483648', '5?path=x', '5?scene=1']) expect((await get(id)).status).toBe(400);
  for (const key of ['purpose', 'sec-purpose', 'x-http-method-override', 'transfer-encoding'])
    expect((await get('5', author, { [key]: 'prefetch' })).status).toBe(400);
  await f.request(base + '5', author, 'HEAD');
  expect(fetch).not.toHaveBeenCalled();
});
it('binds the release code to the exact visible micro-page, refreshes once and leaves page data unchanged', async () => {
  const detail = readFileSync('../view/uniapp-ts/src/pages/diy/detail.vue', 'utf8');
  expect(detail).toContain('options?.id');
  expect(detail).toContain('isDiyEnabled(page.is_show)');
  expect(readFileSync('../view/uniapp-ts/src/pages.json', 'utf8')).toContain('pages/diy/detail');
  const service = new DiyHomeCompatibilityService(f.session.container, { CONFIG_KV: { get: async () => '0' } } as unknown as Env);
  expect(await service.getDiy(5)).toMatchObject({ title: 'PRIVATE-5', is_show: 1, value: JSON.parse(value) });
  const before = await f.db.select().from(page).orderBy(page.id);
  let count = 0;
  const calls = provider(async () => ++count === 1 ? Response.json({ errcode: 40001, errmsg: 'synthetic' }) : image());
  expect(await get()).toMatchObject({ status: 200, data: { id: 5, url: 'data:image/png;base64,' + png } });
  expect(calls).toHaveLength(4);
  for (const [index, request] of calls.entries()) {
    const url = new URL(request.url);
    expect(url.origin).toBe('https://api.weixin.qq.com');
    if (index % 2 === 0) {
      expect(url.pathname).toBe('/cgi-bin/token');
      expect(url.searchParams.get('appid')).toBe('synthetic-app');
      expect(url.searchParams.get('secret')).toBe('synthetic-secret');
    } else {
      expect(url.pathname).toBe('/wxa/getwxacode');
      expect(url.searchParams.get('access_token')).toBe('synthetic-token-' + index);
      expect(request.method).toBe('POST');
      expect(await request.json()).toEqual({ path: 'pages/diy/detail?id=5', check_path: true, env_version: 'release', width: 430 });
    }
  }
  expect(await f.db.select().from(page).orderBy(page.id)).toEqual(before);
});
it('refuses fallback, hidden, special and empty layouts before acquisition', async () => {
  expect((await get('999')).status).toBe(404);
  for (const bad of [{ isDel: 1 }, { isDiy: 0 }, { isShow: 0 }, { type: 3 }, { status: 2 }, { templateName: 'user' },
    { value: '[]' }, { value: '[{"name":"pageFoot"}]' }, { value: '[{"name":"titles","isHide":1}]' }, { value: '{' }]) {
    await f.db.update(page).set({ ...target, isDel: 0, ...bad }).where(eq(page.id, 5));
    expect((await get()).status).toBe('value' in bad ? 409 : 404);
  }
  await f.db.delete(systemConfig);
  expect((await get('1')).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});
it('returns no image or diagnostic on redirects, forged images, oversized responses or repeated token rejection', async () => {
  const cases: [number, () => Response][] = [
    [2, () => new Response(null, { status: 302, headers: { Location: 'https://synthetic.invalid' } })],
    [2, () => new Response('<svg/>', { headers: { 'Content-Type': 'image/png' } })],
    [2, () => new Response(new Uint8Array(1048577), { headers: { 'Content-Type': 'image/png' } })],
    [4, () => Response.json({ errcode: 42001, errmsg: 'synthetic-secret' })],
  ];
  for (const [attempts, reply] of cases) {
    const calls = provider(async () => reply());
    expect((await get()).status).toBe(503);
    expect(calls).toHaveLength(attempts);
  }
});
it.each(['revoked', 'hidden', 'edited', 'rotated'])('drops a delayed response when %s', async change => {
  const calls = provider(async () => {
    if (change === 'revoked') await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    if (change === 'hidden') await f.db.update(page).set({ isShow: 0 }).where(eq(page.id, 5));
    if (change === 'edited') await f.db.update(page).set({ title: 'PRIVATE-new' }).where(eq(page.id, 5));
    if (change === 'rotated') {
      for (const secret of ['synthetic-other', 'synthetic-secret'])
        await f.db.update(systemConfig).set({ value: secret }).where(eq(systemConfig.menuName, 'routine_appsecret'));
    }
    return image();
  });
  expect((await get()).status).toBe(change === 'revoked' ? ApiErrorCode.ERR_AUTH : change === 'hidden' ? 404 : change === 'edited' ? 409 : 503);
  expect(calls).toHaveLength(2);
});
