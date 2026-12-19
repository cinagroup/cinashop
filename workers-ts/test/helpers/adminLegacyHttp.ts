import { Hono } from 'hono';
import type { PgTable } from 'drizzle-orm/pg-core';
import { expect, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { apiRoutes } from '@/routes';
import { adminapiRoutes } from '@/routes/adminapi';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './financePostgres';

/** Callers mock only createAdminDatabaseSession. Keep both real mounts, JWT, roles and SQL. */
export async function adminLegacyHttp(tables: PgTable[], roles: string[], appKey: string = crypto.randomUUID(),
  options: { syntheticShareOrigin?: boolean; syntheticCityCipher?: boolean; syntheticWaybill?: boolean; configDelete?: (key: string) => Promise<void> } = {}) {
  const fixture = await financeMemoryPostgres([...new Set([systemAdmin, systemMenus, systemRole, ...tables])], { namespace: 'public' });
  expect(fixture.isMemory).toBe(true);
  const { db } = fixture;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const env = { APP_KEY: appKey, UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
  if (options.configDelete) env.CONFIG_KV = { delete: options.configDelete } as Env['CONFIG_KV'];
  if (options.syntheticShareOrigin) env.PUBLIC_H5_ORIGIN = 'https://shop.example.test';
  if (options.syntheticCityCipher) env.CITY_DELIVERY_CONFIG_KEY = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  if (options.syntheticWaybill) {
    env.CRMEB_ONEPASS_ACCESS_KEY = 'synthetic-' + crypto.randomUUID();
    env.CRMEB_ONEPASS_SECRET_KEY = 'synthetic-' + crypto.randomUUID();
  }
  const tokens = new Map<string, string>();
  const pwd = crypto.randomUUID();
  for (const [index, rules] of [...new Set(roles)].entries()) {
    const id = 8100 + index;
    await db.insert(systemRole).values({ id, rules });
    await db.insert(systemAdmin).values({ id, account: 'synthetic-' + id, pwd, roles: String(id), level: 1 });
    tokens.set(rules, (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token);
  }
  tokens.set('customer', (await createToken(8100, 'api', md5(pwd), env.APP_KEY)).token);
  const container = createContainerFromDb(db);
  const close = vi.fn(async () => {});
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.route('/api', apiRoutes);
  app.route('/adminapi', adminapiRoutes);
  app.onError(errorHandler);
  function request(path: string, role: string | null, method = 'GET', body?: string | Uint8Array<ArrayBuffer>, extra?: Record<string, string>) {
    const headers = new Headers(extra);
    if (role !== null) {
      if (!tokens.has(role)) throw Error('No fixture for ' + role);
      headers.set('Authorization', 'Bearer ' + tokens.get(role));
    }
    if (body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
    return app.request(path, { headers, method, body }, env);
  }
  return { ...fixture, request, env, session: { container, close } };
}
