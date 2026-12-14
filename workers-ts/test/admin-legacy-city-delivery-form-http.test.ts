import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemLog, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { cityPrepareInput } from '@/services/admin/AdminCityDeliverySettingsInput';
import { ApiErrorCode } from '@/utils/errors';
import { CITY_DELIVERY_CREDENTIAL_KEYS, CITY_DELIVERY_FLAG_KEYS } from '../../view/common/cityDeliverySettings';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const prefix = '/adminapi/setting/config/edit_new_build/', path = prefix + 'city_deliver';
const view = 'city_delivery_settings.view', manage = 'city_delivery_settings.manage';
const denied = [manage + ',order.view', 'config.manage', 'config.manage,site_text.manage', 'city_delivery_record.view', '9210', '9211'];
const initial = { city_delivery_status: 0, self_delivery_status: 0, dada_delivery_status: 0, uu_delivery_status: 0 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No dispatch or provider access'));
  f = await adminLegacyHttp([systemConfig, systemLog], [manage, view, '1490', ...denied], crypto.randomUUID(), { syntheticCityCipher: true });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8103));
  const menu = { type: 1, authType: 1, access: 1, uniqueAuth: 'setting-city-delivery-setting', menuPath: '/admin/setting/city/delivery/setting' };
  await f.db.insert(systemMenus).values([{ ...menu, id: 1490 }, { ...menu, id: 9210 },
    { id: 9211, type: 1, authType: 2, access: 1, uniqueAuth: manage, apiUrl: path, methods: 'GET' }]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemConfig); await f.db.delete(systemLog);
  await f.db.insert(systemConfig).values([
    ...CITY_DELIVERY_FLAG_KEYS.map((menuName, i) => ({ id: i + 1, menuName, sort: 10, value: '"0"' })),
    ...CITY_DELIVERY_CREDENTIAL_KEYS.map((menuName, i) => ({ id: i + 11, menuName, value: 'PRIVATE historical ' + i })),
    { id: 21, menuName: 'city_delivery_status', value: '1', sort: 2 },
    { id: 22, menuName: 'self_delivery_status', value: '1', sort: 90, isStore: 1 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
const snapshot = async () => ({ rows: await f.db.select().from(systemConfig).orderBy(systemConfig.id), logs: await f.db.select().from(systemLog) });
type Form = { editable: boolean; url: string; confirm_url: string; issues: string[];
  rules: { field: string; value: unknown; props?: { rule: { field: string; state: unknown }[] } }[] };
async function form(role: string | null = manage, url = path, headers?: Record<string, string>) {
  const res = await f.request(url, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; msg: string; data: Form }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|city:v1:|authVersion|DADA_APP_SECRET|ciphertext/u);
  return body;
}
async function submit(action: string, body: unknown, role = manage) {
  const res = await f.request('/adminapi/' + action, role, 'POST', JSON.stringify(body));
  return res.json<{ status: number; msg: string; data: { state: string; payload_hash: string } }>();
}
const values = (data: Form) => Object.fromEntries(data.rules.map(rule => [rule.field, rule.value]));

it('enforces the exact city-delivery viewer and preserves the five earlier literal handlers', async () => {
  const before = await snapshot();
  for (const key of [path, prefix + ':type']) {
    expect(requiredAdminPermission('GET', key)).toBe(view);
    expect(requiredAdminPermission('HEAD', key)).toBe(view);
    expect(requiredAdminPermission('POST', key)).toBeNull();
  }
  expect(requiredAdminPermission('GET', prefix + 'unknown')).toBeNull();
  for (const [key, grant] of Object.entries({ pc: 'pc_base.view', routine: 'wechat_routine.view', app: 'wechat_app.view',
    wxopen: 'wechat_open.view', wechat: 'wechat_base.view' })) {
    expect(requiredAdminPermission('GET', prefix + key)).toBe(grant);
    expect((await (await f.request(prefix + key, manage)).json<{status: number}>()).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await form(null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const role of denied) expect((await form(role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  for (const role of [view, '1490']) {
    const result = await form(role);
    expect(result, result.msg).toMatchObject({ status: 200, data: { editable: false } });
    expect((await submit(result.data.url, values(result.data), role)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await f.request(path, view, 'HEAD')).status).toBe(200);
  expect(await snapshot()).toEqual(before);
});

it('projects the ten fields without secrets, then prepares and confirms only self delivery using the returned values', async () => {
  const before = await snapshot(), result = await form();
  expect(result, result.msg).toMatchObject({ status: 200, data: { method: 'POST', editable: true, confirmation_required: true,
    url: 'config/city-delivery/intent', confirm_url: 'config/city-delivery/confirm' } });
  const data = result.data, input = cityPrepareInput(values(data));
  expect(input.flags).toEqual(initial);
  expect(input.credentials).toEqual(Object.fromEntries(CITY_DELIVERY_CREDENTIAL_KEYS.map(key => [key, { action: 'keep' }])));
  expect(data.issues).toContain('config_duplicate:city_delivery_status');
  const rules = data.rules.find(row => row.field === 'credentials')!.props!.rule;
  expect(rules.map(rule => rule.field)).toEqual(CITY_DELIVERY_CREDENTIAL_KEYS);
  for (const rule of rules)
    expect(rule.state).toMatchObject({ configured: false, source: 'none', issues: ['legacy_plaintext_not_adopted'] });
  expect(await snapshot()).toEqual(before);
  input.flags.city_delivery_status = input.flags.self_delivery_status = 1;
  const prepared = await submit(data.url, input);
  expect(prepared, prepared.msg).toMatchObject({ status: 200, data: { state: 'prepared' } });
  expect((await snapshot()).rows).toEqual(before.rows);
  const proof = { client_nonce: input.client_nonce, request_id: input.request_id, payload_hash: prepared.data.payload_hash };
  const confirmed = await submit(data.confirm_url, proof);
  expect(confirmed, confirmed.msg).toMatchObject({ status: 200, data: { flags: input.flags } });
  expect(await submit(data.confirm_url, proof)).toEqual(confirmed);
  const updated = cityPrepareInput(values((await form()).data));
  expect(updated.flags).toEqual(input.flags);
  expect(updated.revision).not.toBe(input.revision);
  expect((await snapshot()).rows.filter(row => row.id > 4)).toEqual(before.rows.filter(row => row.id > 4));
});

it('refuses alternate paths, unknown types, query parameters and any tenant overrides', async () => {
  for (const url of [prefix + 'city_delivery', prefix + 'city%5Fdeliver', prefix + '0', path + '?tab_id=26'])
    expect((await form(view, url)).status, url).toBe(400);
  expect((await form(manage, path, { 'x-supplier-id': '2' })).status).toBe(400);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('fails closed on changed winners, invalid flags and normalized aliases without preparing an intent', async () => {
  const { data } = await form(), input = values(data);
  await f.db.update(systemConfig).set({ value: 'bad' }).where(eq(systemConfig.id, 1));
  expect((await submit(data.url, input)).status).toBe(409);
  const incomplete = await form();
  expect(values(incomplete.data).flags).toMatchObject({ city_delivery_status: null });
  expect((await submit(data.url, values(incomplete.data))).status).toBe(400);
  await f.db.insert(systemConfig).values({ id: 23, menuName: ' DADA_APP_KEY ', value: 'PRIVATE alias' });
  const alias = await form();
  expect(alias.data.issues).toContain('config_alias:dada_app_key');
  expect(alias.data.editable).toBe(false);
  expect((await snapshot()).logs).toHaveLength(0);
});
