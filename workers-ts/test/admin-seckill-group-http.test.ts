import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemGroup, systemGroupData, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/setting/seckill_data', grant = 'seckill_group.manage';
const required = ['config.manage', 'group_definition.view', 'seckill_time.manage', grant];
const full = required.join(','), other = full + ',order.view', division = full + ',user.view';
const denied = required.map(remove => required.filter(key => key !== remove).concat('90211').join(','));
const fields = JSON.stringify([{ name: '开始', title: 'time', type: 'input' }, { name: '持续', title: 'continued', type: 'number' }]);
const original = JSON.stringify({ time: { value: '8', type: 'input', extension: 'PRIVATE' }, continued: '2', custom: 'PRIVATE' });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  // The live activity and store_seckill_time tables deliberately do not exist.
  f = await adminLegacyHttp([systemGroup, systemGroupData, systemLog], [full, other, division, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 90211, authType: 2, methods: 'POST', apiUrl: base, uniqueAuth: grant });
  await f.db.insert(systemGroup).values([{ id: 13, configName: 'routine_seckill_time', fields },
    { id: 14, configName: 'other', fields }]);
}, 30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.delete(systemGroupData);
  await f.db.insert(systemGroupData).values([{ id: 101, gid: 13, status: 1, value: original, addTime: 11 },
    { id: 102, gid: 14, status: 1, value: original }]);
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

const state = async () => ({ rows: await f.db.select().from(systemGroupData).orderBy(systemGroupData.id),
  logs: await f.db.select().from(systemLog) });
async function call(suffix: string, method = 'GET', body?: unknown, role: string | null = full) {
  const response = await f.request(base + suffix, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; msg: string; data: {
    id: number; rules: { field: string; value: unknown }[]; source: string; list: unknown[];
  } }>();
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function form(id = 0) {
  const result = await call((id ? `/${id}/edit` : '/create') + '?gid=13');
  expect(result.status, result.msg).toBe(200);
  expect(result.data.source).toBe('system_group_data');
  return Object.fromEntries(result.data.rules.map(r => [r.field, r.value]));
}
const intent = (record: Record<string, unknown>) => ({ gid: 13, revision: record.revision, request_id: record.request_id });

it('round trips both midnight boundaries, preserves extensions and replays without duplicate writes', async () => {
  const initial = await form();
  expect(initial.request_id).toEqual(expect.any(String));
  const create = { ...initial, time: '10', continued: 14, sort: 3, status: 1 };
  const saved = await call('', 'POST', create);
  expect(saved.status, saved.msg).toBe(200);
  const id = saved.data.id;
  expect((await call('', 'POST', create)).data).toEqual({ id, request_id: initial.request_id, replayed: true });
  expect((await call('', 'POST', create, other)).status).toBe(409);
  expect((await call('', 'POST', { ...create, sort: 7 })).status).toBe(409);
  expect((await call('?gid=13&status=1')).data.list[0]).toMatchObject({ id, time: 10, continued: 14 });
  const edit = await form(101);
  expect(edit).toMatchObject({ time: 8, continued: 2 });
  expect((await call('/101', 'PUT', { ...edit, time: 0, continued: '10' })).status).toBe(200);
  expect((await form(101)).time).toBe(0);
  const hide = intent(await form(id));
  expect((await call('/set_status/' + id + '/0', 'PUT', hide)).status).toBe(200);
  expect((await call('/set_status/' + id + '/0', 'PUT', hide)).data).toMatchObject({ replayed: true });
  expect((await call('?gid=13&status=1')).data.list).toHaveLength(1);
  const remove = intent(await form(id));
  expect((await call('/' + id, 'DELETE', remove)).status).toBe(200);
  expect((await call('/' + id, 'DELETE', remove)).data).toMatchObject({ replayed: true });
  const after = await state();
  expect(after.logs).toHaveLength(4);
  expect(after.rows).toHaveLength(2);
  expect(after.rows[0].addTime).toBe(11);
  expect(JSON.parse(after.rows[0].value!)).toMatchObject({ time: { extension: 'PRIVATE', value: '0' },
    continued: { type: 'number', value: '10' }, custom: 'PRIVATE' });
  expect(after.rows[1].value).toBe(original);
});

it('refuses cross-group edits, invalid or duplicate input, midnight overflow and stale snapshots', async () => {
  const before = await state(), input = await form(), edit = await form(101);
  for (const patch of [{ time: '01' }, { time: 24 }, { continued: 0 }, { continued: 2, time: 23 },
    { sort: -1 }, { store_id: 8 }, { status: 2 }, { time: 9, status: 1 }])
    expect((await call('', 'POST', { ...input, ...patch })).status).toBe(400);
  expect((await call('', 'POST', JSON.stringify(input).replace('{', '{"time":1,'))).status).toBe(400);
  expect((await call('/create?gid=14')).status).toBe(404);
  expect((await call('/102/edit?gid=13')).status).toBe(404);
  expect((await call('/102', 'PUT', edit)).status).toBe(404);
  expect((await call('', 'POST', edit)).status).toBe(409);
  expect(await state()).toEqual(before);
  const hidden = await call('', 'POST', { ...input, time: 9, status: 0 });
  expect(hidden.status).toBe(200);
  expect((await call('/101', 'DELETE', intent(edit))).status).toBe(409);
  expect((await call('/set_status/' + hidden.data.id + '/1', 'PUT', intent(await form(hidden.data.id)))).status).toBe(400);
});

it('keeps the empty detail action closed and checks all grants including on replay', async () => {
  expect(requiredAdminPermission('GET', base + '/101')).toBeNull();
  const input = await form();
  for (const role of [null, 'customer', division, ...denied]) {
    const error = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await call('/create?gid=13', 'GET', undefined, role)).status).toBe(error);
    expect((await call('', 'POST', input, role)).status).toBe(error);
  }
  expect((await call('', 'POST', input)).status).toBe(200);
  await f.db.update(systemRole).set({ rules: denied[2] }).where(eq(systemRole.id, 8100));
  try { expect((await call('', 'POST', input)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
});

it('rolls back changes if the audit invalidates a sibling or revokes authority', async () => {
  const input = await form(), before = await state();
  for (const [change, status] of [
    ['UPDATE system_group_data SET sort=sort+1 WHERE id=101', 409],
    ["UPDATE system_role SET rules='order.view' WHERE id=8100", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec(`CREATE FUNCTION change_slot() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${change}; RETURN NEW; END $$;
      CREATE TRIGGER change_slot AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION change_slot()`);
    try {
      expect((await call('', 'POST', input)).status).toBe(status);
      expect(await state()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER change_slot ON system_log; DROP FUNCTION change_slot()'); }
  }
});
