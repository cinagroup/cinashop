import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/setting/get_version', grant = 'copyright_settings.view';
const base = 'pc_base.view,config.view', full = base + ',' + grant;
const denied = [full + ',user.view', base, 'config.manage,pc_base.manage', 'config.view,' + grant,
  'pc_base.view,' + grant, base + ',9232'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemConfig], [full, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 9232, authType: 2, type: 1, access: 1, methods: 'GET',
    uniqueAuth: grant, apiUrl: 'setting/get_version' });
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
const pc = { menuName: 'copyright', configTabId: 74, type: 'text', inputType: 'input', status: 1, sort: 3, value: '"平台页脚"' };
beforeEach(async () => {
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values([
    { ...pc, id: 10, value: 'PRIVATE previous' }, { ...pc, id: 11 }, { ...pc, id: 12, sort: 2, value: 'PRIVATE lower' },
    { ...pc, id: 13, sort: 5, isStore: 1, value: 'PRIVATE store' },
    { id: 14, menuName: 'copyright_context', value: '平台声明' },
    { id: 15, menuName: 'copyright_image', value: '/uploads/footer.png' },
    { id: 16, menuName: 'image_site_url', value: 'https://cdn.example/' },
    { id: 17, menuName: 'version', value: 'PRIVATE' }, { id: 18, menuName: 'license', value: 'PRIVATE' },
    { id: 19, menuName: 'copyright_context', isStore: 1, value: 'PRIVATE' },
  ]);
});
async function read(role: string | null = full, suffix = '', extra = {}) {
  const res = await f.request(path + suffix, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('binds the purpose of the ambiguous route name to the committed Admin label', () => {
  const file = JSON.parse(readFileSync('audit/bargain-records-source-binding-20261027.json', 'utf8'))
    .PHP_sources.find((r: { file: string }) => r.file === 'route/admin.php');
  expect(createHash('sha256').update(file.raw_utf8).digest('hex')).toBe('8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652');
  expect(file.raw_utf8.split('\n')[1787].trim()).toBe(
    "Route::get('get_version', 'v1.system.config.SystemConfig/getVersion')->option(['real_name' => '获取版权信息']);");
});

it('projects the active platform footer and public display fields without cache, installation metadata or writes', async () => {
  const before = await f.db.select().from(systemConfig);
  const expected = { copyright: '平台页脚', copyright_context: '平台声明',
    copyright_image: '/uploads/footer.png', image_site_url: 'https://cdn.example' };
  expect((await read()).data).toEqual(expected);
  expect(await (await f.request(path, full, 'HEAD')).text()).toEqual('');
  expect(await f.db.select().from(systemConfig)).toEqual(before);
  await f.db.delete(systemConfig);
  expect((await read()).data).toEqual({ copyright: '', copyright_context: '', copyright_image: '', image_site_url: '' });
});

it('hides malformed or superseded values, private objects and tokenized addresses', async () => {
  for (const value of [{ configTabId: 73 }, { inputType: 'password' }, { status: 0 }, { value: '<PRIVATE>' },
    { value: 'x'.repeat(4097) }]) {
    await f.db.update(systemConfig).set({ ...pc, ...value }).where(eq(systemConfig.id, 11));
    expect((await read()).data).toMatchObject({ copyright: '' });
  }
  await f.db.update(systemConfig).set({ value: '{"key":"PRIVATE"}' }).where(eq(systemConfig.id, 14));
  await f.db.update(systemConfig).set({ value: '/private/PRIVATE' }).where(eq(systemConfig.id, 15));
  await f.db.update(systemConfig).set({ value: 'https://cdn.example/?token=PRIVATE' }).where(eq(systemConfig.id, 16));
  expect((await read()).data).toEqual({ copyright: '', copyright_context: '', copyright_image: '', image_site_url: '' });
});

it('requires a live platform grant plus configuration and PC reads and rejects all selectors', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(grant);
  for (const role of denied) expect((await read(role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read(null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await read(full, '?name=license')).status).toBe(400);
  for (const header of ['X-Store-Id','X-Supplier-Id','X-Tenant-Id','Content-Length'])
    expect((await read(full, '', { [header]: '1' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
});
