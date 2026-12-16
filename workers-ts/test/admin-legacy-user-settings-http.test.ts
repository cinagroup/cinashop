import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCache, storeCouponIssue, storeNewcomer, storeProduct, storeProductAttrValue, systemAdmin, systemConfig, systemLog, systemMenus } from '@/models/schema';
import { REGISTER_CONFIG_KEYS } from '@/services/activity/AdminNewcomerService';
import { loadRegistrationState } from '@/services/activity/StoreNewcomerService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const prefix = '/adminapi/setting/config/user/';
const manage = 'config.manage,user_settings.manage', view = 'config.view,user_settings.view', division = manage + ',user.manage';
const denied = [division, 'config.manage', 'user_settings.manage', 'config.manage,91720,91721'];
const configDelete = vi.fn(async (_key: string) => {});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
type Settings = { catalog_revision: string; settings: Record<string, unknown>; revision: string; missing_keys: string[]; selected_coupons?: unknown[] };
type Result = { status: number; msg: string; data: Settings };

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
  f = await adminLegacyHttp([systemConfig, systemLog, legacyCache, storeCouponIssue, storeNewcomer, storeProduct, storeProductAttrValue],
    [manage, view, ...denied], crypto.randomUUID(), { configDelete });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values(['GET', 'POST'].map((methods, i) => ({
    id: 91720 + i, type: 1, access: 1, authType: 2, methods, apiUrl: 'setting/config/user/<type>',
    uniqueAuth: 'user_settings.' + (i ? 'manage' : 'view'),
  })));
  await f.db.insert(storeProduct).values([8, 9, 10].map(id => ({ id, storeName: '商品' + id, isShow: 1, isVerify: 1,
    stock: 20, type: id === 10 ? 2 : 0, relationId: id === 10 ? 99 : 0 })));
  await f.db.insert(storeCouponIssue).values([{}, { appType: 1 }, { status: 0 }, { isPermanent: 0 },
    { startTime: new Date(0) }, { startTime: new Date(0), endTime: new Date(1000) }, { day: 0, useEndTime: new Date(1000) }].map((row, i) =>
    ({ id: 51 + i, title: '注册券' + i, day: 5, isPermanent: 1, status: 1, appType: 0, ...row })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear(); configDelete.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(systemConfig);
  await f.db.delete(legacyCache);
  await f.db.delete(storeProductAttrValue);
  await f.db.delete(storeNewcomer);
  const [item] = await f.db.insert(storeNewcomer).values({ productId: 8, price: '2.30', sales: 3 }).returning();
  await f.db.insert(storeProductAttrValue).values([
    ...[8, 9, 10].map(id => ({ productId: id, unique: 'base' + id, stock: 20, price: '8.00', suk: '蓝色' })),
    { type: 7, productId: item.id, unique: 'OFFER008', stock: 20, price: '2.30', suk: '蓝色' },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});

async function call(type: string, role: string | null = manage, value?: unknown, headers?: Record<string, string>) {
  const body = typeof value === 'string' ? value : JSON.stringify(value);
  const res = await f.request(prefix + type, role, body === undefined ? 'GET' : 'POST', body, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<Result>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/raw_values|synthetic-|PRIVATE/u);
  return result;
}
async function read(type: string, role = manage) {
  const result = await call(type, role);
  expect(result.status, result.msg).toBe(200);
  expect(result.data.revision).toMatch(/^[a-f0-9]{64}$/u);
  return result.data;
}
const make = (type: string, { settings, revision }: Settings) => ({
  request_id: crypto.randomUUID(), revision,
  ...type === 'svip' ? { member_card_status: 1, svip_price_status: 0 } :
    type === 'level' ? { member_func_status: 1, level_activate_status: 1, level_extend_info: [], level_integral_status: 1,
      level_give_integral: 7, level_money_status: 1, level_give_money: '15', level_coupon_status: 0, level_give_coupon: [],
      coupon_revisions: [] } : { ...settings, newcomer_agreement: '新客须知', newcomer_status: 1, register_integral_status: 1, register_give_integral: 9,
      register_coupon_status: 1, register_give_coupon: [51] },
});
const logs = () => f.db.select().from(systemLog);
const state = async () => [await f.db.select().from(systemConfig).orderBy(systemConfig.id), await f.db.select().from(legacyCache),
  await logs(), await f.db.select().from(storeNewcomer), await f.db.select().from(storeProductAttrValue).orderBy(storeProductAttrValue.id)];

it('requires both grants, excludes division actors, customers and copied numeric menus and closes the body namespace', async () => {
  for (const type of ['register', 'level', 'svip']) {
    expect(requiredAdminPermission('GET', prefix + type)).toBe('user_settings.view');
    expect(requiredAdminPermission('POST', prefix + type)).toBe('user_settings.manage');
    const body = make(type, await read(type, view));
    for (const role of denied) {
      expect((await call(type, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
      expect((await call(type, role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    }
    expect((await call(type, view, body)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(type, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await call(type, 'customer')).status).not.toBe(200);
    expect((await call(type, manage, { ...body, order_give_exp: 9 })).status).toBe(400);
    expect((await call(type, manage, '{"key":1,"key":2}')).status).toBe(400);
    expect((await call(type, manage, body, { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await call(type, manage, undefined, { 'x-supplier-id': '8' })).status).toBe(400);
  }
  for (const bad of ['other', 'SVIP', '%73vip', 'register?store_id=3']) expect((await call(bad)).status).toBe(400);
  expect(await logs()).toEqual([]);
  expect(configDelete).not.toHaveBeenCalled();
});

it.each([['svip', 'paid-membership', 2], ['level', 'level-activation', 9]] as const)(
  'shares %s settings, receipt and replay with the dedicated editor', async (type, modern, count) => {
    const initial = await read(type), body = make(type, initial);
    expect(initial.missing_keys).toHaveLength(count);
    const result = await call(type, manage, body);
    expect(result.status, result.msg).toBe(200);
    expect(result.data).toMatchObject({ committed: true, request_id: body.request_id, cache_status: 'cleared' });
    expect(configDelete).toHaveBeenCalledTimes(count);
    const after = await read(type, view);
    expect(after.missing_keys).toEqual([]);
    expect(after.revision).toBe(result.data.revision);
    expect(after.settings).toMatchObject(type === 'svip' ? { member_card_status: 1, svip_price_status: 0 } :
      { level_give_integral: 7, level_give_money: '15' });
    const path = '/adminapi/config/' + modern;
    const editor = await (await f.request(path, 'config.manage')).json<Result>();
    expect(editor.data).toMatchObject({ settings: after.settings, revision: after.revision });
    const foreign = await (await f.request(path, 'config.manage', 'POST', JSON.stringify(body))).json<Result>();
    expect(foreign.status).toBe(400);
    const replay = await (await f.request(path, manage, 'POST', JSON.stringify(body))).json<Result>();
    expect(replay.status, replay.msg).toBe(200);
    expect(replay.data).toEqual(result.data);
    expect((await call(type, manage, body)).data).toEqual(result.data);
    expect((await call(type, manage, { ...body, request_id: crypto.randomUUID() })).status).toBe(400);
    expect(await logs()).toHaveLength(1);
    expect(await f.db.select().from(systemConfig)).toHaveLength(count);
  });

it('writes just registration settings and agreement, checks coupons, preserves inventory and retries pending KV work', async () => {
  await f.db.insert(systemConfig).values({ isStore: 1, menuName: 'register_give_integral', value: '777' });
  const initial = await read('register'), body = make('register', initial), before = await state();
  expect(initial.missing_keys).toEqual([...REGISTER_CONFIG_KEYS]);
  for (const patch of [{ register_give_coupon: [] }, ...[52, 53, 54, 55, 56, 57, 58].map(id => ({ register_give_coupon: [id] })),
    { register_give_coupon: [51, 51] }, { product: [] }, { newcomer_agreement: '<b>新客</b>' }, { level_money_status: 1 }])
    expect((await call('register', manage, { ...body, ...patch })).status, JSON.stringify(patch)).toBe(400);
  expect(await state()).toEqual(before);
  configDelete.mockRejectedValueOnce(Error('synthetic KV failure'));
  const saved = await call('register', manage, body);
  expect(saved.status, saved.msg).toBe(200);
  expect(saved.data).toMatchObject({ committed: true, request_id: body.request_id, cache_status: 'pending' });
  expect(configDelete.mock.calls.map(([key]) => key)).toEqual(REGISTER_CONFIG_KEYS.map(key => 'cfg_' + key));
  const current = await read('register', view);
  expect(current).toMatchObject({ revision: saved.data.revision, missing_keys: [], newcomer_agreement: '新客须知',
    settings: { register_give_integral: 9, register_give_coupon: [51] }, selected_coupons: [{ id: 51, title: '注册券0' }] });
  const after = await state();
  const stateForBuyer = await loadRegistrationState(f.session.container, {
    CONFIG_KV: { get: async () => null, put: async () => {}, delete: configDelete },
  });
  expect(stateForBuyer.gifts).toEqual({ enabled: true, integral: 9, moneyUnits: 0, couponIds: [51] });
  expect(after[0]).toHaveLength(17);
  expect(after[0][0]).toMatchObject({ value: '777', isStore: 1 });
  expect(after[3]).toEqual(before[3]);
  expect(JSON.stringify(after[2])).not.toContain('新客须知');
  expect((await call('register', manage, body)).data).toEqual({ ...saved.data, cache_status: 'cleared' });
  expect((await call('register', manage, { ...body, newcomer_agreement: '另一份' })).status).toBe(409);
  expect((await call('register', manage, { ...body, request_id: crypto.randomUUID() })).status).toBe(409);
  expect(await state()).toEqual(after);
  expect(await logs()).toHaveLength(1);
});

it.each(['register', 'level', 'svip'])('rolls back %s for late revocation, altered keys and deleted receipts', async type => {
  const body = make(type, await read(type)), before = await state();
  for (const change of ["DELETE FROM system_log WHERE id=NEW.id", "UPDATE system_config SET value='777'",
    "UPDATE system_role SET rules='config.manage' WHERE id=8100"]) {
    await f.exec('CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
      '; RETURN NEW; END $$; CREATE TRIGGER break_write AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()');
    try {
      expect((await call(type, manage, body)).status, change).toBe(change.startsWith('UPDATE system_role') ? ApiErrorCode.ERR_AUTH : 500);
    } finally { await f.exec('DROP TRIGGER break_write ON system_log; DROP FUNCTION sabotage()'); }
    expect(await state()).toEqual(before);
    expect(configDelete).not.toHaveBeenCalled();
  }
});

it('uses the catalog version for explicit full replacements, reuses SKU identities and never changes base stock', async () => {
  const view = await read('register'), before = await state();
  const product = [8, 9].map(id => ({ product_id: id, attr: [{ unique: 'base' + id, price: '3.50' }] }));
  const body = { ...make('register', view), product, catalog_revision: view.catalog_revision };
  for (const patch of [{ catalog_revision: '0'.repeat(64) }, { product: [{ product_id: 10, attr: [{ unique: 'base10', price: '1' }] }] },
    { product: [{ product_id: 9, attr: [{ unique: 'base8', price: '1' }] }] }, { product: [{ ...product[0], stock: 99 }] }]) {
    expect((await call('register', manage, { ...body, ...patch })).status).toBe('catalog_revision' in patch ? 409 : 400);
    expect(await state()).toEqual(before);
  }
  await f.exec("CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE store_newcomer SET price=99; RETURN NEW; END $$; CREATE TRIGGER break_catalog AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()");
  try { expect((await call('register', manage, body)).status).toBe(409); }
  finally { await f.exec('DROP TRIGGER break_catalog ON system_log; DROP FUNCTION sabotage()'); }
  expect(await state()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
  const result = await call('register', manage, body);
  expect(result.status, result.msg).toBe(200);
  const current = await read('register');
  expect(current.catalog_revision).not.toBe(view.catalog_revision);
  expect(current).toMatchObject({ product: [{ product_id: 8, price: '3.50', attr: [{ unique: 'base8', activity_unique: 'OFFER008' }] },
    { product_id: 9, price: '3.50', attr: [{ unique: 'base9' }] }] });
  const modern = await (await f.request('/adminapi/config/user/register', 'config.manage')).json<Result>();
  expect(modern.status, modern.msg).toBe(200);
  expect(modern.data).toMatchObject({ product, newcomer_agreement: '新客须知', register_give_integral: 9 });
  const after = await state();
  expect(after[4].slice(0, 3)).toEqual(before[4].slice(0, 3));
  expect(after[3][0]).toMatchObject({ productId: 8, sales: 3 });
  expect((await call('register', manage, body)).data).toEqual(result.data);
  expect(await state()).toEqual(after);
  const clear = { ...make('register', current), product: [], catalog_revision: current.catalog_revision };
  expect((await call('register', manage, clear)).status).toBe(200);
  expect(await read('register')).toMatchObject({ product: [] });
  expect((await f.db.select().from(storeNewcomer)).map(row => row.isDel)).toEqual([1, 1]);
});

it('does not turn corrupt settings, retired identities or mixed catalogs into an editable default', async () => {
  for (const [menuName, value] of [['register_give_money', 'PRIVATE'], ['routine_auth_type', '[1,1]'],
    ['register_give_coupon', '{"id":51}'], ['register_integral_status', 'enabled']]) {
    await f.db.insert(systemConfig).values({ menuName, value });
    expect((await call('register')).status).toBe(503);
    await f.db.delete(systemConfig);
  }
  await f.db.insert(systemConfig).values([0, 1].map(value => ({ menuName: 'register_money_status', value: String(value) })));
  expect((await call('register')).status).toBe(503);
  await f.db.delete(systemConfig);
  await f.db.update(storeProductAttrValue).set({ isRetired: 1 }).where(eq(storeProductAttrValue.type, 7));
  expect((await call('register')).status).toBe(503);
  await f.db.update(storeProductAttrValue).set({ isRetired: 0 });
  await f.db.update(storeNewcomer).set({ relationId: 99 });
  expect((await call('register')).status).toBe(503);
  expect(await logs()).toEqual([]);
  expect(configDelete).not.toHaveBeenCalled();
});
