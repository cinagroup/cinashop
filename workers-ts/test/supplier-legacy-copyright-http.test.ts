import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { getCopyright } from '@/controllers/api/v1/PublicController';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemConfig, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions, resolveSupplierRoleAssignment } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>(), path = '/supplierapi/copyright';
const cache = new Map<string, string>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '', CONFIG_KV: {
  get: async (key: string) => cache.get(key) ?? null, put: async (key: string, value: string) => { cache.set(key, value); },
} } as unknown as Env;
const tokens = new Map<number, string>();
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>, beforeRead: (() => Promise<void>) | undefined;
let snapshots = 0;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network for branding'));
  f = await financeMemoryPostgres([systemAdmin, systemSupplier, systemMenus, systemRole, systemConfig], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const db = new Proxy(f.db, {
    get(target, key, receiver) {
      if (key !== 'transaction') return Reflect.get(target, key, receiver);
      return async (read: Parameters<typeof f.db.transaction>[0]) => {
        await beforeRead?.();
        return f.db.transaction(async tx => {
          const value = await read(tx);
          const [check] = await tx.execute(sql`SELECT current_setting('transaction_read_only') AS ro,
            current_setting('transaction_isolation') AS isolation`);
          expect(check).toMatchObject({ ro: 'on', isolation: 'repeatable read' });
          snapshots++;
          return value;
        });
      };
    },
  });
  const container = createContainerFromDb(db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
  app.get('/api/get_copyright', getCopyright);
  await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
  await f.db.insert(systemMenus).values({ id: 42, apiUrl: path, methods: 'GET', type: 4, authType: 2, access: 1 });
  await f.db.insert(systemRole).values({ id: 73, type: 4, relationId: 7, rules: '42' });
  await f.db.insert(systemRole).values({ id: 72, type: 4, relationId: 7, rules: '42,supplier.config.view' });
  for (const id of [71, 72, 81]) {
    await f.db.insert(systemAdmin).values({ id, adminType: 4, relationId: id === 81 ? 8 : 7, roles: String(id),
      level: 1, account: 'synthetic-' + id });
    tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  }
  tokens.set(1, (await createToken(71, 'admin', md5(''), env.APP_KEY)).token);
  tokens.set(2, (await createToken(72, 'supplier', md5('old'), env.APP_KEY)).token);
  await f.db.insert(systemConfig).values([
    { menuName: 'copyright_context', value: '"本站版权"', sort: 30 },
    { menuName: 'copyright_context', value: 'PRIVATE obsolete', sort: 1 },
    { menuName: 'copyright_context', value: 'PRIVATE store', sort: 100, isStore: 1 },
    { menuName: 'copyright_image', value: '/uploads/legal.png' },
    { menuName: 'image_site_url', value: 'https://cdn.example' },
    { menuName: 'wechat_appsecret', value: 'PRIVATE credential' },
  ]);
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); } finally { await f?.close(); vi.restoreAllMocks(); }
});
async function request(id = 72, query = '', extra?: Record<string, string>, method = 'GET') {
  const headers = new Headers(extra);
  if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
  const response = await app.request(path + query, { headers, method }, env);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  if (method === 'HEAD') {
    expect(await response.text()).toBe('');
    return { status: response.status, data: null };
  }
  const body = await response.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('keeps the endpoint behind supplier authentication and does not mint any permission through a numeric menu', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredSupplierPermissions(method, path)).toEqual(['supplier.config.view']);
  for (const method of ['PUT', 'POST', 'DELETE']) expect(requiredSupplierPermissions(method, path)).toBeNull();
  expect(requiredSupplierPermissions('GET', path + '/7')).toBeNull();
  expect((await resolveSupplierRoleAssignment(f.db, '73', 7)).keys.size).toBe(0);
  expect((await request(0)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await request(1)).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await request(2)).status).toBe(ApiErrorCode.ERR_EXPIRED);
  for (const query of ['?supplier_id=7', '?menu_name=wechat_appsecret', '?a=1&a=2']) expect((await request(72, query)).status).toBe(400);
  for (const key of ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'content-length'])
    expect((await request(72, '', { [key]: '1' })).status).toBe(400);
});

it('uses the platform copyright fields for both owners and subaccounts without touching shared caches', async () => {
  const before = await f.db.select().from(systemConfig).orderBy(systemConfig.id);
  const reference = await (await app.request('/api/get_copyright', {}, env)).json<{ data: unknown }>();
  expect(reference.data).toStrictEqual({ copyright_context: '本站版权', copyright_image: '/uploads/legal.png',
    image_site_url: 'https://cdn.example' });
  cache.clear();
  const prior = snapshots;
  for (const id of [71, 72, 81]) expect((await request(id)).data).toStrictEqual(reference.data);
  expect((await request(72, '', {}, 'HEAD')).status).toBe(200);
  expect(snapshots).toBe(prior + 4);
  expect(await f.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(before);
  expect(cache.size).toBe(0);
});

it('does not publish stale session reads when the supplier account is disabled before the read transaction', async () => {
  beforeRead = async () => { await f.db.update(systemSupplier).set({ isShow: 0 }).where(eq(systemSupplier.id, 7)); };
  try { expect((await request()).status).toBe(ApiErrorCode.ERR_BANNED); }
  finally {
    beforeRead = undefined;
    await f.db.update(systemSupplier).set({ isShow: 1 }).where(eq(systemSupplier.id, 7));
  }
});

it('omits unsafe images, markup, credentials and non-origin hosts and handles unset fields', async () => {
  const blank = { copyright_context: '', copyright_image: '', image_site_url: '' };
  await f.db.update(systemConfig).set({ value: '<script>PRIVATE</script>' }).where(eq(systemConfig.menuName, 'copyright_context'));
  await f.db.update(systemConfig).set({ value: 'https://PRIVATE@cdn.example' }).where(eq(systemConfig.menuName, 'image_site_url'));
  for (const value of ['//PRIVATE', '/api/assets/5', 'http://PRIVATE', '/img.png?token=PRIVATE', 'https://PRIVATE@site.example',
    '/uploads/../PRIVATE', '/private/PRIVATE', '/adminapi/PRIVATE', 'https://cdn.internal/PRIVATE',
    'https://127.0.0.1/PRIVATE', 'https://account.r2.cloudflarestorage.com/PRIVATE', 'javascript:PRIVATE', '/\\PRIVATE']) {
    await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.menuName, 'copyright_image'));
    expect((await request()).data).toStrictEqual(blank);
  }
  await f.db.update(systemConfig).set({ value: 'https://cdn.example/legal.png' }).where(eq(systemConfig.menuName, 'copyright_image'));
  expect((await request()).data).toStrictEqual({ ...blank, copyright_image: 'https://cdn.example/legal.png' });
  await f.db.delete(systemConfig);
  expect((await request()).data).toStrictEqual(blank);
});
