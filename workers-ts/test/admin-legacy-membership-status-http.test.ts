import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { memberCard, memberCardBatch, memberShip, otherOrder, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const view = 'paid_membership.view', manage = 'paid_membership.manage', other = 'user.manage,order.manage';
const base = '/adminapi/user/', numeric = '9051,9052,9053';
const header = 'X-Confirm-Membership-Status';
const card = 'member_card/set_status', batch = 'member_batch/set_value/', plan = 'member_ship/set_ship_status';
const operations = [
  { path: card, query: 'card_id=11&card_batch_id=90&status=0', target: 'card:90:11:0' },
  { path: batch + '90', query: 'field=status&value=0', target: 'batch:90:all:0' },
  { path: plan, query: 'id=99&is_del=1', target: 'plan:99:is_del:1' },
];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([memberCard, memberCardBatch, memberShip, otherOrder, systemLog], [manage, view, other, numeric]);
  session.mockReturnValue(f.session);
  await f.exec('CREATE UNIQUE INDEX member_card_owner ON member_card (id,card_batch_id)');
  await f.db.insert(systemMenus).values(operations.map(({ path }, i) => ({
    id: 9051 + i, apiUrl: i === 1 ? 'user/member_batch/set_value/<id>' : base + path, authType: 2, methods: 'GET',
  })));
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE member_card, member_card_batch, member_ship, other_order, system_log RESTART IDENTITY');
  await f.db.insert(memberCardBatch).values([
    { id: 90, title: '批次一', totalNum: 2, useNum: 1, status: 1 },
    { id: 91, title: '批次二', totalNum: 1, status: 1 },
  ]);
  await f.db.insert(memberCard).values([
    { id: 11, cardBatchId: 90, cardNumber: 'SECRET-A', cardPassword: 'SECRET-A', status: 1 },
    { id: 12, cardBatchId: 90, cardNumber: 'SECRET-B', cardPassword: 'SECRET-B', status: 1, useUid: 23, useTime: 15 },
    { id: 11, cardBatchId: 91, cardNumber: 'SECRET-C', cardPassword: 'SECRET-C', status: 1 },
  ]);
  await f.db.insert(memberShip).values([
    { id: 99, title: '季卡', type: 'quarter', isDel: 0 }, { id: 100, title: '年卡', type: 'year', isDel: 0 },
  ]);
  await f.db.insert(otherOrder).values({ uid: 23, orderId: 'SECRET-ORDER', paid: 1, type: 1, memberType: '99' });
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function snapshot() {
  return {
    batches: await f.db.select().from(memberCardBatch).orderBy(asc(memberCardBatch.id)),
    cards: await f.db.select().from(memberCard).orderBy(asc(memberCard.cardBatchId), asc(memberCard.id)),
    plans: await f.db.select().from(memberShip).orderBy(asc(memberShip.id)),
    orders: await f.db.select().from(otherOrder),
    logs: await f.db.select().from(systemLog).orderBy(asc(systemLog.id)),
  };
}
async function call(path: string, target: string, role: string | null = manage, extra: Record<string, string> = {}) {
  const response = await f.request(base + path, role, 'GET', undefined, target ? { [header]: target, ...extra } : extra);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toContain('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: unknown }>();
  expect(JSON.stringify(result)).not.toContain('SECRET-');
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
const apply = (i: number) => call(operations[i].path + '?' + operations[i].query, operations[i].target);

it('requires paid membership management on all three confirmed GETs and never promotes broad numeric rules', async () => {
  const before = await snapshot();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual(['user.view']);
  for (const { path, query, target } of operations) {
    const full = path + '?' + query;
    expect(requiredAdminPermission('GET', base + path)).toBe(manage);
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, base + path)).toBeNull();
    for (const role of [view, numeric, other, 'customer', null]) {
      const code = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await call(full, target, role)).status).toBe(code);
    }
    expect((await call(full, '', manage, { 'X-Confirm-Marketing-Status': target })).status).toBe(400);
    expect((await call(full, target, null, { Cookie: 'session=fixture' })).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await call(full, target, manage, { 'Authori-zation': 'Bearer x.y.z' })).status).toBe(ApiErrorCode.ERR_LOGIN);
    const head = await f.request(base + full, manage, 'HEAD', undefined, { [header]: target });
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request('/api/admin/user/' + full, manage, 'GET', undefined, { [header]: target })).status).toBe(404);
  }
  expect(session).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});

