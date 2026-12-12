import { readFileSync } from 'node:fs';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemDise } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { apiRoutes } from '@/routes';
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { AdminProductDetailDesignService } from '@/services/admin/AdminProductDetailDesignService';
import { cloneProductDetailDesign, PRODUCT_DETAIL_DESIGN_KEYS } from '../../view/common/productDetailDesign';

// Actual production routers, projection and permission methods. Only the
// runtime authentication/session and DB ports are replaced with local fixtures.
vi.mock('@/middleware/admin-runtime-auth', async () => {
  const { AdminPermissionService, hasAdminPermission, requiredAdminPermission } = await import('@/services/admin/AdminPermissionService');
  return { adminRuntimeAuthMiddleware: () => async (c: import('hono').Context<{ Bindings: Env; Variables: AppVariables }>, next: () => Promise<void>) => {
    const rule = c.req.header('x-fixture-rule');
    if (!rule) return c.json({ status: 410000, msg: 'fixture login required', data: null });
    const required = requiredAdminPermission(c.req.method, c.req.routePath);
    const [granted] = await new AdminPermissionService(c.get('container')).resolveManyRulePermissionKeys([rule]);
    if (!required || !hasAdminPermission(new Set(granted), required)) return c.json({ status: 400011, msg: 'fixture denied', data: null });
    await next();
  } };
});

const prefixes = ['/adminapi', '/api/admin'];
const oldRead = '/diy/get_product_detail';
const oldSave = '/diy/save_product_detail';
const modernRead = '/config/product-detail-design';
const page = { id: 1594, pid: 656, type: 1, module: '', controller: '', action: '', authType: 1, apiUrl: '', methods: '', menuPath: '/admin/setting/pages/product_detail', uniqueAuth: 'admin-setting-pages-product_detail' };
const apiMenu = { ...page, id: 900011, authType: 2, methods: 'GET', menuPath: '', uniqueAuth: '', apiUrl: oldRead.slice(1) };
const wrongPath = { ...page, id: 900012, menuPath: '/admin/setting/other' };
const wrongAuth = { ...page, id: 900013, uniqueAuth: 'admin-setting-pages-other' };

function fixture(rows: unknown[], menus: typeof page[] = [page, apiMenu, wrongPath, wrongAuth]) {
  type Read = { columns: Record<string, unknown>; table?: unknown; predicate?: SQL; order?: unknown[]; limit?: number };
  const queries: Read[] = [];
  const execute = vi.fn<(_query: SQL) => Promise<unknown[]>>().mockResolvedValue([]);
  const select = vi.fn((columns: Record<string, unknown>) => {
    const query: Read = { columns }; queries.push(query);
    const chain = {
      from(table: unknown) { query.table = table; return chain; },
      where(predicate: SQL) { query.predicate = predicate; return chain; },
      orderBy(...order: unknown[]) { query.order = order; return chain; },
      limit(limit: number) { query.limit = limit; return chain; },
      then(resolve: (value: unknown[]) => void) { resolve(rows); },
    };
    return chain;
  });
  const tx = { select, execute };
  const transaction = vi.fn(async (run: (db: typeof tx) => Promise<unknown>) => run(tx));
  const menuPredicate = vi.fn((_predicate: SQL) => Promise.resolve(menus));
  const container = { db: { transaction, select: () => ({ from: () => ({ where: menuPredicate }) }) } } as unknown as Container;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.route('/api', apiRoutes);
  app.route('/adminapi', adminapiRoutes);
  app.onError(errorHandler);
  async function request(path: string, rule = 'product_detail_design.view', method = 'GET') {
    return app.request(path, { method, headers: rule ? { 'x-fixture-rule': rule } : undefined }, {} as Env);
  }
  return { app, request, container, transaction, queries, execute, menuPredicate };
}

const row = (value: string | null, change: Record<string, unknown> = {}) => ({
  id: 5, templateName: 'product_detail', type: 3, isDel: 0, status: 0, isShow: 0,
  version: 'fixture', updateTime: 1, value, valueBytes: value === null ? null : Buffer.byteLength(value), xmin: '1', ...change,
});

async function envelope(response: Response) {
  return { cache: response.headers.get('Cache-Control'), body: await response.json<{ status: number; data: unknown }>() };
}

