import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyCategory, systemLog, systemMenus, systemRole, user, userGroup, userLabel, userLabelRelation } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { eq } from 'drizzle-orm';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/user/', group = base + 'save_set_group', add = base + 'save_set_label', single = base + 'label/';
const label = single + '1', view = 'user.view,label.view', manage = 'user.manage', tags = 'label.manage';
const both = manage + ',' + tags;
const paths = [
  { path: group, method: 'PUT', data: { uid: 1, group_id: 12 } },
  { path: add, method: 'PUT', data: { uids: [1], label_ids: [32] } },
  { path: label, method: 'POST', data: { label_id: 32 } },
];
const menus = paths.map(({ method, path }, i) => ({ id: 1_900_040_750 + i, apiUrl: path, methods: method, authType: 2 }));
const numeric = menus.map(row => row.id).join(',');

describe('desktop Admin segmentation updates', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([user, userGroup, userLabel, legacyCategory, userLabelRelation, systemLog],
      [view, manage, tags, both, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(user).values([
      { uid: 1, phone: '13800000001', nickname: 'private-one' }, { uid: 2, status: 0 },
      { uid: 3, isDel: 1 }, { uid: 4, deleteTime: new Date() },
    ]);
    await f.db.insert(userGroup).values([{ id: 12, groupName: '首组' }, { id: 13, groupName: '测试组' }]);
    await f.db.insert(legacyCategory).values([
      { id: 10 }, { id: 11, isShow: 0 }, { id: 12, ownerId: 1 }, { id: 13, relationId: 1 },
    ]);
    await f.db.insert(userLabel).values([
      { id: 31, labelCate: 10 }, { id: 32, labelCate: 10 }, { id: 33, labelCate: 10 },
      { id: 34, labelCate: 10, status: 0 }, { id: 35, labelCate: 10, type: 2 },
      { id: 36, labelCate: 10, relationId: 7 }, { id: 37, labelCate: 11 },
      { id: 38, labelCate: 12 }, { id: 39, labelCate: 13 },
    ]);
  }, 30000);
  beforeEach(async () => {
    session.mockClear(); f.session.close.mockClear();
    await f.db.delete(systemLog);
    await f.db.update(user).set({ groupId: 0 });
    await f.db.delete(userLabelRelation);
    await f.db.insert(userLabelRelation).values([
      { uid: 1, labelId: 31 }, { uid: 1, labelId: 31 }, { uid: 1, labelId: 31, relationId: 2 },
      { uid: 1, labelId: 32, type: 2 }, { uid: 2, labelId: 31 }, { uid: 1, labelId: 34 },
    ]);
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  const assignments = () => f.db.select().from(userLabelRelation).orderBy(userLabelRelation.id);
  const groups = async () => (await f.db.select().from(user).orderBy(user.uid)).map(row => row.groupId);
  const audit = () => f.db.select().from(systemLog).orderBy(systemLog.id);
  async function write(path: string, data: unknown, role: string | null = both, extra?: Record<string, string>) {
    const response = await f.request(path, role, path.startsWith(single) ? 'POST' : 'PUT',
      typeof data === 'string' ? data : JSON.stringify(data), extra);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result = await response.json();
    expect(JSON.stringify(result)).not.toMatch(/private-|13800000001|UPDATE |INSERT |constraint/i);
    return result;
  }

  const groupForm = base + 'set_group', labelForm = base + 'set_label';
  async function prepare(path: string, data: unknown, role: string | null = both) {
    const response = await f.request(path, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data));
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result = await response.json();
    expect(JSON.stringify(result)).not.toMatch(/private-|13800000001|nickname|phone|relation_id|groupName|constraint/i);
    return result;
  }

  function submittedForm(response: unknown) {
    expect(response).toMatchObject({ status: 200, data: { action: expect.any(String), method: 'PUT',
      rules: [{ type: 'hidden' }, { type: 'select', options: expect.any(Array) }] } });
    type Rule = { field: string; value: unknown };
    type Form = { action: string; rules: [Rule, Rule & { options: { value: number }[] }] };
    return (response as { data: Form }).data;
  }

  function defaults(form: { rules: { field: string; value: unknown }[] }) {
    return Object.fromEntries(form.rules.map(rule => [rule.field, rule.value]));
  }

  it('prepares explicit group choices without defaulting to cancellation and submits through the existing PUT', async () => {
    await f.db.update(user).set({ groupId: 13 }).where(eq(user.uid, 1));
    const data = submittedForm(await prepare(groupForm, { uids: '2,1,2' }, manage));
    expect(data).toEqual({ action: 'user/save_set_group', method: 'PUT', title: '设置用户分组', rules: [
      { type: 'hidden', field: 'uids', value: [1, 2] },
      { type: 'select', field: 'group_id', title: '用户分组', value: '', props: { multiple: false },
        options: [{ value: 0, label: '取消分组' }, { value: 12, label: '首组' }, { value: 13, label: '测试组' }] },
    ] });
    const path = '/adminapi/' + data.action;
    expect(await write(path, defaults(data), manage)).toMatchObject({ status: 400 });
    expect(await groups()).toEqual([13, 0, 0, 0]);
    expect(await audit()).toEqual([]);
    for (const option of [1, 0]) {
      const group_id = data.rules[1].options[option].value;
      expect(await write(path, { ...defaults(data), group_id }, manage)).toMatchObject({ status: 200, data: null });
      expect(await groups()).toEqual([group_id, group_id, 0, 0]);
    }
  });

  it('offers only visible platform tags and revalidates the selection when the form is submitted', async () => {
    const before = await assignments();
    const data = submittedForm(await prepare(labelForm, { uid: [2, 1, 2] }));
    expect(data).toMatchObject({ action: 'user/save_set_label', method: 'PUT', rules: [
      { type: 'hidden', field: 'uids', value: [1, 2] },
      { type: 'select', field: 'label_ids', value: [], props: { multiple: true, multipleLimit: 200 },
        options: [{ value: 31 }, { value: 32 }, { value: 33 }] },
    ] });
    expect(await assignments()).toEqual(before);
    expect(await audit()).toEqual([]);
    const path = '/adminapi/' + data.action;
    expect(await write(path, defaults(data))).toMatchObject({ status: 400 });
    const payload = { ...defaults(data), label_ids: data.rules[1].options.slice(0, 2).map(o => o.value) };
    expect(await write(path, payload, manage)).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    await f.db.update(userLabel).set({ status: 0 }).where(eq(userLabel.id, 32));
    try {
      expect(await write(path, payload)).toMatchObject({ status: 404 });
      expect(await assignments()).toEqual(before);
    } finally {
      await f.db.update(userLabel).set({ status: 1 }).where(eq(userLabel.id, 32));
    }
    for (let i = 0; i < 2; i++) expect(await write(path, payload)).toMatchObject({ status: 200 });
    expect(await assignments()).toMatchObject([...before, { uid: 1, labelId: 32 }, { uid: 2, labelId: 32 }]);
    expect(await audit()).toHaveLength(1);
  });

  it('refuses selection by search, arbitrary fields, ambiguous IDs, incomplete user sets and insufficient grants', async () => {
    const before = await assignments();
    for (const path of [groupForm, labelForm]) {
      expect(requiredAdminPermission('POST', path)).toBe(manage);
      for (const denied of [null, 'customer', view, tags, ...(path === labelForm ? [manage, numeric] : [])]) {
        expect(await prepare(path, { uid: 1 }, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
      for (const item of [{}, { uids: [] }, { uid: 0 }, { uid: '1,,2' }, { uid: 1, uids: [1] }, { uid: 1, group_id: 0 },
        { uid: 1, label_ids: [32] }, { all: 1 }, { keyword: 'test' }, { uids: Array(501).fill(1) }, '{"uid":1,"uid":2}']) {
        expect(await prepare(path, item)).toMatchObject({ status: 400, data: null });
      }
      for (const bad of [3, 4, 999]) expect(await prepare(path, { uids: [1, bad] })).toMatchObject({ status: 404 });
      expect(await prepare(path + '?all=1', { uid: 1 })).toMatchObject({ status: 400 });
    }
    expect(await assignments()).toEqual(before);
    expect(await audit()).toEqual([]);
    expect(await groups()).toEqual([0, 0, 0, 0]);
  });

  it('prepares choices without reading assignments and fails closed for empty or oversized catalogs', async () => {
    const before = await assignments();
    await f.exec('ALTER TABLE user_label_relation RENAME TO withheld_relations');
    try {
      for (const path of [groupForm, labelForm])
        expect(await prepare(path, { uid: 1 })).toMatchObject({ status: 200 });
      await f.db.update(legacyCategory).set({ isShow: 0 }).where(eq(legacyCategory.id, 10));
      expect(await prepare(labelForm, { uid: 1 })).toMatchObject({ status: 404, data: null });
      await f.exec('INSERT INTO user_group (id) SELECT generate_series(1000,5998)');
      expect(await prepare(groupForm, { uid: 1 })).toMatchObject({ status: 503, data: null });
    } finally {
      await f.exec('ALTER TABLE withheld_relations RENAME TO user_label_relation; DELETE FROM user_group WHERE id >= 1000');
      await f.db.update(legacyCategory).set({ isShow: 1 }).where(eq(legacyCategory.id, 10));
    }
    expect(await assignments()).toEqual(before);
    expect(await groups()).toEqual([0, 0, 0, 0]);
    expect(await audit()).toEqual([]);
  });

  it('requires user.manage and additionally label.manage for tag changes without changing numeric menu grants', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set(['user.view', manage]));
    const before = await assignments();
    for (const { method, path, data } of paths) {
      expect(requiredAdminPermission(method, path)).toBe(manage);
      for (const denied of [null, 'customer', view, tags]) {
        expect(await write(path, data, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(session).not.toHaveBeenCalled();
    for (const { path, data } of paths.slice(1)) {
      for (const role of [manage, numeric]) {
        expect(await write(path, data, role)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(await assignments()).toEqual(before);
    expect(await audit()).toEqual([]);
    expect(await groups()).toEqual([0, 0, 0, 0]);
  });

  it('requires explicit group assignment or 0, deduplicates user IDs and refuses partial writes', async () => {
    for (const uid of [3, 4, 999]) {
      expect(await write(group, { uids: [1, uid], group_id: 12 }, manage)).toMatchObject({ status: 404 });
    }
    expect(await write(group, { uid: 1, group_id: 999 }, manage)).toMatchObject({ status: 404 });
    expect(await groups()).toEqual([0, 0, 0, 0]);
    for (const role of [manage, numeric]) {
      expect(await write(group, { uids: '2,1,2', group_id: '12' }, role)).toMatchObject({ status: 200, data: null });
    }
    expect(await groups()).toEqual([12, 12, 0, 0]);
    const logs = await audit();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ type: 'user_assignment', path: group, method: 'PUT' });
    expect(JSON.parse(logs[0].action)).toEqual({ users: 2, changed: 2, sha256: expect.stringMatching(/^[a-f0-9]{64}$/u) });
    expect(await write(group, { uid: 2, group_id: 0 })).toMatchObject({ status: 200 });
    expect(await groups()).toEqual([12, 0, 0, 0]);
  });

  it('adds only missing platform pairs and removes all selected duplicates for the target UID alone', async () => {
    const before = await assignments();
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await write(add, { uids: [1, 2, 2], label_ids: '31,32,32' })).toMatchObject({ status: 200, data: null });
    }
    const applied = await assignments();
    expect(applied).toHaveLength(before.length + 2);
    expect(applied.slice(0, before.length)).toEqual(before);
    expect(applied.slice(-2)).toMatchObject([
      { uid: 1, labelId: 32, relationId: 0, type: 0 }, { uid: 2, labelId: 32, relationId: 0, type: 0 },
    ]);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await write(label, { label_id: 33, un_label_ids: [31] })).toMatchObject({ status: 200, data: null });
    }
    const after = await assignments();
    expect(after.slice(0, -1)).toEqual(applied.slice(2));
    expect(after.at(-1)).toMatchObject({ uid: 1, labelId: 33, relationId: 0, type: 0 });
    expect(await write(label, { un_label_ids: '33' })).toMatchObject({ status: 200 });
    expect(await assignments()).toEqual(applied.slice(2));
    const logs = await audit();
    expect(logs.map(row => row.path)).toEqual([add, single + ':uid', single + ':uid']);
    expect(JSON.stringify(logs)).not.toMatch(/private-|13800000001/);
  });

  it('refuses missing or deleted targets and hidden, inactive or foreign labels for both add and remove', async () => {
    const before = await assignments();
    for (const bad of [34, 35, 36, 37, 38, 39, 99]) {
      expect(await write(add, { uids: '1,2', label_ids: [33, bad] })).toMatchObject({ status: 404 });
      expect(await write(label, { label_id: 33, un_label_ids: [bad] })).toMatchObject({ status: 404 });
    }
    for (const bad of [3, 4, 999]) {
      expect(await write(add, { uids: [1, bad], label_id: 31 })).toMatchObject({ status: 404 });
      expect(await write(single + bad, { label_ids: '32' })).toMatchObject({ status: 404 });
    }
    expect(await assignments()).toEqual(before);
    expect(await audit()).toEqual([]);
  });

  it('rejects unsafe input before changing any users or relations', async () => {
    const before = await assignments();
    for (const input of [{ uid: 1 }, { uid: 1, group_id: null }, { uid: true, group_id: 12 }, { uid: 1, group_id: '01' },
      { uid: 1, uids: [1], group_id: 12 }, { uids: '1,,2', group_id: 12 }, { uids: Array(501).fill(1), group_id: 12 },
      { uid: 1, group_id: 12, status: 0 }, '{"uid":1,"uid":2,"group_id":12}', '{"uid":1,"group_id":12' ]) {
      expect(await write(group, input)).toMatchObject({ status: 400, data: null });
    }
    for (const input of [{ label_id: 31, label_ids: [31] }, { label_id: 31, un_label_ids: '31' },
      { label_id: 32, uid: 2 }, { label_ids: [] }, { label_ids: Array(201).fill('32') }, { label_id: 2147483648 }]) {
      expect(await write(label, input)).toMatchObject({ status: 400 });
    }
    for (const suffix of ['0', '01', '%31', '2147483648', '1?uid=2']) {
      expect(await write(single + suffix, { label_id: 31 })).toMatchObject({ status: 400 });
    }
    expect(await write(add, { uid: 1, un_label_ids: [31] })).toMatchObject({ status: 400 });
    expect(await write(add, { uid: 1, label_id: 32 }, both, { 'content-type': 'text/plain' })).toMatchObject({ status: 400 });
    expect(await assignments()).toEqual(before);
    expect(await groups()).toEqual([0, 0, 0, 0]);
    expect(await audit()).toEqual([]);
  });

  it('rolls back a role revocation during a label change and audit failure during group or tag changes', async () => {
    const before = await assignments();
    const roleId = 8103;
    await f.exec(`CREATE FUNCTION revoke_assignments() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE system_role SET rules='user.manage' WHERE id=8103; RETURN NEW; END $$;
      CREATE TRIGGER revoke_assignment AFTER INSERT ON user_label_relation FOR EACH ROW EXECUTE FUNCTION revoke_assignments()`);
    try {
      expect(await write(label, { label_id: 33, un_label_ids: [31] })).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    } finally {
      await f.exec('DROP TRIGGER revoke_assignment ON user_label_relation; DROP FUNCTION revoke_assignments()');
    }
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, roleId)))[0].rules).toBe(both);
    expect(await assignments()).toEqual(before);
    expect(await audit()).toEqual([]);
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_test_write CHECK(type <> 'user_assignment')");
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const { path, data } of paths) {
        expect(await write(path, data)).toMatchObject({ status: 500, data: null });
      }
    } finally {
      errors.mockRestore();
      await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_test_write');
    }
    expect(await groups()).toEqual([0, 0, 0, 0]);
    expect(await assignments()).toEqual(before);
    expect(await audit()).toEqual([]);
  });
});
