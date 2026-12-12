import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { articleCategory, articleContent, storeProduct, systemArticle, systemLog, systemMenus, systemRole } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const root = '/adminapi/cms/', manage = 'article.manage', view = 'article.view';
const forms = ['cms/create', 'cms/11/edit', 'category/create', 'category/10/edit'];
const menus = [...forms, 'category_list'].map((suffix, i) => ({ id: 18501000 + i, type: 1, authType: 2,
  methods: 'GET', apiUrl: root + suffix }));
const opaque = menus.map(menu => menu.id).join(',');
const category = { title: '运营公告', intr: '站内公告', image: '/images/cat.jpg', status: 1, sort: 10 };
const article = { cid: 10, title: '公告', author: '店铺', content: '<p>正文</p>', synopsis: '介绍', status: 0,
  image_input: '/images/banner.jpg', share_title: '标题', share_synopsis: '摘要', sort: 9,
  url: '/news', product_id: 17, is_hot: 0, is_banner: 1 };
type Rule = { field: string; type: string; value: unknown; options?: unknown[] };
type Form = { title: string; method: string; action: string; rules: Rule[] };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  f = await adminLegacyHttp([articleCategory, articleContent, systemArticle, storeProduct, systemLog],
    [manage, view, opaque, 'config.manage']);
  open.mockReturnValue(f.session);
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No CMS form network requests'));
  await f.db.insert(systemMenus).values(menus);
  await f.db.insert(storeProduct).values([{ id: 17, storeName: '普通商品' }, { id: 18, type: 2, relationId: 1 }]);
}, 30_000);
beforeEach(async () => {
  await f.exec('TRUNCATE system_article, article_content, article_category, system_log RESTART IDENTITY');
  await f.db.insert(articleCategory).values([
    { id: 10, ...category }, { id: 15, ...category, status: 0, sort: 20, title: '隐藏动态' },
    { id: 20, ...category, title: '促销' }, { id: 30, ...category, isDel: 1 }, { id: 40, ...category, pid: 10 },
  ]);
  await f.db.insert(systemArticle).values({ id: 11, cid: 10, title: article.title, author: article.author,
    synopsis: article.synopsis, status: 0, imageInput: article.image_input, shareTitle: article.share_title,
    shareSynopsis: article.share_synopsis, url: article.url, productId: 17, sort: 9, isBanner: 1 });
  await f.db.insert(articleContent).values({ nid: 11, content: article.content });
});
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(open.mock.calls.length).toBe(f.session.close.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});

