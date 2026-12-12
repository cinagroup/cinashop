import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { articleCategory, articleContent, storeProduct, systemAdmin, systemArticle, systemLog, systemMenus, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const root = '/adminapi/cms/';
const routes = [
  ['GET', 'category/1'], ['POST', 'category'], ['PUT', 'category/1'], ['DELETE', 'category/1'], ['PUT', 'category/set_status/1/0'],
  ['POST', 'cms'], ['PUT', 'cms/1'], ['DELETE', 'cms/1'], ['PUT', 'cms/relation/1'], ['PUT', 'cms/unrelation/1'],
];
const category = { title: '站内公告', intr: '日常运营', image: '/images/category.png', status: 1, sort: 9 };
const article = { cid: 1, title: '公告标题', author: '运营', synopsis: '摘要', content: '<p>公告正文</p>', status: 1,
  image_input: '/images/article.png', share_title: '转发', share_synopsis: '文章介绍', sort: 8,
  url: '/pages/news/detail?id=1', product_id: 10, is_hot: 1, is_banner: 0 };

describe('legacy CMS article and category commands', () => {
  const env = { APP_KEY: crypto.randomUUID() } as Env;
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let app: Hono<{ Bindings: Env; Variables: AppVariables }>;
  let manager: string, viewer: string, opaque: string, unrelated: string;
  const close = vi.fn(async () => {});
  const snapshot = async () => ({
    categories: await f.db.select().from(articleCategory).orderBy(articleCategory.id),
    articles: await f.db.select().from(systemArticle).orderBy(systemArticle.id),
    bodies: await f.db.select().from(articleContent).orderBy(articleContent.nid),
    products: await f.db.select().from(storeProduct).orderBy(storeProduct.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });

  beforeEach(async () => {
    f = await financeMemoryPostgres([systemAdmin, systemRole, systemMenus, systemLog, articleCategory, systemArticle, articleContent, storeProduct]);
    const container = createContainerFromDb(f.db);
    const actor = async (id: number, rules: string) => {
      const pwd = crypto.randomUUID();
      await f.db.insert(systemRole).values({ id, rules });
      await f.db.insert(systemAdmin).values({ id, account: 'cms-' + id, realName: '文章管理' + id, roles: String(id), level: 1, pwd });
      return (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token;
    };
    const menus = routes.map(([methods, suffix], i) => ({ id: 1_900_000_001 + i, type: 1, authType: 2, methods, apiUrl: root + suffix }));
    await f.db.insert(systemMenus).values(menus);
    manager = await actor(1, 'article.manage');
    viewer = await actor(2, 'article.view');
    opaque = await actor(3, menus.map(row => row.id).join(','));
    unrelated = await actor(4, 'config.manage');
    await f.db.insert(storeProduct).values([
      { id: 10, storeName: '原商品', isShow: 1 }, { id: 11, storeName: '另一商品', isShow: 1 },
      { id: 12, storeName: '门店商品', type: 1, relationId: 1 }, { id: 13, storeName: '供应商商品', type: 2, relationId: 3 },
      { id: 14, storeName: '归属异常', relationId: 4 }, { id: 15, storeName: '已删除', isDel: 1 },
    ]);
    app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.onError(errorHandler); app.route('/adminapi', adminapiRoutes);
    openSession.mockClear().mockReturnValue({ container, close }); close.mockClear();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
  }, 30_000);
  afterEach(async () => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
    } finally { vi.restoreAllMocks(); await f?.close(); }
  });

  const request = async (method: string, suffix: string, body?: unknown, token: string | null = manager, mime = 'application/json') => {
    const response = await app.request(root + suffix, {
      method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': mime },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }, env);
    expect(response.status).toBe(200); expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return response.json<{ status: number; msg: string; data: unknown }>();
  };
  const create = async () => {
    expect(await request('POST', 'category', category)).toMatchObject({ status: 200, data: { verified: true, category: { id: 1, ...category } } });
    expect(await request('POST', 'cms', article)).toMatchObject({ status: 200, data: { verified: true, article: { id: 1, ...article } } });
  };

  it('never opens Admin sessions on opaque menus, wrong permissions, missing login or invalid target paths', async () => {
    const before = await snapshot();
    for (const [method, suffix] of routes) {
      const path = root + suffix;
      expect(requiredAdminPermission(method, path)).toBe(method === 'GET' ? 'article.view' : 'article.manage');
      for (const bad of [path + '/', path + '?id=1', path.replace('/adminapi/', '/api/admin/'), path.replace('/adminapi/', '')])
        expect(requiredAdminPermission(method, bad)).toBeNull();
      for (const token of [opaque, unrelated, null, ...(method === 'GET' ? [] : [viewer])])
        expect(await request(method, suffix, undefined, token)).toMatchObject({ status: token ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_LOGIN, data: null });
    }
    for (const [method, suffix] of [['PUT','category/%31'],['DELETE','category/0'],['PUT','cms/01'],['DELETE','cms/2147483648'],
      ['PUT','cms/relation/0'],['PUT','cms/unrelation/01'],['POST','category?uid=1'],['POST','cms?id=1'],
      ['PUT','category/set_status/1/01'],['PUT','category/set_status/1/%31'],['PUT','category/set_status/0/1']]) {
      expect(requiredAdminPermission(method, root + suffix)).toBeNull();
      expect(await request(method, suffix, undefined, null)).toMatchObject({ status: 400, data: null });
    }
    expect(openSession).not.toHaveBeenCalled(); expect(await snapshot()).toEqual(before);
  });

  it('reads the flat category DTO, updates both article tables and protects references through soft deletion', async () => {
    await create();
    const revised = { ...category, title: '新分类' };
    expect(await request('PUT', 'category/1', revised)).toMatchObject({ status: 200, data: { verified: true, category: revised } });
    expect(await request('PUT', 'category/set_status/1/0')).toMatchObject({ status: 200, data: { verified: true, id: 1, status: 0 } });
    expect(await request('GET', 'category/1', undefined, viewer)).toMatchObject({ status: 200,
      data: { ...revised, status: 0, image_preview: category.image, hidden: 0, pid: 0, add_time: expect.any(Number) } });
    expect((await request('PUT', 'category/set_status/1/1')).status).toBe(200);
    const edited = { ...article, title: '修改标题', content: '<p>修改正文</p>', is_banner: 1, status: 0 };
    expect(await request('PUT', 'cms/1', edited)).toMatchObject({ status: 200,
      data: { verified: true, article: { ...edited, category_title: revised.title, product_name: '原商品' } } });
    expect(await request('GET', 'cms/1', undefined, viewer)).toMatchObject({ status: 200, data: edited });
    const before = await snapshot();
    expect(before.articles).toMatchObject([{ adminId: 1, content: edited.content, isDel: 0, productId: 10 }]);
    expect(before.bodies).toEqual([{ nid: 1, content: edited.content }]);
    expect((await request('DELETE', 'category/1')).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    for (const path of ['cms/1','category/1']) {
      expect(await request('DELETE', path)).toMatchObject({ status: 200, data: { verified: true, id: 1, deleted: true } });
      expect((await request('GET', path)).status).toBe(400);
      expect((await request('DELETE', path)).status).toBe(400);
    }
    const after = await snapshot();
    expect(after.categories[0]).toMatchObject({ isDel: 1, status: 0 });
    expect(after.articles[0]).toMatchObject({ isDel: 1, status: 0 });
    expect(after.bodies).toEqual(before.bodies); expect(after.products).toEqual(before.products);
    expect(after.logs.map(row => row.action.split(';')[0])).toEqual(['article.category.create','article.create','article.category.update',
      'article.category.status','article.category.status','article.update','article.delete','article.category.delete']);
    for (const log of after.logs) {
      expect(log).toMatchObject({ adminId: 1, type: 'article', adminName: '文章管理1' });
      expect(log.action).not.toMatch(/标题|正文|摘要/);
    }
  });

  it('rechecks live platform product ownership in the transaction and changes only the requested relation', async () => {
    await create();
    const before = await snapshot();
    for (const product_id of [12, 13, 14, 15, 999]) {
      expect((await request('PUT', 'cms/relation/1', { product_id })).status).toBe(400);
      expect((await request('PUT', 'cms/1', { ...article, product_id })).status).toBe(400);
    }
    expect(await snapshot()).toEqual(before);
    expect(await request('PUT', 'cms/relation/1', { product_id: 11 })).toMatchObject({ status: 200, data: { id: 1, product_id: 11, verified: true } });
    const linked = await snapshot();
    expect(linked).toEqual({ ...before, articles: [{ ...before.articles[0], productId: 11 }], logs: [...before.logs,
      expect.objectContaining({ action: 'article.relation;id=1;product=11', method: 'PUT' })] });
    expect(await request('PUT', 'cms/unrelation/1')).toMatchObject({ status: 200, data: { id: 1, product_id: 0, verified: true } });
    const detached = await snapshot();
    expect(detached).toEqual({ ...before, articles: [{ ...before.articles[0], productId: 0 }], logs: [...linked.logs,
      expect.objectContaining({ action: 'article.unrelation;id=1;product=0', method: 'PUT' })] });
    expect((await request('DELETE', 'cms/1')).status).toBe(200);
    expect((await request('PUT', 'cms/relation/1', { product_id: 11 })).status).toBe(400);
    expect((await request('PUT', 'cms/unrelation/1')).status).toBe(400);
  });

  it('rejects ambiguous identities, partial replacements, invalid media, duplicate keys and action bodies', async () => {
    await create();
    const before = await snapshot();
    for (const body of [undefined, [], {}, { ...article, id: 1 }, { ...article, admin_id: 99 }, { ...article, cid: true },
      { ...article, product_id: [10] }, { ...article, is_hot: 2 }, { ...article, image_input: ',' }, { ...article, url: 'javascript:alert(1)' },
      { ...article, productId: 10 }, { ...article, cid: 7 }, JSON.stringify(article).replace('{', '{"cid":1,')])
      expect((await request('POST', 'cms', body)).status).toBe(400);
    expect((await request('POST', 'cms', article, manager, 'text/plain')).status).toBe(400);
    expect((await request('POST', 'category', ' '.repeat(16384) + JSON.stringify(category))).status).toBe(400);
    for (const body of [{ ...category, pid: 1 }, { ...category, status: false }, { ...category, id: 1 }, { ...category, title: '字'.repeat(21) }])
      expect((await request('POST', 'category', body)).status).toBe(400);
    for (const body of [{ product_id: 0 }, { product_id: '11' }, { product_id: 11, id: 1 }, { product_id: 11.5 }, { product_id: 2147483648 }])
      expect((await request('PUT', 'cms/relation/1', body)).status).toBe(400);
    for (const [method, path] of [['PUT','cms/unrelation/1'], ['PUT','category/set_status/1/0'], ['DELETE','cms/1'], ['DELETE','category/1']])
      expect((await request(method, path, {})).status).toBe(400);
    expect((await request('PUT', 'cms/1', { ...article, product_id: undefined })).status).toBe(400);
    expect((await request('PUT', 'category/1', { ...category, sort: undefined })).status).toBe(400);
    expect((await request('GET', 'category/1?title=test')).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('rolls back category, product links, article and mirrored content when the journal cannot be written', async () => {
    await create();
    const before = await snapshot();
    await f.exec('ALTER TABLE system_log ADD CONSTRAINT reject_new_logs CHECK (id <= 2)');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [method, path, body] of [
        ['PUT','cms/1',{ ...article, content: '<p>应回滚</p>' }],
        ['PUT','cms/relation/1',{ product_id: 11 }], ['PUT','cms/unrelation/1',undefined],
        ['PUT','category/set_status/1/0',undefined], ['DELETE','cms/1',undefined],
      ] as const) {
        const result = await request(method, path, body);
        expect(result, path).toMatchObject({ status: 500, data: null });
        expect(result.msg).not.toContain('reject_new_logs');
        expect(await snapshot()).toEqual(before);
      }
    } finally { quiet.mockRestore(); }
  });
});
