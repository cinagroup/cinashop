import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cityArea, systemAdmin, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/supplier/supplier', create = base + '/create', edit = base + '/100/edit';
const admin = 'supplier_directory.manage', view = 'supplier_directory.view';
const roles = [admin, view, 'supplier_application.manage', '1458', '1459', 'supplier_menu_rules.manage'];
type Form = {
  action: string; method: string; title: string;
  rules: { type: string; field: string; value: string | number; options?: { value: number; label: string }[] }[];
  regions: { fields: string[]; action: string; parameter: string; method: string };
};
const values = (form: Form) => Object.fromEntries(form.rules.map(row => [row.field, row.value]));

describe('Admin supplier directory forms reuse the existing editor and save protocol', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('external calls are forbidden'));
    f = await adminLegacyHttp([systemSupplier, cityArea, systemLog], [...roles, '1460']);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 1458, authType: 1, menuPath: '/admin/supplier/menu/list', uniqueAuth: 'admin-supplier-menu-list' },
      { id: 1459, authType: 2, methods: 'GET', apiUrl: create, uniqueAuth: '' },
      { id: 1460, authType: 2, methods: 'GET', apiUrl: create, uniqueAuth: admin },
    ]);
    await f.db.insert(cityArea).values([
      { id: 11, parentId: 0, level: 1, name: '甲省' }, { id: 12, parentId: 11, level: 2, name: '乙市' },
      { id: 13, parentId: 12, level: 3, name: '丙区' }, { id: 14, parentId: 13, level: 4, name: '丁街道' },
      { id: 15, parentId: 99, level: 3, name: '其他地区' },
    ]);
    const supplier = { supplierName: '原供应商', adminId: 2000, name: '联系人', phone: '13800138000',
      email: 'example@local.invalid', province: 11, city: 12, area: 13, street: 14, address: '甲省乙市丙区丁街道',
      detailedAddress: '门牌', sort: 9, isShow: 0, mark: '历史备注' };
    await f.db.insert(systemSupplier).values([
      { ...supplier, id: 100 }, { ...supplier, id: 101, isDel: 1 },
      { ...supplier, id: 102 }, { ...supplier, id: 103, adminId: 2001, area: 15 },
    ]);
    await f.db.insert(systemAdmin).values([
      { id: 2000, adminType: 4, relationId: 100, account: 'primary', pwd: 'secret-hash', realName: 'secret-admin' },
      { id: 2001, adminType: 4, relationId: 103, account: 'other-account', pwd: 'other-hash' },
    ]);
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function get(path: string, role: string | null = admin, headers?: Record<string, string>) {
    const res = await f.request(path, role, 'GET', undefined, headers);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const result = await res.json<{ status: number; data: Form | null }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/secret-|other-account|other-hash|admin_id|roles|token|其他地区/);
    return result;
  }
  async function form(path: string) {
    const result = await get(path);
    expect(result.status).toBe(200);
    return result.data!;
  }
  async function save(description: Form, fields: object) {
    const response = await f.request('/adminapi/' + description.action, admin, description.method, JSON.stringify(fields));
    return response.json<{ status: number; data: { id: number; admin_id: number } }>();
  }

  it('uses only live directory managers for both GET and HEAD, including static create before the generic ID route', async () => {
    for (const path of [create, edit]) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(admin);
      for (const role of [null, 'customer', ...roles.slice(1)]) {
        expect((await get(path, role)).status, String(role)).toBe(role === null ? ApiErrorCode.ERR_LOGIN
          : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
      }
      // The pre-existing direct action on menu 1460 already authorizes
      // directory writes. The same URL alone (1459) must not grant it.
      expect((await get(path, '1460')).status).toBe(200);
      const head = await f.request(path, admin, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('no-store');
      expect(await head.text()).toBe('');
      for (const query of ['?id=100', '?x=%ff', '?id=1&%69d=1']) expect((await get(path + query)).status).toBe(400);
      expect((await get(path, admin, { 'content-length': '2' })).status).toBe(400);
    }
    for (const id of ['0', '0100', '2147483648', '%31%30%30']) expect((await get(base + '/' + id + '/edit')).status).toBe(400);
    for (const id of [101, 102, 404]) expect((await get(base + '/' + id + '/edit')).status).toBe(404);
    expect((await get(base + '/103/edit')).status).toBe(409);
    for (const [role, status] of [['1459', ApiErrorCode.ERR_AUTH], ['1460', 400]] as const) {
      expect((await (await f.request(base + '/100', role, 'PUT', '{}')).json<{ status: number }>()).status).toBe(status);
    }
    expect((await (await f.request(base + '/100', view)).json<{ status: number }>()).status).toBe(200);
    expect((await (await f.request('/api/admin/supplier/supplier/create', admin)).json<{ status: number }>()).status).toBe(400);
  });

  it('restores the exact editor, options and immutable account/revision while keeping password fields empty and reads side-effect free', async () => {
    const state = async () => [await f.db.select().from(systemSupplier), await f.db.select().from(systemAdmin),
      await f.db.select().from(systemLog)];
    const before = await state();
    const fresh = await form(create);
    expect(fresh).toMatchObject({ title: '添加供应商', action: 'supplier/supplier', method: 'POST',
      regions: { method: 'GET', action: 'supplier/supplier/cities', parameter: 'pid', fields: ['province', 'city', 'area', 'street'] } });
    expect(values(fresh)).toEqual({ supplier_name: '', name: '', phone: '', email: '', province: 0, city: 0, area: 0,
      street: 0, address: '', detailed_address: '', mark: '', account: '', pwd: '', conf_pwd: '', sort: 0, is_show: 0 });
    const current = await form(edit);
    expect(current).toMatchObject({ title: '编辑供应商', method: 'PUT', action: 'supplier/supplier/100' });
    const { data: detail } = await (await f.request(base + '/100', admin)).json<{ data: { revision: string } }>();
    expect(values(current)).toEqual({ supplier_name: '原供应商', name: '联系人', phone: '13800138000',
      email: 'example@local.invalid', province: 11, city: 12, area: 13, street: 14, address: '甲省乙市丙区丁街道',
      detailed_address: '门牌', mark: '历史备注', account: 'primary', pwd: '', conf_pwd: '', sort: 9, is_show: 0,
      expected_account: 'primary', expected_revision: detail.revision });
    expect(current.rules.slice(0, 2).every(rule => rule.type === 'hidden')).toBe(true);
    for (const target of [current, fresh]) {
      expect(target.rules).toHaveLength(target === fresh ? 16 : 18);
      for (const key of ['pwd', 'conf_pwd']) expect(target.rules.find(r => r.field === key))
        .toMatchObject({ value: '', props: { type: 'password', autocomplete: 'new-password' } });
      for (const [index, field] of target.regions.fields.entries()) {
        const pid = index === 0 ? 0 : values(target)[target.regions.fields[index - 1]];
        const candidates = target.rules.find(rule => rule.field === field)?.options;
        if (index && !pid) { expect(candidates).toEqual([]); continue; }
        const res = await f.request('/adminapi/' + target.regions.action + '?pid=' + pid, admin);
        const { data } = await res.json<{ data: { label: string; value: number }[] }>();
        expect(candidates).toEqual(data.map(({ label, value }) => ({ label, value })));
      }
    }
    expect(await state()).toEqual(before);
  });

  it('fails after a role is revoked between middleware admission and snapshot', async () => {
    const db = new Proxy(f.db, { get(target, key, receiver) {
      if (key !== 'transaction') return Reflect.get(target, key, receiver);
      return async (...args: Parameters<typeof f.db.transaction>) => {
        await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
        return f.db.transaction(...args);
      };
    } });
    for (const path of [create, edit]) {
      session.mockReturnValueOnce({ ...f.session, container: { ...f.session.container, db } });
      try { expect((await get(path)).status).toBe(ApiErrorCode.ERR_AUTH); }
      finally { await f.db.update(systemRole).set({ rules: admin }).where(eq(systemRole.id, 8100)); }
    }
  });

  it('submits both descriptors to the existing transactional saves, rejects stale edits and preserves the actual password hash', async () => {
    const fresh = await form(create);
    const fields = { ...values(fresh), supplier_name: '合成供应商', account: 'test-only-account', phone: '13900139000',
      province: 11, city: 12, area: 13 };
    expect((await save(fresh, fields)).status).toBe(400);
    const pwd = crypto.randomUUID();
    expect((await save(fresh, { ...fields, pwd, conf_pwd: 'wrong' })).status).toBe(400);
    const created = await save(fresh, { ...fields, pwd, conf_pwd: pwd });
    expect(created.status).toBe(200);
    const current = await form(base + '/' + created.data.id + '/edit');
    const account = () => f.db.select().from(systemAdmin).where(eq(systemAdmin.id, created.data.admin_id));
    const [before] = await account();
    expect(before.pwd).not.toBe(pwd);
    expect(JSON.stringify(current)).not.toContain(before.pwd);
    const updated = { ...values(current), supplier_name: '新名称' };
    expect((await save(current, { ...updated, expected_account: 'forged' })).status).toBe(409);
    expect((await save(current, updated)).status).toBe(200);
    expect((await save(current, updated)).status).toBe(409);
    expect((await account())[0].pwd).toBe(before.pwd);
    expect(values(await form(base + '/' + created.data.id + '/edit')).supplier_name).toBe('新名称');
    expect((await f.db.select().from(systemLog).orderBy(systemLog.id)).map(row => row.action)).toEqual([
      'supplier_directory.create:' + created.data.id, 'supplier_directory.update:' + created.data.id,
    ]);
  });
});
