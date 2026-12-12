import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemDise, systemGroup, systemGroupData, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/setting/sign_data', modern = '/adminapi/marketing/sign-day-config';
const view = 'sign_day_config.view', manage = 'sign_day_config.manage', other = 'config.manage,operational_group.manage,coupon.manage';
const manager2 = manage + ',coupon.view', oldMenus = '1900040960,1900040961';
const reads = [base, base + '/header', base + '/create', base + '/401/edit'];
const writes = [[base, 'POST'], [base + '/401', 'PUT'], [base + '/401', 'DELETE'], [base + '/set_status/401/0', 'PUT']];
const name = 'sign_day_num', gid = 355;
const fields = [{ name: '获取积分', title: 'sign_num', type: 'input', param: '' }, { name: '第几天', title: 'day', type: 'input', param: '' }];
const stored = (day: string, points: string) => JSON.stringify({ day: { type: 'input', value: day, hidden: 'private-meta' },
  sign_num: { type: 'input', value: points }, pp: { type: 'upload', value: '/api/assets/8?ticket=private-asset' }, ll: 'private-extra' });
const draft = { day: ' 第三天 ', sign_num: 30, sort: 3, status: 1 };
type Page = { list: Array<{ id: number; revision: string }>; count: number; revision: string };
type Form = { gid: number; revision: string; rules: Array<{ field: string; value: unknown }> };
type Receipt = { operation: string; id: number; request_id: string; payload_hash: string };
const intent = (revision: string) => ({ gid, revision, request_id: crypto.randomUUID() });

