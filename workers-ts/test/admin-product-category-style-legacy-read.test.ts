import { readFileSync } from 'node:fs';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemDise, systemMenus, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { apiRoutes } from '@/routes';
import { AdminPermissionService, canRetainOpaqueLegacyMenu, hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { AdminProductCategoryStyleService } from '@/services/admin/AdminProductCategoryStyleService';
import { createToken, md5 } from '@/utils/jwt';
import { PRODUCT_CATEGORY_STYLE_DEFAULT, PRODUCT_CATEGORY_STYLES } from '../../view/common/productCategoryStyle';

// Keep the real registered routers, JWT, Admin auth/role resolution, and
// read service/projector. Only the application/Admin database ports are synthetic.
const wiring = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: wiring.open }));
const env = { APP_KEY: 'category-legacy-read-fixture', UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const password = 'local-category-fixture';
const dialect = new PgDialect();
const prefixes = ['/adminapi', '/api/admin'];
const oldRead = '/diy/get_product_category';
const oldSave = '/diy/save_product_category';
const modernRead = '/config/product-category-style';
const page = { id: 1593, pid: 656, type: 1, module: '', controller: '', action: '', authType: 1, apiUrl: '', methods: '', menuPath: '/admin/setting/pages/product_category', uniqueAuth: 'admin-setting-pages-product_category' };
const apiMenu = { ...page, id: 900011, authType: 2, methods: 'GET', menuPath: '', uniqueAuth: '', apiUrl: oldRead.slice(1) };
const wrongPath = { ...page, id: 900012, menuPath: '/admin/setting/other' };
const wrongAuth = { ...page, id: 900013, uniqueAuth: 'admin-setting-pages-other' };
const saveMenu = { ...apiMenu, id: 900014, methods: 'POST', apiUrl: oldSave.slice(1) };
const forgedCanonical = { ...apiMenu, id: 900015, uniqueAuth: 'product_category_style.view' };
const roles = ['product_category_style.view', 'product_category_style.manage', '1593', 'dise.view', 'dise.manage', 'config.manage', 'category.manage', 'product.view', 'product_detail_design.manage', '900011', '900012', '900013', '900014', '900015'];

function fixture(initialRows: unknown[], menus = [page, apiMenu, wrongPath, wrongAuth, saveMenu, forgedCanonical]) {
  type Read = { columns: Record<string, unknown>; table?: unknown; predicate?: SQL; order?: unknown[]; limit?: number };
  let rows = initialRows;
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
  const transaction = vi.fn(async (run: (tx: { select: typeof select; execute: typeof execute }) => Promise<unknown>) => run({ select, execute }));
  const roleRows = roles.map((rules, i) => ({ id: 1001 + i, rules }));
  const accounts = roles.map((rules, i) => ({ id: i + 1, account: `category-${rules}`, level: 1, roles: String(1001 + i), pwd: password, realName: 'local fixture', adminType: 1, status: 1, isDel: 0, divisionId: 0 }));
  const accountGet = vi.fn(async (id: number) => accounts.find(account => account.id === id));
  const rolePredicate = vi.fn((predicate: SQL) => Promise.resolve(roleRows.filter(role => dialect.sqlToQuery(predicate).params.includes(role.id))));
  const menuPredicate = vi.fn((_predicate: SQL) => Promise.resolve(menus));
  const applicationContainer = { systemAdminDao: { get: accountGet }, db: { select: () => ({ from: (table: unknown) => {
    if (table === systemRole) return { where: rolePredicate };
    if (table === systemMenus) return { where: (predicate: SQL) => ({
      then(resolve: (value: typeof menus) => void) { void menuPredicate(predicate).then(resolve); },
    }) };
    throw Error('Unexpected application read');
  } }) } } as unknown as Container;
  const adminContainer = { db: { transaction } } as unknown as Container;
  const close = vi.fn(async () => {});
  wiring.open.mockImplementation(() => ({ container: adminContainer, close }));
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', applicationContainer); await next();
    expect(c.get('container')).toBe(applicationContainer);
    expect(c.get('applicationContainer')).toBeUndefined();
  });
  app.route('/api', apiRoutes);
  app.route('/adminapi', adminapiRoutes);
  app.onError(errorHandler);
  const tokens = new Map<string, string>();
  async function request(path: string, rule = 'product_category_style.view', method = 'GET') {
    if (rule && !tokens.has(rule)) {
      const id = roles.indexOf(rule) + 1;
      expect(id).toBeGreaterThan(0);
      tokens.set(rule, (await createToken(id, 'admin', md5(password), env.APP_KEY)).token);
    }
    return app.request(path, { method, headers: rule ? { 'Authori-zation': `Bearer ${tokens.get(rule)}` } : undefined }, env);
  }
  return { request, applicationContainer, transaction, queries, execute, close, accountGet, rolePredicate, menuPredicate, setRows: (next: unknown[]) => { rows = next; } };
}

