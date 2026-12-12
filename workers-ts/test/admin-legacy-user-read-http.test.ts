import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyCategory, storeProduct, storeProductLog, systemMenus, user, userLabel, userLabelRelation } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { AdminMobileUserService } from '@/services/admin/AdminMobileUserService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/user/';
const list = base + 'user', detail = list + '/', one = base + 'one_info/', labels = base + 'label/', visits = base + 'visit_list/';
const paths = [list, detail + '1', one + '1', labels + '1', labels + '0', visits + '1'];
const view = 'user.view', manage = 'user.manage', other = 'label.manage,distribution.manage,order.view';
const menus = paths.map((apiUrl, i) => ({ id: 1_900_040_730 + i, authType: 2, apiUrl, methods: 'GET' }));
const numeric = menus.map(row => row.id).join(',');

describe('desktop Admin user directory and private per-user reads', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([user, legacyCategory, userLabel, userLabelRelation, storeProduct, storeProductLog], [view, manage, other, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(user).values([
      { uid: 1, nickname: '甲', account: 'acc-one', phone: '13800000001', avatar: '/one.png', addTime: 100,
        nowMoney: '8.00', integral: 18, brokeragePrice: '2.00', groupId: 11, spreadUid: 9, spreadCount: 2,
        level: 1, payCount: 4, isPromoter: 1, isMoneyLevel: 1, pwd: 'private-pwd', cardId: 'private-id',
        mark: 'private-mark', realName: 'private-real', lastIp: 'private-ip', addIp: 'private-reg',
        addres: 'private-address', workUserid: 'private-work', barCode: 'private-code', uniqid: 'private-key',
        extendInfo: '{"data":"private-json"}' },
      { uid: 2, nickname: '乙', status: 0 },
      { uid: 3, nickname: 'private-removed', isDel: 1 },
      { uid: 4, nickname: 'private-deleted', deleteTime: new Date() },
    ]);
    await f.db.insert(legacyCategory).values([
      { id: 10, name: '普通' }, { id: 11, name: '优先', sort: 3 }, { id: 12, name: '空分类' },
      { id: 13, name: 'private-hidden', isShow: 0 }, { id: 14, name: 'private-owner', ownerId: 1 },
      { id: 15, name: 'private-group', group: 1 }, { id: 16, name: 'private-tenant', type: 2, relationId: 5 },
    ]);
    await f.db.insert(userLabel).values([
      { id: 41, name: '已选', labelCate: 10, color: 'red', tagId: 'private-tag' },
      { id: 42, name: '可选', labelCate: 10, sort: 7 },
      { id: 43, name: '优先标签', labelCate: 11 },
      { id: 44, name: 'private-disabled', labelCate: 10, status: 0 },
      { id: 45, name: 'private-outside', labelCate: 10, relationId: 5 },
      ...[13, 14, 15, 16].map(labelCate => ({ id: 40 + labelCate, name: 'private-category', labelCate })),
    ]);
    await f.db.insert(userLabelRelation).values([
      { id: 1, uid: 1, labelId: 41 }, { id: 2, uid: 1, labelId: 43 }, { id: 3, uid: 1, labelId: 41 },
      { id: 4, uid: 2, labelId: 42 }, { id: 5, uid: 1, labelId: 42, relationId: 5 },
      { id: 6, uid: 1, labelId: 42, type: 2 }, { id: 7, uid: 0, labelId: 42 },
      ...[44, 45, 53, 54, 55, 56, 57].map(labelId => ({ id: labelId, uid: 1, labelId })),
    ]);
    await f.db.insert(storeProduct).values([
      { id: 1, storeName: '甲商品', image: 'one.png', price: '5.00', stock: 2 },
      { id: 2, storeName: '乙商品', isShow: 0 },
      { id: 3, storeName: 'private-removed', isDel: 1 },
      { id: 4, storeName: 'private-other' },
    ]);
    await f.db.insert(storeProductLog).values([
      { id: 1, uid: 1, productId: 1, addTime: 10 }, { id: 2, uid: 1, productId: 1, addTime: 100 },
      { id: 3, uid: 1, productId: 2, addTime: 100 }, { id: 4, uid: 1, productId: 3, addTime: 200 },
      { id: 5, uid: 1, productId: 4, addTime: 300, type: 'cart' },
      { id: 6, uid: 1, productId: 4, addTime: 400, deleteTime: new Date() },
      { id: 7, uid: 7, productId: 4, addTime: 500 }, { id: 8, uid: 1, productId: 5, addTime: 600 },
    ]);
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read<T = unknown>(path: string, role: string | null = view) {
    const response = await f.request(path, role);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result = await response.json<{ status: number; data: T }>();
    expect(JSON.stringify(result)).not.toContain('private-');
    return result;
  }

  it('requires user.view on all reads and preserves the original numeric user menu grants', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set([view]));
    for (const path of paths) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      for (const denied of [null, 'customer', other]) {
        expect(await read(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of paths) {
      expect(await read(path, numeric)).toMatchObject({ status: 200 });
      expect(await (await f.request(path, manage, 'HEAD')).text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(paths.length * 2);
  });

  it('reuses the fixed directory filters and rejects unknown, duplicated or contradictory inputs', async () => {
    const query = '?field_key=uid&nickname=1&status=1&label_ids=42,43&limit=1';
    const page = await read(list + query);
    expect(page).toMatchObject({ status: 200, data: { page: 1, limit: 1, count: 1,
      list: [{ uid: 1, phone: '13800000001', account: 'acc-one', now_money: '8.00' }] } });
    expect(page).toEqual(await read(base + 'list' + query));
    expect(await read(list + '?status=0')).toMatchObject({ data: { count: 1, list: [{ uid: 2 }] } });
    expect(await read(list + '?label_id=42')).toMatchObject({ data: { count: 1, list: [{ uid: 2 }] } });
    expect(await read(list + '?uid=4')).toMatchObject({ data: { count: 0, list: [] } });
    for (const rejected of ['unknown=1', 'uid=1&%75id=2', 'label_ids=41&label_id=43', 'label_ids=41,41',
      'uid=0', 'field_key=uid&nickname=abc', 'user_time_type=visitno', 'pay_count=5', 'user_type=internal',
      '=1', 'where[uid]=1', '__proto__=1', 'nickname=%FF', 'limit=101']) {
      expect(await read(list + '?' + rejected), rejected).toMatchObject({ status: 400, data: null });
    }
  });

  it('projects only the detail fields and returns no account, phone, money or labels in one_info', async () => {
    const identity = { uid: 1, nickname: '甲', avatar: '/one.png', status: 1, level: 1, group_id: 11,
      spread_uid: 9, spread_count: 2, add_time: 100 };
    expect((await read(detail + '1')).data).toEqual({ ...identity, phone: '13800000001', account: 'acc-one',
      now_money: '8.00', integral: 18, brokerage_price: '2.00', label_id: [
        { id: 41, label_name: '已选', color: 'red', relation_id: 3 },
        { id: 43, label_name: '优先标签', color: '', relation_id: 2 },
      ] });
    expect((await read(one + '1')).data).toEqual({ ...identity, pay_count: 4, is_promoter: 1, is_money_level: 1 });
    expect(await read(detail + '2')).toMatchObject({ data: { uid: 2, status: 0, label_id: [{ id: 42 }] } });
  });

  it('keeps platform categories, label order and user-specific disabled flags without modifying assignments', async () => {
    const before = await f.db.select().from(userLabelRelation).orderBy(userLabelRelation.id);
    const mobile = new AdminMobileUserService(f.session.container);
    for (const uid of [0, 1, 2]) {
      const result = await read(labels + uid);
      expect(result.data).toEqual(await mobile.labels(uid));
      expect(result.data).toMatchObject([
        { id: 11, label: [{ id: 43, disabled: uid === 1 }] },
        { id: 10, label: [{ id: 42, disabled: uid === 2 }, { id: 41, disabled: uid === 1 }] },
      ]);
    }
    expect(await f.db.select().from(userLabelRelation).orderBy(userLabelRelation.id)).toEqual(before);
  });

  it('pages distinct product visits and limits the count to nondeleted product joins in the same UID', async () => {
    const before = await f.db.select().from(storeProductLog).orderBy(storeProductLog.id);
    const result = await read<{ list: { time_key: string }[]; time: string[] }>(visits + '1');
    expect(result).toMatchObject({ status: 200, data: { count: 2, page: 1, limit: 20,
      list: [{ id: 3, product_id: 2, is_show: 0 }, { id: 2, product_id: 1 }] } });
    expect(result.data.time).toEqual([result.data.list[0].time_key]);
    const page = await read(visits + '1?page=2&limit=1');
    expect(page.data).toEqual({ count: 2, page: 2, limit: 1, time: result.data.time,
      list: [{ id: 2, product_id: 1, add_time: 100, store_name: '甲商品', image: 'one.png',
        product_price: '5.00', stock: 2, is_show: 1, time_key: result.data.time[0] }] });
    expect(await read(visits + '2')).toMatchObject({ data: { list: [], time: [], count: 0 } });
    for (const suffix of ['?limit=101', '?page=10001', '?type=cart', '?page=01']) {
      expect(await read(visits + '1' + suffix)).toMatchObject({ status: 400, data: null });
    }
    expect(await f.db.select().from(storeProductLog).orderBy(storeProductLog.id)).toEqual(before);
  });

  it('fails closed for missing or deleted users, noncanonical IDs, unknown parameters and invalid framing', async () => {
    for (const path of [detail, one, labels, visits]) {
      for (const id of [3, 4, 999]) expect(await read(path + id)).toMatchObject({ status: 404, data: null });
      for (const suffix of ['01', '%31', '2147483648', '1?uid=2', '1?limit=0', '1?page=1&page=2']) {
        expect(await read(path + suffix)).toMatchObject({ status: 400, data: null });
      }
    }
    for (const path of [detail, one, visits]) expect(await read(path + '0')).toMatchObject({ status: 400, data: null });
    for (const path of paths) {
      const framed = await f.request(path, view, 'GET', undefined, { 'content-length': '9' });
      expect(await framed.json()).toMatchObject({ status: 400, data: null });
    }
  });
});
