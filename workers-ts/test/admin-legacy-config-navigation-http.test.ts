import { eq, gte } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemConfigTab, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/setting/config/header_basics';
const view = 'config.view', manage = 'config.manage', other = 'attachment.manage,product.manage';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network for navigation'));
  // No value table: the static route must win over /setting/config/:menuName.
  f = await adminLegacyHttp([systemConfigTab], [view, manage, other]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemConfigTab).values([
    { id: 1, title: '基础配置', engTitle: 'base', sort: 100 },
    { id: 26, title: '站点配置', pid: 1, sort: 100 },
    { id: 27, title: '历史分类', pid: 1, sort: 100, status: 2 },
    { id: 12, title: '其他类型', pid: 1, sort: 110, type: 3 },
    { id: 11, title: '直接入口', type: 3, sort: 120 },
    { id: 32, title: '孙级分类', pid: 26, sort: 105 },
    { id: 31, title: '门店配置', isStore: 1, sort: 90 },
  ]);
}, 30000);
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function read(search = '', role: string | null = view, headers?: Record<string, string>) {
  const r = await f.request(path + search, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control')).toContain('private, no-store');
  const body = await r.json<{ status: number; data: unknown }>();
  expect(r.status).toBe(body.status === 503 ? 503 : 200);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('reads the entire type-zero tree in source order without reading configuration values or changing a category', async () => {
  const before = await f.db.select().from(systemConfigTab).orderBy(systemConfigTab.id);
  const result = await read();
  expect(result.status).toBe(200);
  expect(result.data).toMatchObject([
    { id: 1, pid: 0, title: '基础配置', eng_title: 'base', children: [
      { id: 26, pid: 1, children: [{ id: 32, pid: 26, children: [] }] },
      { id: 27, pid: 1, status: 2, children: [] },
    ] },
    { id: 31, is_store: 1, children: [] },
  ]);
  expect(await read('?type=0&pid=0', manage)).toEqual(result);
  expect(await read('?type=2')).toEqual(result);
  expect(await f.db.select().from(systemConfigTab).orderBy(systemConfigTab.id)).toEqual(before);
});

it('keeps direct children even though the parent is not in the positive-pid selection, and skips navigation for type 3', async () => {
  expect((await read('?pid=1')).data).toMatchObject([
    { id: 12, pid: 1, type: 3, children: [] },
    { id: 26, pid: 1, children: [] },
    { id: 27, pid: 1, children: [] },
  ]);
  expect((await read('?type=1&pid=26')).data).toEqual([{
    id: 32, is_store: 0, pid: 26, title: '孙级分类', eng_title: '', status: 1, info: 0, icon: '', type: 0, sort: 105, children: [],
  }]);
  for (const query of ['?type=3', '?pid=1&type=3', '?pid=999'])
    expect(await read(query)).toMatchObject({ status: 200, data: [] });
});

it('retains configuration view authorization and rejects unknown or ambiguous navigation inputs', async () => {
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(view);
  expect((await read('', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await read('?type=3', other)).status).toBe(ApiErrorCode.ERR_AUTH);
  for (const query of ['type=', 'pid=', 'pid=01', 'type=-1', 'type=2147483648', 'pid=1&pid=1', 'type=3&type=2',
    'pid=%ff', 'type=0&tab_id=26', 'menuName=secret', 'is_store=1'])
    expect((await read('?' + query)).status, query).toBe(400);
  expect((await read('', view, { 'content-length': '1' })).status).toBe(400);
  const head = await f.request(path, view, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/setting/config/header_basics', view)).status).toBe(404);
});

it('rejects cycles, cross-scope ancestry, missing parents and over-deep trees without promoting corrupt nodes', async () => {
  for (const pid of [26, 31, 999]) {
    await f.db.update(systemConfigTab).set({ pid }).where(eq(systemConfigTab.id, 1));
    try {
      expect((await read()).status).toBe(503);
      expect((await read('?pid=1')).status).toBe(503);
    } finally { await f.db.update(systemConfigTab).set({ pid: 0 }).where(eq(systemConfigTab.id, 1)); }
  }
  await f.db.insert(systemConfigTab).values(Array.from({ length: 129 }, (_, i) => ({ id: i + 100, pid: i ? i + 99 : 0 })));
  try {
    expect((await read()).status).toBe(503);
    expect((await read('?pid=227')).status).toBe(503);
  } finally { await f.db.delete(systemConfigTab).where(gte(systemConfigTab.id, 100)); }
});

it('authorizes inside the metadata snapshot even for direct-tab pages', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: other }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try {
    expect((await read('?type=3')).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(gate).toHaveBeenCalledOnce();
  } finally {
    gate.mockRestore();
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  }
});
