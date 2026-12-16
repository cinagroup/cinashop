import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { memberRight, systemAdmin, systemConfig as config, systemConfigTab as tab, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { readCheckoutPricingSources } from '@/services/order/CheckoutPricingSources';
import { calculateIntegralDeduction } from '@/services/order/StoreOrderCreateService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/marketing/integral_config/', form = root + 'edit_basics', path = form + '?tab_id=11', save = root + 'save_basics';
const grant = 'integral_settings.manage', full = 'config.manage,' + grant, other = full + ',user.view';
const denied = [full + ',order.manage', 'config.manage', grant, 'config.manage,79,837,838', 'integral_log.view,integral_batch.manage,config.manage'];
const policy = { integral_ratio_status: 1, integral_ratio: '0.01', integral_max_type: 1, integral_max_num: 100, integral_max_rate: 0 };
const keys = Object.keys(policy);
const configDelete = vi.fn(async (_key: string) => {});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([tab, config, memberRight, systemLog], [full, other, ...denied], crypto.randomUUID(), { configDelete });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([
    { id: 79, type: 1, authType: 1, access: 1, menuPath: '/admin/marketing/integral/system_config/3/11' },
    { id: 837, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: form.slice(10), uniqueAuth: grant },
    { id: 838, type: 1, authType: 2, access: 1, methods: 'POST', apiUrl: save.slice(10), uniqueAuth: grant },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear(); configDelete.mockClear();
  await f.db.delete(tab); await f.db.delete(config); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(tab).values([{ id: 11, title: '积分' }, { id: 26, title: '站点' }]);
  await f.db.insert(config).values(Object.entries(policy).map(([menuName, value], i) => ({
    id: 10 + i, menuName, configTabId: 11, status: 1, value: JSON.stringify(value), parameter: 'PRIVATE', desc: 'PRIVATE',
  })));
  await f.db.insert(config).values([
    { id: 20, menuName: 'integral_ratio', configTabId: 11, status: 1, isStore: 1, value: 'PRIVATE' },
    { id: 21, menuName: 'site_name', configTabId: 26, status: 1, value: 'PRIVATE' },
    { id: 22, menuName: 'other_rule', configTabId: 11, status: 1, value: 'PRIVATE' },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { rows: await f.db.select().from(config).orderBy(config.id), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function call(url: string, role: string | null = full, input?: unknown, extra: Record<string, string> = {}) {
  const res = await f.request(url, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; msg: string; data: { rules: { field: string; value: unknown }[]; revision: string } }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|site_name|other_rule|synthetic-/u);
  return body;
}
async function open() {
  const body = await call(path);
  expect(body, body.msg).toMatchObject({ status: 200, data: { title: '积分抵扣设置', method: 'POST',
    action: 'marketing/integral_config/save_basics', status: true } });
  expect(body.data.rules.map(row => row.field)).toEqual(['tab_id', 'revision', 'request_id', ...keys]);
  return Object.fromEntries(body.data.rules.map(row => [row.field, row.value]));
}
async function quote() {
  const { values } = await readCheckoutPricingSources(f.db);
  return calculateIntegralDeduction({ enabled: values.integral_ratio_status === '1', requested: true, payableCents: 1000,
    usablePoints: 1000, ratio: values.integral_ratio, maxType: Number(values.integral_max_type),
    maxNum: Number(values.integral_max_num), maxRate: Number(values.integral_max_rate) });
}

it('isolates menu 79 from coupon tab 26, legacy menu grants, division actors and general configuration rights', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, form)).toBe(grant);
  expect(requiredAdminPermission('POST', save)).toBe(grant);
  for (const [verb, url] of [['GET', save], ['POST', form], ['PUT', save]]) expect(requiredAdminPermission(verb, url)).toBeNull();
  const before = await snapshot(), body = await open();
  expect(body).toMatchObject({ ...policy, tab_id: 11, revision: expect.stringMatching(/^[a-f0-9]{64}$/u) });
  for (const role of denied) {
    expect((await call(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(save, role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const role of [null, 'customer']) expect((await call(path, role)).status).not.toBe(200);
  const head = await f.request(path, full, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  for (const url of [form, form + '?tab_id=26', form + '?tab_id=011', path + '&tab_id=11', path + '&is_store=0'])
    expect((await call(url)).status).toBe(400);
  expect((await call(path, full, undefined, { 'X-Store-Id': '0' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});

it('feeds the SQL checkout calculator, commits once and retries only cache deletion after an ambiguous response', async () => {
  const before = await snapshot(), input = { ...await open(), integral_ratio: '0.025000', integral_max_type: 2, integral_max_rate: 25 };
  expect(await quote()).toMatchObject({ deductionCents: 100, usedPoints: 100 });
  configDelete.mockRejectedValueOnce(Error('synthetic cache unavailable'));
  const result = await call(save, full, input);
  expect(result, result.msg).toMatchObject({ status: 200, data: { committed: true, replayed: false, cache_status: 'pending' } });
  expect(configDelete.mock.calls.flat().sort()).toEqual(keys.map(key => 'cfg_' + key).sort());
  expect(await quote()).toMatchObject({ deductionCents: 250, usedPoints: 100 });
  const after = await snapshot();
  expect(after.rows.slice(5)).toEqual(before.rows.slice(5));
  expect(after.logs).toMatchObject([{ type: 'integral_settings', method: 'POST', adminId: 8100 }]);
  expect(after.logs[0].action).not.toMatch(/integral_ratio|0\.025/u);
  expect((await open()).revision).toBe(result.data.revision);
  expect(await call(save, full, input)).toMatchObject({ status: 200, data: { revision: result.data.revision, replayed: true, cache_status: 'cleared' } });
  expect((await call(save, full, { ...input, integral_max_rate: 50 })).status).toBe(409);
  expect((await call(save, full, { ...input, request_id: crypto.randomUUID() })).status).toBe(409);
  expect(await snapshot()).toEqual(after);
  expect(configDelete).toHaveBeenCalledTimes(10);
  await f.db.update(systemRole).set({ rules: 'config.manage' }).where(eq(systemRole.id, 8100));
  expect((await call(save, full, input)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(configDelete).toHaveBeenCalledTimes(10);
});

it('separates the display flag and the switch and does not round sub-cent rates', async () => {
  expect((await call(save, full, { ...await open(), integral_ratio: '0.000099' })).status).toBe(200);
  expect(await quote()).toMatchObject({ deductionCents: 0, usedPoints: 0 });
  expect((await call(save, full, { ...await open(), integral_ratio_status: 0, integral_ratio: '1' })).status).toBe(200);
  expect((await open()).integral_ratio_status).toBe(0);
  expect(await quote()).toMatchObject({ deductionCents: 0, usedPoints: 0 });
});

it('only permits a complete bounded submission and binds it to the operator', async () => {
  const input = await open(), before = await snapshot();
  for (const patch of [{ tab_id: 26 }, { site_name: 'X' }, { integral_ratio: '1e-3' }, { integral_ratio: 0.1 },
    { integral_ratio: '0.0000001' }, { integral_ratio: '0' }, { integral_max_type: 0 }, { integral_max_num: 1.5 },
    { integral_max_num: 2147483648 }, { integral_max_rate: 101 }, { integral_ratio_status: true },
    { integral_max_rate: undefined }, { request_id: 'bogus' }])
    expect((await call(save, full, { ...input, ...patch })).status).toBe(400);
  expect((await call(save, full, JSON.stringify(input).replace('{', '{"tab_id":11,'))).status).toBe(400);
  expect((await call(save + '?tab_id=11', full, input)).status).toBe(400);
  expect((await call(save, other, input)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});

it.each([
  'UPDATE system_config_tab SET status=0 WHERE id=11', 'DELETE FROM system_config WHERE id=10',
  'UPDATE system_config SET config_tab_id=26 WHERE id=14', 'UPDATE system_config SET status=0 WHERE id=10',
  "UPDATE system_config SET value='[1]' WHERE id=11",
  "INSERT INTO system_config(id,menu_name,config_tab_id,status,value) VALUES(41,'integral_ratio',26,0,'99')",
])('rejects missing, hidden, mismatched, duplicate or corrupt pricing sources: %s', async sql => {
  const input = await open();
  await f.exec(sql);
  const before = await snapshot();
  expect([404, 503]).toContain((await call(path)).status);
  expect([404, 503]).toContain((await call(save, full, input)).status);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});
it.each([
  "UPDATE system_role SET rules='config.manage' WHERE id=8100", 'DELETE FROM system_log',
  "UPDATE system_config SET value='1' WHERE id=11", "UPDATE system_config SET sort=99 WHERE id=14",
])('rolls back and leaves KV untouched on audit-time drift: %s', async sql => {
  const input = await open(), before = await snapshot();
  await f.exec(`CREATE FUNCTION alter_settings() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER mutate AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_settings()`);
  try {
    expect((await call(save, full, { ...input, integral_ratio: '0.5' })).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(configDelete).not.toHaveBeenCalled();
  } finally { await f.exec('DROP TRIGGER mutate ON system_log; DROP FUNCTION alter_settings()'); }
});
