import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment as image, systemAttachmentCategory as folder, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/file/file/move', manage = 'attachment.manage', view = 'attachment.view', numeric = '1900051011';
describe('image move form and existing attachment transaction', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('no external images'));
    f = await adminLegacyHttp([image, folder], [manage, view, numeric, 'product.manage']);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values({ id: Number(numeric), apiUrl: path, type: 1, access: 1, authType: 2, methods: 'GET', uniqueAuth: '' });
  }, 30000);
  beforeEach(async () => {
    await f.db.delete(image);
    await f.db.delete(folder);
    await f.db.insert(folder).values([
      { id: 10, name: '商品', enname: 'private-extra' }, { id: 11, pid: 10, name: '封面' },
      { id: 20, name: 'private-video', fileType: 2 }, { id: 30, name: 'private-shop', type: 4, relationId: 3 },
      { id: 40, name: 'private-foreign', relationId: 3 },
    ]);
    await f.db.insert(image).values([
      { attId: 1, pid: 10, attDir: 'private-path', scanToken: 'private-token' }, { attId: 2 },
      { attId: 3, fileType: 2 }, { attId: 4, type: 4, relationId: 3 }, { attId: 5, relationId: 3 },
      { attId: 6, moduleType: 2 }, { attId: 7, moduleType: 5 },
    ]);
  });
  afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(query: string, role: string | null = manage, headers?: Record<string, string>) {
    const res = await f.request(path + '?' + query, role, 'GET', undefined, headers);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = await res.text();
    expect(body).not.toContain('private-');
    return JSON.parse(body);
  }
  const snapshot = () => f.db.select().from(image).orderBy(image.attId);
  it('retains view-only numeric menu inference and enforces management on GET and HEAD', async () => {
    expect(await new AdminPermissionService(f.session.container).resolveManyRulePermissionKeys([numeric])).toEqual([[view]]);
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(manage);
    expect(requiredAdminPermission('PUT', path)).toBeNull();
    expect(requiredAdminPermission('PUT', path.replace('/move', '/do_move'))).toBe(manage);
    for (const role of [view, numeric, 'product.manage']) expect(await read('ids=1', role)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect((await read('ids=1', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await read('ids=1', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    const head = await f.request(path + '?ids=1', manage, 'HEAD');
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
  });
  it.each(['ids', 'images'])('moves only selected platform images using %s and a real destination', async key => {
    const before = await snapshot();
    const { status, data } = await read(key + '=2%2C1');
    expect(status).toBe(200);
    expect(data).toMatchObject({ title: '移动图片分类', action: 'file/file/do_move', method: 'PUT' });
    const [selection, target] = data.rules;
    expect(selection).toEqual({ type: 'hidden', field: 'ids', value: [1, 2] });
    expect(target).toMatchObject({ field: 'pid', value: -1, options: [
      { value: 0, label: '未分类' }, { value: 10, label: '商品' }, { value: 11, label: '商品 / 封面' },
    ] });
    expect(await snapshot()).toEqual(before);
    const submit = async (pid: number) => (await f.request('/adminapi/' + data.action, manage, data.method,
      JSON.stringify({ [selection.field]: selection.value, [target.field]: pid }))).json<{status:number}>();
    expect((await submit(target.value)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(await submit(target.options[2].value)).toMatchObject({ status: 200, data: { ids: [1, 2], pid: 11 } });
    expect(await snapshot()).toEqual(before.map(row => row.attId <= 2 ? { ...row, pid: 11 } : row));
    expect((await submit(0)).status).toBe(200);
    expect(await snapshot()).toEqual(before.map(row => row.attId <= 2 ? { ...row, pid: 0 } : row));
  });
  it('rejects ill-formed selections, tenant overrides and bodies', async () => {
    for (const q of ['', 'ids=', 'ids=0', 'ids=01', 'ids=1,', 'ids=1,1', 'ids=1&ids=2', 'images=1&ids=1',
      'ids=2147483648', 'ids=1&pid=10', 'ids=1&relation_id=0', 'ids=%ff', 'ids=' + Array.from({ length: 51 }, (_, i) => i + 1).join(',')])
      expect((await read(q)).status, q).toBe(400);
    expect((await read('ids=1', manage, { 'content-length': '1' })).status).toBe(400);
  });
  it('fails closed for inaccessible images, missing sources and malformed parent chains', async () => {
    for (const id of [3,4,5,6,7,999]) expect(await read('ids=1,' + id)).toMatchObject({ status: 404, data: null });
    await f.db.update(image).set({ pid: 30 }).where(eq(image.attId, 1));
    expect((await read('ids=1')).status).toBe(409);
    for (const pid of [11, 20, 30, 999]) {
      await f.db.update(folder).set({ pid }).where(eq(folder.id, 10));
      expect((await read('ids=2')).status).toBe(409);
    }
  });
  it('rechecks the destination at submit and current actor at read', async () => {
    const before = await snapshot();
    const { data } = await read('ids=1');
    await f.db.delete(folder).where(eq(folder.id, 11));
    const stale = await f.request('/adminapi/' + data.action, manage, data.method, JSON.stringify({ ids: [1], pid: 11 }));
    expect((await stale.json<{status:number}>()).status).toBe(404);
    expect(await snapshot()).toEqual(before);
    try {
      await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8100));
      expect((await read('ids=1')).status).toBe(ApiErrorCode.ERR_AUTH);
      await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
      await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
      expect((await read('ids=1')).status).toBe(ApiErrorCode.ERR_AUTH);
    } finally {
      await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
      await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    }
  });
});
