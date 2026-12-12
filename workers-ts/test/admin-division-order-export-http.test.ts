import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/export/divisionOrderExport', list = '/adminapi/agent/division/order/list';
const view = 'division.view', action = 'division.export', grant = view + ',' + action;
const other = 'division.manage,division.export', unbound = grant + ',bill.view', root = 'order.view';
const numeric = view + ',7721', manager = 'division.manage,commission.export,division_statistics.view';
const first = Date.parse('2026-10-31T00:00:00+08:00') / 1000;
type Manifest = {
  count: number; export: Record<string, string>[]; filekey: string[]; header: string[];
  snapshot: string; has_more: boolean; csv_bytes: number;
};

describe('division order export follows the currently bound division, including unpaid orders', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const state = () => f.db.select().from(storeOrder).orderBy(storeOrder.id);
  let initial: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external I/O'));
    f = await adminLegacyHttp([storeOrder], [grant, other, unbound, root, numeric, manager, action, view]);
    session.mockReturnValue(f.session);
    await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8100));
    await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8101));
    await f.db.update(systemAdmin).set({ level: 0 }).where(eq(systemAdmin.id, 8103));
    await f.db.insert(systemMenus).values({ id: 7721, apiUrl: path, methods: 'GET', authType: 2, uniqueAuth: action });
    const common = { uid: 101, divisionId: 7, divisionAgentId: 71, divisionStaffId: 711, paid: 1,
      payPrice: '99.00', divisionBrokerage: '0.10', divisionAgentBrokerage: '0.20', divisionStaffBrokerage: '0.03',
      userPhone: '13800000011', realName: 'private-name', userAddress: 'private-address', virtualInfo: 'private-goods' };
    await f.db.insert(storeOrder).values([
      { ...common, id: 11, orderId: '　=甲%_"', addTime: first },
      { ...common, id: 12, orderId: 'unpaid', paid: 0, divisionAgentId: 72, userPhone: '13900000022', addTime: first + 86399 },
      { ...common, id: 13, orderId: 'refund', isDel: 1, refundStatus: 2, addTime: first + 86400 },
      { ...common, id: 14, orderId: 'other', divisionId: 8, divisionAgentId: 81, addTime: first },
      { ...common, id: 15, orderId: 'private-parent', pid: -1, addTime: first },
      { ...common, id: 16, orderId: 'private-child', pid: 15, addTime: first },
      { ...common, id: 17, orderId: 'private-platform', divisionId: 0, addTime: first },
      { ...common, id: 18, orderId: 'large', divisionId: 8, divisionBrokerage: '9999999999.99', addTime: first },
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

  async function read(query = '', role: string | null = grant, headers?: Record<string, string>) {
    const res = await f.request(path + query, role, 'GET', undefined, headers);
    expect(res.headers.get('cache-control')).toContain('private, no-store');
    const result = await res.json<{ status: number; data: Manifest | null }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/private-|13800000011|13900000022|uid|user_phone|real_name|user_address|transaction_id/);
    return result;
  }
  async function data(query = '', role = grant) {
    const result = await read(query, role);
    expect(result.status, query).toBe(200);
    return result.data!;
  }

  it('requires division view and export separately, even for a manager, statistical reader or copied menu', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(action);
    expect(requiredAdminPermission('POST', path)).toBeNull();
    for (const role of [null, 'customer', manager, numeric, view, action]) {
      expect((await read('', role)).status).toBe(role === null ? ApiErrorCode.ERR_LOGIN
        : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    }
    const head = await f.request(path, grant, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), grant)).status).toBe(404);
    expect(await (await f.request(path, grant, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
  });

  it('matches the actual order reader for both divisions, an unbound administrator and a super administrator', async () => {
    for (const [role, query] of [[grant, ''], [other, '?division_id=7'], [unbound, '?division_id=8'],
      [grant, '?division_id=8'], [root, ''], [root, '?division_id=8'], [grant, '?division_agent_id=71']]) {
      const current = await (await f.request(list + query, role)).json<{
        status: number; data: { list: { orderId: string }[]; count: number };
      }>();
      expect(current.status).toBe(200);
      const result = await data(query, role);
      expect(result.count).toBe(current.data.count);
      expect(result.export.map(row => row.order_id.replace(/^'/, ''))).toEqual(current.data.list.map(row => row.orderId));
    }
    expect((await data('?division_id=8')).export).toMatchObject([
      { order_id: 'refund', division_id: '7' }, { order_id: 'unpaid', paid_type: '未支付' },
      { order_id: "'　=甲%_\"", pay_price: '99.00', division_id: '7', division_agent_id: '71', division_staff_id: '711',
        division_brokerage: '0.10', division_agent_brokerage: '0.20', division_staff_brokerage: '0.03',
        commission_total: '0.33', paid_type: '已支付', add_time: '2026/10/31 00:00' },
    ]);
    expect((await data('', other)).export).toMatchObject([
      { order_id: 'large', commission_total: '10000000000.22' }, { order_id: 'other' },
    ]);
    expect((await data('?division_id=7', unbound)).count).toBe(0);
    expect((await data('', root)).count).toBe(5);
  });

  it('combines inclusive Shanghai dates, agent ID and literal search without exporting the matched phone or name', async () => {
    const time = 'time=2026-10-31+-+2026-10-31';
    expect((await data('?' + time)).export.map(row => row.order_id)).toEqual(['unpaid', "'　=甲%_\""]);
    for (const filter of ['agent_id=72', 'keyword=13900000022', 'keyword=unpaid', 'real_name=private-name&division_agent_id=72']) {
      expect((await data('?' + time + '&' + filter)).export).toMatchObject([{ order_id: 'unpaid' }]);
    }
    expect((await data('?field_key=%25_')).count).toBe(1);
    expect((await data('?keyword=other')).count).toBe(0);
    expect((await data('?agent_id=81')).count).toBe(0);
    for (const bad of ['?uid=101', '?agent_id=72&division_agent_id=72', '?keyword=x&real_name=y', '?agent_id=01',
      '?division_id=7&division_%69d=8', '?time=2026-02-29+-+2026-03-01', '?time=2025-01-01+-+2026-02-01',
      '?division_id=2147483648', '?keyword=%ff', '?limit=1001', '?page=2', '?keyword=' + 'a'.repeat(81)]) {
      expect((await read(bad)).status, bad).toBe(400);
    }
    expect((await read('', grant, { 'content-length': '4' })).status).toBe(400);
  });

  it('binds snapshots to the administrator and scope and detects changes beyond the selected page', async () => {
    const start = await data('?limit=2'), query = '?limit=2&page=2&snapshot=' + start.snapshot;
    expect(start.has_more).toBe(true);
    const next = await data(query);
    expect(next).toMatchObject({ count: 3, has_more: false, snapshot: start.snapshot });
    const csv = '\ufeff' + [start.header, ...[...start.export, ...next.export].map(row => start.filekey.map(key => row[key]))]
      .map(line => line.map(value => '"' + value.replaceAll('"', '""') + '"').join(',') + '\r\n').join('');
    expect(new TextEncoder().encode(csv).byteLength).toBe(start.csv_bytes);
    expect((await read(query, root)).status).toBe(400);
    await f.db.update(storeOrder).set({ divisionBrokerage: '2.00' }).where(eq(storeOrder.id, 13));
    try { expect((await read(query)).status).toBe(400); }
    finally { await f.db.update(storeOrder).set({ divisionBrokerage: '0.10' }).where(eq(storeOrder.id, 13)); }
    const fresh = await data('?limit=1');
    await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8100));
    try { expect((await read('?limit=1&page=2&snapshot=' + fresh.snapshot)).status).toBe(400); }
    finally { await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8100)); }
  });

  it('rechecks changed bindings and revoked view or export grants after middleware admission', async () => {
    for (const change of ['move', 'promote', view, action]) {
      const db = new Proxy(f.db, {
        get(target, key, receiver) {
          if (key !== 'transaction') return Reflect.get(target, key, receiver);
          return async (...args: Parameters<typeof f.db.transaction>) => {
            if (change === 'move' || change === 'promote') {
              await f.db.update(systemAdmin).set(change === 'move' ? { divisionId: 8 } : { level: 0 }).where(eq(systemAdmin.id, 8100));
            } else await f.db.update(systemRole).set({ rules: change }).where(eq(systemRole.id, 8100));
            return f.db.transaction(...args);
          };
        },
      });
      session.mockReturnValueOnce({ ...f.session, container: { ...f.session.container, db } });
      try { expect((await read()).status, change).toBe(ApiErrorCode.ERR_AUTH); }
      finally {
        await f.db.update(systemAdmin).set({ level: 1, divisionId: 7 }).where(eq(systemAdmin.id, 8100));
        await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
      }
    }
    expect(session).toHaveBeenCalledTimes(4);
  });
});
