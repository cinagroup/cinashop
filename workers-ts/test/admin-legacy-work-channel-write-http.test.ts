import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCategory as category, systemAdmin, systemLog, systemMenus, systemRole, workChannelCode as code,
  workClientFollow as legacy, workClientFollowCurrent as current } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/work/channel/code/', rename = 'work_channel_name.manage', archive = 'work_channel_archive.manage';
const manage = 'enterprise_wechat.manage', read = 'work_history.view', both = rename + ',' + archive;
const base = manage + ',' + read, full = base + ',' + both, second = full + ',order.view', bound = full + ',user.view';
const denied = [base, base + ',9100,9101', bound, read + ',' + both, manage + ',' + both, both];
const roles = [full, second, bound, ...denied, base + ',' + rename, base + ',' + archive];
const input = '{"name":"新名称"}';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote calls'));
  f = await adminLegacyHttp([category, code, legacy, current, systemLog], roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([rename, archive].map((key, i) => ({
    id: 9100 + i, type: 1, access: 1, authType: 2, apiUrl: 'work/channel/code/<id>', methods: i ? 'DELETE' : 'PUT', uniqueAuth: key,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  await f.exec('TRUNCATE category, work_channel_code, work_client_follow, work_client_follow_current, system_log');
  session.mockClear(); f.session.close.mockClear();
  await f.db.insert(category).values([{ id: 5, group: 4, name: '平台' }, { id: 6, group: 4, ownerId: 12 }]);
  await f.db.insert(code).values([
    { id: 11, name: '原名称', cateId: 5 }, { id: 12, name: '同名', cateId: 5, status: 1, type: 1, clientNum: 32,
      configId: 'PRIVATE-ID', qrcodeUrl: 'PRIVATE-URL', welcomeWords: 'PRIVATE', userids: 'PRIVATE' },
    { id: 13, name: '其他', cateId: 6 }, { id: 14, name: '历史', cateId: 5, deleteTime: 0 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
const snapshot = async () => ({ rows: await f.db.select().from(code).orderBy(code.id), logs: await f.db.select().from(systemLog),
  roles: await f.db.select().from(systemRole).orderBy(systemRole.id), parents: await f.db.select().from(category).orderBy(category.id) });

async function detail(id = 11, role = full) {
  const response = await f.request(root + id, role);
  const result = await response.json<{ status: number; msg: string; data: { name: string } }>();
  expect(result.status, result.msg).toBe(200);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|Version|xmin/);
  const tag = response.headers.get('etag')!;
  expect(tag).toMatch(/^"[a-f0-9]{64}"$/u);
  return { tag, name: result.data.name };
}
async function call(tag: string, body?: string, role: string | null = full, suffix = '11', headers: Record<string, string> = {}) {
  const res = await f.request(root + suffix, role, body === undefined ? 'DELETE' : 'PUT', body, { 'If-Match': tag, ...headers });
  const result = await res.json<{ status: number; msg: string }>();
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|work_channel_code|xmin/);
  return result;
}

it('binds name and archive to separate explicit grants, live access and the reading session', async () => {
  const { tag } = await detail(), before = await snapshot();
  for (const suffix of ['11', ':id']) {
    expect(requiredAdminPermission('GET', root + suffix)).toBe(read);
    expect(requiredAdminPermission('PUT', root + suffix)).toBe(rename);
    expect(requiredAdminPermission('DELETE', root + suffix)).toBe(archive);
  }
  for (const body of [input, undefined]) {
    for (const role of [...denied, base + ',' + (body ? archive : rename)])
      expect((await call(tag, body, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    for (const role of [null, 'customer']) expect((await call(tag, body, role)).status).not.toBe(200);
    expect((await call(tag, body, second)).status).toBe(409);
    for (const suffix of ['13', '14', '15']) expect((await call(tag, body, full, suffix)).status).toBe(404);
    expect((await call(tag, body, full, '11', { 'X-Corp-Id': '9' })).status).toBe(400);
    expect((await call(tag, body, full, '11?id=1')).status).toBe(400);
    expect((await call('*', body)).status).toBe(400);
  }
  expect(await snapshot()).toEqual(before);
});

it('changes only the local label, keeps remote state private and rejects stale row or category tags', async () => {
  const { tag } = await detail(12), before = await snapshot();
  const result = await call(tag, input, full, '12');
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 12, changed: true, archived: false, remote_modified: false } });
  const fresh = await detail(12);
  expect(fresh.name).toBe('新名称');
  expect((await call(tag, input, full, '12')).status).toBe(409);
  expect(await call(fresh.tag, input, full, '12')).toMatchObject({ status: 200, data: { changed: false } });
  const after = await snapshot();
  expect(after.rows[1]).toEqual({ ...before.rows[1], name: '新名称', updateTime: expect.any(Number) });
  expect(after.logs).toMatchObject([{ method: 'PUT', action: 'rename:12' }]);
  expect(JSON.stringify(after.logs)).not.toMatch(/新名称|PRIVATE/);
  await f.db.update(category).set({ name: '调整' }).where(eq(category.id, 5));
  expect((await call(fresh.tag, input, full, '12')).status).toBe(409);
});

it('keeps unused channel history in place and removes its active detail', async () => {
  const profile = runtimeBusinessPrivilegePlan('admin').tables;
  for (const table of ['work_channel_code', 'work_client_follow', 'work_client_follow_current'])
    expect(profile[table]).toContain('UPDATE');
  const { tag } = await detail(), before = await snapshot();
  const result = await call(tag);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 11, changed: true, archived: true, remote_modified: false } });
  expect(await (await f.request(root + '11', full)).json()).toMatchObject({ status: 404 });
  expect((await call(tag)).status).toBe(404);
  const after = await snapshot();
  expect(after.rows[0].deleteTime).toBeGreaterThan(0);
  expect(after.rows[0]).toEqual({ ...before.rows[0], deleteTime: after.rows[0].updateTime, updateTime: expect.any(Number) });
  expect(after.logs).toMatchObject([{ method: 'DELETE', action: 'archive:11' }]);
});

it('refuses extra fields, credentials, duplicate names and body-bearing deletes', async () => {
  const { tag } = await detail(), before = await snapshot();
  for (const body of ['{}', '{"status":0}', '{"name":"a","name":"b"}', '{"name":"a","config_id":"other"}',
    '{"name":"13800138000"}', '{"name":" 文字"}', '{"name":"https://example.test"}', JSON.stringify({ name: '名'.repeat(51) })])
    expect((await call(tag, body)).status).toBe(400);
  expect((await call(tag, '{"name":"同名"}')).status).toBe(409);
  expect(await (await f.request(root + '11', full, 'DELETE', '{}', { 'If-Match': tag })).json()).toMatchObject({ status: 400 });
  expect(await snapshot()).toEqual(before);
});

it('preserves configured, assigned and linked channels, including historical and current follows', async () => {
  for (const patch of [{ status: 1 }, { type: 1 }, { configId: 'PRIVATE' }, { qrcodeUrl: 'PRIVATE' }, { clientNum: 1 },
    { userids: 'PRIVATE' }, { reserveUserid: 'PRIVATE' }, { welcomeWords: 'PRIVATE' }, { labelId: 'PRIVATE' }, { addUpperLimit: 1 }]) {
    const [old] = (await snapshot()).rows;
    await f.db.update(code).set(patch).where(eq(code.id, 11));
    expect((await call((await detail()).tag)).status).toBe(409);
    await f.db.update(code).set(old).where(eq(code.id, 11));
  }
  const { tag } = await detail();
  await f.db.insert(legacy).values({ state: 'channelCode-11', isDelUser: 1 });
  expect((await call(tag)).status).toBe(409);
  await f.db.delete(legacy);
  await f.db.insert(current).values({ state: 'channelCode-11', corpId: 'test', clientId: 1, userid: 'PRIVATE',
    lastEventId: 42, lastEventKey: 'k', lastEventSubjectKeyHash: 'h', lastEventTime: 1, lastSequenceRank: 1 });
  expect((await call(tag)).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(0);
});

it.each(["UPDATE work_channel_code SET config_id='other' WHERE id=11", "UPDATE category SET name='改写' WHERE id=5",
  "UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=8100", 'DELETE FROM system_log'])
('rolls back both operations when audit triggers %s', async sql => {
  const { tag } = await detail(), before = await snapshot();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    for (const body of [input, undefined]) {
      expect((await call(tag, body)).status).not.toBe(200);
      expect(await snapshot()).toEqual(before);
    }
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});