const row = (value: string | null, change: Record<string, unknown> = {}) => ({
  id: 5, templateName: 'category', type: 3, isDel: 0, status: 0, isShow: 0,
  version: 'fixture', updateTime: 1, value, valueBytes: value === null ? null : Buffer.byteLength(value), xmin: '1', ...change,
});
async function envelope(response: Response) {
  return { cache: response.headers.get('Cache-Control'), body: await response.json<{ status: number; data: unknown }>() };
}

beforeEach(() => { wiring.open.mockClear(); vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Provider HTTP forbidden in category fixture')); });
afterEach(() => { try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); } });

describe('exact historical Admin product-category style read', () => {
  it('maps only the dual exact GET/HEAD aliases to the dedicated existing view grant', () => {
    for (const prefix of prefixes) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, prefix + oldRead)).toBe('product_category_style.view');
      for (const suffix of ['', '/', '/extra', '?', '?uid=2', '#fragment']) {
        if (suffix) expect(requiredAdminPermission('GET', prefix + oldRead + suffix)).toBeNull();
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(requiredAdminPermission(method, prefix + oldRead + suffix)).toBeNull();
      }
      for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
        expect(requiredAdminPermission(method, prefix + oldSave)).toBe(prefix === '/adminapi' && method === 'POST' ? 'product_category_style.manage' : null);
      expect(requiredAdminPermission('GET', prefix + modernRead)).toBe('product_category_style.view');
      expect(requiredAdminPermission('POST', prefix + modernRead + '/save')).toBe('product_category_style.manage');
    }
    for (const path of [oldRead, oldRead.slice(1), '/ADMINAPI' + oldRead, '/adminapi/diy/Get_Product_Category', '/api/Admin' + oldRead, ' /adminapi' + oldRead]) expect(requiredAdminPermission('GET', path), path).toBeNull();
    expect(requiredAdminPermission('GET', '/adminapi/diy/list')).toBe('dise.view');
    expect(requiredAdminPermission('POST', '/adminapi/diy/save')).toBe('dise.manage');
    expect(requiredAdminPermission('GET', '/api/v2/diy/get_diy/category')).toBeNull();
  });

  it('retains existing generic DIY numeric GET/save inference and exact legacy page-only authority', async () => {
    const menus = [
      ...[...prefixes, ''].flatMap(prefix => [oldRead, oldRead + '/future', oldSave, oldSave + '/future'].flatMap(path => ['GET', 'HEAD', 'POST', 'GET,PUT'].map(methods => ({ prefix, path, methods }))))
        .map(({ prefix, path, methods }, i) => ({ ...apiMenu, id: 900100 + i, apiUrl: prefix + path, methods })),
      page, wrongPath, wrongAuth, forgedCanonical,
    ];
    const f = fixture([], menus);
    const permission = new AdminPermissionService(f.applicationContainer);
    const expected = menus.map(menu => menu.id === 1593 ? ['product_category_style.view'] : menu.authType === 1 || menu.id === forgedCanonical.id ? []
      : ['GET', 'HEAD'].includes(menu.methods) ? ['dise.view'] : ['dise.manage', 'dise.view']);
    const many = await permission.resolveManyRulePermissionKeys(menus.map(menu => String(menu.id)));
    expect(many.map(keys => [...keys].sort())).toEqual(expected);
    for (let i = 0; i < menus.length; i++) {
      const menu = menus[i];
      expect((await permission.resolveRulePermissionKeys(String(menu.id))).sort()).toEqual(expected[i]);
      if (menu.authType === 2) expect(canRetainOpaqueLegacyMenu(menu)).toBe(false);
    }
    const direct = await permission.resolveManyRulePermissionKeys(['product_category_style.view', 'product_category_style.manage', 'dise.manage', 'config.manage', 'category.manage']);
    expect(direct.map(keys => hasAdminPermission(new Set(keys), 'product_category_style.view'))).toEqual([true, true, false, false, false]);
  });

  it('returns only direct level/index via both registered routers, genuine JWT and current role checks', async () => {
    const f = fixture([row(JSON.stringify({ level: 3, index: 2, opaque: { marker: 'local extension' } }))]);
    for (const prefix of prefixes) {
      for (const rule of ['product_category_style.view', 'product_category_style.manage', '1593']) {
        expect(await envelope(await f.request(prefix + oldRead, rule))).toEqual({ cache: 'private, no-store', body: { status: 200, msg: 'ok', data: { level: 3, index: 2 } } });
      }
      const head = await f.request(prefix + oldRead, 'product_category_style.view', 'HEAD');
      expect(head.status).toBe(200); expect(head.headers.get('Cache-Control')).toBe('private, no-store'); expect(await head.text()).toBe('');
      const modern = await envelope(await f.request(prefix + modernRead));
      expect(modern.body.data).toEqual({ configured: true, editable: true, issues: [], revision: expect.stringMatching(/^[a-f0-9]{64}$/), value: { level: 3, index: 2 } });
    }
    expect(f.transaction).toHaveBeenCalledTimes(10);
    expect(wiring.open).toHaveBeenCalledTimes(10); expect(f.close).toHaveBeenCalledTimes(10);
    expect(f.accountGet).toHaveBeenCalledTimes(10); expect(f.rolePredicate).toHaveBeenCalledTimes(10); expect(f.menuPredicate).toHaveBeenCalledTimes(2);
    for (const read of f.queries) {
      expect(read.table).toBe(systemDise); expect(read.limit).toBe(3); expect(read.order).toEqual([systemDise.id]);
      expect(Object.keys(read.columns)).toEqual(['id', 'templateName', 'type', 'isDel', 'status', 'isShow', 'version', 'updateTime', 'value', 'valueBytes', 'xmin']);
      expect(dialect.sqlToQuery(read.predicate!).params).toContain('category');
      expect(dialect.sqlToQuery(read.columns.value as SQL).sql).toContain('octet_length');
    }
    expect(f.queries).toHaveLength(10); expect(f.execute.mock.calls).toHaveLength(20);
    f.execute.mock.calls.forEach(([query], i) => expect(dialect.sqlToQuery(query).sql).toEqual(i % 2 ? expect.stringContaining('statement_timeout') : 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'));
  });

  it('supports genuine absence, sparse saved fields and all ten allowed style ordinals', async () => {
    const f = fixture([]);
    for (const prefix of prefixes) expect(await envelope(await f.request(prefix + oldRead))).toMatchObject({ cache: 'private, no-store', body: { status: 200, data: PRODUCT_CATEGORY_STYLE_DEFAULT } });
    f.setRows([row('{"index":5,"opaque":7}')]);
    for (const prefix of prefixes) expect((await envelope(await f.request(prefix + oldRead))).body.data).toEqual({ level: 2, index: 5 });
    f.setRows([row('{"level":3}')]);
    for (const prefix of prefixes) expect((await envelope(await f.request(prefix + oldRead))).body.data).toEqual({ level: 3, index: 1 });
    for (const { level, index } of PRODUCT_CATEGORY_STYLES) {
      f.setRows([row(JSON.stringify({ level, index }))]);
      for (const prefix of prefixes) expect((await envelope(await f.request(prefix + oldRead))).body).toMatchObject({ status: 200, data: { level, index } });
    }
  });

  it('never returns an old success for ambiguous, incompatible or invalid category state', async () => {
    const f = fixture([]);
    for (const rows of [[row('{}'), row('{}', { id: 6 })], [row('{}', { type: 1 })], [row('{}', { isDel: 1 })], [row('{}', { templateName: ' CATEGORY ' })], [row('{broken')], [row('{"level":4}')], [row('{"level":3,"index":4}')], [row('{"level":"2"}')], [row('{"index":1,"index":2}')], [row(null, { valueBytes: 1_048_577 })]]) {
      f.setRows(rows);
      for (const prefix of prefixes) expect(await envelope(await f.request(prefix + oldRead))).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
    }
    expect(f.transaction).toHaveBeenCalledTimes(20);
  });

  it('rejects missing/other grants and malformed requests before a style read or write', async () => {
    const f = fixture([row('{}')]);
    const save = vi.spyOn(AdminProductCategoryStyleService.prototype, 'save');
    const receipt = vi.spyOn(AdminProductCategoryStyleService.prototype, 'receipt');
    for (const prefix of prefixes) {
      for (const rule of ['', ...roles.slice(3)]) {
        expect(await envelope(await f.request(prefix + oldRead, rule))).toMatchObject({ cache: 'private, no-store', body: { status: rule ? 400011 : 410000, data: null } });
      }
      expect(wiring.open).not.toHaveBeenCalled();
    }
    for (const prefix of prefixes) {
      for (const suffix of ['?', '?uid=1', '?page=1', '?&', '?owner=2']) {
        expect(await envelope(await f.request(prefix + oldRead + suffix))).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
      }
      for (const path of [prefix + oldRead, prefix + oldSave]) {
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
          const result = await f.request(path, 'product_category_style.manage', method);
          if (path === prefix + oldSave && method === 'POST') {
            if (prefix === '/adminapi') {
              expect(await envelope(result)).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
              for (const denied of ['', 'product_category_style.view', '1593', 'dise.manage', 'config.manage']) {
                expect(await envelope(await f.request(path, denied, method))).toMatchObject({
                  cache: 'private, no-store', body: { status: denied ? 400011 : 410000, data: null },
                });
              }
            } else expect(result.status).toBe(404);
          } else expect(await result.text()).not.toContain('"status":200');
        }
      }
      for (const path of [prefix + oldSave, prefix + oldRead + '/', prefix + oldRead + '/child', prefix + '/diy/Get_Product_Category']) {
        const result = await f.request(path);
        expect(await result.text(), path).not.toContain('"status":200');
      }
    }
    expect(f.transaction).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(receipt).not.toHaveBeenCalled();
    expect(wiring.open).toHaveBeenCalledTimes(11); expect(f.close).toHaveBeenCalledTimes(11);
  });

  it('registers both legacy reads but only the Admin write, retaining the canonical endpoints', () => {
    for (const [file, router, prefix] of [['src/routes/adminapi.ts', 'adminapiRoutes', '/diy'], ['src/routes/v1/index.ts', 'v1Routes', '/admin/diy']]) {
      const source = readFileSync(file, 'utf8');
      const pattern = new RegExp(router + '\\.(get|post|put|patch|delete|all)\\s*\\(\\s*["\'](' + prefix + '\\/(?:get_product_category|save_product_category)[^"\']*)["\']', 'g');
      expect([...source.matchAll(pattern)].map(match => [match[1], match[2]])).toEqual([
        ['get', prefix + '/get_product_category'], ...(prefix === '/diy' ? [['post', oldSave]] : []),
      ]);
      expect(source).toContain(router + ".get('" + (prefix === '/diy' ? '' : '/admin') + modernRead + "', adminAuth, AdminProductCategoryStyle.read)");
      expect(source).toContain(router + ".post('" + (prefix === '/diy' ? '' : '/admin') + modernRead + "/save', adminAuth, AdminProductCategoryStyle.save)");
    }
    expect(readFileSync('src/app.ts', 'utf8')).toContain('app.route("/api", apiRoutes)');
    expect(readFileSync('src/app.ts', 'utf8')).toContain('app.route("/adminapi", adminapiRoutes)');
    expect(readFileSync('src/routes/index.ts', 'utf8')).toContain('apiRoutes.route("/", v1Routes)');
  });
});
