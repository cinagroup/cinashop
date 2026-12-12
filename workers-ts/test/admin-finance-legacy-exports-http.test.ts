import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderInvoice, systemMenus, systemRole, user, userBrokerage, userExtract, userRecharge } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const recharge = '/adminapi/export/userRecharge', commission = '/adminapi/export/userCommission', invoices = '/adminapi/export/invoiceExport';
const grants = [
  [recharge, 'recharge_order.view', 'recharge_order.export'],
  [commission, 'commission.view', 'commission.export'],
  [invoices, 'invoice.view', 'invoice.export'],
];
const reader = grants.map(([, v]) => v).join(',');
const exporter = grants.map(([, v, e]) => v + ',' + e).join(',');
const exporter2 = exporter + ',bill.view';
const manager = reader + ',invoice.manage,recharge_order.refund,bill.export,integral_log.export';
const menus = grants.map(([apiUrl, , uniqueAuth], i) => ({ id: 7800 + i, authType: 2, apiUrl, methods: 'GET', uniqueAuth }));
const numeric = reader + ',' + menus.map(menu => menu.id).join(',');
const minute = Date.parse('2026-11-12T14:30:00+08:00') / 1000;
const time = 'start_time=2026-11-12+14:30&end_time=2026-11-12+14:30';
type Manifest = {
  header: string[]; filekey: string[]; export: Record<string, string>[]; filename: string;
  count: number; page: number; limit: number; has_more: boolean; snapshot: string;
  csv_bytes: number; max_rows: number; max_bytes: number; timezone: string;
};

function csv(data: Manifest) {
  return '\ufeff' + [data.header, ...data.export.map(row => data.filekey.map(key => row[key]))]
    .map(line => line.map(value => '"' + value.replaceAll('"', '""') + '"').join(',') + '\r\n').join('');
}

