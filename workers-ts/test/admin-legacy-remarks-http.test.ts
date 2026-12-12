import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderStatus, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const order = 'order.manage', refund = 'refund.manage', viewer = 'order.view,refund.view';
const roles = [order, refund, viewer, 'supplier_directory.manage', '7701,7702'];
const cases = [
  { path: '/adminapi/supplier/order/remark/', id: 12, oid: 12, role: order },
  { path: '/adminapi/refund/remark/', id: 101, oid: 11, role: refund },
  { path: '/adminapi/supplier/refund/remark/', id: 102, oid: 12, role: refund },
];
type Route = typeof cases[number];
const [supplierOrder, platform, supplierRefund] = cases;
const appKey = crypto.randomUUID();

describe('Admin legacy order and refund remarks', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  async function state() {
    return {
      orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
      refunds: await f.db.select().from(storeOrderRefund).orderBy(storeOrderRefund.id),
      items: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
      suppliers: await f.db.select().from(systemSupplier).orderBy(systemSupplier.id),
      roles: await f.db.select().from(systemRole).orderBy(systemRole.id),
    };
  }
  let initial: Awaited<ReturnType<typeof state>>, expected: typeof initial;
  const audits = () => f.db.select().from(storeOrderStatus).orderBy(storeOrderStatus.id);
  function changed(route: Route, remark: string) {
    const rows = route.role === order ? expected.orders : expected.refunds;
    rows.find(item => item.id === route.id)!.remark = remark;
  }
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no external requests'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderStatus, systemSupplier], roles, appKey);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 7701, authType: 2, apiUrl: 'supplier/order/remark/<id>', methods: 'PUT' },
      { id: 7702, authType: 2, apiUrl: 'supplier/refund/remark/<id>', methods: 'PUT' },
    ]);
    await f.db.insert(systemSupplier).values([{ id: 7, adminId: 77 }, { id: 8, adminId: 88 }, { id: 9, adminId: 99, isDel: 1 }]);
    const common = { uid: 33, paid: 1, payType: 'yue', payPrice: '99.37', totalNum: 1, mark: 'private-buyer',
      virtualInfo: 'private-secret', transactionId: 'private-transaction', userPhone: 'private-phone' };
    const orders = [
      { id: 11 }, { id: 12, supplierId: 7 }, { id: 13, supplierId: 8, orderId: '12' },
      { id: 14, supplierId: 7, isDel: 1 }, { id: 15, supplierId: 7, isSystemDel: 1 }, { id: 16, storeId: 3, supplierId: 7 },
      { id: 17, supplierId: 7, paid: 0 }, { id: 18, pid: -1, supplierAllocationStatus: 2 },
      { id: 19, pid: 18, supplierId: 7 }, { id: 20, pid: 18, supplierId: 8 }, { id: 21, pid: 18, supplierId: 7, uid: 99 },
      { id: 22, pid: 88, supplierId: 7 }, { id: 23, supplierId: 7 }, { id: 24, supplierId: 7 }, { id: 25 },
      { id: 26, supplierId: 7 }, { id: 27, supplierId: 9 }, { id: 28, supplierId: 7, supplierAllocationStatus: 1 },
      { id: 29, supplierId: 7 }, { id: 30, supplierId: 7, totalNum: 2 }, { id: 31, supplierId: 7 },
      { id: 32, storeId: 3 }, { id: 33, paid: 0 }, { id: 34, staffId: 99 }, { id: 35, supplierId: 7, pid: 18, payType: 'weixin' },
      { id: 36, supplierId: 7, totalNum: 2 }, { id: 37, supplierId: 7 }, { id: 38, supplierId: 7, pid: -1 },
      { id: 39, supplierId: 7 }, { id: 40, supplierId: 7, pid: 39 }, { id: 41, supplierId: 7 },
    ];
    await f.db.insert(storeOrder).values(orders.map(row => ({ ...common, orderId: 'test-' + row.id, ...row })));
    const item = { uid: 33, cartId: '1', productId: 81, cartNum: 1, settlePrice: '32.43',
      cartInfo: JSON.stringify({ productInfo: { id: 81, store_name: '茶杯' }, private: 'private-snapshot' }) };
    await f.db.insert(storeOrderCartInfo).values([
      ...orders.filter(row => row.id !== 24).map(({ id, supplierId }) => ({
        ...item, oid: id, type: id === 25 ? 2 : supplierId && id !== 26 ? 2 : 0,
        relationId: id === 23 ? 8 : id === 26 ? 0 : supplierId ?? 0,
        uid: id === 29 ? 99 : 33, cartInfo: id === 31 ? '{"productInfo":{"supplier_id":8}}' : id === 37 ? null
          : id === 41 ? '{"product_info":{"store_id":6}}' : item.cartInfo,
      })),
      { ...item, oid: 36, cartId: '2', type: 2, relationId: 8 },
    ]);
    const claims = [
      { id: 101, storeOrderId: 11 }, { id: 102, storeOrderId: 12, supplierId: 7 },
      { id: 103, storeOrderId: 11, orderId: '101' }, { id: 104, storeOrderId: 13, supplierId: 8, orderId: '102' },
      { id: 105, storeOrderId: 11, isCancel: 1 }, { id: 106, storeOrderId: 11, isDel: 1 },
      { id: 107, storeOrderId: 11, uid: 99 }, { id: 108, storeOrderId: 12 }, { id: 109, storeOrderId: 12, supplierId: 8 },
      { id: 110, storeOrderId: 12, supplierId: 7, storeId: 3 }, { id: 111, storeOrderId: 17, supplierId: 7 },
      { id: 112, storeOrderId: 19, supplierId: 7 }, { id: 113, storeOrderId: 24, supplierId: 7 },
      { id: 114, storeOrderId: 25 }, { id: 115, storeOrderId: 32, storeId: 3 }, { id: 116, storeOrderId: 33 },
      { id: 117, storeOrderId: 34 }, { id: 118, storeOrderId: 35, supplierId: 7 }, { id: 119, storeOrderId: 18 },
      { id: 120, storeOrderId: 26, supplierId: 7 }, { id: 121, storeOrderId: 36, supplierId: 7 },
    ];
    await f.db.insert(storeOrderRefund).values(claims.map(row => ({ uid: 33, refundNum: 1, refundPrice: '17.08',
      refundPhone: 'private-phone', refundImg: 'private-refund', orderId: 'refund-' + row.id, ...row })));
    initial = await state();
  }, 30000);
  beforeEach(async () => {
    session.mockClear();
    f.session.close.mockClear();
    await f.db.delete(storeOrderStatus);
    await f.db.update(storeOrder).set({ remark: '' });
    await f.db.update(storeOrderRefund).set({ remark: '' });
    expected = structuredClone(initial);
  });
  afterEach(async () => {
    expect(await state()).toEqual(expected);
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function send(route: Route, body = JSON.stringify({ remark: 'private-note' }), role: string | null = route.role,
    id = String(route.id), headers?: Record<string, string>) {
    const response = await f.request(route.path + id, role, 'PUT', body, headers);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const result = await response.json<{ status: number; data: unknown }>();
    expect(result.data).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/private-|INSERT|SELECT|UPDATE|secret|transaction_id|cart_info|refund_phone/);
    return result.status;
  }

  it('writes the internal primary ID only, keeps raw order text and trims applications, with one audit per change', async () => {
    for (const route of cases) {
      const text = '  private-清点📦  ';
      const body = JSON.stringify({ remark: text });
      expect(await send(route, body), route.path).toBe(200);
      changed(route, route.role === order ? text : text.trim());
      expect(await send(route, body)).toBe(200);
    }
    expect(await audits()).toMatchObject(cases.map(({ role, oid }) => ({
      oid, changeTime: expect.any(Number), changeType: role === order ? 'admin_order_remark' : 'admin_refund_remark',
      changeMessage: role === order ? '管理员 8100 更新订单备注' : '管理员 8101 更新售后备注',
    })));
  });

  it('requires exact Admin edit actions, never a tenant, app, view, adjacent grant or copied supplier menu', async () => {
    const supplierToken = await createToken(8100, 'supplier', 'test-only', appKey);
    for (const route of cases) {
      expect(requiredAdminPermission('PUT', route.path + route.id)).toBe(route.role);
      for (const method of ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE']) {
        expect(requiredAdminPermission(method, route.path + route.id)).toBeNull();
      }
      for (const role of [null, 'customer', ...roles.filter(key => key !== route.role)]) {
        expect(await send(route, undefined, role), route.path + ' ' + role)
          .toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
      }
      expect(await send(route, undefined, null, undefined, { authorization: 'Bearer ' + supplierToken.token }))
        .toBe(ApiErrorCode.ERR_BANNED);
      const mobile = route.path.replace('/adminapi/', '/api/admin/') + route.id;
      expect((await f.request(mobile, route.role, 'PUT', '{"remark":"private-note"}')).status).toBe(404);
    }
    expect(await audits()).toEqual([]);
  });

  it('prohibits clearing or retargeting and duplicate keys, malformed IDs, query, encoding and oversized bodies', async () => {
    for (const route of cases) {
      const limit = route.role === order ? 512 : 255;
      for (const id of ['0', '1.1', '01', '2147483648', '%31', 'test-12', route.id + '?supplier_id=7']) {
        expect(await send(route, undefined, undefined, id), route.path + id).toBe(400);
      }
      for (const body of ['{}', 'null', '[]', '{"remark":"a","re\\u006dark":"b"}', '{"remark":"ok","id":12}',
        '{"remark":"ok","supplier_id":7}', '{"remark":"ok","mark":"old"}', '{"remark":"ok","expected_remark":null}',
        '{"remark":"ok","order_id":"12"}', '{"remark":"ok","paid":1}', '{"remark":"ok","refund_type":6}',
        '{"remark":"ok","expected_remark":"' + 'a'.repeat(limit + 1) + '"}',
        ...[null, 1, false, ['x'], '', ' \t\n', 'x\u0000', 'x\u007f', 'x\ud800', 'a'.repeat(limit + 1)].map(remark => JSON.stringify({ remark }))]) {
        expect(await send(route, body), body.slice(0, 65)).toBe(400);
      }
      expect(await send(route, undefined, undefined, undefined, { 'content-type': 'text/plain' })).toBe(400);
      expect(await send(route, undefined, undefined, undefined, { 'content-encoding': 'gzip' })).toBe(400);
      expect(await send(route, ' '.repeat(8192) + '{"remark":"x"}')).toBe(400);
    }
    expect(await send(supplierOrder, '{"remark":"0"}')).toBe(400);
    expect(await audits()).toEqual([]);
  });

  it('excludes other business domains, cancelled, unpaid, hidden or ambiguous owners and incomplete or mixed items', async () => {
    const invalid: [Route, number[]][] = [
      [platform, [102, 105, 106, 107, 108, 112, 114, 115, 116, 117, 119, 999]],
      [supplierRefund, [101, 108, 109, 110, 111, 113, 118, 120, 121, 999]],
      [supplierOrder, [11, 14, 15, 16, 18, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 36, 37, 38, 39, 40, 41, 999]],
    ];
    for (const [route, ids] of invalid) {
      for (const id of ids) expect(await send(route, undefined, undefined, String(id)), route.path + id).toBe(404);
    }
    await f.exec('CREATE TABLE public.store_order_fulfillment_assignment (order_id int, root_order_id int);' +
      'INSERT INTO public.store_order_fulfillment_assignment VALUES (99,11)');
    try { expect(await send(platform)).toBe(404); }
    finally { await f.exec('DROP TABLE public.store_order_fulfillment_assignment'); }
    expect(await audits()).toEqual([]);
  });

  it('annotates an explicitly owned child and its application only, leaving parent and sibling untouched', async () => {
    for (const route of [{ ...supplierOrder, id: 19 }, { ...supplierRefund, id: 112 }]) {
      const remark = route.role === order ? '📦'.repeat(512) : '清'.repeat(255);
      expect(await send(route, JSON.stringify({ remark }))).toBe(200);
      changed(route, remark);
    }
    expect(await audits()).toMatchObject([{ oid: 19, changeType: 'admin_order_remark' }, { oid: 19, changeType: 'admin_refund_remark' }]);
  });

  it('requires the verbatim current detail remark to replace non-empty text and rejects stale replays', async () => {
    for (const route of cases) {
      expect(await send(route)).toBe(200);
      changed(route, 'private-note');
      // Desktop refund/detail does not expose this field. The authenticated
      // mobile projection includes the internal application and order IDs.
      const url = route === platform ? '/api/admin/refund_order/list?limit=50'
        : route === supplierRefund ? '/adminapi/supplier/refund/detail/102' : '/adminapi/supplier/order/info/12';
      const response = await f.request(url, route.role);
      type Detail = { id: number; remark: string; store_order_id?: number };
      const observed = await response.json<{ status: number; data: Detail[] | Detail }>();
      expect(observed.status, url).toBe(200);
      const detail = Array.isArray(observed.data) ? observed.data.find(row => row.id === route.id)! : observed.data;
      expect(detail).toMatchObject({ id: route.id, remark: 'private-note' });
      if (route.role === refund) expect(detail.store_order_id).toBe(route.oid);
      const remark = 'private-replacement';
      for (const expected_remark of [undefined, '', 'private-note ']) {
        expect(await send(route, JSON.stringify({ remark, expected_remark }))).toBe(409);
      }
      const replacement = JSON.stringify({ remark, expected_remark: detail.remark });
      expect(await send(route, replacement)).toBe(200);
      changed(route, remark);
      expect(await send(route, replacement)).toBe(200);
      expect(await send(route)).toBe(409);
    }
    expect(await audits()).toHaveLength(cases.length * 2);
  });

  it('accepts duplicate submissions once and never silently replaces a competing edit', async () => {
    for (const route of cases) {
      const repeats = await Promise.all([send(route), send(route)]);
      expect(repeats).toEqual([200, 200]);
      const attempts = ['private-left', 'private-right'];
      const results = await Promise.all(attempts.map(remark => send(route, JSON.stringify({ remark, expected_remark: 'private-note' }))));
      expect([...results].sort()).toEqual([200, 409]);
      changed(route, attempts[results.indexOf(200)]);
    }
    expect(await audits()).toHaveLength(6);
  });

  it('checks live permission after middleware authentication, including an otherwise idempotent repeat', async () => {
    for (const route of cases) {
      expect(await send(route)).toBe(200);
      changed(route, 'private-note');
      const roleId = route.role === order ? 8100 : 8101;
      const db = new Proxy(f.db, { get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver);
        return async (...args: Parameters<typeof f.db.transaction>) => {
          await f.db.update(systemRole).set({ rules: viewer }).where(eq(systemRole.id, roleId));
          return f.db.transaction(...args);
        };
      } });
      session.mockReturnValueOnce({ ...f.session, container: { ...f.session.container, db } });
      try { expect(await send(route)).toBe(ApiErrorCode.ERR_AUTH); }
      finally { await f.db.update(systemRole).set({ rules: route.role }).where(eq(systemRole.id, roleId)); }
    }
    expect(await audits()).toHaveLength(3);
  });

  it('never authors buyer, payment, amount, ownership, state, visibility or delivery columns', async () => {
    await f.exec("CREATE FUNCTION forbid_other_updates() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'wrong columns'; END$$;" +
      'CREATE TRIGGER only_remark BEFORE UPDATE OF mark, uid, supplier_id, store_id, pay_price, paid, refund_status, status, ' +
      'delivery_id, is_del, is_system_del ON store_order FOR EACH ROW EXECUTE FUNCTION forbid_other_updates();' +
      'CREATE TRIGGER only_remark BEFORE UPDATE OF uid, store_order_id, supplier_id, store_id, refund_type, refunded_price, refund_price,' +
      ' refund_explain, is_cancel, is_del ON store_order_refund FOR EACH ROW EXECUTE FUNCTION forbid_other_updates()');
    try {
      for (const route of cases) {
        expect(await send(route)).toBe(200);
        changed(route, 'private-note');
      }
    } finally {
      await f.exec('DROP TRIGGER only_remark ON store_order; DROP TRIGGER only_remark ON store_order_refund; DROP FUNCTION forbid_other_updates()');
    }
    expect(await audits()).toHaveLength(3);
  });

  it('rolls back a suppressed audit, a lock error, or deferred tampering of the order, claim, cart, audit or role', async () => {
    const probes: [string, string, number][] = [
      ['BEFORE', 'RETURN NULL;', 409],
      ['BEFORE', "RAISE EXCEPTION 'private-lock' USING ERRCODE='55P03';", 409],
      ['DEFERRED', "UPDATE store_order SET virtual_info='private-change' WHERE id=NEW.oid;", 409],
      ['DEFERRED', "UPDATE store_order_status SET change_message='private-tampered' WHERE id=NEW.id;", 409],
      ['DEFERRED', 'UPDATE store_order_cart_info SET settle_price=settle_price+0.01 WHERE oid=NEW.oid;', 409],
      ['DEFERRED', "UPDATE system_role SET rules='order.view,refund.view' WHERE id IN (8100,8101);", ApiErrorCode.ERR_AUTH],
      ['DEFERRED', 'UPDATE store_order SET pay_price=1 WHERE id=18;', 409],
      ['DEFERRED', 'UPDATE store_order_refund SET refunded_price=1 WHERE store_order_id=NEW.oid;', 409],
    ];
    for (const [timing, statement, status] of probes) {
      const when = timing === 'BEFORE' ? 'TRIGGER audit_probe BEFORE INSERT ON store_order_status'
        : 'CONSTRAINT TRIGGER audit_probe AFTER INSERT ON store_order_status DEFERRABLE INITIALLY DEFERRED';
      await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + statement +
        ' RETURN NEW; END$$; CREATE ' + when + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
      try {
        const subjects = statement.includes('WHERE id=18') ? [{ ...supplierOrder, id: 19 }, { ...supplierRefund, id: 112 }] : cases;
        for (const route of subjects) {
          if (route.role === order && statement.includes('store_order_refund')) continue;
          expect(await send(route), statement).toBe(status);
          expect(await audits()).toEqual([]);
        }
      } finally { await f.exec('DROP TRIGGER audit_probe ON store_order_status; DROP FUNCTION interfere()'); }
    }
  });

});