async function read<T = unknown>(suffix: string, role: string | null = manage, extra?: Record<string, string>) {
  const response = await f.request(root + suffix, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control'), suffix).toBe('private, no-store');
  return await response.json() as { status: number; data: T };
}
async function form(suffix: string) {
  const result = await read<Form>(suffix);
  expect(result.status, JSON.stringify(result)).toBe(200);
  const values = Object.fromEntries(result.data.rules.map(rule => [rule.field, rule.value]));
  expect(Object.keys(values)).toHaveLength(result.data.rules.length);
  return { ...result.data, values };
}
async function submit(editor: Awaited<ReturnType<typeof form>>, changes: object) {
  const response = await f.request('/adminapi/' + editor.action, manage, editor.method, JSON.stringify({ ...editor.values, ...changes }));
  const result = await response.json();
  expect(result).toMatchObject({ status: 200, data: { verified: true } });
}
async function snapshot() {
  return {
    categories: await f.db.select().from(articleCategory).orderBy(articleCategory.id),
    articles: await f.db.select().from(systemArticle).orderBy(systemArticle.id),
    content: await f.db.select().from(articleContent).orderBy(articleContent.nid),
    log: await f.db.select().from(systemLog),
  };
}

it('uses an ordered, bounded editor selector and a safe form projection without writes', async () => {
  const before = await snapshot();
  const options = [
    { id: 15, value: 15, title: '隐藏动态', label: '隐藏动态（停用）', status: 0 },
    { id: 10, value: 10, title: '运营公告', label: '运营公告', status: 1 },
    { id: 20, value: 20, title: '促销', label: '促销', status: 1 },
  ];
  for (const role of [view, manage]) expect(await read('category_list', role)).toMatchObject({ status: 200, data: options });
  const create = await form('cms/create');
  expect(create.rules.find(row => row.field === 'cid')?.options).toEqual(options);
  expect(create.values).toMatchObject({ cid: 10, status: 1, title: '', content: '', product_id: 0 });
  expect((await form('cms/11/edit')).values).toEqual(article);
  expect((await form('category/10/edit')).values).toEqual(category);
  expect((await form('category/create')).values).toEqual({ title: '', intr: '', image: '', sort: 0, status: 1 });
  for (const path of [...forms, 'category_list']) {
    const head = await f.request(root + path, manage, 'HEAD');
    expect(head.status).toBe(200); expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
  }
  expect(await snapshot()).toEqual(before);
});

it('round trips all four rule sets through the mounted category and article writers', async () => {
  const createCategory = await form('category/create');
  expect(createCategory).toMatchObject({ method: 'POST', action: 'cms/category' });
  await submit(createCategory, { ...category, title: '新分类' });
  const editCategory = await form('category/1/edit');
  expect(editCategory).toMatchObject({ method: 'PUT', action: 'cms/category/1', values: { title: '新分类' } });
  await submit(editCategory, { title: '已编辑', status: 0 });
  expect((await form('category/1/edit')).values).toEqual({ ...category, title: '已编辑', status: 0 });
  const create = await form('cms/create');
  expect(create).toMatchObject({ method: 'POST', action: 'cms/cms' });
  await submit(create, { ...article, cid: 1 });
  const edit = await form('cms/1/edit');
  expect(edit).toMatchObject({ method: 'PUT', action: 'cms/cms/1' });
  expect(edit.values).toEqual({ ...article, cid: 1 });
  await submit(edit, { content: '<p>更新</p>', status: 1 });
  const after = await snapshot();
  expect(after.articles[0]).toMatchObject({ id: 1, cid: 1, content: '<p>更新</p>', status: 1 });
  expect(after.content[0]).toEqual({ nid: 1, content: '<p>更新</p>' });
  expect(after.log).toHaveLength(4);
});

it('keeps edit actions outside numeric menu grants and rejects unrelated identities and malformed requests', async () => {
  const before = await snapshot();
  for (const path of [...forms, 'category_list']) {
    for (const role of [null, opaque, 'config.manage', 'customer', ...(path === 'category_list' ? [] : [view])]) {
      const denied = await read(path, role);
      expect(denied.status, path).not.toBe(200);
      expect(denied.data).toBeNull();
      if (role === view || role === opaque) expect(denied.status).toBe(ApiErrorCode.ERR_AUTH);
    }
    expect((await read(path + '?id=1')).status).toBe(400);
    expect((await read(path, manage, { 'content-length': '1' })).status).toBe(400);
    expect((await f.request('/api/admin/cms/' + path, manage)).status).toBe(404);
  }
  for (const suffix of ['cms/01/edit', 'category/%31/edit', 'category/2147483648/edit', 'cms/0/edit'])
    expect((await read(suffix)).status).toBe(400);
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  try { expect((await read('cms/11/edit')).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100)); }
  expect(await snapshot()).toEqual(before);
});

it('keeps deleted, foreign and stale relationships out and never exposes unfiltered stored HTML', async () => {
  for (const path of ['category/30/edit', 'category/40/edit', 'cms/12/edit']) expect((await read(path)).status).toBe(404);
  const patch = (value: Partial<typeof systemArticle.$inferInsert>) =>
    f.db.update(systemArticle).set(value).where(eq(systemArticle.id, 11));
  for (const value of [{ isDel: 1 }, { isDel: 0, merId: 2 }]) {
    await patch(value); expect((await read('cms/11/edit')).status).toBe(404);
  }
  await patch({ merId: 0, productId: 18 });
  expect((await read('cms/11/edit')).status).toBe(409);
  await patch({ productId: 0, cid: 30 });
  expect((await read('cms/11/edit')).status).toBe(409);
  await patch({ cid: 10, content: '<p onclick="unsafe()">保留</p>', imageInput: '/api/assets/1?ticket=temporary' });
  const editor = await form('cms/11/edit');
  expect(editor.values).toMatchObject({ content: '<p>保留</p>', image_input: '/api/assets/1' });
  expect(JSON.stringify(editor)).not.toContain('temporary');
  await patch({ content: 'x'.repeat(200001) });
  expect((await read('cms/11/edit')).status).toBe(409);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
});

it('does not invent a default or deliver truncated categories when the catalog cannot support a new article', async () => {
  await f.db.delete(articleCategory);
  expect((await read('category_list')).data).toEqual([]);
  expect((await read('cms/create')).status).toBe(409);
  await f.exec("INSERT INTO article_category (title) SELECT '分类' || n FROM generate_series(1,501) n");
  for (const path of ['category_list', 'cms/create']) expect((await read(path)).status).toBe(503);
});
