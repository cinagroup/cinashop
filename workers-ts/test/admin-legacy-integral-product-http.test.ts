import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeIntegral, storeOrder, storeOrderCartInfo, storeProductAttrValue, systemForm, systemMenus, systemRole } from '@/models/schema';
import { assertIntegralOnceLimit, assertIntegralTotalLimit } from '@/services/activity/IntegralPurchaseAdmission';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { integralBatchFixture, integralBatchKey, integralBatchTables } from './helpers/integralBatchFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/marketing/integral/';
const manage = 'activity.manage', batch = 'integral_batch.manage', both = manage + ',' + batch;
const adjacent = 'activity.view,integral_category.manage,integral_log.view,order.manage,product.manage';
const numeric = '958,959,960';
const patch = { storeName: 'PRIVATE-仅更新标题', sort: 23, num: -1, onceNum: 3, status: 0 };
const revisionHeader = 'X-Admin-Revision';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let graph: Awaited<ReturnType<typeof integralBatchFixture>>;
let initial: Awaited<ReturnType<typeof graph.snapshot>>;
const orderHistory = async () => ({
  orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
  carts: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
});
let orders: Awaited<ReturnType<typeof orderHistory>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External requests forbidden'));
  f = await adminLegacyHttp([...integralBatchTables, storeOrder, storeOrderCartInfo, systemForm],
    [both, manage, batch, adjacent, numeric, '935', manage + ',935', 'activity.view', manage + ',integral_batch.view'], integralBatchKey);
  session.mockReturnValue(f.session);
  graph = await integralBatchFixture(false, async () => f);
  await f.db.insert(systemMenus).values([
    { id: 935, authType: 2, methods: 'POST', apiUrl: 'marketing/integral/batch' },
    { id: 958, authType: 2, methods: 'POST', apiUrl: 'marketing/integral/<id>' },
    { id: 959, authType: 2, methods: 'PUT', apiUrl: 'marketing/integral/set_show/<id>/<is_show>' },
    { id: 960, authType: 2, methods: 'DELETE', apiUrl: 'marketing/integral/<id>' },
  ]);
  await f.db.insert(storeOrder).values([
    { id: 501, type: 4, activityId: 1, paid: 1, uid: 11, orderId: 'PRIVATE-paid', totalNum: 2 },
    { id: 502, type: 4, activityId: 1, paid: 0, uid: 12, orderId: 'PRIVATE-unpaid', totalNum: 1 },
  ]);
  await f.db.insert(storeOrderCartInfo).values({ id: 1, oid: 501, uid: 11, cartInfo: '{"title":"PRIVATE-original"}' });
  orders = await orderHistory();
}, 30000);