it('rejects ordinary GETs, prefetch, cross-origin, conflicting targets, aliases and unsupported batch fields', async () => {
  const before = await snapshot();
  for (const { path, query, target } of operations) {
    const full = path + '?' + query;
    for (const wrong of ['', target + ', ' + target, target.slice(0, -1) + (target.endsWith('0') ? '1' : '0'),
      target.replace(/:[0-9]+:/u, ':888:'), 'true'])
      expect((await call(full, wrong)).status, wrong).toBe(400);
    for (const [key, value] of Object.entries({
      'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'document',
      'Sec-Purpose': 'prefetch;prerender', 'X-Moz': 'prefetch', Purpose: 'prefetch', 'X-Purpose': 'preview',
      Origin: 'https://foreign.invalid', Referer: 'https://foreign.invalid/', 'Content-Length': '1',
      'Transfer-Encoding': 'chunked', 'X-Admin-Revision': 'a'.repeat(64), 'X-Admin-Operation-Id': crypto.randomUUID(),
    })) expect((await call(full, target, manage, { [key]: value })).status, key).toBe(400);
    for (const suffix of ['', '?' + query + '&' + query, '?' + query + '&uid=1', '?' + query + '&',
      '?' + query + '&%xx=1', '?' + query.replace('=', '=%00')])
      expect((await call(path + suffix, target)).status, suffix).toBe(400);
  }
  for (const query of ['card_id=11&status=0', 'card_id=11&card_id=90&status=0', 'cardId=11&card_batch_id=90&status=0',
    'card_id=%31%31&card_batch_id=90&status=0', 'card_id=11&card_batch_id=090&status=0',
    'card_id=11&card_batch_id=90&status=2', 'card_id=0&card_batch_id=90&status=0',
    'card_id=2147483648&card_batch_id=90&status=0', 'card_number=SECRET-A&card_batch_id=90&status=0'])
    expect((await call(card + '?' + query, operations[0].target)).status, query).toBe(400);
  for (const id of ['0', '090', '%39%30', '2147483648'])
    expect((await call(batch + id + '?field=status&value=0', operations[1].target)).status).toBe(400);
  for (const query of ['field=sort&value=0', 'field=title&value=0', 'field=remark&value=0', 'field=status&value=00',
    'field=status&value=-1', 'status=0', 'field=status&status=0'])
    expect((await call(batch + '90?' + query, operations[1].target)).status, query).toBe(400);
  for (const query of ['id=99&isDel=1', 'id=99&is_del=2', 'id=099&is_del=1', 'id=99&status=1'])
    expect((await call(plan + '?' + query, operations[2].target)).status, query).toBe(400);
  expect((await call(batch + '90?' + operations[1].query, 'batch:90:0')).status).toBe(400);
  expect((await call(card + '?' + operations[0].query, 'card:90:12:0')).status).toBe(400);
  expect(session).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});

it('uses the composite card key without touching siblings or cards with the same ID in another batch', async () => {
  const before = await snapshot();
  expect((await call(card + '?card_batch_id=91&card_id=12&status=0', 'card:91:12:0')).status).toBe(404);
  expect(await apply(0)).toEqual({ status: 200, msg: '修改成功', data: { id: 11, card_batch_id: 90 } });
  const after = await snapshot();
  expect(after.batches).toEqual(before.batches);
  expect(after.cards[0]).toEqual({ ...before.cards[0], status: 0, updateTime: expect.any(Number) });
  expect(after.cards.slice(1)).toEqual(before.cards.slice(1));
  expect(after.orders).toEqual(before.orders);
  expect(after.logs).toMatchObject([{
    adminId: 8100, method: 'GET', type: 'paid_membership', path: base + card, action: 'status;card:90:11:0',
  }]);
  expect(JSON.stringify(after.logs)).not.toContain('SECRET-');
  expect((await apply(0)).status).toBe(400);
  expect(await snapshot()).toEqual(after);
});

