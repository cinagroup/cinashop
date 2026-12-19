import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cityArea, legacyCategory, systemAdmin, systemAttachmentCategory, systemMenus, systemRole } from '@/models/schema';
import { AdminLegacyDirectoryService } from '@/services/admin/AdminLegacyDirectoryService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const city = '/adminapi/city', way = '/adminapi/file/get/way_data', files = '/adminapi/file/category/';
const labels = '/adminapi/user/user_label_cate/';
const cv = 'config.view', cm = 'config.manage', av = 'attachment.view', am = 'attachment.manage';
const lv = 'label.view', lm = 'label.manage', unrelated = 'user.manage,product.manage,shipping.manage,city_delivery_settings.manage';
const opaque = '1900040901,1900040902,1900040903', attachmentMenu = '1900040904';
const routes = [[city, cv, cm], [way, av, am], [files + '21', av, am], [labels + '31', lv, lm]] as const;

describe('read-only Common/city, current upload choice, attachment and user label categories', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Directories never fetch external resources'));
    f = await adminLegacyHttp([systemAttachmentCategory, legacyCategory, cityArea], [av, am, lv, lm, cv, cm, unrelated, opaque, attachmentMenu]);
    session.mockReturnValue(f.session);
    await f.db.update(systemAdmin).set({ isWay: 1, phone: 'private-phone' }).where(eq(systemAdmin.id, 8100));
    await f.db.update(systemAdmin).set({ isWay: 2 }).where(eq(systemAdmin.id, 8101));
    const api = { type: 1, access: 1, authType: 2, methods: 'GET', uniqueAuth: '' };
    await f.db.insert(systemMenus).values([
      { ...api, id: 1900040901, apiUrl: city },
      { ...api, id: 1900040902, apiUrl: way },
      { ...api, id: 1900040903, apiUrl: labels + ':id' },
      { ...api, id: 1900040904, apiUrl: files + ':id' },
    ]);
    await f.db.insert(cityArea).values([
      { id: 11, level: 1, name: ' 甲省 ', code: 'private-code' }, { id: 12, level: 1, name: '乙省', snum: -1 },
      { id: 13, parentId: 11, level: 2, name: '甲市', path: 'private-path' },
      { id: 14, parentId: 13, level: 3, name: '甲区' }, { id: 15, parentId: 14, level: 4, name: '甲街' },
      { id: 16, level: 3, parentId: 22, name: 'private-orphan' },
    ]);
    await f.db.insert(systemAttachmentCategory).values([
      { id: 20, name: '图片' }, { id: 21, pid: 20, name: '相册', enname: 'private-extra' },
      { id: 22, fileType: 2, name: '视频' }, { id: 23, type: 4, relationId: 9, name: 'private-tenant' },
      { id: 24, type: 1, relationId: 9, name: 'private-foreign' }, { id: 25, type: 3, name: 'private-user' },
      { id: 26, pid: 23, name: 'private-cross' }, { id: 27, pid: 21, name: 'private-deep' },
      { id: 28, fileType: 2, pid: 20, name: 'private-mixed' }, { id: 29, fileType: 7, name: 'private-bad' },
    ]);
    await f.db.insert(legacyCategory).values([
      { id: 30, name: '用户标签' }, { id: 31, pid: 30, name: '隐藏分类', sort: 9, isShow: 0, other: 'private-sync' },
      { id: 32, group: 2, name: 'private-product' }, { id: 33, type: 1, name: 'private-tenant' },
      { id: 34, relationId: 4, name: 'private-foreign' }, { id: 35, ownerId: 7, name: 'private-other' },
      { id: 36, pid: 35, name: 'private-cross' }, { id: 37, pid: 37, name: 'private-self' },
    ]);
  }, 30000);
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(path: string, role: string | null, extra?: Record<string, string>) {
    const r = await f.request(path, role, 'GET', undefined, extra);
    expect(r.headers.get('Cache-Control'), path).toBe('private, no-store');
    const data = await r.json<{ status: number; data: unknown }>();
    expect(JSON.stringify(data), path).not.toMatch(/private-|synthetic-|SELECT |UPDATE |password|account|access_key|ticket/i);
    return data;
  }
  const snapshot = async () => ({
    admins: await f.db.select().from(systemAdmin).orderBy(systemAdmin.id),
    cities: await f.db.select().from(cityArea).orderBy(cityArea.id),
    files: await f.db.select().from(systemAttachmentCategory).orderBy(systemAttachmentCategory.id),
    labels: await f.db.select().from(legacyCategory).orderBy(legacyCategory.id),
  });

  it('retains existing menu inference, independent capabilities and the established author verbs', async () => {
    const before = await snapshot();
    const auth = new AdminPermissionService(f.session.container);
    expect(await auth.resolveManyRulePermissionKeys([opaque, attachmentMenu])).toEqual([[], [av]]);
    for (const [path, view, manage] of routes) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path), path).toBe(view);
      for (const role of [null, 'customer', opaque, unrelated, ...[lm, am, cm].filter(r => r !== manage)]) {
        const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect(await read(path, role), path + ' ' + role).toMatchObject({ status, data: null });
      }
      expect((await read(path, view)).status).toBe(200);
      expect((await read(path, manage)).status).toBe(200);
      const head = await f.request(path, view, 'HEAD');
      expect(head.status).toBe(200); expect(head.headers.get('cache-control')).toBe('private, no-store'); expect(await head.text()).toBe('');
      const alias = await f.request(path.replace('/adminapi/', '/api/admin/'), manage);
      expect(alias.status, path).toBe(404);
      expect(await alias.text(), path).toBe('404 Not Found');
    }
    for (const verb of ['PUT', 'DELETE']) {
      expect(requiredAdminPermission(verb, files + '21')).toBe(am);
      expect(requiredAdminPermission(verb, labels + '31')).toBe(lm);
    }
    expect(requiredAdminPermission('GET', files + 'create')).toBe(av);
    expect(requiredAdminPermission('GET', labels + 'all')).toBe(lv);
    expect(requiredAdminPermission('GET', labels + 'create')).toBe(lv);
    // The old numeric rule and user-label roles cannot enter the independent product-group reader.
    expect(requiredAdminPermission('GET', 'product/label_cate/32')).toBeNull();
    const productGroup = '/adminapi/product/label_cate/32';
    expect(requiredAdminPermission('GET', productGroup)).toBe('product_label_detail.view');
    for (const role of [lv, lm, unrelated, opaque])
      expect(await read(productGroup, role)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect((await read(files + '21', attachmentMenu)).status).toBe(200);
    expect(await snapshot()).toEqual(before);
  });

  it('uses only direct city_area children and rejects unknown, broken or ambiguous parents', async () => {
    const before = await snapshot();
    const region = (id: number, label: string, pid: number, parent_name: string, level: number, expandable: boolean) => ({
      id, label, value: id, pid, parent_name, level, name: label, ...(expandable ? { children: [], loading: false, _loading: false } : {}),
    });
    const root = await read(city, cv);
    expect(root.data).toEqual([region(11, '甲省', 0, '中国', 1, true), region(12, '乙省', 0, '中国', 1, false)]);
    expect(await read(city + '?pid=0', cm)).toEqual(root);
    expect((await read(city + '?pid=11', cv)).data).toEqual([region(13, '甲市', 11, '甲省', 2, true)]);
    expect((await read(city + '?pid=14', cv)).data).toEqual([region(15, '甲街', 14, '甲区', 4, false)]);
    expect((await read(city + '?pid=15', cv)).data).toEqual([]);
    expect(await read(city + '?pid=22', cv)).toMatchObject({ status: 404, data: null });
    expect(await read(city + '?pid=16', cv)).toMatchObject({ status: 400, data: null });
    expect(await snapshot()).toEqual(before);
  });

  it('returns only the live actor preference and real image limit, rejecting corrupt preferences', async () => {
    const before = await snapshot();
    const fields = { upload_file_size_max: 10240, upload_type: '1', storage_type: '8', binding: 'ASSETS_BUCKET' };
    expect((await read(way, av)).data).toEqual({ ...fields, is_way: 1 });
    expect((await read(way, am)).data).toEqual({ ...fields, is_way: 2 });
    expect((await read(way, attachmentMenu)).data).toEqual({ ...fields, is_way: 0 });
    expect(await snapshot()).toEqual(before);
    await f.db.update(systemAdmin).set({ isWay: 8 }).where(eq(systemAdmin.id, 8100));
    try { expect(await read(way, av)).toMatchObject({ status: 409, data: null }); }
    finally { await f.db.update(systemAdmin).set({ isWay: 1 }).where(eq(systemAdmin.id, 8100)); }
  });

  it('binds file type and two-level platform attachment ownership without object keys or other tenants', async () => {
    expect((await read(files + '21', av)).data).toEqual({ id: 21, pid: 20, name: '相册', title: '相册', type: 1, relation_id: 0, file_type: 1 });
    expect((await read(files + '22?file_type=2', am)).data).toEqual({ id: 22, pid: 0, name: '视频', title: '视频', type: 1, relation_id: 0, file_type: 2 });
    expect(await read(files + '21?file_type=2', av)).toMatchObject({ status: 400, data: null });
    for (const id of [23, 24, 25, 999]) expect(await read(files + id, av)).toMatchObject({ status: 404, data: null });
    for (const id of [26, 27, 28, 29]) expect(await read(files + id, am)).toMatchObject({ status: 409, data: null });
  });

  it('admits hidden platform user categories without exposing enterprise mappings or unrelated group IDs', async () => {
    expect((await read(labels + '31', lv)).data).toEqual({ id: 31, pid: 30, name: '隐藏分类', sort: 9, isShow: 0 });
    for (const id of [32, 33, 34, 35, 999]) expect(await read(labels + id, lm)).toMatchObject({ status: 404, data: null });
    for (const id of [36, 37]) expect(await read(labels + id, lv)).toMatchObject({ status: 409, data: null });
  });

  it('rejects ambiguous filters, path aliases, oversized IDs and body framing before reading data', async () => {
    const before = await snapshot();
    for (const [path, view] of routes)
      expect(await read(path, view, { 'content-length': '1' })).toMatchObject({ status: 400, data: null });
    for (const filter of ['pid=00', 'pid=', 'pid=1&pid=2', 'pid=-1', 'parent_id=0', 'pid=%ff', 'pid=2147483648'])
      expect(await read(city + '?' + filter, cv)).toMatchObject({ status: 400, data: null });
    for (const [prefix, view] of [[files, av], [labels, lv]])
      for (const id of ['0', '00', '01', '-1', '%31', '2147483648', '11?tenant=1'])
        expect(await read(prefix + id, view)).toMatchObject({ status: 400, data: null });
    for (const filter of ['file_type=3', 'file_type=1&file_type=1', 'file_type=01', 'relation_id=1'])
      expect(await read(files + '21?' + filter, av)).toMatchObject({ status: 400, data: null });
    for (const filter of ['id=8101', 'admin_id=8101', 'is_way=1'])
      expect(await read(way + '?' + filter, am)).toMatchObject({ status: 400, data: null });
    expect(await snapshot()).toEqual(before);
  });

  it('rechecks authority inside the city and attachment snapshots after request admission', async () => {
    const target = AdminLegacyDirectoryService.prototype;
    const { city: getChildren, uploadWay: getPreference } = target;
    const setRules = async (id: number, rules: string) => { await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, id)); };
    const children = vi.spyOn(target, 'city').mockImplementationOnce(async function (this: AdminLegacyDirectoryService, query) {
      await setRules(8104, unrelated);
      return getChildren.call(this, query);
    });
    const preference = vi.spyOn(target, 'uploadWay').mockImplementationOnce(async function (this: AdminLegacyDirectoryService, query) {
      await setRules(8100, unrelated);
      return getPreference.call(this, query);
    });
    try {
      expect(await read(city, cv)).toMatchObject({ status: 400011, data: null });
      expect(await read(way, av)).toMatchObject({ status: 400011, data: null });
      expect(children).toHaveBeenCalledTimes(1); expect(preference).toHaveBeenCalledTimes(1);
    } finally {
      children.mockRestore(); preference.mockRestore();
      await setRules(8104, cv); await setRules(8100, av);
    }
  });
});
