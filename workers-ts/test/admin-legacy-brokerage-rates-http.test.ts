import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { agentLevel, systemAdmin, systemConfig as config, systemConfigTab as tab, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { applyBrokerageUplift, parsePercentBasisPoints } from '@/services/order/OrderBrokerageService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/agent/config/', form = root + 'edit_basics', path = form + '?tab_id=77', save = root + 'save_basics';
const grant = 'brokerage_rates.manage', both = 'config.manage,distribution.manage', full = both + ',' + grant;
const other = full + ',user.view', denied = [full + ',order.manage', both, grant, 'config.manage,' + grant,
  'distribution.manage,' + grant, both + ',28,835,836', both + ',agent_level.manage'];
const keys = ['store_brokerage_ratio', 'store_brokerage_two'];
const configDelete = vi.fn(async (_key: string) => {});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([tab, config, agentLevel, systemLog], [full, other, ...denied], crypto.randomUUID(), { configDelete });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([
    { id: 28, type: 1, authType: 1, access: 1, menuPath: '/admin/setting/system_config_retail/2/9' },
    { id: 835, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: form.slice(10), uniqueAuth: grant },
    { id: 836, type: 1, authType: 2, access: 1, methods: 'POST', apiUrl: save.slice(10), uniqueAuth: grant },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear(); configDelete.mockClear();
  await f.db.delete(tab); await f.db.delete(config); await f.db.delete(systemLog); await f.db.delete(agentLevel);
  await f.db.insert(tab).values([{ id: 9, engTitle: 'fenxiao' }, { id: 77, pid: 9, engTitle: 'brokerage_set' }]);
  await f.db.insert(config).values(keys.map((menuName, i) => ({ id: i ? 87 : 49, menuName, configTabId: 77, status: 1,
    type: 'text', value: i ? '5' : '"10"', parameter: 'PRIVATE', desc: 'PRIVATE' })));
  await f.db.insert(config).values([
    { id: 101, menuName: keys[0], configTabId: 77, status: 1, isStore: 1, value: 'PRIVATE' },
    { id: 102, menuName: 'store_brokerage_binding_status', configTabId: 76, status: 1, value: '1' },
    { id: 103, menuName: 'is_self_brokerage', configTabId: 77, status: 1, value: '0' },
  ]);
  await f.db.insert(agentLevel).values([{ id: 1, oneBrokerage: 20 }, { id: 2, twoBrokerage: 50 },
    { id: 3, isDel: 1, oneBrokerage: 999 }, { id: 4, status: 0, twoBrokerage: 999 }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { rows: await f.db.select().from(config).orderBy(config.id), logs: await f.db.select().from(systemLog),
    levels: await f.db.select().from(agentLevel).orderBy(agentLevel.id),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function call(url: string, role: string | null = full, input?: unknown, extra: Record<string, string> = {}) {
  const res = await f.request(url, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; msg: string; data: { rules: { field: string; value: unknown }[]; revision: string } }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|is_self_brokerage|binding_status|synthetic-/u);
  return body;
}
async function open() {
  const body = await call(path);
  expect(body, body.msg).toMatchObject({ status: 200, data: { title: '分销返佣比例', method: 'POST',
    action: 'agent/config/save_basics', status: true } });
  expect(body.data.rules.map(row => row.field)).toEqual(['tab_id', 'revision', 'request_id', ...keys]);
  return Object.fromEntries(body.data.rules.map(row => [row.field, row.value]));
}

it('requires all platform grants, an exact tab and an explicit action independent of legacy menus', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, form)).toBe(grant);
  expect(requiredAdminPermission('POST', save)).toBe(grant);
  for (const [verb, url] of [['GET', save], ['POST', form], ['PUT', save]]) expect(requiredAdminPermission(verb, url)).toBeNull();
  const before = await snapshot(), body = await open();
  expect(body).toMatchObject({ store_brokerage_ratio: '10.00', store_brokerage_two: '5.00', tab_id: 77,
    revision: expect.stringMatching(/^[a-f0-9]{64}$/u) });
  for (const role of denied) {
    expect((await call(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(save, role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const role of [null, 'customer']) expect((await call(path, role)).status).not.toBe(200);
  expect(await (await f.request(path, full, 'HEAD')).text()).toBe('');
  for (const url of [form, form + '?tab_id=9', form + '?tab_id=76', path + '&tab_id=77', path + '&is_store=0'])
    expect((await call(url)).status).toBe(400);
  expect((await call(path, full, undefined, { 'X-Store-Id': '0' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});

it('stores only two rates, preserves unrelated policy and replays cache eviction without changing the receipt', async () => {
  const before = await snapshot(), input = { ...await open(), store_brokerage_ratio: '20.25', store_brokerage_two: '10' };
  configDelete.mockRejectedValueOnce(Error('cache unavailable'));
  const first = await call(save, full, input);
  expect(first).toMatchObject({ status: 200, data: { cache_status: 'pending', committed: true, replayed: false } });
  const saved = await snapshot();
  before.rows[0].value = '"20.25"'; before.rows[1].value = '"10.00"';
  expect(saved).toEqual({ ...before, logs: [expect.objectContaining({ type: 'brokerage_rates', method: 'POST', adminId: 8100 })] });
  expect(configDelete.mock.calls).toEqual(keys.map(key => ['cfg_' + key]));
  const read = await f.session.container.systemConfigDao.getValues(keys);
  expect(applyBrokerageUplift(parsePercentBasisPoints(read[keys[0]], 'first'), 20)).toBe(2430);
  expect(applyBrokerageUplift(parsePercentBasisPoints(read[keys[1]], 'second'), 50)).toBe(1500);
  expect((await open()).revision).toBe(first.data.revision);
  expect(await call(save, full, input)).toMatchObject({ status: 200, data: { ...first.data, replayed: true, cache_status: 'cleared' } });
  expect((await call(save, full, { ...input, store_brokerage_two: '11' })).status).toBe(409);
  expect((await call(save, full, { ...input, request_id: crypto.randomUUID() })).status).toBe(409);
  expect(configDelete).toHaveBeenCalledTimes(4);
  expect(await snapshot()).toEqual(saved);
});

it('rejects cross-actor writes, alternate fields, invalid basis points and unsafe uplift combinations', async () => {
  const input = await open(), before = await snapshot();
  for (const patch of [{ tab_id: 76 }, { store_brokerage_binding_status: 2 }, { is_self_brokerage: 1 },
    { store_brokerage_two: 0.1 }, { store_brokerage_two: '1e1' }, { store_brokerage_ratio: '0.001' },
    { store_brokerage_ratio: '100.01' }, { store_brokerage_two: '91' }, { store_brokerage_two: undefined },
    { store_brokerage_ratio: '50', store_brokerage_two: '30' }, { request_id: 'bogus' }])
    expect((await call(save, full, { ...input, ...patch })).status).toBe(400);
  expect((await call(save, full, JSON.stringify(input).replace('{', '{"tab_id":77,'))).status).toBe(400);
  expect((await call(save + '?tab_id=77', full, input)).status).toBe(400);
  expect((await call(save, other, input)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  await f.db.update(agentLevel).set({ twoBrokerage: 60 }).where(eq(agentLevel.id, 2));
  expect((await call(save, full, input)).status).toBe(409);
  expect(configDelete).not.toHaveBeenCalled();
});

it('prevents a temporarily excessive total while the two cache keys expire independently', async () => {
  const input = await open();
  // 76 * 1.2 + 0 is safe, as is 10 * 1.2 + 58 * 1.5 when taken separately.
  const first = { ...input, store_brokerage_ratio: '76', store_brokerage_two: '0' };
  expect((await call(save, full, first)).status).toBe(200);
  const next = { ...await open(), store_brokerage_ratio: '10', store_brokerage_two: '58' };
  const saved = await snapshot();
  expect(await call(save, full, next)).toMatchObject({ status: 400, msg: '请先下调原比例，确认生效后再提高另一项' });
  expect(await snapshot()).toEqual(saved);
  expect(configDelete).toHaveBeenCalledTimes(2);
});

it.each([
  'UPDATE system_config_tab SET status=0 WHERE id=9', 'UPDATE system_config_tab SET pid=1 WHERE id=77',
  'DELETE FROM system_config WHERE id=49', 'UPDATE system_config SET status=0 WHERE id=87',
  "UPDATE system_config SET value='[1]' WHERE id=49",
  "INSERT INTO system_config(id,menu_name,config_tab_id,status,value) VALUES(111,'store_brokerage_ratio',26,0,'99')",
])('rejects incomplete, mismatched or ambiguous sources %s', async sql => {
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
  "UPDATE system_config SET sort=99 WHERE id=49", "UPDATE agent_level SET one_brokerage=99 WHERE id=1",
])('rolls back all rows on audit-time drift %s', async sql => {
  const input = await open(), before = await snapshot();
  await f.exec(`CREATE FUNCTION alter_rates() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER mutate AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_rates()`);
  try {
    expect((await call(save, full, { ...input, store_brokerage_ratio: '5' })).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(configDelete).not.toHaveBeenCalled();
  } finally { await f.exec('DROP TRIGGER mutate ON system_log; DROP FUNCTION alter_rates()'); }
});
