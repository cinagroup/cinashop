import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { agentLevel, agentLevelTask, agentLevelTaskRecord, systemLog, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { distributorLevelTables } from './helpers/distributorLevelFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const level = 'agent_level.view', task = 'agent_level_task.view';
const base = '/adminapi/agent/', other = 'user_level.manage,distribution.manage';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('External I/O disabled'));
  f = await adminLegacyHttp(distributorLevelTables, [level, task, 'agent_level.manage', 'agent_level_task.manage', other, '9191', '9192']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 9191, authType: 2, methods: 'GET', apiUrl: 'agent/level/:id' },
    { id: 9192, authType: 2, methods: 'GET', apiUrl: 'agent/level_task/:id' },
  ]);
  await f.db.insert(agentLevel).values([
    { id: 4, grade: 1, name: '推广等级', image: '/uploads/system/agent_level_1.png', color: '#D97E1D', oneBrokerage: 2, twoBrokerage: 1, status: 1 },
    { id: 5, grade: 2, name: '已删除', isDel: 1 },
  ]);
  await f.db.insert(agentLevelTask).values([
    { id: 8, levelId: 4, name: '邀请会员', type: 1, number: 3, status: 1, isMust: 1 },
    { id: 9, levelId: 4, name: '已删除', type: 2, number: 20, isDel: 1 },
  ]);
  await f.db.insert(agentLevelTaskRecord).values({ id: 1, uid: 88, levelId: 4, taskId: 8, status: 1 });
}, 30000);
afterAll(async () => {
  try {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); await f?.close(); }
}, 30000);

async function get(path: string, role: string | null) {
  const result = await f.request(base + path, role);
  expect(result.headers.get('cache-control')).toContain('no-store');
  return await result.json() as { status: number; data: unknown };
}
it.each([
  ['level/', '4', 'levels/', level, task, '9191', '5'],
  ['level_task/', '8', 'level-tasks/', task, level, '9192', '9'],
])('keeps %s reads under their own independent role, with matching current projections', async (path, id, current, key, wrong, numeric, deleted) => {
  const expected = await get(current + id, key);
  expect(expected.status).toBe(200);
  expect(requiredAdminPermission('GET', base + path + ':id')).toBe(key);
  for (const grant of [key, key.replace('.view', '.manage'), numeric]) expect(await get(path + id, grant)).toEqual(expected);
  for (const denied of [wrong, other]) expect(await get(path + id, denied)).toMatchObject({ status: 400011, data: null });
  for (const denied of ['customer', null]) expect((await get(path + id, denied)).status).not.toBe(200);
  for (const invalid of ['0', '01', '%31', '2147483648', id + '?level_id=1'])
    expect((await get(path + invalid, key)).status).toBe(400);
  expect(await get(path + deleted, key)).toMatchObject({ status: 404, data: null });
  expect(await get(path + '99', key)).toMatchObject({ status: 404, data: null });
  expect((await f.request('/api/admin/agent/' + path + id, key)).status).toBe(404);
  const head = await f.request(base + path + id, key, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect(expected.data).toMatchObject(path === 'level/' ? { info: { id: 4, task_count: 1, revision: expect.any(String) } }
    : { info: { id: 8, is_must: 1, completed: true }, parent: { id: 4 } });
  expect(JSON.stringify(expected)).not.toContain('"uid"');
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
});