beforeEach(async () => {
  session.mockClear();
  f.session.close.mockClear();
  await f.exec('TRUNCATE store_integral, system_log, system_form RESTART IDENTITY;' +
    'DELETE FROM store_product_attr_value WHERE type=4; DELETE FROM store_product_attr WHERE type=4;' +
    'DELETE FROM store_product_attr_result WHERE type=4; DELETE FROM store_product_description WHERE type=4');
  const result = await graph.serviceFor().create(await graph.input([70]), { id: 8100 });
  expect(result.products).toEqual([{ product_id: 70, integral_id: 1 }]);
  // A prior sale and an outstanding order must survive root-only operations.
  await f.db.update(storeIntegral).set({ num: 5, onceNum: 2, sales: 3, stock: 17, quotaShow: 10 }).where(eq(storeIntegral.id, 1));
  await f.db.update(storeProductAttrValue).set({ sales: 3, stock: 5, quotaShow: 2 })
    .where(and(eq(storeProductAttrValue.type, 4), eq(storeProductAttrValue.suk, '红')));
  initial = await graph.snapshot();
});
afterEach(async () => {
  expect(await orderHistory()).toEqual(orders);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function detail() {
  const result = await f.request(path + '1', 'activity.view');
  const version = result.headers.get(revisionHeader);
  expect(version).toMatch(/^[a-f0-9]{64}$/u);
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  const { data, status } = await result.json<{ data: typeof storeIntegral.$inferSelect; status: number }>();
  expect(status).toBe(200);
  expect(data).toEqual((await graph.snapshot()).integrals[0]);
  return version!;
}

async function write(method: 'POST' | 'PUT' | 'DELETE', suffix: string, role: string | null, revision?: string, body?: unknown,
  headers?: Record<string, string>) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const response = await f.request(path + suffix, role, method, raw, { ...(revision ? { [revisionHeader]: revision } : {}), ...headers });
  expect(response.headers.get('cache-control'), method + ' ' + suffix).toBe('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: unknown }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|store_integral|system_log|SELECT |UPDATE |INSERT |"cost"|"barCode"/);
  if (result.status !== 200) expect(result.data).toBeNull();
  if (result.status === 409) expect(response.status).toBe(409);
  return result;
}
const create = (body: unknown, role = both) => write('POST', '0', role, undefined, body);
const update = (revision: string, body: unknown = patch) => write('POST', '1', manage, revision, body);
const show = (revision: string, status: number) => write('PUT', 'set_show/1/' + status, manage, revision);
const remove = (revision: string) => write('DELETE', '1', manage, revision);

it('clones exactly one product with real SKU, description and journal, sharing actor-bound replay with batch', async () => {
  const input = await graph.input([70]);
  const result = await create(input);
  expect(result).toMatchObject({ status: 200, msg: '创建成功', data: { request_id: input.request_id, count: 1, is_show: 1,
    products: [{ product_id: 70, integral_id: 2 }], payload_hash: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  const saved = await graph.snapshot();
  expect(saved.products).toEqual(initial.products);
  expect(saved.integrals[0]).toEqual(initial.integrals[0]);
  expect(saved.integrals[1]).toMatchObject({ productId: 70, status: 1, isShow: 1, integral: 5,
    price: '9.00', stock: 20, quota: 13, quotaShow: 13, sales: 0, num: 0, onceNum: 0 });
  expect(() => assertIntegralOnceLimit(saved.integrals[1].onceNum, 1)).toThrow('每个订单限购 0 件');
  expect(() => assertIntegralTotalLimit(saved.integrals[1].num, 1, 0n)).toThrow('每人累计限购 0 件');
  const cloned = saved.skus.filter(row => row.productId === 2 && row.type === 4);
  expect(cloned.map(row => [row.suk, row.stock, row.quota])).toEqual([['红', 8, 5], ['蓝', 12, 8]]);
  expect(new Set(saved.skus.map(row => row.unique)).size).toBe(saved.skus.length);
  expect(saved.descriptions).toContainEqual(expect.objectContaining({ type: 4, productId: 2, description: '<p>源商品70详情</p>' }));
  expect(saved.logs.slice(-2).map(row => row.type)).toEqual(['integral_batch', 'integral_batch']);
  expect(await create(input)).toEqual(result);
  expect(await write('POST', 'batch', both, undefined, input)).toEqual({ ...result, msg: '批量添加成功' });
  expect((await create({ ...input, is_show: 0 })).status).toBe(400);
  expect((await create(input, manage + ',935')).status).toBe(400);
  expect(await graph.snapshot()).toEqual(saved);
});

it('rejects multiple products, stale sources, forged inventory or ownership, bad SKU identities and quota overflow', async () => {
  expect((await create(await graph.input())).status).toBe(400);
  const input = await graph.input([70]);
  const source = input.products[0];
  for (const product of [{ ...source, revision: '0'.repeat(64) }, { ...source, type: 2 }, { ...source, stock: 7 },
    { ...source, onceNum: -1 }, { ...source, num: 1 },
    ...[{ base_unique: 'unknown' }, { quota: 9 }, { price: '0', integral: 0 }, { image: '/api/assets/43' }]
      .map(changes => ({ ...source, skus: [{ ...source.skus[0], ...changes }] }))]) {
    expect((await create({ ...input, products: [product] })).status).toBe(400);
  }
  expect((await create({ productId: 70, stock: 2, quota: 1 })).status).toBe(400);
  expect((await write('POST', '0', both, await detail(), input)).status).toBe(400);
  expect(await graph.snapshot()).toEqual(initial);
});

it('requires activity management on all writes plus integral batch management for a single clone', async () => {
  const revision = await detail();
  const input = await graph.input([72]);
  for (const [method, suffix, body] of [['POST', '0', input], ['POST', '1', patch], ['DELETE', '1', undefined],
    ['PUT', 'set_show/1/0', undefined]] as const) {
    expect(requiredAdminPermission(method, path + suffix)).toBe(manage);
    for (const role of [null, 'customer', adjacent, numeric, '935', batch, 'activity.view']) {
      const result = await write(method, suffix, role, suffix === '0' ? undefined : revision, body);
      expect(result.status, method + ' ' + suffix + ' ' + role)
        .toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    }
    expect((await f.request('/api/admin/marketing/integral/' + suffix, both, method, JSON.stringify(body))).status).toBe(404);
  }
  for (const role of [manage, manage + ',integral_batch.view']) expect((await create(input, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await graph.snapshot()).toEqual(initial);
  expect((await create(input, manage + ',935')).status).toBe(200);
});

it('keeps the full protected graph on revision-bound edits, visibility changes and idempotent soft deletion', async () => {
  const revision = await detail();
  expect(await update(revision)).toMatchObject({ status: 200, data: { id: 1 } });
  const renamed = await detail();
  expect(renamed).not.toBe(revision);
  const edited = await graph.snapshot();
  const root = { ...initial.integrals[0], ...patch, isShow: 0 };
  expect(edited).toEqual({ ...initial, integrals: [root], logs: edited.logs });
  expect(() => assertIntegralTotalLimit(edited.integrals[0].num, 3, 999n)).not.toThrow();
  expect(() => assertIntegralOnceLimit(edited.integrals[0].onceNum, 3)).not.toThrow();
  expect(() => assertIntegralOnceLimit(edited.integrals[0].onceNum, 4)).toThrow('每个订单限购 3 件');
  expect((await update(revision)).status).toBe(409);
  expect((await remove(revision)).status).toBe(409);
  expect((await show(revision, 1)).status).toBe(409);
  expect((await update(renamed)).status).toBe(200);
  expect((await show(renamed, 0)).status).toBe(200);
  expect(await graph.snapshot()).toEqual(edited);
  expect(await show(renamed, 1)).toMatchObject({ status: 200, data: null });
  const shown = await detail();
  expect(shown).not.toBe(renamed);
  expect((await graph.snapshot()).integrals).toEqual([{ ...root, isShow: 1, status: 1 }]);
  expect(await remove(shown)).toMatchObject({ status: 200, data: null });
  expect((await remove(shown)).status).toBe(200);
  expect((await remove(renamed)).status).toBe(409);
  expect((await update(shown)).status).toBe(404);
  expect((await show(shown, 1)).status).toBe(404);
  expect(await (await f.request(path + '1', 'activity.view')).json()).toMatchObject({ status: 404, data: null });
  const final = await graph.snapshot();
  expect(final).toEqual({ ...initial, integrals: [{ ...root, isShow: 1, status: 1, isDel: 1 }], logs: final.logs });
  const changes = final.logs.slice(initial.logs.length);
  expect(changes.map(log => [log.type, log.method, log.adminId])).toEqual([
    ['integral_product', 'POST', 8101], ['integral_product', 'PUT', 8101], ['integral_product', 'DELETE', 8101],
  ]);
  expect(JSON.stringify(changes)).not.toMatch(/PRIVATE-|stock|quota|price|integral_id/);
});

it('detects changed stock after a read and rejects forged source, financial, limit and inventory fields', async () => {
  const revision = await detail();
  for (const body of [{}, { id: 1 }, { productId: 70 }, { image: '/api/assets/43' }, { type: 'integral' }, { price: '1.00' },
    { stock: 1 }, { sales: 3 }, { quota: 3 }, { quotaShow: 1 }, { integral: 1 }, { otPrice: '1.00' }, { skus: [] },
    { num: -2 }, { num: 2147483648 }, { onceNum: '1' }, { onceNum: 1.5 }, { status: true }, { status: 2 },
    { sort: -1 }, { storeName: ' ' }, { storeName: 'a'.repeat(257) }, { storeName: 'bad\u0000' }, { storeName: '\ud800' }]) {
    expect((await update(revision, body)).status, JSON.stringify(body)).toBe(400);
  }
  expect(await graph.snapshot()).toEqual(initial);
  await f.db.update(storeIntegral).set({ stock: 16 }).where(eq(storeIntegral.id, 1));
  const afterSale = await graph.snapshot();
  expect((await update(revision, { storeName: '迟到的编辑' })).status).toBe(409);
  expect(await graph.snapshot()).toEqual(afterSale);
  expect((await update(await detail(), { num: 0, onceNum: -1 })).status).toBe(200);
  expect((await graph.snapshot()).integrals).toEqual([{ ...afterSale.integrals[0], num: 0, onceNum: -1 }]);
});

it('requires exact addresses, input framing, revisions and operation-specific fields', async () => {
  const revision = await detail();
  for (const [method, suffix, body] of [['POST', '1', patch], ['DELETE', '1', undefined], ['PUT', 'set_show/1/0', undefined]] as const) {
    for (const value of [undefined, 'a'.repeat(63), 'A'.repeat(64)]) {
      expect((await write(method, suffix, manage, value, body)).status).toBe(400);
    }
    for (const id of ['01', '2147483648', '-1', '%31']) {
      expect((await write(method, suffix.replace('1', id), manage, revision, body)).status).toBe(400);
    }
    expect((await write(method, suffix + '?uid=3', manage, revision, body)).status).toBe(400);
    expect((await write(method, suffix.replace('1', '99'), manage, revision, body)).status).toBe(404);
  }
  for (const suffix of ['set_show/0/1', 'set_show/1/2', 'set_show/1/01', 'set_show/1/%31'])
    expect((await write('PUT', suffix, manage, revision)).status).toBe(400);
  expect((await write('DELETE', '0', manage, revision)).status).toBe(400);
  expect((await write('PUT', 'set_show/1/0', manage, revision, { is_show: 0 })).status).toBe(400);
  expect((await write('DELETE', '1', manage, revision, { id: 1 })).status).toBe(400);
  expect((await write('DELETE', '1', manage, revision, undefined, { 'content-length': '1' })).status).toBe(400);
  for (const body of ['[]', 'null', '{', '{"n\\u0075m":2,"num":1}', ' '.repeat(4096) + '{"num":2}'])
    expect((await update(revision, body)).status).toBe(400);
  expect((await write('POST', '1', manage, revision, patch, { 'content-type': 'text/plain' })).status).toBe(400);
  expect(await graph.snapshot()).toEqual(initial);
});

it('refuses publication on a stale source owner, unavailable form or shipping template but still allows withdrawal', async () => {
  await f.db.update(storeIntegral).set({ relationId: 7, type: 2 }).where(eq(storeIntegral.id, 1));
  expect((await show(await detail(), 0)).status).toBe(200);
  for (const [values, code] of [
    [{ relationId: 7, type: 2 }, 409],
    [{ relationId: 0, type: 0, systemFormId: 7 }, 409],
    [{ systemFormId: 0, freight: 3, tempId: 11 }, 400],
  ] as const) {
    await f.db.update(storeIntegral).set(values).where(eq(storeIntegral.id, 1));
    const locked = await graph.snapshot(), revision = await detail();
    expect((await show(revision, 1)).status).toBe(code);
    expect((await update(revision, { status: 1 })).status).toBe(code);
    expect(await graph.snapshot()).toEqual(locked);
  }
  expect((await remove(await detail())).status).toBe(200);
});

it('rechecks both creation grants and existing management inside the owned transaction', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const input = await graph.input([70]), revision = await detail();
  for (const [admin, original, rules, action] of [
    [8100, both, manage, () => create(input)], [8100, both, batch, () => create(input)],
    [8101, manage, batch, () => update(revision)], [8101, manage, batch, () => show(revision, 0)],
    [8101, manage, adjacent, () => remove(revision)],
  ] as const) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, admin));
      return run(callback);
    });
    try {
      expect((await action()).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: original }).where(eq(systemRole.id, admin));
    }
  }
  expect(await graph.snapshot()).toEqual(initial);
});

