import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment, systemMenus, systemRole, systemUserLevel } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/user/user_level/read/', grant = 'level_detail.view';
const full = 'level.view,' + grant, manager = 'level.manage,' + grant;
const denied = [full + ',user.view', 'level.view', 'level.manage', grant, 'level.view,9311', 'agent_level.manage,' + grant];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemUserLevel, systemAttachment], [full, ...denied, manager]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 10 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 9311, type: 1, authType: 2, access: 1,
    uniqueAuth: grant, methods: 'GET', apiUrl: 'user/user_level/read/31' });
  const ordinary = { name: '银卡', grade: 11, expNum: 800, discount: '95.00', isShow: 1, color: '#909090',
    explain: '等级说明', image: 'http://images.example/bg.png', icon: '/api/assets/932?signature=PRIVATE' };
  await f.db.insert(systemUserLevel).values([
    { ...ordinary, id: 31 }, { ...ordinary, id: 32, isShow: 0, explain: null, image: 'javascript:PRIVATE' },
    { ...ordinary, id: 33, merId: 3, name: 'PRIVATE' }, { ...ordinary, id: 34, isDel: 1, name: 'PRIVATE' },
    { ...ordinary, id: 35, explain: '大'.repeat(22000) },
  ]);
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
async function read(id = '31', role: string | null = full, extra = {}) {
  const res = await f.request(base + id, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|money|valid_date|is_pay|is_forever|rowVersion|revision|mer_id|task/u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('uses the platform definition id, projects only author fields and resolves previews from current attachment evidence', async () => {
  const before = await f.db.select().from(systemUserLevel);
  const expected = { id: 31, name: '银卡', grade: 11, exp_num: 800, discount: '95.00', is_show: 1,
    color: '#909090', explain: '等级说明', image: 'https://images.example/bg.png', icon: '' };
  expect((await read()).data).toEqual(expected);
  expect((await read('32', manager)).data).toEqual({ ...expected, id: 32, is_show: 0, explain: '', image: '' });
  for (const id of ['11', '33', '34']) expect((await read(id)).status).toBe(404);
  expect((await read('35')).status).toBe(400);
  expect(await (await f.request(base + '31', full, 'HEAD')).text()).toBe('');
  expect(await f.db.select().from(systemUserLevel)).toEqual(before);
});
it('keeps unrelated roles, copied menu ids, divisions and stale permissions out', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base + '31')).toBe(grant);
  for (const role of denied) expect((await read('31', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read('31', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('31', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const id of ['0', '031', '2147483648', '31?level_id=32']) expect((await read(id)).status).not.toBe(200);
  for (const key of ['X-Merchant-Id','X-Store-Id','Content-Length']) expect((await read('31', full, { [key]: '3' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: 'level.view' }).where(eq(systemRole.id, 8100));
  try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
});