describe('exact historical Admin product-detail configuration read', () => {
  it('maps only the exact dual Admin GET/HEAD alias to its existing dedicated view capability', () => {
    for (const prefix of prefixes) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, prefix + oldRead)).toBe('product_detail_design.view');
      for (const suffix of ['', '/', '/extra', '?', '?uid=2', '#fragment']) {
        if (suffix) expect(requiredAdminPermission('GET', prefix + oldRead + suffix), prefix + oldRead + suffix).toBeNull();
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(requiredAdminPermission(method, prefix + oldRead + suffix)).toBeNull();
      }
      for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
        expect(requiredAdminPermission(method, prefix + oldSave)).toBe(prefix === '/adminapi' && method === 'POST' ? 'product_detail_design.manage' : null);
      expect(requiredAdminPermission('GET', prefix + modernRead)).toBe('product_detail_design.view');
      expect(requiredAdminPermission('POST', prefix + modernRead + '/save')).toBe('product_detail_design.manage');
    }
    for (const path of [oldRead, oldRead.slice(1), '/ADMINAPI' + oldRead, '/adminapi/diy/Get_Product_Detail', '/api/Admin' + oldRead, ' /adminapi' + oldRead]) expect(requiredAdminPermission('GET', path), path).toBeNull();
    expect(requiredAdminPermission('GET', '/adminapi/diy/list')).toBe('dise.view');
    expect(requiredAdminPermission('POST', '/adminapi/diy/save')).toBe('dise.manage');
    expect(requiredAdminPermission('GET', '/api/v2/diy/get_diy/product_detail')).toBeNull();
  });

  it('preserves numeric rule inference from old get/save APIs rather than granting the new alias', async () => {
    const legacyMenus = [
      ...[...prefixes, ''].flatMap(prefix => [oldRead, oldRead + '/future', oldSave, oldSave + '/future'].flatMap(path => ['GET', 'HEAD', 'POST', 'GET,PUT'].map(methods => ({ prefix, path, methods }))))
        .map(({ prefix, path, methods }, i) => ({ ...apiMenu, id: 900100 + i, apiUrl: prefix + path, methods })),
      page, wrongPath, wrongAuth,
    ];
    const f = fixture([], legacyMenus);
    const permission = new AdminPermissionService(f.container);
    const expected = legacyMenus.map(menu => menu.id === 1594 ? ['product_detail_design.view'] : menu.authType === 1 ? []
      : ['GET', 'HEAD'].includes(menu.methods) ? ['dise.view'] : ['dise.manage', 'dise.view']);
    const many = await permission.resolveManyRulePermissionKeys(legacyMenus.map(menu => String(menu.id)));
    expect(many.map(keys => [...keys].sort())).toEqual(expected);
    for (let i = 0; i < legacyMenus.length; i++) {
      const menu = legacyMenus[i];
      expect((await permission.resolveRulePermissionKeys(String(menu.id))).sort()).toEqual(expected[i]);
      if (menu.authType === 2) expect(canRetainOpaqueLegacyMenu(menu)).toBe(false);
    }
    const direct = await permission.resolveManyRulePermissionKeys(['product_detail_design.view', 'product_detail_design.manage', 'dise.manage', 'config.manage']);
    expect(direct.map(keys => hasAdminPermission(new Set(keys), 'product_detail_design.view'))).toEqual([true, true, false, false]);
  });

  it('returns only the nineteen known fields under the old wrapper through both registered router paths', async () => {
    const saved = { showReply: 0, isOpen: [3, 4, 5, 1, 2, 0], menuList: [], opaque: { marker: 'fixture private extension' } };
    const projected = { ...cloneProductDetailDesign(), showReply: 0, isOpen: saved.isOpen, menuList: [] };
    const f = fixture([row(JSON.stringify(saved))]);
    for (const prefix of prefixes) {
      for (const rule of ['product_detail_design.view', 'product_detail_design.manage', '1594']) {
        const response = await envelope(await f.request(prefix + oldRead, rule));
        expect(response).toEqual({ cache: 'private, no-store', body: { status: 200, msg: 'ok', data: { product_detail_diy: projected } } });
        const value = (response.body.data as { product_detail_diy: object }).product_detail_diy;
        expect(Object.keys(value)).toEqual(PRODUCT_DETAIL_DESIGN_KEYS);
      }
      const head = await f.request(prefix + oldRead, 'product_detail_design.view', 'HEAD');
      expect(head.status).toBe(200); expect(head.headers.get('Cache-Control')).toBe('private, no-store'); expect(await head.text()).toBe('');
      const modern = await envelope(await f.request(prefix + modernRead));
      expect(modern.body.data).toEqual({ configured: true, editable: true, issues: [], revision: expect.stringMatching(/^[a-f0-9]{64}$/), value: projected });
    }
    expect(f.transaction).toHaveBeenCalledTimes(10);
    expect(f.queries).toHaveLength(10);
    const dialect = new PgDialect();
    for (const read of f.queries) {
      expect(read.table).toBe(systemDise); expect(read.limit).toBe(3); expect(read.order).toEqual([systemDise.id]);
      expect(Object.keys(read.columns)).toEqual(['id', 'templateName', 'type', 'isDel', 'status', 'isShow', 'version', 'updateTime', 'value', 'valueBytes', 'xmin']);
      expect(dialect.sqlToQuery(read.predicate!).params).toContain('product_detail');
      expect(dialect.sqlToQuery(read.columns.value as SQL).sql).toContain('octet_length');
    }
    expect(f.execute.mock.calls).toHaveLength(20);
    f.execute.mock.calls.forEach(([sql], i) => expect(dialect.sqlToQuery(sql).sql).toEqual(i % 2 ? expect.stringContaining('statement_timeout') : 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'));
  });

  it('returns fresh source defaults only for absence, and never turns malformed or ambiguous state into an old success', async () => {
    const missing = fixture([]);
    for (const prefix of prefixes) expect(await envelope(await missing.request(prefix + oldRead))).toMatchObject({ cache: 'private, no-store', body: { status: 200, data: { product_detail_diy: cloneProductDetailDesign() } } });
    const malformed = [[row('{}'), row('{}', { id: 6 })], [row('{}', { type: 1 })], [row('{}', { isDel: 1 })], [row('{}', { templateName: ' PRODUCT_DETAIL ' })], [row('{broken')], [row('{"replyNum":0}')], [row('{"showCart":0,"showCart":1}')], [row(null, { valueBytes: 1_048_577 })]];
    for (const rows of malformed) {
      const f = fixture(rows);
      for (const prefix of prefixes) expect(await envelope(await f.request(prefix + oldRead))).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
      expect(f.transaction).toHaveBeenCalledTimes(2);
    }
  });

  it('denies unsigned/borrowed permissions and malformed requests before a detail read or write', async () => {
    const f = fixture([row('{}')]);
    const save = vi.spyOn(AdminProductDetailDesignService.prototype, 'save');
    const receipt = vi.spyOn(AdminProductDetailDesignService.prototype, 'receipt');
    try {
      for (const prefix of prefixes) {
        for (const rule of ['', 'dise.view', 'dise.manage', 'config.manage', 'product.view', 'product_category_style.manage', '900011', '900012', '900013']) {
          expect(await envelope(await f.request(prefix + oldRead, rule))).toMatchObject({ cache: 'private, no-store', body: { status: rule ? 400011 : 410000, data: null } });
        }
        for (const suffix of ['?', '?uid=1', '?page=1', '?&', '?owner=2']) {
          expect(await envelope(await f.request(prefix + oldRead + suffix))).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
        }
        for (const path of [prefix + oldRead, prefix + oldSave]) {
          for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
            const result = await f.request(path, 'product_detail_design.manage', method);
            if (path === prefix + oldSave && method === 'POST') {
              if (prefix === '/adminapi') {
                expect(await envelope(result)).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
                for (const denied of ['', 'product_detail_design.view', '1594', 'dise.manage', 'config.manage']) {
                  expect(await envelope(await f.request(path, denied, method))).toMatchObject({
                    cache: 'private, no-store', body: { status: denied ? 400011 : 410000, data: null },
                  });
                }
              } else expect(result.status).toBe(404);
            } else expect(await result.text()).not.toContain('"status":200');
          }
        }
        for (const path of [prefix + oldSave, prefix + oldRead + '/', prefix + oldRead + '/child', prefix + '/diy/Get_Product_Detail', prefix + '/diy/%67et_product_detail']) {
          const result = await f.request(path);
          expect(await result.text(), path).not.toContain('"status":200');
        }
      }
      expect(f.transaction).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(receipt).not.toHaveBeenCalled();
    } finally { vi.restoreAllMocks(); }
  });

  it('binds legacy reads at both mounts and the legacy write only at /adminapi', () => {
    const definitions = [['src/routes/adminapi.ts', 'adminapiRoutes', '/diy'], ['src/routes/v1/index.ts', 'v1Routes', '/admin/diy']];
    for (const [file, router, prefix] of definitions) {
      const source = readFileSync(file, 'utf8');
      const escaped = prefix.replace('/', '\\/');
      const pattern = new RegExp(router + '\\.(get|post|put|patch|delete|all)\\s*\\(\\s*["\'](' + escaped + '\\/(?:get_product_detail|save_product_detail)[^"\']*)["\']', 'g');
      expect([...source.matchAll(pattern)].map(match => [match[1], match[2]])).toEqual([
        ['get', prefix + '/get_product_detail'], ...(prefix === '/diy' ? [['post', oldSave]] : []),
      ]);
      expect(source).toContain(router + ".get('" + (prefix === '/diy' ? '' : '/admin') + modernRead + "', adminAuth, AdminProductDetailDesign.read)");
      expect(source).toContain(router + ".post('" + (prefix === '/diy' ? '' : '/admin') + modernRead + "/save', adminAuth, AdminProductDetailDesign.save)");
    }
    expect(readFileSync('src/app.ts', 'utf8')).toContain('app.route("/api", apiRoutes)');
    expect(readFileSync('src/app.ts', 'utf8')).toContain('app.route("/adminapi", adminapiRoutes)');
    expect(readFileSync('src/routes/index.ts', 'utf8')).toContain('apiRoutes.route("/", v1Routes)');
  });
});
