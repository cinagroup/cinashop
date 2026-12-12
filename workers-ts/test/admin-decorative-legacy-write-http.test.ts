import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { storeBrand, storeProduct, storeProductCategory, storeProductLabel, storeProductRelation,
  storePromotions, storePromotionsAuxiliary, systemLog, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const families = [
  { key: 'activity_frame', type: 5, view: '1541', edit: '1543', other: 'activity_background' },
  { key: 'activity_background', type: 6, view: '1542', edit: '1546', other: 'activity_frame' },
] as const;
const base = (key: string) => '/adminapi/marketing/' + key + '/';
const date = (hours: number) => new Date(Date.now() + (hours + 8) * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
const body = () => ({
  name: '节日活动', image: '/uploads/decorative.png', section_time: [date(-1), date(48)],
  product_partake_type: 2, product_id: [1, 1], status: 1, sort: 99, request_id: crypto.randomUUID(),
});
type ResponseBody = { status: number; msg: string; data: { id: number; info: { revision: string } } };

describe('versioned decorative promotion writes at historic Admin paths', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    items: await f.db.select().from(storePromotions).orderBy(storePromotions.id),
    links: await f.db.select().from(storePromotionsAuxiliary).orderBy(storePromotionsAuxiliary.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external I/O'));
    f = await adminLegacyHttp([storePromotions, storePromotionsAuxiliary, storeProduct, storeProductRelation,
      storeProductCategory, storeBrand, storeProductLabel, systemLog],
    ['activity.manage', ...families.flatMap(({ key, view, edit }) => [key + '.view', key + '.manage', view, edit])]);
    session.mockReturnValue(f.session);
    for (const { key, view, edit, type } of families) {
      const menuPath = '/admin/marketing/' + key;
      const menu = { type: 1, authType: 1, access: 1 };
      await f.db.insert(systemMenus).values([
        { ...menu, id: Number(view), menuPath, uniqueAuth: 'admin-marketing-' + key },
        { ...menu, id: Number(edit), menuPath: menuPath + '/create', uniqueAuth: 'marketing-' + key + '-create' },
      ]);
      await f.db.insert(storePromotions).values([
        { id: 110 + type, promotionsType: type, type: 2, storeId: 1, name: '门店' },
        { id: 120 + type, promotionsType: type, type: 1, pid: 100, name: '子活动' },
        { id: 130 + type, promotionsType: type, type: 1, isDel: 1, name: '已删除' },
      ]);
    }
    await f.db.insert(storeProduct).values([
      { id: 1, storeName: '父商品', isShow: 1, isVerify: 1 },
      { id: 2, storeName: '子商品', isShow: 1, isVerify: 1, pid: 1 },
      { id: 3, storeName: '未审核', isShow: 1, isVerify: 0 },
      { id: 4, storeName: '另一商品', isShow: 1, isVerify: 1 },
    ]);
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call(path: string, role: string | null, method: string, data?: unknown, headers?: Record<string, string>) {
    const response = await f.request(path, role, method, typeof data === 'string' ? data : JSON.stringify(data), headers);
    const result = await response.json<ResponseBody>();
    expect(response.status, path).toBe(result.status === 409 ? 409 : 200);
    expect(response.headers.get('Cache-Control'), path).toContain('private, no-store');
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  for (const { key, type, view, edit, other } of families) {
    const prefix = base(key), manager = key + '.manage';
    it(key + ' blocks foreign grants, aliases, invalid IDs and GET side effects before an Admin session', async () => {
      const before = await snapshot();
      for (const [suffix, method] of [['save/0', 'POST'], ['save/8', 'POST'], ['del/8', 'DELETE']]) {
        const path = prefix + suffix;
        expect(requiredAdminPermission(method, path)).toBe(manager);
        expect(requiredAdminPermission('GET', path)).toBeNull();
        for (const actor of [null, 'customer', 'activity.manage', key + '.view', view, other + '.manage']) {
          const status = actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
          expect((await call(path, actor, method, body())).status).toBe(status);
        }
        expect((await f.request(path.replace('/adminapi/', '/api/admin/'), manager, method)).status).toBe(404);
      }
      for (const suffix of ['del/0', 'del/01', 'save/00', 'save/%30', 'save/-1', 'save/2147483648', 'save/0?uid=1', 'del/1?uid=1']) {
        const method = suffix.startsWith('save') ? 'POST' : 'DELETE';
        expect((await call(prefix + suffix, manager, method, body())).status, suffix).toBe(400);
      }
      for (const suffix of ['set_status/8/1', 'save/8', 'del/8']) {
        const reply = await f.request(prefix + suffix, manager);
        expect(await reply.json()).toMatchObject({ status: 501, data: null });
      }
      expect(session).not.toHaveBeenCalled();
      expect(await snapshot()).toEqual(before);
    });

    it(key + ' rejects ambiguous bodies, authority overrides, ineligible goods, missing versions and non-root targets', async () => {
      const before = await snapshot(), payload = body(), revision = 'a'.repeat(64);
      for (const input of ['[]', '{}', ' '.repeat(768_001), '{"n\\u0061me":"bad",' + JSON.stringify(payload).slice(1),
        ...[{ request_id: '' }, { revision }, { promotions_type: type }, { store_id: 1 }, { actor: 1 },
          { name: '\ud800' }, { image: 'https://invalid@fixture.invalid/a' }, { image: 'https://' }, { image: '//other' },
          { section_time: [date(-48), date(-1)] }, { product_id: [2] }, { product_id: [3] }, { product_id: [999] },
          { status: '1' }, { sort: 32768 }].map(extra => ({ ...payload, ...extra }))])
        expect((await call(prefix + 'save/0', manager, 'POST', input)).status).toBe(400);
      expect((await call(prefix + 'save/0', manager, 'POST', payload, { 'content-type': 'text/plain' })).status).toBe(400);
      expect((await call(prefix + 'save/1', manager, 'POST', payload)).status).toBe(400);
      expect((await call(prefix + 'del/1', manager, 'DELETE', { request_id: payload.request_id })).status).toBe(400);
      expect((await call(prefix + 'del/1', manager, 'DELETE', { ...payload, revision })).status).toBe(400);
      for (const id of [110 + type, 120 + type, 130 + type, 999]) {
        expect((await call(prefix + 'save/' + id, manager, 'POST', { ...payload, revision })).status).toBe(404);
        expect((await call(prefix + 'del/' + id, manager, 'DELETE', { request_id: payload.request_id, revision })).status).toBe(404);
      }
      expect(await snapshot()).toEqual(before);
    });

    it(key + ' creates, updates, rejects stale operations and soft deletes only same-kind children', async () => {
      const create = body();
      const created = await call(prefix + 'save/0', edit, 'POST', create);
      expect(created).toEqual({ status: 200, msg: '操作成功', data: { id: expect.any(Number) } });
      const id = created.data.id;
      expect(await call(prefix + 'save/0', edit, 'POST', create)).toEqual(created);
      expect((await call(prefix + 'save/0', edit, 'POST', { ...create, sort: 2 })).status).toBe(409);
      const detail = () => call(prefix + 'info/' + id, view, 'GET');
      const first = await detail();
      expect(first).toMatchObject({ status: 200, data: { info: { id, name: create.name, promotionsType: type,
        product_count: 1, product_id: [1], revision: expect.stringMatching(/^[a-f0-9]{64}$/u) } } });
      const revision = first.data.info.revision;
      const update = { ...body(), name: '已修改', revision, product_partake_type: 3, product_id: [4] };
      expect((await call(base(other) + 'save/' + id, other + '.manage', 'POST', update)).status).toBe(404);
      expect((await call(base(other) + 'del/' + id, other + '.manage', 'DELETE', { revision, request_id: crypto.randomUUID() })).status).toBe(404);
      expect(await call(prefix + 'save/' + id, manager, 'POST', update)).toEqual(created);
      expect(await call(prefix + 'save/' + id, manager, 'POST', update)).toEqual(created);
      expect((await call(prefix + 'save/' + id, edit, 'POST', update)).status).toBe(409);
      expect((await call(prefix + 'del/' + id, manager, 'DELETE', { revision, request_id: crypto.randomUUID() })).status).toBe(409);
      const second = await detail();
      expect(second.data.info).toMatchObject({ id, name: update.name, product_count: 1, product_id: [4] });
      expect(second.data.info.revision).not.toBe(revision);
      const selected = await f.db.select().from(storePromotionsAuxiliary).where(eq(storePromotionsAuxiliary.promotionsId, id));
      expect(selected).toMatchObject([{ productId: 4, productPartakeType: 3, isAll: 1 }]);
      const children = await f.db.insert(storePromotions).values([
        { pid: id, promotionsType: type, name: '同类型子活动' },
        { pid: id, promotionsType: type === 5 ? 6 : 5, name: '异类型子活动' },
      ]).returning({ id: storePromotions.id });
      const remove = { request_id: crypto.randomUUID(), revision: second.data.info.revision };
      expect(await call(prefix + 'del/' + id, edit, 'DELETE', remove)).toEqual(created);
      expect(await call(prefix + 'del/' + id, edit, 'DELETE', remove)).toEqual(created);
      expect((await detail()).status).toBe(404);
      const after = await snapshot();
      expect([id, ...children.map(child => child.id)].map(value => after.items.find(row => row.id === value)?.isDel)).toEqual([1, 1, 0]);
      expect(after.logs.filter(log => log.type === key).map(log => log.action.split(';')[0])).toEqual(['create', 'update', 'delete']);
    });
  }

  it('rolls back the target, replaced selections and log on an injected audit failure, leaving the UUID retryable', async () => {
    const prefix = base('activity_frame'), actor = 'activity_frame.manage';
    const id = (await call(prefix + 'save/0', actor, 'POST', body())).data.id;
    const revision = (await call(prefix + 'info/' + id, actor, 'GET')).data.info.revision;
    const update = { ...body(), name: '审计回滚测试', revision, product_id: [4] };
    const before = await snapshot();
    await f.exec("CREATE FUNCTION fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'private-test-marker'; END; $$");
    await f.exec('CREATE TRIGGER reject_log AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION fail_audit()');
    try {
      const result = await call(prefix + 'save/' + id, actor, 'POST', update);
      expect(result).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
      expect(await snapshot()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER reject_log ON system_log'); }
    expect((await call(prefix + 'save/' + id, actor, 'POST', update)).status).toBe(200);
  });
});
