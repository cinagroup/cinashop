import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeCouponIssue, storeOrder, storeOrderCartInfo, storeOrderPromotions, storeProduct,
  storeProductAttrValue, storeProductRelation, storePromotions, storePromotionsAuxiliary, systemLog, systemMenus } from '@/models/schema';
import { promotionDeleteAdmission } from '@/services/admin/AdminLegacyPromotionPermission';
import { AdminPermissionService, hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/marketing/promotions/';
const keys = ['time_discount', 'nth_discount', 'full_discount', 'full_gift'];
const allViews = keys.map(key => key + '.view').join(',');
const mixed = 'time_discount.manage,full_gift.view';
const unrelated = 'activity.manage,activity_frame.manage,activity_background.manage';

describe('versioned legacy promotion deletion', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    roots: await f.db.select().from(storePromotions).orderBy(storePromotions.id),
    links: await f.db.select().from(storePromotionsAuxiliary),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    f = await adminLegacyHttp([storePromotions, storePromotionsAuxiliary, storeCouponIssue, storeProduct,
      storeProductAttrValue, storeProductRelation, storeOrder, storeOrderCartInfo, storeOrderPromotions, systemLog],
    [mixed, allViews, unrelated, '8904', promotionDeleteAdmission, ...keys.map(key => key + '.manage')]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values({ id: 8904, authType: 2, apiUrl: base + 'del/<id>', methods: 'DELETE' });
    for (const [index, key] of keys.entries()) {
      const type = index + 1, root = { promotionsType: type, name: key, productPartakeType: 1,
        threshold: '2.00', discount: '50.00', discountType: 2, giveIntegral: type === 4 ? 5 : 0 };
      await f.db.insert(storePromotions).values([
        { ...root, id: type }, { ...root, id: type + 10, pid: type },
        { ...root, id: type + 20, pid: type, promotionsType: 5 },
        { ...root, id: type + 30, type: 2, storeId: 1 },
      ]);
    }
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  const dummy = { request_id: crypto.randomUUID(), revision: '0'.repeat(64) };
  async function remove(id: number | string, role: string | null, data: unknown) {
    const response = await f.request(base + 'del/' + id, role, 'DELETE',
      typeof data === 'string' ? data : JSON.stringify(data));
    const result = await response.json<{ status: number; data: unknown }>();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.status).toBe(result.status === 409 ? 409 : 200);
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  it('never grants deletion via raw menu metadata, synthetic admission key, viewers or unrelated marketing roles', async () => {
    const before = await snapshot();
    expect(requiredAdminPermission('DELETE', base + 'del/:id')).toBe(promotionDeleteAdmission);
    expect(requiredAdminPermission('GET', base + 'del/1')).toBeNull();
    expect(requiredAdminPermission('DELETE', base + 'info/1')).toBeNull();
    expect(hasAdminPermission(new Set([promotionDeleteAdmission]), promotionDeleteAdmission)).toBe(false);
    expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('8904')).toEqual([]);
    for (const actor of [null, 'customer', allViews, unrelated, '8904', promotionDeleteAdmission]) {
      const status = actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await remove(1, actor, dummy)).status).toBe(status);
    }
    for (const id of ['0', '01', '%31', '2147483648', '1?type=1']) expect((await remove(id, mixed, dummy)).status).toBe(400);
    expect(session).not.toHaveBeenCalled();
    expect((await f.request('/api/admin/marketing/promotions/del/1', mixed, 'DELETE')).status).toBe(404);
    const unconfirmed = await f.request(base + 'set_status/1/0', mixed);
    expect(await unconfirmed.json()).toMatchObject({ status: 400, data: null });
    expect(unconfirmed.headers.get('Cache-Control')).toBe('private, no-store');
    expect(session).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
    for (const bad of [undefined, {}, { revision: dummy.revision }, { request_id: dummy.request_id }, { ...dummy, type: 1 },
      { ...dummy, revision: 'x'.repeat(64) }, '{"request_id":"abc",' + JSON.stringify(dummy).slice(1), ' '.repeat(1025)])
      expect((await remove(1, mixed, bad)).status).toBe(400);
    expect(await remove(4, mixed, dummy)).toEqual(await remove(999, mixed, dummy));
    expect(await snapshot()).toEqual(before);
  });

  it.each(keys)('deletes only the authorized root and its own child for %s, with replay and transaction rollback', async key => {
    const id = keys.indexOf(key) + 1, manager = key + '.manage';
    const list = await f.request(base + 'list/' + id, allViews);
    const response = await list.json<{ status: number; data: { list: { id: number; revision: string }[] } }>();
    expect(response).toMatchObject({ status: 200, data: { count: 1, list: [{ id }] } });
    const data = { request_id: crypto.randomUUID(), revision: response.data.list[0].revision };
    const before = await snapshot();
    const absent = await remove(999, manager, data);
    expect(absent).toMatchObject({ status: 404 });
    for (const actor of keys.filter(other => other !== key)) expect(await remove(id, actor + '.manage', data)).toEqual(absent);
    for (const other of [id + 10, id + 20, id + 30]) expect(await remove(other, manager, data)).toEqual(absent);
    expect((await remove(id, manager, dummy)).status).toBe(409);
    if (id === 4) {
      await f.exec("CREATE FUNCTION fail_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture-marker'; END; $$");
      await f.exec('CREATE TRIGGER reject_log AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION fail_log()');
      try { expect(await remove(id, manager, data)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null }); }
      finally { await f.exec('DROP TRIGGER reject_log ON system_log'); }
    }
    expect(await snapshot()).toEqual(before);
    const result = await remove(id, manager, data);
    expect(result).toEqual({ status: 200, msg: '操作成功', data: { id } });
    expect(await remove(id, manager, data)).toEqual(result);
    expect(await remove(id, manager, { ...data, request_id: crypto.randomUUID() })).toEqual(absent);
    expect((await remove(id, manager, { ...data, revision: dummy.revision })).status).toBe(409);
    const after = await snapshot();
    expect(after.logs).toEqual([...before.logs, expect.objectContaining({ type: key, method: 'DELETE' })]);
    expect(after.links).toEqual(before.links);
    for (const old of before.roots) {
      const row = after.roots.find(item => item.id === old.id);
      if (old.id === id || old.id === id + 10) expect(row).toMatchObject({ isDel: 1 });
      else expect(row).toEqual(old);
    }
  });
});
