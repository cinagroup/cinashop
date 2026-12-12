import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { memberCard, memberCardBatch, memberShip, otherOrder, systemLog, systemMenus, user } from '@/models/schema';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const view = 'paid_membership.view', manage = 'paid_membership.manage', other = 'user.manage,order.manage';
const base = '/adminapi/user/', numeric = '9021,9022';
const batches = 'member_batch/index', cards = 'member_card/index/', records = 'member/record';
const batch = 'member_batch/save/', plan = 'member_ship/save/', remove = 'member_ship/delete/';
const routes = [[batches, 'GET'], [cards + '90', 'GET'], [records, 'GET'],
  [plan + '0', 'POST'], [batch + '0', 'POST'], [remove + '99', 'DELETE']];

let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([memberCard, memberCardBatch, memberShip, otherOrder, user, systemLog], [view, manage, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 9021, apiUrl: base + records, authType: 2, methods: 'GET' },
    { id: 9022, apiUrl: base + plan + '0', authType: 2, methods: 'POST' },
  ]);
  await f.db.insert(user).values({ uid: 123, nickname: '合成会员' });
  await f.db.insert(memberCardBatch).values({ id: 90, title: '历史批次', totalNum: 5, useNum: 2 });
  await f.db.insert(memberCard).values([
    { cardBatchId: 90, cardNumber: 'A1', cardPassword: 'NEVER-EXPOSE', useUid: 123, useTime: 11 },
    { cardBatchId: 90, cardNumber: 'A2', cardPassword: 'NEVER-EXPOSE' },
    { cardBatchId: 91, cardNumber: 'B1', cardPassword: 'NEVER-EXPOSE' },
  ]);
  await f.db.insert(memberShip).values({ id: 99, title: '季卡', type: 'quarter' });
  const paid = { uid: 123, memberType: 'free', paid: 1, addTime: 1767225600 };
  await f.db.insert(otherOrder).values([
    { ...paid, orderId: 'free', type: 0 }, { ...paid, orderId: 'card', type: 2, code: 'CARD-NEVER-EXPOSE' },
    { ...paid, orderId: 'unpaid', type: 2, paid: 0 }, { ...paid, orderId: 'wrong-domain', type: 3 },
    { ...paid, orderId: 'quarter', type: 1, payType: 'weixin', memberType: '99' },
  ]);
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

async function call(path: string, role: string | null, method = 'GET', body?: unknown) {
  const res = await f.request(path.startsWith('/') ? path : base + path, role, method,
    typeof body === 'string' ? body : JSON.stringify(body));
  if (!path.startsWith('/')) expect(res.headers.get('cache-control')).toContain('no-store');
  return await res.json() as { status: number; msg: string; data: { id: number; cards: { card_password: string }[] } };
}
const snapshot = async () => ({
  batches: await f.db.select().from(memberCardBatch).orderBy(asc(memberCardBatch.id)),
  cards: await f.db.select().from(memberCard).orderBy(asc(memberCard.id)),
  plans: await f.db.select().from(memberShip).orderBy(asc(memberShip.id)),
  logs: await f.db.select().from(systemLog).orderBy(asc(systemLog.id)),
});

it.each(routes)('protects %s against old user grants and non-Admin callers', async (path, method) => {
  for (const role of [numeric, other, ...(method === 'GET' ? [] : [view])])
    expect(await call(path, role, method)).toMatchObject({ status: 400011, data: null });
  for (const role of [null, 'customer']) expect((await call(path, role, method)).status).not.toBe(200);
  expect((await f.request('/api/admin/user/' + path, manage, method)).status).toBe(404);
});

