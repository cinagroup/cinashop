import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { authMiddleware } from '@/middleware/auth';
import { errorHandler } from '@/middleware/error';
import { adminUserWriteReplay, systemLog, systemMenus, systemRole, user, userBill, userMoney } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/user/', state = base + 'set_status/', adjust = base + 'update_other/';
const disable = state + '0/1', enable = state + '1/1', money = adjust + '1';
const modern = '/api/admin/user/update_other/1';
const view = 'user.view', manage = 'user.manage', other = 'label.manage,extract.manage,paid_membership.manage';
const menus = [disable, money].map((apiUrl, i) => ({ id: 1_900_040_760 + i, apiUrl, methods: 'PUT', authType: 2 }));
const numeric = menus.map(row => row.id).join(',');
const credit = { status: 1, number: '2.31', type: 1 }, debit = { status: 2, number: 5, type: 2 };
const secret = crypto.randomUUID(), password = crypto.randomUUID().slice(0, 32);

describe('desktop Admin user status and shared finance receipt', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const customer = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  let token: string;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([user, userBill, userMoney, systemLog, adminUserWriteReplay], [view, manage, other, numeric], secret);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(user).values([
      { uid: 1, pwd: password, nickname: 'private-customer', phone: '13800000001' },
      { uid: 2, status: 0 }, { uid: 3, isDel: 1 }, { uid: 4, deleteTime: new Date() }, { uid: 5, status: 9 },
      { uid: 6, nowMoney: '9999999999.99', integral: 2147483647 },
    ]);
    token = (await createToken(1, 'api', md5(password), secret)).token;
    customer.use('*', async (c, next) => { c.set('container', f.session.container); await next(); });
    customer.get('/guarded', authMiddleware({ force: true, readOnly: true }), c => c.json({ status: 200, uid: c.get('uid') }));
    customer.onError(errorHandler);
  }, 30000);
  beforeEach(async () => {
    session.mockClear(); f.session.close.mockClear();
    await f.db.delete(systemLog);
    await f.db.delete(adminUserWriteReplay);
    await f.db.delete(userMoney);
    await f.db.delete(userBill);
    await f.db.update(user).set({ status: 1, nowMoney: '1.20', integral: 3 }).where(eq(user.uid, 1));
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function access() {
    return (await customer.request('/guarded', { headers: { Authorization: 'Bearer ' + token } },
      { APP_KEY: secret, UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env)).json();
  }
  async function write(path: string, data?: unknown, key?: string, method = 'PUT', role: string | null = manage,
    extra?: Record<string, string>) {
    const result = await f.request(path, role, method, typeof data === 'string' ? data : JSON.stringify(data),
      { ...(key ? { 'Idempotency-Key': key } : {}), ...extra });
    expect(result.headers.get('cache-control')).toContain('private, no-store');
    const reply = await result.json();
    expect(JSON.stringify(reply)).not.toMatch(/private-|13800000001|INSERT |UPDATE |constraint/i);
    return reply;
  }
  async function snapshot() {
    return { accounts: await f.db.select().from(user).orderBy(user.uid),
      money: await f.db.select().from(userMoney).orderBy(userMoney.id),
      points: await f.db.select().from(userBill).orderBy(userBill.id),
      receipts: await f.db.select().from(adminUserWriteReplay).orderBy(adminUserWriteReplay.id),
      logs: await f.db.select().from(systemLog).orderBy(systemLog.id) };
  }

  it('prepares a target-only form without reading back balances, then reuses the exact PUT replay contract', async () => {
    const path = base + 'edit_other/1';
    const before = await snapshot();
    async function load() {
      const res = await f.request(path, manage);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      const result = await res.json() as { status: number; data: {
        title: string; action: string; method: string; headers: Record<string, string>;
        rules: { field: string; value: string | number; options?: {value: number}[] }[];
      } };
      expect(result.status).toBe(200);
      expect(JSON.stringify(result)).not.toMatch(/private-|13800000001|1\.20|balance|now_money|integral|pwd/);
      expect(Object.keys(result.data).sort()).toEqual(['action', 'headers', 'method', 'rules', 'title']);
      expect(result.data).toMatchObject({ method: 'PUT', action: 'user/update_other/1' });
      expect(result.data.headers['Idempotency-Key']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      return result.data;
    }
    const form = await load(), second = await load();
    expect(form.headers).not.toEqual(second.headers);
    expect(form.rules.slice(0, 2).map(rule => rule.options?.map(option => option.value))).toEqual([[1, 2], [1, 2]]);
    const fields = Object.fromEntries(form.rules.map(rule => [rule.field, rule.value]));
    expect(fields).toEqual({ status: 1, type: 1, number: '' });
    expect(await snapshot()).toEqual(before);
    const submit = (number: string) => write('/adminapi/' + form.action, { ...fields, number }, undefined, form.method, manage, form.headers);
    expect(await submit('')).toMatchObject({ status: 400, data: null });
    expect(await snapshot()).toEqual(before);
    expect(await submit('2.31')).toMatchObject({ status: 200, data: { balance: '3.51', idempotent: false } });
    expect(await submit('2.31')).toMatchObject({ status: 200, data: { idempotent: true } });
    expect(await submit('2.32')).not.toMatchObject({ status: 200 });
    expect(await write('/adminapi/' + second.action, { ...fields, type: 2, status: 2, number: '2' }, undefined,
      second.method, manage, second.headers)).toMatchObject({ status: 200, data: { kind: 'integral', balance: 1 } });
    const after = await snapshot();
    expect(after.money).toHaveLength(1); expect(after.points).toHaveLength(1);
    expect(after.receipts).toHaveLength(2); expect(after.logs).toHaveLength(2);
  });

  it('denies account targeting by query, deleted users and credentials without management', async () => {
    const path = base + 'edit_other/', before = await snapshot();
    for (const role of [null, 'customer', other, view]) {
      const denied = await f.request(path + '1', role);
      expect(denied.headers.get('cache-control')).toBe('private, no-store');
      expect(await denied.json()).toMatchObject({ status: role === null ? ApiErrorCode.ERR_LOGIN
        : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
    }
    for (const id of ['0', '01', '1?uid=2', '%31', '2147483648'])
      expect(await (await f.request(path + id, manage)).json()).toMatchObject({ status: 400, data: null });
    for (const id of ['3', '4', '7'])
      expect(await (await f.request(path + id, manage)).json()).toMatchObject({ status: 404, data: null });
    const head = await f.request(path + '1', manage, 'HEAD');
    expect(await head.text()).toBe('');
    expect(requiredAdminPermission('HEAD', path + '1')).toBe(manage);
    expect(requiredAdminPermission('PUT', path + '1')).toBeNull();
    expect(await snapshot()).toEqual(before);
  });

  it('preserves user.manage numeric grants and denies other identities without opening a write session', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set([view, manage]));
    const before = await snapshot();
    for (const path of [disable, money]) {
      expect(requiredAdminPermission('PUT', path)).toBe(manage);
      for (const denied of [null, 'customer', view, other]) {
        expect(await write(path, path === money ? credit : {}, crypto.randomUUID(), 'PUT', denied)).toMatchObject({
          status: denied === null ? ApiErrorCode.ERR_LOGIN : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH,
          data: null });
      }
    }
    expect(requiredAdminPermission('POST', money)).toBe(manage);
    expect(requiredAdminPermission('POST', base + 'update_other/:uid')).toBe(manage);
    expect(session).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it('updates only status and makes the ordinary user auth middleware reject a previously active JWT during the ban', async () => {
    const before = await snapshot();
    expect(await access()).toEqual({ status: 200, uid: 1 });
    expect(await write(disable, undefined, undefined, 'PUT', numeric)).toMatchObject({ status: 200, data: null });
    expect(await write(disable, {})).toMatchObject({ status: 200 });
    expect(await access()).toMatchObject({ status: ApiErrorCode.ERR_BANNED });
    const disabled = await snapshot();
    expect(disabled.accounts).toEqual([{ ...before.accounts[0], status: 0 }, ...before.accounts.slice(1)]);
    expect(disabled.logs).toHaveLength(1);
    expect(disabled.logs[0]).toMatchObject({ type: 'user_status', method: 'PUT' });
    expect(await write(enable)).toMatchObject({ status: 200 });
    expect(await access()).toEqual({ status: 200, uid: 1 });
    const after = await snapshot();
    expect(after.accounts).toEqual(before.accounts);
    expect(after.logs).toHaveLength(2);
    expect(after.receipts).toEqual([]);
    expect(JSON.stringify(after.logs)).not.toMatch(/private-|13800000001/);
  });

  it('reuses the same receipt from PUT to both modern POST mounts and rejects drift in amount, UID, direction or kind', async () => {
    const key = crypto.randomUUID();
    expect(await write(money, credit, key)).toMatchObject({ status: 200, data: {
      uid: 1, kind: 'money', balance: '3.51', applied: '2.31', ledger_id: expect.any(Number), idempotent: false } });
    const before = await snapshot();
    expect(before.money).toHaveLength(1);
    expect(before.money[0]).toMatchObject({ uid: 1, type: 'system_add', number: '2.31', balance: '3.51', pm: 1 });
    expect(before.receipts).toMatchObject([{ operation: 'finance', requestKey: key, moneyLedgerId: before.money[0].id,
      integralLedgerId: 0, userId: 1 }]);
    expect(before.logs).toMatchObject([{ type: 'admin_user_write', method: 'PUT', path: '/api/admin/user/write/finance/' + key }]);
    for (const path of [money, modern]) {
      expect(await write(path, { ...credit, number: 2.31 }, key.toUpperCase(), 'POST'))
        .toMatchObject({ status: 200, data: { uid: 1, idempotent: true } });
    }
    for (const method of ['PUT', 'POST']) {
      for (const body of [{ ...credit, number: '2.32' }, { ...credit, status: 2 }, debit]) {
        expect(await write(money, body, key, method)).toMatchObject({ status: 400, data: null });
      }
      expect(await write(adjust + '2', credit, key, method)).toMatchObject({ status: 400, data: null });
    }
    expect(await snapshot()).toEqual(before);
  });

  it('replays a modern POST via PUT across integral aliases and caps deductions at available funds', async () => {
    const key = crypto.randomUUID();
    expect(await write(money, debit, key, 'POST')).toMatchObject({ status: 200,
      data: { kind: 'integral', applied: -3, balance: 0, idempotent: false } });
    expect(await write(money, { ...debit, type: 0, number: '5' }, key)).toMatchObject({ status: 200, data: { idempotent: true } });
    expect(await write(money, { ...debit, type: 0, status: 1 }, crypto.randomUUID())).toMatchObject({ status: 200,
      data: { applied: 5, balance: 5 } });
    expect(await write(money, debit, key)).toMatchObject({ status: 200, data: { idempotent: true } });
    const deduction = { type: 1, status: 2, number: '35.01' };
    expect(await write(money, deduction, crypto.randomUUID())).toMatchObject({ status: 200,
      data: { balance: '0.00', applied: '-1.20' } });
    expect(await write(money, deduction, crypto.randomUUID())).toMatchObject({ status: 200,
      data: { balance: '0.00', ledger_id: 0 } });
    const after = await snapshot();
    expect(after.accounts[0]).toMatchObject({ integral: 5, nowMoney: '0.00' });
    expect(after.points).toMatchObject([
      { number: '3.00', balance: '0.00', eventKey: 'admin_system_sub_integral', type: 'system_sub', pm: 0 },
      { number: '5.00', balance: '5.00', eventKey: 'admin_system_add_integral', type: 'system_add', pm: 1 },
    ]);
    expect(after.money).toMatchObject([{ type: 'system_sub', number: '1.20', pm: 0 }]);
    expect(after.logs.map(row => row.method)).toEqual(['POST', 'PUT', 'PUT', 'PUT']);
    expect(after.receipts.map(row => row.integralLedgerId)).toEqual([after.points[0].id, after.points[1].id, 0, 0]);
  });

  it('rejects malformed IDs, absent funding instructions, overflow, missing keys and unavailable targets', async () => {
    const before = await snapshot();
    for (const suffix of ['2/1', '%30/1', '1/01', '1/0', '0/5', '0/1?status=1']) {
      expect(await write(state + suffix)).toMatchObject({ status: 400 });
    }
    expect(await write(disable, { status: 1 })).toMatchObject({ status: 400 });
    for (const id of [3, 4, 999]) {
      expect(await write(state + '0/' + id)).toMatchObject({ status: 404 });
      expect(await write(adjust + id, credit, crypto.randomUUID())).toMatchObject({ status: 404 });
    }
    for (const suffix of ['01', '%31', '1?uid=2', '2147483648', '6']) {
      expect(await write(adjust + suffix, credit, crypto.randomUUID())).toMatchObject({ status: 400 });
    }
    expect(await write(adjust + '6', { ...debit, status: 1 }, crypto.randomUUID())).toMatchObject({ status: 400 });
    for (const key of [undefined, 'not-uuid']) expect(await write(money, credit, key)).toMatchObject({ status: 400 });
    for (const body of [{}, { type: 1, number: 1 }, { status: 1, number: 1 }, { type: 2, status: 1 },
      { ...credit, number: -1 }, { ...credit, type: 3 }, { ...credit, status: 0 }, { ...credit, number: '1.001' },
      { ...credit, uid: 2 }, { ...debit, number: '1.1' }, { ...debit, number: null },
      '{"type":1,"status":1,"status":2,"number":"1"}', { ...credit, number: '1'.repeat(1100) }]) {
      expect(await write(money, body, crypto.randomUUID())).toMatchObject({ status: 400, data: null });
    }
    expect(await write(money, credit, crypto.randomUUID(), 'PUT', manage, { 'content-type': 'text/plain' }))
      .toMatchObject({ status: 400 });
    expect(await snapshot()).toEqual(before);
  });

  it('rolls back the account, journal, receipt and audit on failure or live permission loss', async () => {
    const before = await snapshot(), key = crypto.randomUUID();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_account_write CHECK (type NOT IN ('user_status','admin_user_write'))");
    try {
      expect(await write(disable)).toMatchObject({ status: 500, data: null });
      for (const body of [credit, debit]) expect(await write(money, body, key)).toMatchObject({ status: 500, data: null });
    } finally {
      errors.mockRestore();
      await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_account_write');
    }
    expect(await snapshot()).toEqual(before);
    await f.exec(`CREATE FUNCTION revoke_account() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE system_role SET rules='user.view' WHERE id=8101; RETURN NEW; END $$;
      CREATE TRIGGER revoke_account AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_account()`);
    try {
      expect(await write(disable)).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
      expect(await write(money, credit, key)).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    } finally {
      await f.exec('DROP TRIGGER revoke_account ON system_log; DROP FUNCTION revoke_account()');
    }
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8101)))[0].rules).toBe(manage);
    expect(await snapshot()).toEqual(before);
    expect(await write(money, credit, key)).toMatchObject({ status: 200, data: { idempotent: false, balance: '3.51' } });
  });
});