it('requires the explicit all-cards action and does not overwrite individually changed cards on retry', async () => {
  const before = await snapshot();
  expect((await call(batch + '999?field=status&value=0', 'batch:999:all:0')).status).toBe(404);
  expect(await apply(1)).toEqual({ status: 200, msg: '修改成功', data: { id: 90 } });
  const after = await snapshot();
  expect(after.batches[0]).toEqual({ ...before.batches[0], status: 0, updateTime: expect.any(Number) });
  expect(after.batches[1]).toEqual(before.batches[1]);
  expect(after.cards.map(row => row.status)).toEqual([0, 0, 1]);
  expect(after.cards[1]).toMatchObject({ useUid: 23, useTime: 15 });
  expect(after.cards[2]).toEqual(before.cards[2]);
  expect(after.logs).toMatchObject([{ path: base + batch + '90', action: 'status;batch:90:all:0' }]);
  expect((await call(batch + '90?value=1&field=status', 'batch:90:all:1')).status).toBe(200);
  expect((await apply(0)).status).toBe(200);
  const changed = await snapshot();
  expect(changed.cards.map(row => row.status)).toEqual([0, 1, 1]);
  expect((await call(batch + '90?value=1&field=status', 'batch:90:all:1')).status).toBe(400);
  expect(await snapshot()).toEqual(changed);
});

it('uses is_del for reversible plan visibility without touching paid membership orders or issuing cards', async () => {
  const before = await snapshot();
  expect((await call(plan + '?id=999&is_del=1', 'plan:999:is_del:1')).status).toBe(404);
  expect(await apply(2)).toEqual({ status: 200, msg: '修改成功', data: { id: 99 } });
  expect((await snapshot()).plans).toEqual([{ ...before.plans[0], isDel: 1 }, before.plans[1]]);
  expect((await call(plan + '?is_del=0&id=99', 'plan:99:is_del:0')).status).toBe(200);
  const after = await snapshot();
  expect(after.logs.map(row => row.action)).toEqual(['status;plan:99:is_del:1', 'status;plan:99:is_del:0']);
  expect({ ...after, logs: [] }).toEqual(before);
});

it('rechecks a grant revoked after HTTP authentication inside the actual transaction', async () => {
  const before = await snapshot(), db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    expect(session).toHaveBeenCalledOnce();
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try {
    expect((await apply(1)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(gate).toHaveBeenCalledOnce();
  } finally {
    gate.mockRestore();
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  }
  expect(await snapshot()).toEqual(before);
});

it('rolls back a failed audit for every change including every targeted card', async () => {
  const before = await snapshot();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT refuse_status CHECK(type <> 'paid_membership')");
  try {
    for (const index of [0, 1, 2]) {
      expect(await apply(index)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
      expect(await snapshot()).toEqual(before);
    }
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT refuse_status'); }
});

it('refuses an incomplete bulk update and rolls back both batch and card states', async () => {
  const before = await snapshot();
  await f.exec("CREATE FUNCTION ignore_card() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id=12 THEN RETURN NULL; END IF; RETURN NEW; END $$");
  await f.exec('CREATE TRIGGER ignore_card BEFORE UPDATE ON member_card FOR EACH ROW EXECUTE FUNCTION ignore_card()');
  try {
    expect(await apply(1)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
    expect(await snapshot()).toEqual(before);
  } finally {
    await f.exec('DROP TRIGGER ignore_card ON member_card');
    await f.exec('DROP FUNCTION ignore_card()');
  }
});
