import { and, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemConfig, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import * as support from '@/services/supplier/SupplierReadSupport';
import { SystemConfigDao } from '@/dao/system/SystemConfigDao';
import { SystemConfigService } from '@/services/system/SystemConfigService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const path = '/supplierapi/copyright';
const view = 'supplier.config.view';
const expected = { copyright_context: '合成版权', copyright_image: '/fixture/logo.png', image_site_url: 'https://fixture.invalid' };
const keys = Object.keys(expected).sort();
const tokens = new Map<number, string>();
const app = new Hono<AppHonoEnv>();

describe('Supplier copyright reads through the registered route', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let duringRead: (() => Promise<void>) | undefined;
  const cache = new Map<string, string>();
  const kv = {
    get: vi.fn(async (key: string) => {
      return cache.get(key) ?? null;
    }),
    put: vi.fn(async (key: string, value: string) => { cache.set(key, value); }),
  };
  const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '', CONFIG_KV: kv } as unknown as Env;
  const batch = vi.spyOn(SystemConfigDao.prototype, 'getValues');
  const single = vi.spyOn(SystemConfigService.prototype, 'get');

  beforeAll(async () => {
    const snapshot = support.supplierReadSnapshot;
    vi.spyOn(support, 'supplierReadSnapshot').mockImplementation(async (container, read) => {
      const result = await snapshot(container, read);
      await duringRead?.();
      return result;
    });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network access'));
    f = await financeMemoryPostgres([systemAdmin, systemSupplier, systemRole, systemMenus, systemConfig], { namespace: 'public' });
    expect(f.isMemory).toBe(true);
    await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
    await f.db.insert(systemMenus).values({ id: 31, type: 4, authType: 2, access: 1, methods: 'GET|HEAD', apiUrl: path });
    const roles = [view, 'supplier.config.manage', 'supplier.order.manage', '31', view];
    await f.db.insert(systemRole).values(roles.map((rules, i) => ({ id: i + 72, relationId: i === 4 ? 8 : 7, type: 4, rules })));
    const ids = [71, 72, 73, 74, 75, 76];
    await f.db.insert(systemAdmin).values(ids.map(id => ({
      id, account: 'fixture-' + id, adminType: 4, roles: String(id), level: 1, relationId: 7,
    })));
    for (const id of ids) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
    tokens.set(1, (await createToken(71, 'admin', md5(''), env.APP_KEY)).token);
    tokens.set(2, (await createToken(72, 'supplier', md5('stale'), env.APP_KEY)).token);
    // Inside JWT verification tolerance, already expired by the database clock.
    const issuedAt = Math.floor(Date.now() / 1000) - 7 * 86400 - 10;
    tokens.set(3, (await createToken(72, 'supplier', md5(''), env.APP_KEY, 'fixture', issuedAt)).token);
    await f.db.insert(systemConfig).values([
      { menuName: 'copyright_context', isStore: 1, value: 'privateFixtureStore' },
      { menuName: 'site_url', value: 'privateFixtureSite' },
    ]);
    const container = createContainerFromDb(f.db);
    app.onError(errorHandler);
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.route('/supplierapi', supplierapiRoutes);
  }, 30000);
  beforeEach(async () => {
    vi.clearAllMocks();
    await f.db.delete(systemConfig).where(and(eq(systemConfig.isStore, 0), inArray(systemConfig.menuName, keys)));
    await f.db.insert(systemConfig).values(Object.entries(expected).map(([menuName, value]) =>
      ({ menuName, value: JSON.stringify(value), isStore: 0 })));
    for (const key of keys) cache.set('cfg_' + key, 'stale');
  });
  afterEach(() => {
    duringRead = undefined;
    expect(fetch).not.toHaveBeenCalled();
    expect(single).not.toHaveBeenCalled();
    for (const [names, store] of batch.mock.calls) {
      expect([...names].sort()).toEqual(keys);
      expect(store).toBe(0);
    }
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function request(id = 72, suffix = '', method = 'GET', extra = {}) {
    const headers = new Headers(extra);
    if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
    const response = await app.request(path + suffix, { method, headers }, env);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    return response;
  }
  async function read(id = 72, suffix = '', extra = {}) {
    const result = await (await request(id, suffix, 'GET', extra)).json<{ status: number; data: unknown }>();
    if (result.status !== 200) {
      expect(result.data).toBeNull();
      expect(JSON.stringify(result)).not.toMatch(/合成版权|fixture|copyright_image|image_site_url/i);
    }
    return result;
  }

  it('returns only the three public fields to primary, view and manage actors and runs the same read for HEAD', async () => {
    for (const id of [71, 72, 73]) expect(await read(id)).toEqual({ status: 200, msg: 'ok', data: expected });
    expect(batch).toHaveBeenCalledTimes(3);
    expect(await (await request(72, '', 'HEAD')).text()).toBe('');
    expect(batch).toHaveBeenCalledTimes(4);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it('uses empty strings for missing platform values without borrowing store or site settings', async () => {
    await f.db.delete(systemConfig).where(and(eq(systemConfig.isStore, 0), inArray(systemConfig.menuName, keys)));
    expect(await read()).toEqual({ status: 200, msg: 'ok', data: { copyright_context: '', copyright_image: '', image_site_url: '' } });
    expect(batch).toHaveBeenCalledOnce();
  });

  it('reads only platform rows and never serves a stale shared value', async () => {
    expect((await read()).data).toEqual(expected);
    await f.db.update(systemConfig).set({ value: '"更新"' }).where(and(eq(systemConfig.isStore, 0), eq(systemConfig.menuName, 'copyright_context')));
    expect((await read()).data).toEqual({ ...expected, copyright_context: '更新' });
    expect(batch).toHaveBeenCalledTimes(2);
  });

  it('requires a live supplier and in-tenant role without turning a numeric copyright menu into any grant', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredSupplierPermissions(method, path)).toEqual([view]);
    for (const method of ['PUT', 'POST', 'DELETE']) expect(requiredSupplierPermissions(method, path)).toBeNull();
    expect(requiredSupplierPermissions('GET', path + '/extra')).toBeNull();
    expect(await new SupplierPermissionService(f.db).resolveManyRulePermissionKeys(['31'])).toEqual([[]]);
    for (const [id, status] of [[0, ApiErrorCode.ERR_LOGIN], [1, ApiErrorCode.ERR_BANNED], [2, ApiErrorCode.ERR_EXPIRED],
      [3, ApiErrorCode.ERR_EXPIRED], ...[74, 75, 76].map(actor => [actor, ApiErrorCode.ERR_AUTH])]) {
      expect((await read(id)).status, String(id)).toBe(status);
    }
    expect(await (await request(75, '', 'HEAD')).text()).toBe('');
    expect(batch).not.toHaveBeenCalled();
  });

  it('rejects writes, query parameters and body framing before any config read', async () => {
    const write = await (await request(71, '', 'POST')).json<{ status: number; data: unknown }>();
    expect(write.status).toBe(ApiErrorCode.ERR_AUTH);
    expect(write.data).toBeNull();
    for (const suffix of ['?supplier_id=8', '?key=site_url', '?%69d=1&id=2']) expect((await read(72, suffix)).status).toBe(400);
    for (const extra of [{ 'Content-Length': '8' }, { 'Transfer-Encoding': 'chunked' }])
      expect((await read(72, '', extra)).status).toBe(400);
    expect(batch).not.toHaveBeenCalled();
  });

  it('withholds live values if the role, tenant or password changes during the read', async () => {
    duringRead = async () => { await f.db.update(systemRole).set({ rules: '31' }).where(eq(systemRole.id, 72)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 72)); }
    duringRead = async () => { await f.db.update(systemSupplier).set({ isShow: 0 }).where(eq(systemSupplier.id, 7)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemSupplier).set({ isShow: 1 }).where(eq(systemSupplier.id, 7)); }
    duringRead = async () => { await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 72)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 72)); }
    duringRead = async () => { await f.db.update(systemAdmin).set({ pwd: 'rotated' }).where(eq(systemAdmin.id, 72)); };
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_EXPIRED); }
    finally { await f.db.update(systemAdmin).set({ pwd: '' }).where(eq(systemAdmin.id, 72)); }
    expect(batch).toHaveBeenCalledTimes(4);
  });
});