it('rolls back the full graph, audit and role on a missing journal, changed row or late revocation', async () => {
  const revision = await detail(), input = await graph.input([70]);
  const roles = await f.db.select().from(systemRole).orderBy(systemRole.id);
  for (const [sql, code, clone] of [
    ['RETURN NULL;', 500, true],
    ["UPDATE system_role SET rules='activity.view' WHERE id=NEW.admin_id; RETURN NEW;", ApiErrorCode.ERR_AUTH, true],
    ["UPDATE store_integral SET stock=999 WHERE id=1; RETURN NEW;", 500, false],
    ["NEW.action:='PRIVATE-overwrite'; RETURN NEW;", 500, true],
  ] as const) {
    await f.exec('CREATE FUNCTION alter_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + sql +
      ' END$$; CREATE TRIGGER change_entry BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_audit()');
    try {
      if (clone) expect((await create(input)).status).toBe(code);
      expect((await update(revision)).status).toBe(code);
      expect((await show(revision, 0)).status).toBe(code);
      expect((await remove(revision)).status).toBe(code);
      expect(await graph.snapshot()).toEqual(initial);
      expect(await f.db.select().from(systemRole).orderBy(systemRole.id)).toEqual(roles);
    } finally { await f.exec('DROP TRIGGER change_entry ON system_log; DROP FUNCTION alter_audit()'); }
  }
});
