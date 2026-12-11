import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { shippingTemplates, storeProduct, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5, type TokenType } from '@/utils/jwt';

const { openAdminSession } = vi.hoisted(() => ({ openAdminSession: vi.fn() }));
vi.mock('@/lib/di', async (original) => ({
  ...await original<typeof import('@/lib/di')>(),
  createAdminDatabaseSession: openAdminSession,
}));

const path = '/adminapi/product/product/get_template';
const dialect = new PgDialect();
const password = 'local-freight-options-fixture';
const env = { APP_KEY: 'local-freight-options-signing-key', UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const account = {
  id: 1, account: 'freight-options-fixture', level: 1, roles: '11', realName: '',
  pwd: password, status: 1, isDel: 0, adminType: 1, relationId: 0, divisionId: 0,
};

type Read = {
  columns: Record<string, unknown> | undefined;
  table: unknown;
  predicate?: SQL;
  order?: SQL[];
  limit?: number;
};

function fixture(options: { requestGrant?: string; liveGrant?: string; expired?: boolean; templateCount?: number } = {}) {
  const reads: Read[] = [];
  const statements: string[] = [];
  const templateCount = options.templateCount ?? 125;
  const templates = Array.from({ length: templateCount }, (_, index) => ({ id: templateCount - index, name: `模板${index}` }));
  const supplierTemplates = [{ id: 9, name: '供应商模板' }];
  const role = (rules: string) => ({ id: 11, rules, roleName: 'Local test role', type: 1, relationId: 0, level: 1, status: 1 });
  const tx = {
    execute: vi.fn(async (query: SQL) => {
      const text = dialect.sqlToQuery(query).sql;
      statements.push(text);
      if (text.startsWith('SET ')) return [];
      if (text.includes('clock_timestamp()')) return [{ expired: options.expired ?? false }];
      throw Error(`Unexpected SQL in freight fixture: ${text}`);
    }),
    select: (columns?: Record<string, unknown>) => ({ from(table: unknown) {
      const read: Read = { columns, table };
      reads.push(read);
      const chain = {
        where(predicate: SQL) { read.predicate = predicate; return chain; },
        orderBy(...order: SQL[]) { read.order = order; return chain; },
        limit(limit: number) { read.limit = limit; return chain; },
        then(resolve: (rows: unknown[]) => void) {
          if (table === systemAdmin) { resolve([account]); return; }
          if (table === systemRole) { resolve([role(options.liveGrant ?? options.requestGrant ?? 'product.view')]); return; }
          if (table === systemMenus) { resolve([]); return; }
          const params = dialect.sqlToQuery(read.predicate!).params;
          if (table === storeProduct) {
            resolve(params[0] === 7 ? [{ type: 2, relationId: 21 }] : []);
            return;
          }
          expect(table).toBe(shippingTemplates);
          expect(params).toEqual(params[0] === 2 ? [2, 21] : [0, 0]);
          resolve(params[0] === 2 ? supplierTemplates : templates);
        },
      };
      return chain;
    } }),
  };
  const transaction = vi.fn(async (fn: (db: typeof tx) => Promise<unknown>) => fn(tx));
  const getAccount = vi.fn(async () => account);
  const appContainer = {
    systemAdminDao: { get: getAccount },
    db: { select: () => ({ from: (table: unknown) => {
      if (table === systemMenus) return { where: () => undefined };
      expect(table).toBe(systemRole);
      return { where: async () => [role(options.requestGrant ?? 'product.view')] };
    } }) },
  } as unknown as Container;
  const close = vi.fn(async () => {});
  openAdminSession.mockReset();
  openAdminSession.mockReturnValue({ container: { db: { transaction } }, close });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', appContainer); await next(); });
  app.route('/adminapi', adminapiRoutes);
  app.onError(errorHandler);

  async function request(query = '', type: TokenType | null = 'admin') {
    const headers = new Headers();
    if (type) {
      const { token } = await createToken(1, type, md5(password), env.APP_KEY);
      headers.set('Authori-zation', `Bearer ${token}`);
    }
    return app.request(path + query, { headers }, env);
  }
  return { request, reads, statements, templates, supplierTemplates, transaction, close, getAccount };
}

async function readEnvelope(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  return response.json<{ status: number; msg: string; data: unknown }>();
}

describe('legacy Admin product freight-template picker', () => {
  it('returns a complete platform id/name array and uses an ordered, read-only, minimum-column query', async () => {
    const f = fixture();
    expect(await readEnvelope(await f.request())).toEqual({ status: 200, msg: 'ok', data: f.templates });
    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.statements[0]).toBe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    expect(f.statements.at(-1)).toContain('clock_timestamp()');
    expect(f.reads.some(read => read.table === storeProduct)).toBe(false);
    const [list] = f.reads.filter(read => read.table === shippingTemplates);
    expect(list?.columns).toEqual({ id: shippingTemplates.id, name: shippingTemplates.name });
    const predicate = dialect.sqlToQuery(list!.predicate!);
    expect(predicate.sql).toBe('("shipping_templates"."owner_type" = $1 and "shipping_templates"."relation_id" = $2)');
    expect(predicate.params).toEqual([0, 0]);
    expect(list?.order?.map(item => dialect.sqlToQuery(item).sql)).toEqual(['"shipping_templates"."sort" desc', '"shipping_templates"."id" desc']);
    expect(list?.limit).toBe(10_001);
  });

  it('uses only the requested product ID to resolve its persisted freight scope and falls back for absent products', async () => {
    const f = fixture();
    for (const [query, expected] of [
      ['?id=7&owner_type=0&relation_id=0&limit=1', f.supplierTemplates],
      ['?id=8', f.templates],
      ['?id=0&owner_type=2&relation_id=21&page=10&limit=1', f.templates],
    ] as const) {
      expect(await readEnvelope(await f.request(query))).toEqual({ status: 200, msg: 'ok', data: expected });
    }
    const ownerReads = f.reads.filter(read => read.table === storeProduct);
    expect(ownerReads.map(read => dialect.sqlToQuery(read.predicate!).params)).toEqual([[7], [8]]);
    for (const read of ownerReads) {
      expect(read.columns).toEqual({ type: storeProduct.type, relationId: storeProduct.relationId });
      expect(dialect.sqlToQuery(read.predicate!).sql).toBe('"store_product"."id" = $1');
    }
    expect(f.reads.filter(read => read.table === shippingTemplates).map(read => dialect.sqlToQuery(read.predicate!).params)).toEqual([[2, 21], [0, 0], [0, 0]]);
  });

  it('uses the last scalar decimal id and falls back for empty or non-key inputs', async () => {
    const f = fixture();
    for (const query of ['?id=', '?id[]=7', '?id=7x', '?id=2147483648', '?id=7&id=']) {
      expect(await readEnvelope(await f.request(query))).toMatchObject({ status: 200, data: f.templates });
    }
    expect(f.reads.some(read => read.table === storeProduct)).toBe(false);
    expect(await readEnvelope(await f.request('?id=8&id=%20%2B0007%20'))).toMatchObject({ status: 200, data: f.supplierTemplates });
    const ownerReads = f.reads.filter(read => read.table === storeProduct);
    expect(ownerReads.map(read => dialect.sqlToQuery(read.predicate!).params)).toEqual([[7]]);
  });

  it('refuses an oversized complete result without returning any prefix', async () => {
    const f = fixture({ templateCount: 10_001 });
    const response = await f.request();
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ status: 503, data: null });
    expect(f.close).toHaveBeenCalledTimes(1);
  });

  it('rejects guest, non-Admin and shipping-only tokens before opening the Admin read session', async () => {
    const f = fixture({ requestGrant: 'shipping.view' });
    for (const [type, status] of [[null, ApiErrorCode.ERR_LOGIN], ['api', ApiErrorCode.ERR_BANNED], ['admin', ApiErrorCode.ERR_AUTH]] as const) {
      expect(await readEnvelope(await f.request('', type))).toMatchObject({ status, data: null });
    }
    expect(f.getAccount).toHaveBeenCalledTimes(1);
    expect(openAdminSession).not.toHaveBeenCalled();
    expect(f.reads).toHaveLength(0);
  });

  it('revalidates the grant and transaction deadline before releasing any template data', async () => {
    const revoked = fixture({ liveGrant: 'shipping.view' });
    expect(await readEnvelope(await revoked.request())).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect(revoked.reads.some(read => read.table === shippingTemplates)).toBe(false);
    expect(revoked.close).toHaveBeenCalledTimes(1);
    const expired = fixture({ expired: true });
    expect(await readEnvelope(await expired.request())).toMatchObject({ status: ApiErrorCode.ERR_EXPIRED, data: null });
    expect(expired.statements.at(-1)).toContain('clock_timestamp()');
    expect(expired.close).toHaveBeenCalledTimes(1);
  });
});