it('counts actual usage, masks activation codes and separates paid membership from unrelated orders', async () => {
  const before = await snapshot();
  for (const path of [cards + '90', batches, records]) {
    const historical = await call(path, view);
    expect(historical.status, historical.msg).toBe(200);
    expect(historical).toEqual(await call('/adminapi/' + path, manage));
    expect(JSON.stringify(historical)).not.toContain('NEVER-EXPOSE');
    for (const suffix of ['?uid=1', '?page=01', '?limit=101', '?page=102&limit=100', '?page=1&page=2'])
      expect((await call(path + suffix, view)).status).toBe(400);
    const head = await f.request(base + path, manage, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
  }
  expect((await call(batches, view)).data).toMatchObject({ count: 1, list: [
    { id: 90, counter_drift: true, actual_card_count: 2, actual_used_count: 1 },
  ] });
  expect((await call(cards + '90?is_use=1', view)).data).toMatchObject({ count: 1, list: [{ username: '合成会员', card_number: 'A1' }] });
  expect((await call(records, view)).data).toMatchObject({ count: 3 });
  for (const [filter, order] of [['member_type=free', 'free'], ['member_type=card', 'card'], ['member_type=99&pay_type=weixin', 'quarter']])
    expect((await call(records + '?' + filter + '&add_time=2026-01-01,2026-01-01', view)).data)
      .toMatchObject({ count: 1, list: [{ order_id: order }] });
  for (const path of [cards + '090', cards + '90?is_use=2', records + '?add_time=2026-02-30,2026-03-01',
    records + '?start_time=10', records + '?member_type=0', records + '?start_time=11&end_time=10'])
    expect((await call(path, view)).status, path).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('generates the requested card count once, suppresses historical secrets and rolls status down to the batch', async () => {
  const input = { title: '本地合成', use_day: 7, status: 1 };
  const create = { ...input, total_num: 3, request_id: crypto.randomUUID() };
  const result = await call(batch + '0', manage, 'POST', create);
  expect(result.status, result.msg).toBe(200);
  const { id, cards: issued } = result.data;
  expect(issued).toHaveLength(3);
  expect(issued[0].card_password).toHaveLength(12);
  const before = await snapshot();
  expect(await call(batch + '0', manage, 'POST', create)).toMatchObject({ status: 400, data: null });
  expect(await snapshot()).toEqual(before);
  expect(await call(batch + id, manage, 'POST', { ...input, status: 0 })).toMatchObject({ status: 200, data: { issued_count: 0, cards: [] } });
  const page = await call(cards + id + '?is_status=0', view);
  expect(page.data).toMatchObject({ count: 3 });
  const after = await snapshot();
  for (const card of issued) expect(JSON.stringify([after.logs, page])).not.toContain(card.card_password);
  expect(after.logs.at(-1)).toMatchObject({ adminId: 8101, type: 'paid_membership', action: 'batch;id=' + id });
});

it('creates and soft deletes a plan without changing its type or related paid orders', async () => {
  const input = { type: 'month', title: '月度', vip_day: 30, price: '12.00', pre_price: '8.50' };
  const created = await call(plan + '0', manage, 'POST', { ...input, request_id: crypto.randomUUID() });
  expect(created.status, created.msg).toBe(200);
  const { id } = created.data;
  expect((await call(plan + id, manage, 'POST', { ...input, type: 'year' })).status).toBe(400);
  expect((await call(plan + id, manage, 'POST', { ...input, pre_price: '6.00' })).status).toBe(200);
  expect((await call(remove + id, manage, 'DELETE', { id: 99 })).status).toBe(400);
  expect((await call(remove + id, manage, 'DELETE')).status).toBe(200);
  expect((await snapshot()).plans.find(row => row.id === id)).toMatchObject({ type: 'month', prePrice: '6.00', isDel: 1 });
  expect((await call(records, view)).data).toMatchObject({ count: 3 });
});

it('rejects body identity overrides and rolls back a real issuance when the journal rejects it', async () => {
  const input = { title: '事务验证', use_day: 12, total_num: 2, request_id: crypto.randomUUID() };
  const before = await snapshot();
  for (const change of [{ admin_id: 7 }, { title: true }, { use_day: null }, { total_num: 6001 }, { request_id: 'wrong' }])
    expect((await call(batch + '0', manage, 'POST', { ...input, ...change })).status).toBe(400);
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_membership CHECK (type <> 'paid_membership') NOT VALID");
  try {
    expect(await call(batch + '0', manage, 'POST', input)).toMatchObject({ status: 500, data: null });
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_membership'); }
});
