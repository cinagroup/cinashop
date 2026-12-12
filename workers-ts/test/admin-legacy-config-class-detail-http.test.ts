import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemConfigTab, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/setting/config_class/', modern = '/adminapi/config_class/';
const view = 'config.view', manage = 'config.manage', other = 'product.manage,attachment.manage', menu = '1900040992';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external configuration requests'));
  // No system_config table: these endpoints can read metadata only.
  f = await adminLegacyHttp([systemConfigTab], [view, manage, other, menu]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({
    id: Number(menu), apiUrl: base + ':id', methods: 'GET', type: 1, access: 1, authType: 2,
  });
  await f.db.insert(systemConfigTab).values([
    { id: 1, isStore: 0, pid: 0, title: '历史平台分类', engTitle: 'platform', status: 255, info: 33, icon: 'star', type: 9, sort: 18 },
    { id: 2, isStore: 1, pid: 0, title: '门店分类', engTitle: 'store', status: 1, info: 11, icon: 'menu', type: 3, sort: 7 },
  ]);
}, 30000);
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function read(path: string, role: string | null = view, extra?: Record<string, string>) {
  const result = await f.request(path, role, 'GET', undefined, extra);
  expect(result.headers.get('cache-control')).toContain('private, no-store');
  const body = await result.json<{ status: number; msg: string; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('uses the existing config view grant and retains numeric menu semantics and the original author verbs', async () => {
  const before = await f.db.select().from(systemConfigTab).orderBy(systemConfigTab.id);
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, base + '1')).toBe(view);
  for (const verb of ['PUT', 'DELETE']) expect(requiredAdminPermission(verb, base + '1')).toBe(manage);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(menu)).toEqual([view]);
  expect((await read(base + '1', menu)).status).toBe(200);
  expect((await read(base + '1', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read(base + '1', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await read(base + '1', other)).status).toBe(ApiErrorCode.ERR_AUTH);
  const head = await f.request(base + '1', view, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/setting/config_class/1', view)).status).toBe(404);
  expect((await read(base + 'create')).data).toMatchObject({ method: 'POST', action: 'setting/config_class' });
  expect((await read(base + '2/edit')).data).toMatchObject({ method: 'PUT', action: 'setting/config_class/2' });
  expect(await f.db.select().from(systemConfigTab).orderBy(systemConfigTab.id)).toEqual(before);
});

it('returns only ten metadata fields for each scope and binds revision to the complete catalog', async () => {
  const revision = expect.stringMatching(/^[0-9a-f]{64}$/u);
  const first = await read(base + '1');
  expect(first.data).toEqual({ revision, info: {
    id: 1, is_store: 0, pid: 0, title: '历史平台分类', eng_title: 'platform', status: 255, info: 33, icon: 'star', type: 9, sort: 18,
  } });
  expect(first).toEqual(await read(modern + '1/detail', manage));
  const second = await read(base + '2', manage);
  expect(second.data).toEqual({ revision, info: {
    id: 2, is_store: 1, pid: 0, title: '门店分类', eng_title: 'store', status: 1, info: 11, icon: 'menu', type: 3, sort: 7,
  } });
  expect(second).toEqual(await read(modern + '2/detail'));
  const old = (first.data as { revision: string }).revision;
  expect(second.data).toMatchObject({ revision: old });
  await f.db.update(systemConfigTab).set({ sort: 8 }).where(eq(systemConfigTab.id, 2));
  try {
    const changed = await read(base + '1');
    expect(changed).toEqual(await read(modern + '1/detail'));
    expect(changed.data).toMatchObject({ revision: expect.not.stringMatching(new RegExp('^' + old + '$')) });
  } finally { await f.db.update(systemConfigTab).set({ sort: 7 }).where(eq(systemConfigTab.id, 2)); }
});

it('refuses aliases, unknown parameters, body framing and missing records', async () => {
  for (const raw of ['0', '-1', '01', '%31', '2147483648', '1?is_store=0', '1?id=2', '1?id=1&id=1', '1?s=%ff'])
    expect((await read(base + raw)).status, raw).toBe(400);
  expect((await read(base + '1', view, { 'content-length': '1' })).status).toBe(400);
  expect((await read(base + '20')).status).toBe(404);
});

it('rechecks revoked permissions after admission and hides SQL failures', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: other }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try {
    expect((await read(base + '1')).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(gate).toHaveBeenCalledOnce();
  } finally {
    gate.mockRestore();
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  }
  await f.exec('ALTER TABLE system_config_tab RENAME TO unavailable_tab');
  try { expect(await read(base + '1')).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null }); }
  finally { await f.exec('ALTER TABLE unavailable_tab RENAME TO system_config_tab'); }
});