describe('explicit platform financial export permissions and bounded CSV manifests', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  async function state() {
    return {
      users: await f.db.select().from(user).orderBy(user.uid),
      recharges: await f.db.select().from(userRecharge).orderBy(userRecharge.id),
      commissions: await f.db.select().from(userBrokerage).orderBy(userBrokerage.id),
      extracts: await f.db.select().from(userExtract).orderBy(userExtract.id),
      invoices: await f.db.select().from(storeOrderInvoice).orderBy(storeOrderInvoice.id),
      orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
    };
  }
  let initial: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider or payment calls'));
    f = await adminLegacyHttp([user, userRecharge, userBrokerage, userExtract, storeOrder, storeOrderInvoice],
      [exporter, exporter2, reader, manager, numeric, ...grants.flatMap(([, view, exp]) => [view, exp, view + ',' + exp])]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(user).values([
      { uid: 11, nickname: '　=甲%_"', phone: '13800000011', realName: 'private-name', account: 'private-account',
        nowMoney: '10.05', brokeragePrice: '0.01' },
      { uid: 12, nickname: '+乙', nowMoney: '99.80', brokeragePrice: '9999999999.99' },
      { uid: 13, nickname: '\t无流水', nowMoney: '1.00', brokeragePrice: '0.00' },
    ]);
    await f.db.insert(userRecharge).values([
      { id: 1, uid: 11, orderId: '=订单1', price: '2.10', givePrice: '0.90', refundPrice: '1.00', paid: 1,
        rechargeType: 'routine', addTime: minute + 59, payTime: minute + 60, tradeNo: 'private-trade', authCode: 'private-auth' },
      { id: 2, uid: 12, orderId: '订单2', price: '9999999999.99', paid: 0, rechargeType: 'weixin', addTime: minute },
      { id: 3, uid: 999, orderId: '订单3', paid: 7, rechargeType: 'private-unknown', addTime: minute + 60 },
    ]);
    await f.db.insert(userBrokerage).values([
      { id: 10, uid: 11, addTime: minute + 59 }, { id: 11, uid: 11, addTime: minute },
      { id: 12, uid: 12, addTime: minute + 60 },
    ]);
    await f.db.insert(userExtract).values([
      { id: 1, uid: 11, extractPrice: '1.00', extractFee: '0.01', status: 0, bankCode: 'private-bank' },
      { id: 2, uid: 11, extractPrice: '2.10', extractFee: '0.23', status: 1 },
      { id: 3, uid: 11, extractPrice: '100.00', extractFee: '2.00', status: -1 },
      { id: 4, uid: 12, extractPrice: '0.02', status: 1 },
    ]);
    await f.db.insert(storeOrder).values([
      { id: 101, uid: 11, orderId: '  @订单', payPrice: '26.90', paid: 1, addTime: minute, refundStatus: 1 },
      { id: 102, uid: 12, orderId: '订单B', payPrice: '3.30', paid: 1, addTime: minute + 60, status: 3 },
    ]);
    await f.db.insert(storeOrderInvoice).values([
      { id: 21, orderId: 101, uid: 11, invoiceId: 991, isPay: 1, isInvoice: 1, headerType: 2, name: '-公式"抬头',
        addTime: minute, cardNumber: 'private-card', email: 'private-email', dutyNumber: 'private-tax', invoiceAmount: '0.00' },
      { id: 22, orderId: 102, uid: 12, isPay: 1, isInvoice: -1, type: 2, name: '样本', addTime: minute + 60 },
      { id: 23, orderId: 999, uid: 12, isPay: 1, isInvoice: 2, type: 8, name: '孤立申请', addTime: minute + 120 },
      { id: 24, orderId: 102, uid: 12, isPay: 0, name: 'private-unpaid' },
      { id: 25, orderId: 101, uid: 11, isPay: 1, isDel: 1, name: 'private-deleted' },
    ]);
    initial = await state();
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(await state()).toEqual(initial);
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call(path: string, rules: string | null = exporter, headers?: Record<string, string>) {
    const response = await f.request(path, rules, 'GET', undefined, headers);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result = await response.json<{ status: number; data: Manifest | null; msg: string }>();
    expect(JSON.stringify(result)).not.toMatch(/private-|13800000011|card_number|drawer_phone|trade_no/);
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }
  async function successful(path: string, role = exporter) {
    const result = await call(path, role);
    expect(result.status, path + ' ' + result.msg).toBe(200);
    const data = result.data!;
    expect(data.snapshot).toMatch(/^[a-f0-9]{64}$/);
    expect(data.timezone).toBe('Asia/Shanghai');
    expect(data.max_bytes).toBe(16 * 1024 * 1024);
    expect(data.header.length).toBe(data.filekey.length);
    for (const row of data.export) {
      expect(Object.keys(row)).toEqual(data.filekey);
      expect(Object.values(row).every(cell => typeof cell === 'string')).toBe(true);
    }
    if (data.export.length === data.count) expect(data.csv_bytes).toBe(new TextEncoder().encode(csv(data)).byteLength);
    return data;
  }

  it('requires each dedicated export action and its matching view grant, without extending numeric menus', async () => {
    for (const [path, view, exp] of grants) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(exp);
      expect(requiredAdminPermission('POST', path)).toBeNull();
      for (const role of [null, 'customer', reader, manager, numeric, view, exp]) {
        expect((await call(path, role)).status, path + String(role)).toBe(role === null ? ApiErrorCode.ERR_LOGIN
          : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
      }
      await successful(path, view + ',' + exp);
      const head = await f.request(path, exporter, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('no-store');
      expect(await head.text()).toBe('');
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), exporter)).status).toBe(404);
      expect(await (await f.request(path, exporter, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
    }
  });

  it('exports the recharge list including unpaid orders, orphan users and anomalous states without a payment payload', async () => {
    const whole = await successful(recharge);
    expect(whole).toMatchObject({ count: 3, page: 1, limit: 1000, max_rows: 100000, has_more: false, export: [
      { id: '3', nickname: '', paid_type: '状态异常', recharge_type_label: '其他充值' },
      { id: '2', paid_type: '待付款', price: '9999999999.99', nickname: "'+乙", pay_time: '—' },
      { id: '1', order_id: "'=订单1", price: '2.10', give_price: '0.90', nickname: "'　=甲%_\"",
        paid_type: '已支付', recharge_type_label: '小程序充值', pay_time: '2026/11/12 14:31' },
    ] });
    for (const query of ['?keyword=13800000011', '?keyword=%25_', '?paid=1']) {
      expect((await successful(recharge + query)).export).toMatchObject([{ id: '1' }]);
    }
    expect((await successful(recharge + '?paid=0&' + time)).export).toMatchObject([{ id: '2' }]);
    expect((await successful(recharge + '?' + time)).count).toBe(2);
  });

  it('groups commission users once, includes pending and approved fees for all time and retains no-ledger users', async () => {
    const whole = await successful(commission);
    expect(whole.filekey).toEqual(['nickname', 'sum_number', 'now_money', 'brokerage_price', 'extract_price', 'time']);
    expect(whole.export).toEqual([
      { nickname: "'+乙", sum_number: '10000000000.01', now_money: '99.80', brokerage_price: '9999999999.99',
        extract_price: '0.02', time: '2026/11/12 14:31' },
      { nickname: "'　=甲%_\"", sum_number: '3.35', now_money: '10.05', brokerage_price: '0.01',
        extract_price: '3.34', time: '2026/11/12 14:30' },
      { nickname: "'\t无流水", sum_number: '0.00', now_money: '1.00', brokerage_price: '0.00', extract_price: '0.00', time: '—' },
    ]);
    for (const query of ['?' + time, '?price_min=0.01&price_max=0.01', '?keyword=private-account', '?keyword=%25_']) {
      expect((await successful(commission + query)).export).toEqual([whole.export[1]]);
    }
  });

  it('exports only the requested invoice page as the eight currentInvoicePageCsv fields, including missing orders', async () => {
    const page = await successful(invoices + '?page=2&limit=2');
    expect(page).toMatchObject({ page: 2, limit: 2, count: 1, has_more: false, max_rows: 2 });
    expect(csv(page)).toBe('\ufeff"订单号","订单金额","发票类型","发票抬头类型","发票抬头名称","下单时间","开票状态","订单状态"\r\n'
      + '"\'  @订单","26.90","电子普通发票","企业","\'-公式""抬头","2026/11/12 14:30","已开票","退款中"\r\n');
    const first = await successful(invoices + '?limit=2');
    expect(first.export).toMatchObject([
      { order_number: '', pay_price: '', add_time: '', type: '未知票种（8）', is_invoice: '历史异常状态（2）', order_status: '关联订单异常' },
      { order_number: '订单B', pay_price: '3.30', type: '纸质专用发票', header_type: '个人', is_invoice: '已拒绝', order_status: '已完成' },
    ]);
    expect((await successful(invoices + '?field=invoice_name&keyword=样本')).export).toEqual([first.export[1]]);
    expect((await successful(invoices + '?status=1&' + time)).export).toEqual(page.export);
  });

  it('ties all pages and exact quoted bytes to the same administrator, dataset, filters and page size', async () => {
    for (const path of [recharge, commission]) {
      const first = await successful(path + '?limit=2');
      expect(first).toMatchObject({ page: 1, count: 3, has_more: true });
      const cursor = '&snapshot=' + first.snapshot;
      const second = await successful(path + '?limit=2&page=2' + cursor);
      expect(second).toMatchObject({ page: 2, count: 3, snapshot: first.snapshot, csv_bytes: first.csv_bytes, has_more: false });
      const data = { ...first, export: [...first.export, ...second.export] };
      expect(csv(data)).toEqual(csv(await successful(path)));
      expect(new TextEncoder().encode(csv(data)).length).toBe(first.csv_bytes);
      for (const query of ['?page=2', '?page=2&limit=1' + cursor, '?page=2&limit=2&keyword=changed' + cursor,
        '?page=3&limit=2' + cursor, '?limit=2&snapshot=' + '0'.repeat(64)]) {
        expect((await call(path + query)).status, query).toBe(400);
      }
      expect((await call(path + '?limit=2&page=2' + cursor, exporter2)).status).toBe(400);
      expect((await call((path === commission ? recharge : commission) + '?limit=2&page=2' + cursor)).status).toBe(400);
    }
  });

  it('rejects drift or invalid amounts on other pages, including withdrawals outside the activity window', async () => {
    const a = await successful(recharge + '?limit=1'), b = await successful(commission + '?limit=1');
    try {
      await f.db.update(userRecharge).set({ givePrice: '0.91' }).where(eq(userRecharge.id, 1));
      await f.db.update(userExtract).set({ extractFee: '0.02' }).where(eq(userExtract.id, 1));
      for (const [path, snapshot] of [[recharge, a.snapshot], [commission, b.snapshot]]) {
        expect((await call(path + '?limit=1&page=2&snapshot=' + snapshot)).status).toBe(400);
      }
      await f.db.update(userRecharge).set({ givePrice: '-0.01' }).where(eq(userRecharge.id, 1));
      await f.db.update(user).set({ nowMoney: '-0.01' }).where(eq(user.uid, 13));
      for (const path of [recharge, commission]) expect((await call(path + '?limit=1')).status).toBe(400);
    } finally {
      await f.db.update(userRecharge).set({ givePrice: '0.90' }).where(eq(userRecharge.id, 1));
      await f.db.update(userExtract).set({ extractFee: '0.01' }).where(eq(userExtract.id, 1));
      await f.db.update(user).set({ nowMoney: '1.00' }).where(eq(user.uid, 13));
    }
  });

  it('refuses ambiguous parameters, cross-report filters and bodies instead of broadening an export', async () => {
    for (const [path] of grants) {
      expect((await call(path, exporter, { 'content-length': '2' })).status).toBe(400);
      expect((await successful(path + '?keyword=无匹配')).export).toEqual([]);
      for (const query of ['?keyword=%ff', '?keyword=%xx', '?keyword=%00', '?limit=1&l%69mit=2', '?page=0',
        '?start_time=2026-12-31', '?limit=1001', '?page=101&limit=1000', '?snapshot=bad', '?limit=01', '?uid=11']) {
        expect((await call(path + query)).status, query).toBe(400);
      }
    }
    for (const path of [recharge + '?price_min=1', recharge + '?paid=2', commission + '?paid=1',
      commission + '?price_min=1.01&price_max=1', invoices + '?snapshot=' + '0'.repeat(64), invoices + '?limit=101']) {
      expect((await call(path)).status, path).toBe(400);
    }
  });

  it('rechecks the permission pair in the business transaction after a grant is removed at the session boundary', async () => {
    for (const [path, view, exp] of grants) {
      for (const revoked of [view, exp]) {
        const db = new Proxy(f.db, {
          get(target, key, receiver) {
            if (key !== 'transaction') return Reflect.get(target, key, receiver);
            return async (...args: Parameters<typeof f.db.transaction>) => {
              const rules = exporter.split(',').filter(rule => rule !== revoked).join(',');
              await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
              return f.db.transaction(...args);
            };
          },
        });
        session.mockReturnValueOnce({ ...f.session, container: { ...f.session.container, db } });
        try { expect((await call(path)).status, path + revoked).toBe(ApiErrorCode.ERR_AUTH); }
        finally { await f.db.update(systemRole).set({ rules: exporter }).where(eq(systemRole.id, 8100)); }
      }
    }
    expect(session).toHaveBeenCalledTimes(6);
  });

  it('keeps the default 1000-row boundary and rejects oversized files before returning even a single page', async () => {
    try {
      await f.exec("INSERT INTO user_recharge(id,uid,order_id) SELECT n+100,11,repeat('📄',25)||n FROM generate_series(1,1001) n");
      const first = await successful(recharge);
      expect(first).toMatchObject({ count: 1004, limit: 1000, has_more: true });
      expect(first.export).toHaveLength(1000);
      const last = await successful(recharge + '?page=2&snapshot=' + first.snapshot);
      expect(last.export.map(row => row.id)).toEqual(['101', '3', '2', '1']);
      expect(last.has_more).toBe(false);
      await f.exec("UPDATE \"user\" SET nickname=repeat('账',60) WHERE uid=11");
      await f.exec("INSERT INTO user_recharge(id,uid,order_id) SELECT n+100,11,repeat('📄',25)||n FROM generate_series(1002,48000) n");
      expect(await call(recharge + '?limit=1')).toMatchObject({ status: 400, msg: expect.stringContaining('16MiB'), data: null });
      await f.exec("INSERT INTO user_recharge(id,uid,order_id) SELECT n+100,11,'large-'||n FROM generate_series(48001,100001) n");
      expect(await call(recharge + '?limit=1')).toMatchObject({ status: 400, msg: expect.stringContaining('100000行'), data: null });
    } finally {
      await f.exec('DELETE FROM user_recharge WHERE id>100');
      await f.db.update(user).set({ nickname: initial.users[0].nickname }).where(eq(user.uid, 11));
    }
  }, 40000);
});
