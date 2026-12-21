import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { erpAuthState, erpConnection, erpCredential, erpOperation } from '@/models/erp';
import { systemAdmin, systemConfig, systemLog, systemMenus, systemRole, systemStore, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { erpCredentialAad, readErpConfig } from '@/services/erp/ErpConnectionPolicy';
import { ErpSecretCodec } from '@/services/erp/ErpSecretCodec';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/store/erp/shop', grant = 'erp_shop.view', manage = 'erp.connection.manage', store = 'store.manage';
const full = [grant, manage, store].join(','), division = full + ',user.view';
const denied = [grant, store + ',' + manage, store + ',' + manage + ',9101,9102', grant + ',' + manage,
  grant + ',' + store + ',erp.connection.view', division];
const open = 'erp_open', appKey = 'synthetic_app', appSecret = 'PRIVATE-synthetic-secret', token = 'PRIVATE-synthetic-token';
const id = crypto.randomUUID(), authStateHash = 'a'.repeat(64), hash = 'b'.repeat(64);
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const shops = [{ shop_id: 13, shop_name: '华北二店' }, { shop_id: 8, shop_name: '华北一店' }];
const page = (data: unknown) => Response.json({ code: 0, data });
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No live ERP network'));
  f = await adminLegacyHttp([systemConfig, systemStore, systemSupplier, systemLog], [full, division, ...denied]);
  session.mockReturnValue(f.session);
  f.env.ERP_CONFIG_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  await f.exec(readFileSync(resolve(import.meta.dirname, '../src/migrations/maintenance/0181_erp_connection_lifecycle.sql'), 'utf8'));
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values([grant, ''].map((uniqueAuth, i) => ({
    id: 9101 + i, type: 1, access: 1, authType: 2, methods: 'GET', apiUrl: 'store/erp/shop', uniqueAuth,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  vi.mocked(fetch).mockReset().mockRejectedValue(Error('Unexpected provider request'));
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE erp_credential,erp_auth_state,erp_operation,erp_connection,system_store,system_supplier,system_config,system_log');
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemConfig).values(Object.entries({ erp_open: '1', erp_type: '1', jst_appkey: appKey,
    jst_appsecret: appSecret, jst_default_shopid: '8' }).map(([menuName, value]) => ({ menuName, value: JSON.stringify(value) })));
  const { fingerprint: credentialFingerprint } = await readErpConfig(f.db, f.env);
  const now = Math.floor(Date.now() / 1000), codec = new ErpSecretCodec(f.env);
  const [connection] = await f.db.insert(erpConnection).values({
    id, provider: 'jushuitan', name: 'PRIVATE', state: 'active', revision: 2, appKey, credentialFingerprint,
    capabilityHash: hash, capabilityVersion: 1, rotatedAt: now - 100, createdBy: 8100, updatedBy: 8100,
    createdAt: now - 100, updatedAt: now, scopeRevision: 2, shopObservationHash: hash,
    bindings: [{ providerShopId: 8, storeId: 0, supplierId: 0 }],
  }).returning();
  await f.db.insert(erpAuthState).values({ stateHash: authStateHash, connectionId: id, connectionRevision: 1,
    capabilityVersion: 1, appKey, credentialFingerprint, actorId: 8100, actorAuthVersion: 'd'.repeat(32),
    actorExpiresAt: now + 500, requiredPermission: manage, createdAt: now - 80, expiresAt: now + 60,
    state: 'consumed', codeHash: hash, consumedAt: now - 45 });
  await f.db.insert(erpCredential).values({ connectionId: id, version: 1, appKey, credentialFingerprint,
    accessTokenSealed: await codec.seal(token, erpCredentialAad(connection, 1, 'access')),
    refreshTokenSealed: await codec.seal('PRIVATE-refresh', erpCredentialAad(connection, 1, 'refresh')),
    issuedAt: now - 45, expiresAt: now + 600, refreshAfter: now + 550, authStateHash, shopObservationHash: hash,
    updatedAt: now - 45, state: 'usable' });
});
afterEach(() => { expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); });
async function read(suffix = '', role: string | null = full, extra?: Record<string, string>) {
  const response = await f.request(path + suffix, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const value = await response.json<{ status: number; data: unknown; msg: string }>();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|synthetic_app|access_token|jst_|erp_connection|SELECT |capability|credential/i);
  if (value.status !== 200) expect(value.data).toBeNull();
  return value;
}
async function snapshot() {
  const state = [];
  for (const table of [erpConnection, erpAuthState, erpCredential, erpOperation, systemConfig, systemLog, systemStore])
    state.push(await f.db.select().from(table));
  return state;
}

it('returns the provider page in order without projecting account fields, changing bindings or caching an earlier page', async () => {
  const before = await snapshot();
  vi.mocked(fetch).mockResolvedValueOnce(page({ datas: [{ ...shops[0], shop_id: '13', phone: 'PRIVATE' }, shops[1]], has_next: true }))
    .mockResolvedValueOnce(page({ shops: [], has_next: false }));
  const result = await read('?page=3&limit=2');
  expect(result, result.msg).toMatchObject({ status: 200, data: shops });
  expect(await read()).toMatchObject({ status: 200, data: [] });
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [index, [url, init]] of vi.mocked(fetch).mock.calls.entries()) {
    expect(url).toBe('https://openapi.jushuitan.com/open/shops/query');
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual' });
    const params = new URLSearchParams(String(init?.body));
    expect(params.get('access_token')).toBe(token);
    expect(params.get('app_key')).toBe(appKey);
    expect(params.has('sign')).toBe(true);
    expect(JSON.parse(params.get('biz')!)).toEqual(index === 0 ? { page_index: 3, page_size: 2 } : { page_index: 1, page_size: 20 });
  }
  expect(await snapshot()).toEqual(before);
});