describe('legacy sign_data restricted to the fixed sign day group', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Sign presentation cannot call providers'));
    f = await adminLegacyHttp([systemGroup, systemGroupData, systemDise, systemLog], [view, manage, manager2, other, '154', oldMenus]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 154, type: 1, authType: 1, access: 1, uniqueAuth: 'marketing-integral-sign', menuPath: '/admin/marketing/integral/signIn' },
      { id: 1900040960, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: 'setting/sign_data' },
      { id: 1900040961, type: 1, authType: 2, access: 1, methods: 'PUT', apiUrl: 'setting/sign_data/:id' },
    ]);
    await f.db.insert(systemDise).values({ id: 7, templateName: 'color_change', type: 3, value: '3' });
  }, 30000);
  beforeEach(async () => {
    session.mockClear(); f.session.close.mockClear();
    await f.db.delete(systemLog); await f.db.delete(systemGroupData); await f.db.delete(systemGroup);
    await f.db.insert(systemGroup).values([
      { id: gid, name: '签到天数配置', info: 'private-info', configName: name, fields: JSON.stringify(fields) },
      { id: 55, name: 'private-other', configName: 'unrelated', fields: JSON.stringify(fields) },
    ]);
    await f.db.insert(systemGroupData).values([
      { id: 401, gid, value: stored('第一天', '10'), sort: 8, status: 1, addTime: 111 },
      { id: 402, gid, value: stored('第二天', '20'), sort: 8, status: 0, addTime: 112 },
      { id: 403, gid: 55, value: stored('private-wrong', '9999'), sort: 10, status: 1, addTime: 113 },
    ]);
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call<T = unknown>(path: string, role: string | null = manage, body?: unknown,
    method = body === undefined ? 'GET' : 'POST', extra?: Record<string, string>) {
    const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body), extra);
    expect(response.headers.get('cache-control'), path).toBe('private, no-store');
    const result = await response.json<{ status: number; data: T }>();
    expect(JSON.stringify(result), path).not.toMatch(/private-|ticket=|UPDATE |INSERT |constraint|unrelated/i);
    return result;
  }
  const page = async () => (await call<Page>(base, view)).data;
  const version = async (id = 401) => (await call<Form>(base + '/' + id + '/edit', view)).data.revision;
  const snapshot = async () => ({
    groups: await f.db.select().from(systemGroup).orderBy(systemGroup.id),
    rows: await f.db.select().from(systemGroupData).orderBy(systemGroupData.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
    themes: await f.db.select().from(systemDise).orderBy(systemDise.id),
  });
  it('keeps all eight exact permissions distinct from generic group/editor grants and retains only the known sign page', async () => {
    const before = await snapshot();
    const permissions = new AdminPermissionService(f.session.container);
    expect(await permissions.resolveRulePermissionKeys('154')).toEqual([view]);
    expect(await permissions.resolveRulePermissionKeys(oldMenus)).not.toContain(view);
    expect(await permissions.resolveRulePermissionKeys(oldMenus)).not.toContain(manage);
    for (const path of reads) {
      for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(view);
      for (const role of [view, manage, '154']) expect((await call(path, role)).status, path).toBe(200);
      const h = await f.request(path, view, 'HEAD');
      expect(h.status).toBe(200); expect(h.headers.get('cache-control')).toBe('private, no-store'); expect(await h.text()).toBe('');
    }
    for (const [path, method] of writes) {
      expect(requiredAdminPermission(method, path)).toBe(manage);
      for (const role of [view, '154']) expect(await call(path, role, {}, method)).toMatchObject({ status: 400011, data: null });
    }
    for (const [path, method] of [...reads.map(path => [path, 'GET']), ...writes]) {
      for (const role of [null, 'customer', other, oldMenus]) {
        const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect(await call(path, role, undefined, method), path).toMatchObject({ status, data: null });
      }
    }
    expect(requiredAdminPermission('GET', base + '/401')).toBeNull();
    expect((await (await f.request(base + '/401', manage)).json<{ status: number }>()).status).toBe(501);
    expect(await snapshot()).toEqual(before);
  });

  it('projects only day and sign_num in stored order and paginates after filtering with a full collection revision', async () => {
    const before = await snapshot(), all = await page();
    expect(all).toMatchObject({ gid, config_name: name, count: 2, list: [
      { id: 402, gid, day: '第二天', sign_num: 20, sort: 8, status: 0, add_time: 112, issues: [] },
      { id: 401, gid, day: '第一天', sign_num: 10, sort: 8, status: 1, add_time: 111, issues: [] },
    ] });
    expect((await call<Page>(modern, view)).data.revision).toBe(all.revision);
    expect(await call(base + '?config_name=sign_day_num&gid=355&page=2&limit=1')).toMatchObject({
      data: { revision: all.revision, count: 2, list: [all.list[1]] },
    });
    expect(await call(base + '?status=0')).toMatchObject({ data: { count: 1, revision: all.revision, list: [all.list[0]] } });
    expect(await call(base + '/header?gid=355')).toMatchObject({ data: { header: [
      { key: 'id' }, { key: 'sign_num', title: '获取积分' }, { key: 'day', title: '第几天' },
      { slot: 'status' }, { key: 'sort' }, { slot: 'action' },
    ] } });
    const edit = (await call<Form>(base + '/401/edit')).data;
    expect(edit).toMatchObject({ action: 'setting/sign_data/401', method: 'PUT', revision: all.list[1].revision });
    expect(Object.fromEntries(edit.rules.map(r => [r.field, r.value]))).toEqual({ gid, revision: edit.revision, request_id: expect.any(String),
      sign_num: 10, day: '第一天', sort: 8, status: 1 });
    expect(await snapshot()).toEqual(before);
  });

  it('rejects foreign group and row IDs, unknown fields, duplicate filters and malformed author requests without writing', async () => {
    const before = await snapshot();
    for (const path of reads) {
      expect(await call(path + '?gid=55')).toMatchObject({ status: 404, data: null });
      expect(await call(path + '?gid=355&config_name=elsewhere')).toMatchObject({ status: 400, data: null });
    }
    expect(await call(base + '/403/edit?gid=355')).toMatchObject({ status: 404, data: null });
    for (const suffix of ['?gid=0', '?page=01', '?limit=101', '?page=5002&limit=1', '?status=2', '?gid=355&gid=355',
      '?secret=1', '/header?page=1', '/create?status=1', '/01/edit', '/0/edit', '/%31/edit', '/2147483648/edit'])
      expect((await call(base + suffix)).status, suffix).toBe(400);
    const fresh = { ...intent((await page()).revision), ...draft };
    for (const value of [{ ...fresh, request_id: undefined }, { ...fresh, revision: undefined }, { ...fresh, gid: undefined },
      { ...fresh, actor_id: 6 }, { ...fresh, config_name: 'wrong' }, { ...fresh, id: 401 }, { ...fresh, sign_num: '0' },
      { ...fresh, sort: true }, { ...fresh, status: 2 }, { ...fresh, day: '  ' }, '{"gid":1,"gid":2}', 'x'.repeat(4097)])
      expect((await call(base, manage, value)).status).toBe(400);
    expect((await call(base, manage, fresh, 'POST', { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await call(base + '?gid=355', manage, fresh)).status).toBe(400);
    expect((await call(base, manage, { ...fresh, gid: 55 })).status).toBe(404);
    for (const [path, method, body] of [[base + '/403', 'PUT', { ...fresh }], [base + '/403', 'DELETE', intent(fresh.revision)],
      [base + '/set_status/403/0', 'PUT', intent(fresh.revision)]] as const)
      expect(await call(path, manage, body, method)).toMatchObject({ status: 404, data: null });
    expect((await call(base + '/set_status/401/0', manage, { ...intent(await version()), status: 1 }, 'PUT')).status).toBe(400);
    expect((await call(base + '/set_status/401/2', manage, intent(await version()), 'PUT')).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('submits the generated forms and shares atomic, actor-bound replay with modern create, update, status and delete', async () => {
    const form = (await call<Form>(base + '/create?gid=355')).data;
    expect(form).toMatchObject({ gid, method: 'POST', action: 'setting/sign_data', revision: (await page()).revision });
    const hidden = Object.fromEntries(form.rules.filter(rule => ['gid', 'revision', 'request_id'].includes(rule.field))
      .map(rule => [rule.field, rule.value]));
    const body = { ...hidden, ...draft, sign_num: '30', sort: '3', status: '1' };
    const create = await call<Receipt>(base, manage, body);
    expect(create).toMatchObject({ status: 200, data: { operation: 'create', id: expect.any(Number), request_id: hidden.request_id } });
    const id = create.data.id;
    const canonical = { ...draft, revision: form.revision, request_id: create.data.request_id };
    expect((await call(modern, manage, canonical)).data).toEqual(create.data);
    expect((await call(base, manage, body)).data).toEqual(create.data);
    expect((await call(base, manager2, body)).status).toBe(400);
    expect((await call(base, manage, { ...body, sign_num: '32' })).status).toBe(400);
    expect((await call(base, manage, { ...body, gid: 55 })).status).toBe(404);
    expect((await call(base, manage, { ...body, request_id: crypto.randomUUID() })).status).toBe(400);
    const prior = await version();
    const change = { ...intent(prior), ...draft, day: ' 新文案 ', sort: 7 };
    const edit = await call<Receipt>(base + '/401', manage, change, 'PUT');
    expect(edit).toMatchObject({ status: 200, data: { operation: 'update', id: 401 } });
    expect((await call(base + '/401', manage, { ...change, request_id: crypto.randomUUID() }, 'PUT')).status).toBe(400);
    const row = (await snapshot()).rows.find(item => item.id === 401)!;
    expect(row).toMatchObject({ gid, sort: 7, addTime: 111 });
    expect(JSON.parse(row.value!)).toMatchObject({ day: { value: change.day, hidden: 'private-meta' }, ll: 'private-extra',
      pp: { value: '/api/assets/8?ticket=private-asset' }, sign_num: { value: '30' } });
    const toggle = intent(await version());
    const modernStatus = await call(modern + '/401/status', manage, { revision: toggle.revision, request_id: toggle.request_id, status: 0 }, 'PATCH');
    expect(modernStatus.status).toBe(200);
    expect((await call(base + '/set_status/401/0', manage, toggle, 'PUT')).data).toEqual(modernStatus.data);
    expect((await call(base + '/set_status/401/1', manage, intent(await version()), 'PUT')).status).toBe(200);
    const remove = intent(await version(id));
    const removed = await call(base + '/' + id, manage, remove, 'DELETE');
    expect(removed).toMatchObject({ status: 200, data: { operation: 'delete', id } });
    expect((await call(base + '/' + id, manage, remove, 'DELETE')).data).toEqual(removed.data);
    expect((await call(modern + '/receipts/' + remove.request_id, manage)).data).toEqual(removed.data);
    const done = await snapshot();
    expect(done.rows.map(item => item.id)).toEqual([401, 402, 403]);
    expect(done.logs.map(item => item.method)).toEqual(['POST', 'PUT', 'PATCH', 'PUT', 'DELETE']);
    expect(JSON.stringify(done.logs)).not.toMatch(/private-|新文案|第三天/);
  });

  it('requires a live compatible definition on every path, including replay, and never bootstraps missing groups', async () => {
    const body = { ...intent((await page()).revision), ...draft };
    expect((await call(base, manage, body)).status).toBe(200);
    for (const value of ['[', JSON.stringify([fields[0], fields[0]]), JSON.stringify([...fields, { title: 'private-extra' }]),
      JSON.stringify([fields[1], { ...fields[0], type: 'upload' }]), JSON.stringify([{ ...fields[0], param: 'private-info' }, fields[1]])]) {
      await f.db.update(systemGroup).set({ fields: value }).where(eq(systemGroup.id, gid));
      const before = await snapshot();
      expect(await call(base + '/header')).toMatchObject({ status: 503, data: null });
      expect(await call(base, manage, body)).toMatchObject({ status: 503, data: null });
      expect(await snapshot()).toEqual(before);
    }
    await f.db.delete(systemGroup).where(eq(systemGroup.id, gid));
    const missing = await snapshot();
    for (const path of reads) expect((await call(path)).status).toBe(404);
    expect((await call(base, manage, body)).status).toBe(404);
    expect((await call(base, manage, { ...body, request_id: crypto.randomUUID() })).status).toBe(404);
    expect(await snapshot()).toEqual(missing);
  });

  it('enforces seven total rows including hidden items and refuses to display malformed historical data', async () => {
    await f.db.insert(systemGroupData).values(Array.from({ length: 5 }, (_, i) =>
      ({ gid, id: 500 + i, status: 0, value: i ? stored('D', '1') : 'private-invalid' })));
    const before = await snapshot();
    const current = await page();
    expect(current.count).toBe(7);
    expect(current.list.find(item => item.id === 500)).toMatchObject({ day: null, sign_num: null, issues: expect.any(Array) });
    expect((await call(base + '/create')).status).toBe(400);
    expect((await call(base, manage, { ...intent(current.revision), ...draft })).status).toBe(400);
    expect((await call(base + '/set_status/500/1', manage, intent(await version(500)), 'PUT')).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('rolls back all four writes on audit failure or a late role change', async () => {
    const before = await snapshot(), entry = await version(), group = (await page()).revision;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_sign CHECK (type <> 'sign_day_config')");
    try {
      for (const [path, method] of writes) {
        const revision = path === base ? group : entry;
        const data = path === base || (method === 'PUT' && path.endsWith('/401')) ? { ...intent(revision), ...draft } : intent(revision);
        expect(await call(path, manage, data, method), path).toMatchObject({ status: 500, data: null });
        expect(await snapshot()).toEqual(before);
      }
    } finally {
      errors.mockRestore();
      await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_sign');
    }
    await f.exec("CREATE FUNCTION revoke_sign() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE system_role SET rules='config.view' WHERE id=8101; RETURN NEW; END $$");
    await f.exec('CREATE TRIGGER revoke_sign AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_sign()');
    try {
      expect(await call(base, manage, { ...intent(group), ...draft })).toMatchObject({ status: 400011, data: null });
      expect(await snapshot()).toEqual(before);
      const [role] = await f.db.select().from(systemRole).where(eq(systemRole.id, 8101));
      expect(role.rules).toBe(manage);
    } finally {
      await f.exec('DROP TRIGGER revoke_sign ON system_log'); await f.exec('DROP FUNCTION revoke_sign()');
    }
  });
});
