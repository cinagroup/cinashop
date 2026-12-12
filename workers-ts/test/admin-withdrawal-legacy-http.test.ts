import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { WITHDRAWAL_EFFECTS_SQL } from '@/migrations/withdrawalEffects';
import {
  capitalFlow, orderNotificationDelivery, storeOrderOutbox, systemAttachment, systemConfig, systemLog,
  systemMenus, user, userBrokerage, userExtract,
} from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/finance/extract';
const approve = base + '/adopt/', refuse = base + '/refuse/';
const read = 'extract.view', manage = 'extract.manage', other = 'supplier_extract.manage,commission.view,bill.view';
const oldMenus = [base, approve + '11', refuse + '12'].map((apiUrl, i) =>
  ({ id: 1_900_040_100 + i, authType: 2, methods: i === 0 ? 'GET' : 'PUT', apiUrl }));
const numeric = oldMenus.map(row => row.id).join(',');
const start = Date.parse('2026-09-22T00:00+08:00') / 1000;
const reason = JSON.stringify({ fail_msg: '资料需复核' });

describe('legacy platform withdrawal directory and manual decisions', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([user, userBrokerage, userExtract, systemConfig, systemAttachment,
      systemLog, capitalFlow, storeOrderOutbox, orderNotificationDelivery], [read, manage, other, numeric]);
    session.mockReturnValue(f.session);
    await f.exec(WITHDRAWAL_EFFECTS_SQL);
    await f.exec(`CREATE UNIQUE INDEX fixture_withdrawal_outbox ON store_order_outbox(event_key);
      ALTER TABLE system_log ADD CONSTRAINT fixture_withdrawal_audit CHECK (action NOT LIKE '%id=15;%');`);
    await f.db.insert(systemMenus).values(oldMenus);
  }, 30000);
  beforeEach(async () => {
    session.mockClear();
    f.session.close.mockClear();
    await f.exec('TRUNCATE "user",user_brokerage,user_extract,system_config,capital_flow,store_order_outbox,system_log');
    await f.db.insert(user).values({ uid: 7, nickname: '申请用户', brokeragePrice: '10.00' });
    await f.db.insert(systemConfig).values({ menuName: 'brokerage_type', value: '1' });
    await f.db.insert(userExtract).values([
      { id: 10, uid: 7, extractType: 'bank', extractPrice: '7.00', extractFee: '0.50', status: 1, addTime: start },
      ...[11, 12, 13, 14, 15].map(id => ({ id, uid: 7, status: 0, extractType: id === 13 ? 'weixin' : 'bank',
        extractPrice: '2.10', extractFee: '0.20', addTime: start + id * 60, qrcodeUrl: '/private-hidden.png' })),
      { id: 16, uid: 77, status: -1, extractType: 'bank', extractPrice: '8.00', addTime: start + 86400 },
    ]);
    await f.db.insert(userBrokerage).values([
      ...[11, 12, 13, 15].map(id => ({ uid: 7, pm: 0, linkId: String(id), number: '2.30', type: 'extract', status: 0 })),
      { uid: 7, pm: 1, number: '13.01', type: 'income', status: 1, addTime: start },
      { uid: 7, pm: 1, number: '100.00', type: 'refund', status: 1, addTime: start },
    ]);
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function snapshot() {
    return {
      accounts: await f.db.select().from(user),
      ledger: await f.db.select().from(userBrokerage).orderBy(userBrokerage.id),
      requests: await f.db.select().from(userExtract).orderBy(userExtract.id),
      events: await f.db.select().from(storeOrderOutbox), capital: await f.db.select().from(capitalFlow),
      logs: await f.db.select().from(systemLog),
    };
  }
  async function call(path: string, role: string | null, body?: string, headers?: Record<string, string>) {
    const response = await f.request(path, role, body === undefined ? 'GET' : 'PUT', body, headers);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    return response.json();
  }

  it('preserves status-independent sums, separate brokerage scope and inclusive Shanghai end rules', async () => {
    const before = await snapshot();
    const scope = `?start=${start}&stop=${start}&status=-1&extract_type=bank`;
    const result = await call(base + scope, read);
    expect(result).toMatchObject({ status: 200, data: { count: 1, period: { rule: 'equal-plus-day' },
      list: [{ id: 16, uid: 77, nickname: '', status: -1, revision: expect.stringMatching(/^[a-f0-9]{64}$/) }],
      statistics: { price: '9.20', priced: '7.50', brokerage_count: '13.01', brokerage_not: '5.51' },
    } });
    expect(await call('/adminapi/extract/directory' + scope, read)).toEqual(result);
    const wx = await call(base + '?extract_type=wx&keyword=申请%25', manage);
    expect(wx).toMatchObject({ status: 200, data: { count: 1, list: [{ id: 13, gross_amount: '2.30',
      media_available: false }], statistics: { price: '2.30', priced: '0.00', brokerage_count: '13.01' } } });
    expect(JSON.stringify(wx)).not.toContain('private-hidden');
    expect(await snapshot()).toEqual(before);
  });

  it('admits only extract grants and never turns numeric API tuples into financial permissions', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base)).toBe(read);
    for (const path of [approve + '11', refuse + '12']) expect(requiredAdminPermission('PUT', path)).toBe(manage);
    for (const denied of [null, 'customer', other, numeric]) {
      const status = denied === null ? ApiErrorCode.ERR_LOGIN : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect(await call(base, denied)).toMatchObject({ status, data: null });
      expect(await (await f.request(base, denied, 'HEAD')).text()).toBe('');
      expect(await call(approve + '11', denied, '{}')).toMatchObject({ status, data: null });
      expect(await call(refuse + '12', denied, reason)).toMatchObject({ status, data: null });
    }
    expect(await call(approve + '11', read, '{}')).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    expect(await call(refuse + '12', read, reason)).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    expect(session).not.toHaveBeenCalled();
    expect(await (await f.request(base, manage, 'HEAD')).text()).toBe('');
    expect(session).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid filters, mixed outcome fields, duplicate keys, forged amounts and noncanonical targets', async () => {
    const before = await snapshot();
    for (const query of ['limit=100', 'page=1001', 'status=2', 'status=1&status=0', 'start=60', 'uid=7', 'extract_type=foo']) {
      expect(await call(base + '?' + query, read)).toMatchObject({ status: 400, data: null });
    }
    for (const body of ['{"status":-1}', '{"status":1,"status":1}', '{"extract_price":"2.10"}', reason, '[]', ' '.repeat(2049)]) {
      expect(await call(approve + '11', manage, body)).toMatchObject({ status: 400, data: null });
    }
    for (const body of ['{}', '{"fail_msg":" "}', '{"status":1,"fail_msg":"x"}', '{"fail_msg":"x","uid":7}']) {
      expect(await call(refuse + '12', manage, body)).toMatchObject({ status: 400, data: null });
    }
    for (const id of ['0', '011', '2147483648', '11?uid=7', '%311']) {
      expect(await call(approve + id, manage, '{}')).toMatchObject({ status: 400, data: null });
    }
    expect(await call(approve + '11', manage, '{}', { 'Content-Type': 'text/plain' })).toMatchObject({ status: 400 });
    expect(await snapshot()).toEqual(before);
  });

  it('approves a verified manual debit once, records only the net outflow, and refuses outcome reversal', async () => {
    expect(await call(approve + '11', manage, '{"status":1}')).toEqual({ status: 200, msg: '已通过', data: null });
    const first = await snapshot();
    expect(first.accounts[0].brokeragePrice).toBe('10.00');
    expect(first.ledger.find(row => row.linkId === '11')).toMatchObject({ status: 1, number: '2.30', pm: 0 });
    expect(first.capital).toMatchObject([{ price: '-2.10', orderId: 'withdrawal:11' }]);
    expect(first.events).toMatchObject([{ eventType: 'withdrawal.approved.notice', aggregateId: 11 }]);
    expect(first.logs).toMatchObject([{ adminId: 8101, method: 'PUT', path: approve + ':id' }]);
    expect(await call(approve + '11', manage, '{}')).toMatchObject({ status: 200 });
    expect(await call(refuse + '11', manage, reason)).toMatchObject({ status: 400 });
    expect(await snapshot()).toEqual(first);
  });

  it('restores gross commission once on rejection and rejects a different reason on replay', async () => {
    expect(await call(refuse + '12', manage, reason)).toEqual({ status: 200, msg: '已拒绝', data: null });
    const first = await snapshot();
    expect(first.accounts[0].brokeragePrice).toBe('12.30');
    expect(first.ledger.filter(row => row.type === 'extract_fail')).toMatchObject([{ linkId: '12', pm: 1, number: '2.30' }]);
    expect(first.capital).toEqual([]);
    expect(first.events).toMatchObject([{ eventType: 'withdrawal.refused.notice', aggregateId: 12 }]);
    expect(first.logs).toHaveLength(1);
    expect(JSON.stringify(first.logs)).not.toContain('资料需复核');
    expect(await call(refuse + '12', manage, reason)).toMatchObject({ status: 200 });
    expect(await call(refuse + '12', manage, '{"fail_msg":"其他"}')).toMatchObject({ status: 400 });
    expect(await snapshot()).toEqual(first);
  });

  it('requires a single explicit manual WeChat mode and a matching ledger entry', async () => {
    const before = await snapshot();
    for (const value of ['1', 'invalid', '']) {
      await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.menuName, 'brokerage_type'));
      expect(await call(approve + '13', manage, '{}')).toMatchObject({ status: 400, data: null });
    }
    await f.db.delete(systemConfig);
    expect(await call(approve + '13', manage, '{}')).toMatchObject({ status: 400, data: null });
    await f.db.insert(systemConfig).values([{ menuName: 'brokerage_type', value: '0' }, { menuName: 'brokerage_type', value: '1' }]);
    expect(await call(approve + '13', manage, '{}')).toMatchObject({ status: 400, data: null });
    expect(await call(approve + '14', manage, '{}')).toMatchObject({ status: 400, data: null });
    expect(await snapshot()).toEqual(before);
    await f.db.delete(systemConfig).where(eq(systemConfig.value, '1'));
    expect(await call(approve + '13', manage, '{}')).toMatchObject({ status: 200 });
  });

  it('can lock the mode using only the documented Admin privileges on the configuration table', async () => {
    expect(runtimeBusinessPrivilegePlan('admin').tables.system_config).toEqual(expect.arrayContaining(['SELECT', 'UPDATE']));
    expect(runtimeBusinessPrivilegePlan('app').tables.system_config).not.toContain('UPDATE');
    await f.exec('CREATE ROLE fixture_withdrawal_role NOLOGIN; GRANT SELECT, UPDATE ON system_config TO fixture_withdrawal_role');
    await f.db.transaction(async tx => {
      await tx.execute(sql`SET LOCAL ROLE fixture_withdrawal_role`);
      const rows = await tx.select({ value: systemConfig.value }).from(systemConfig)
        .where(eq(systemConfig.menuName, 'brokerage_type')).limit(2).for('share');
      expect(rows).toEqual([{ value: '1' }]);
    });
  });

  it('rolls back the decision, account, debit, outbox and capital writes if the audit fails', async () => {
    const before = await snapshot();
    for (const [path, body] of [[approve, '{}'], [refuse, reason]]) {
      expect(await call(path + '15', manage, body)).toMatchObject({ status: 500, data: null });
      expect(await snapshot()).toEqual(before);
    }
  });
});