it('permits explicitly authorized selection before binding and returns no shops when ERP is switched off', async () => {
  await f.db.update(erpConnection).set({ state: 'enrolled', bindings: [], shopObservationHash: null });
  await f.db.update(erpCredential).set({ shopObservationHash: null });
  vi.mocked(fetch).mockResolvedValueOnce(page({ shops }));
  expect(await read()).toMatchObject({ status: 200, data: shops });
  await f.db.update(systemConfig).set({ value: '0' }).where(eq(systemConfig.menuName, open));
  expect(await read()).toMatchObject({ status: 200, data: [] });
  await f.db.delete(systemConfig).where(eq(systemConfig.menuName, open));
  expect(await read()).toMatchObject({ status: 200, data: [] });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('requires platform scope, explicit shop, store and ERP management authority before access', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(grant);
  for (const role of denied) expect((await read('', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  for (const role of [null, 'customer']) expect((await read('', role)).status).not.toBe(200);
  for (const suffix of ['?page=0', '?page=01', '?limit=51', '?limit=0', '?page=1001', '?page=1&page=2', '?shop_id=8',
    '?connection=' + id, '?store_id=1', '?supplier_id=1']) expect((await read(suffix)).status, suffix).toBe(400);
  expect((await read('', full, { 'X-Store-Id': '7' })).status).toBe(400);
  expect((await f.request('/api/admin/store/erp/shop', full)).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

it('refuses stale ownership, credential and schema evidence before issuing the query', async () => {
  await f.db.update(erpConnection).set({ state: 'disabled' });
  expect((await read()).status).toBe(503);
  await f.db.update(erpConnection).set({ state: 'active', bindings: [{ providerShopId: 8, storeId: 99, supplierId: 0 }] });
  expect((await read()).status).not.toBe(200);
  await f.db.update(erpConnection).set({ bindings: [{ providerShopId: 8, storeId: 0, supplierId: 0 }] });
  await f.db.update(erpCredential).set({ shopObservationHash: 'c'.repeat(64) });
  expect((await read()).status).toBe(503);
  await f.db.update(erpCredential).set({ shopObservationHash: hash });
  await f.exec('ALTER TABLE system_store DISABLE TRIGGER erp_store_scope_write_barrier');
  try { expect((await read()).status).toBe(503); }
  finally { await f.exec('ALTER TABLE system_store ENABLE TRIGGER erp_store_scope_write_barrier'); }
  await f.db.update(erpCredential).set({ expiresAt: Math.floor(Date.now()/1000) - 1, refreshAfter: Math.floor(Date.now()/1000) - 5 });
  expect((await read()).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects ambiguous, incomplete, failed or oversized provider pages as a whole', async () => {
  const before = await snapshot();
  for (const payload of [{ shops: [shops[0], shops[0]] }, { shops: [null] }, { datas: shops, shops }, { shops: [{}] },
    { datas: [{ shop_id: '01', shop_name: '无效' }] }, { datas: [], has_next: true }, { shops: [{ shop_id: 1, shop_name: token }] },
    { shops: [shops[0], shops[1], { shop_id: 3, shop_name: '超出' }] }]) {
    vi.mocked(fetch).mockResolvedValueOnce(page(payload));
    expect((await read('?limit=2')).status).toBe(503);
  }
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ code: 1, msg: 'PRIVATE' }));
  expect((await read()).status).toBe(503);
  vi.mocked(fetch).mockRejectedValueOnce(Error('PRIVATE network failure'));
  expect((await read()).status).toBe(503);
  expect(await snapshot()).toEqual(before);
});

it('drops a successful page if the connection, settings or actor changes during provider I/O', async () => {
  for (const sql of ["UPDATE erp_connection SET revision=revision+1", "UPDATE system_config SET sort=sort+1 WHERE menu_name='erp_open'",
    "UPDATE system_role SET rules='store.manage' WHERE id=8100"]) {
    vi.mocked(fetch).mockImplementationOnce(async () => { await f.exec(sql); return page({ shops }); });
    const result = await read();
    expect(result.status).toBe(sql.includes('system_role') ? ApiErrorCode.ERR_AUTH : 409);
    expect(result.data).toBeNull();
  }
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('prevents GET or HEAD from using invalid credentials, contradictory settings or explicit tenant overrides', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(page({ shops }));
  const head = await f.request(path, full, 'HEAD');
  expect(head.status).toBe(200);
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect(fetch).toHaveBeenCalledTimes(1);
  await f.db.insert(systemConfig).values({ menuName: 'ERP_OPEN', value: '0' });
  expect((await read()).status).toBe(503);
  await f.db.delete(systemConfig).where(eq(systemConfig.menuName, 'ERP_OPEN'));
  await f.db.update(erpCredential).set({ accessTokenSealed: 'erp:v1:invalid:invalid' });
  expect((await read()).status).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('blocks an incomplete authorization before directory I/O and discards a page fetched under a different grant', async () => {
  await f.db.update(erpAuthState).set({ errorCode: 'grant_incomplete' });
  vi.mocked(fetch).mockResolvedValueOnce(page({ shops }));
  expect((await read()).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
  await f.db.update(erpAuthState).set({ errorCode: null });
  vi.mocked(fetch).mockReset().mockImplementationOnce(async () => {
    await f.db.update(erpAuthState).set({ codeHash: 'e'.repeat(64) });
    return page({ shops });
  });
  expect(await read()).toMatchObject({ status: 409, data: null });
  expect(fetch).toHaveBeenCalledTimes(1);
});
