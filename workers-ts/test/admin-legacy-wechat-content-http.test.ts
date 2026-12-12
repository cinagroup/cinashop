import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { articleContent, systemArticle, systemLog, systemMenus, wechatKey, wechatMedia, wechatNewsCategory, wechatReply } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/app/wechat/', news = base + 'news', keyword = base + 'keyword/', toggle = keyword + 'set_status/';
const view = 'wechat_content.view', manage = 'wechat_content.manage';
const other = 'wechat_menu.manage,wechat_member_card.manage,article.manage', numeric = '1900040811,1900040812,1900040813,1900040814';
const article = { id: 0, title: 'Synthetic post', author: 'Editor', synopsis: 'Summary', content: '<p>Published</p>',
  image_input: ['/static/cover.png'], imageInput: '/static/cover.png', url: '', status: 1, sort: 0 };
const bundle = { id: 0, list: [article], sort: 3, status: 1 };
const text = { key: 'red,blue', type: 'text', data: { content: 'Synthetic answer' }, status: 1 };
const reads = [news, news + '/201'];
const writes: [string, string][] = [[news, 'POST'], [news + '/201', 'DELETE'], [keyword + '0', 'POST'], [keyword + '401', 'POST'],
  [keyword + '401', 'DELETE'], [toggle + '401/0', 'PUT']];
type Saved = { id: number; articleIds: number[] };

describe('isolated local WeChat news and keyword operations on the old Admin mount', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const tables = [systemArticle, articleContent, wechatNewsCategory, wechatReply, wechatKey, wechatMedia, systemLog];
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Local operations cannot contact a provider'));
    f = await adminLegacyHttp(tables, [view, manage, other, numeric]);
    session.mockReturnValue(f.session);
    const api = { type: 1, authType: 2, access: 1, uniqueAuth: '' };
    await f.db.insert(systemMenus).values([
      { ...api, id: 1900040811, apiUrl: news, methods: 'GET' },
      { ...api, id: 1900040812, apiUrl: news + '/<id>', methods: 'DELETE' },
      { ...api, id: 1900040813, apiUrl: keyword + '401', methods: 'POST' },
      { ...api, id: 1900040814, apiUrl: toggle + ':id/:status', methods: 'PUT' },
    ]);
  }, 30000);
  beforeEach(async () => {
    session.mockClear(); f.session.close.mockClear();
    for (const table of tables) await f.db.delete(table);
    await f.db.insert(systemArticle).values([
      { id: 101, title: 'First', synopsis: 'Summary', author: 'Editor', imageInput: '/static/cover.png', shareTitle: 'private-share', adminId: 777 },
      { id: 102, title: 'Second', content: '<p onclick="bad()">Second</p>', author: 'Editor', synopsis: 'Summary' },
      { id: 103, title: 'private-merchant', merId: 777 }, { id: 104, title: 'private-cms', cid: 22 },
      { id: 105, title: 'private-hidden', hide: 1 }, { id: 106, title: 'private-deleted', isDel: 1 },
      { id: 107, title: 'private-product', productId: 1 }, { id: 108, title: 'private-inactive', status: 0 },
    ]);
    await f.db.insert(articleContent).values([{ nid: 101, content: '<p>From fallback</p>' }, { nid: 102, content: 'private-shadow' }]);
    await f.db.insert(wechatNewsCategory).values([
      { id: 201, cateName: 'First%_', sort: 4, newId: '101,102', addTime: '12345' },
      { id: 202, cateName: 'FirstXX', sort: 3, newId: '101', status: 0, addTime: 'private-date' },
      ...['101,103', '104', '105', '106', '107', '108', '101,101', '999', '01', '101,x', '99999999999999999999'].map(
        (newId, i) => ({ id: 203 + i, newId, cateName: 'private-invalid' })),
    ]);
    await f.db.insert(wechatReply).values([
      { id: 401, type: 'text', data: JSON.stringify(text.data) }, { id: 402, type: 'text', data: '{}', hide: 1 },
      { id: 403, type: 'text', data: JSON.stringify(text.data) }, { id: 404, type: 'image', status: 0,
        data: JSON.stringify({ src: '/api/assets/2', media_id: 'bad' }) },
    ]);
    await f.db.insert(wechatKey).values(['existing', 'hidden', 'default', 'unsafe'].map((keys, i) => ({ keys, replyId: 401 + i })));
    await f.db.insert(wechatMedia).values([
      { type: 'image', mediaId: 'picture', path: '/static/pic.png', url: 'private-provider' },
      { type: 'voice', mediaId: 'sound', path: '/static/sound.mp3' },
      { type: 'image', mediaId: 'preview', path: '/static/temp.png', temporary: 1 },
    ]);
  });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call<T = unknown>(path: string, role: string | null = manage, body?: unknown,
    method = body === undefined ? 'GET' : 'POST', extra?: Record<string, string>) {
    const r = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body), extra);
    expect(r.headers.get('cache-control'), path).toContain('private, no-store');
    const reply = await r.json<{ status: number; data: T }>();
    expect(JSON.stringify(reply), path).not.toMatch(/private-|adminId|shareTitle|INSERT |UPDATE |constraint/i);
    return reply;
  }
  const snapshot = async () => ({
    groups: await f.db.select().from(wechatNewsCategory).orderBy(wechatNewsCategory.id),
    articles: await f.db.select().from(systemArticle).orderBy(systemArticle.id),
    bodies: await f.db.select().from(articleContent).orderBy(articleContent.nid),
    replies: await f.db.select().from(wechatReply).orderBy(wechatReply.id), links: await f.db.select().from(wechatKey).orderBy(wechatKey.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  it('keeps exact role and verb checks including HEAD, create-only zero and opaque numeric menus', async () => {
    const before = await snapshot();
    expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual([]);
    for (const path of reads) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      const head = await f.request(path, view, 'HEAD');
      expect(head.status).toBe(200); expect(head.headers.get('cache-control')).toContain('private, no-store'); expect(await head.text()).toBe('');
    }
    for (const [path, method] of writes) {
      expect(requiredAdminPermission(method, path), path).toBe(manage);
      expect(await call(path, view, undefined, method)).toMatchObject({ status: 400011, data: null });
    }
    for (const role of [null, 'customer', other, numeric]) {
      const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      for (const [path, method] of [...reads.map(path => [path, 'GET']), ...writes])
        expect(await call(path, role, undefined, method), path).toMatchObject({ status, data: null });
    }
    expect(requiredAdminPermission('GET', keyword + '401')).toBe(view);
    expect(requiredAdminPermission('GET', keyword + '0')).toBeNull();
    expect(requiredAdminPermission('DELETE', keyword + '0')).toBeNull();
    expect(requiredAdminPermission('PUT', toggle + '401/2')).toBeNull();
    expect(await snapshot()).toEqual(before);
  });
  it('pages complete local groups only, escapes literal filters and projects sanitized details in source order', async () => {
    const before = await snapshot();
    expect(await call(news + '?limit=1', view)).toEqual({ status: 200, msg: expect.any(String), data: {
      count: 2, list: [{ id: 201, sort: 4, status: 1, cateName: 'First%_', cate_name: 'First%_', addTime: '12345', add_time: '12345',
        newId: '101,102', new_id: '101,102', articleIds: [101, 102], articleCount: 2,
        firstArticle: { id: 101, title: 'First', synopsis: 'Summary' } }],
    } });
    expect(await call(news + '?page=2&limit=1')).toMatchObject({ data: { count: 2, list: [{ id: 202, addTime: '' }] } });
    expect(await call(news + '?cateName=first&status=0')).toMatchObject({ data: { count: 1, list: [{ id: 202 }] } });
    expect(await call(news + '?cate_name=%25_')).toMatchObject({ data: { count: 1, list: [{ id: 201 }] } });
    expect(await call(news + '/201', view)).toMatchObject({ data: { info: { articleIds: [101, 102], articles: [
      { id: 101, image_input: ['/static/cover.png'], content: '<p>From fallback</p>' }, { id: 102, content: '<p>Second</p>' },
    ] } } });
    for (const id of [203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214])
      expect(await call(news + '/' + id, view)).toMatchObject({ status: 404, data: null });
    expect(await snapshot()).toEqual(before);
  });
  it('rejects ambiguous filters, path encodings, duplicate JSON fields, framing and unknown properties', async () => {
    const before = await snapshot();
    for (const suffix of ['?page=01', '?limit=101', '?page=600&limit=20', '?status=2', '?cate_name=x&cateName=y', '?key=x',
      '?page=1&page=2', '?cateName=%FF', '/0', '/01', '/%31', '/2147483648', '/201?status=1'])
      expect(await call(news + suffix)).toMatchObject({ status: 400, data: null });
    for (const [path, method] of [[keyword + '00', 'POST'], [keyword + '%31', 'POST'], [keyword + '0', 'DELETE'], [toggle + '401/2', 'PUT'],
      [keyword + '401?status=1', 'DELETE'], [news + '?id=2', 'POST'], [news + '/201', 'DELETE'], [toggle + '401/1', 'PUT']])
      expect(await call(path, manage, '{}', method)).toMatchObject({ status: 400, data: null });
    for (const body of ['{"key":"foo","key":"bar"}', '{"list":[],"list":[]}', '[]', '{', 'x'.repeat(525000), { ...bundle, owner: 7 },
      { ...bundle, status: true }, { ...bundle, id: '01' }, { ...bundle, list: Array(9).fill(article) }])
      expect((await call(news, manage, body)).status).toBe(400);
    expect((await call(news, manage, bundle, 'POST', { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await call(news, manage, undefined, 'GET', { 'content-length': '1' })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });
  it('saves article bodies and copies shared rows, then removes only the group and records no content in logs', async () => {
    const created = await call<Saved>(news, manage, bundle);
    expect(created.status).toBe(200);
    const id = created.data.id, nid = created.data.articleIds[0];
    expect(await call(news + '/' + id)).toMatchObject({ data: { info: { cateName: article.title,
      articles: [{ id: nid, content: article.content }] } } });
    const edit = await call<Saved>(news, manage, { id: 201, sort: 5, status: 0,
      list: [{ ...article, id: 102, title: 'Edited' }, { ...article, id: 101, title: 'Copy', sort: 1 }] });
    expect(edit.status).toBe(200);
    expect(edit.data.articleIds).toEqual([102, expect.any(Number)]);
    expect(edit.data.articleIds[1]).not.toBe(101);
    expect(await call(news + '/202')).toMatchObject({ data: { info: { articles: [{ id: 101, title: 'First' }] } } });
    expect(await call(news + '/201')).toMatchObject({ data: { info: { status: 0, articles: [{ title: 'Edited' }, { title: 'Copy' }] } } });
    expect(await call(news + '/' + id, manage, undefined, 'DELETE')).toMatchObject({ status: 200, data: null });
    expect((await call(news + '/' + id, view)).status).toBe(404);
    const end = await snapshot();
    expect(end.articles.find(a => a.id === nid)?.title).toBe(article.title);
    expect(end.bodies.find(a => a.nid === 102)?.content).toBe(article.content);
    expect(end.logs.map(row => JSON.parse(row.action))).toEqual([
      { operation: 'news-save', id }, { operation: 'news-save', id: 201 }, { operation: 'news-delete', id },
    ]);
  });
  it('rejects unrelated article IDs, private media, unsigned aliases and unsafe stored references', async () => {
    const before = await snapshot();
    for (const patch of [{ id: 103 }, { id: 108 }, { status: 0 }, { merId: 7 }, { image_input: ['/other.png'] },
      { image_input: ['/api/assets/9'], imageInput: '/api/assets/9' }, { url: 'https://a.invalid/x?ticket=secret' },
      { url: 'https://account:p@host.invalid/' }, { content: '<img src="/api/assets/9">' }])
      expect(await call(news, manage, { id: 201, list: [{ ...article, ...patch }] })).toMatchObject({ status: 400, data: null });
    expect((await call(news, manage, { ...bundle, list: [{ ...article, id: 101 }] })).status).toBe(400);
    expect((await call(news, manage, { ...bundle, id: 203 })).status).toBe(404);
    expect((await call(news + '/203', manage, undefined, 'DELETE')).status).toBe(404);
    expect(await snapshot()).toEqual(before);
    await f.db.update(systemArticle).set({ imageInput: '/api/assets/9?ticket=private-ticket' }).where(eq(systemArticle.id, 101));
    expect(await call(news + '/201', view)).toMatchObject({ status: 400, data: null });
    await f.db.update(systemArticle).set({ imageInput: '', content: '<img src="https://site.invalid/api/assets/42">' }).where(eq(systemArticle.id, 101));
    expect(await call(news + '/202', view)).toMatchObject({ status: 400, data: null });
  });
  it('creates and edits linked replies, checks conflicts and status in both directions and deletes links atomically', async () => {
    const saved = await call<{ id: number }>(keyword + '0', manage, text);
    expect(saved.status).toBe(200);
    const id = saved.data.id;
    expect((await call(keyword + '0', manage, text)).status).toBe(400);
    expect(await call(keyword + id, view)).toMatchObject({ data: { info: { keys: ['red', 'blue'], data: text.data, status: 1 } } });
    expect((await call(keyword + id, manage, { ...text, keys: ['red'] })).status).toBe(400);
    expect((await call(keyword + id, manage, { ...text, key: 'purple' })).status).toBe(200);
    for (const status of [0, 1]) {
      expect(await call(toggle + id + '/' + status, manage, undefined, 'PUT')).toMatchObject({ status: 200, data: null });
      expect(await call(keyword + id, view)).toMatchObject({ data: { info: { keys: ['purple'], status } } });
    }
    expect(await call(keyword + id, manage, undefined, 'DELETE')).toMatchObject({ status: 200, data: null });
    const end = await snapshot();
    expect(end.replies.some(row => row.id === id)).toBe(false);
    expect(end.links.some(row => row.replyId === id)).toBe(false);
    expect(end.logs.map(row => row.method)).toEqual(['POST', 'POST', 'PUT', 'PUT', 'DELETE']);
    expect(JSON.stringify(end.logs)).not.toMatch(/Synthetic|red|blue|purple/);
  });
  it('allows only a matching imported permanent medium or the current leading article snapshot', async () => {
    const create = (type: string, data: unknown) => call<{ id: number }>(keyword + '0', manage, { type, key: type, data, status: 0 });
    const first = { id: 101, title: 'First', synopsis: 'Summary', image: article.imageInput, image_input: article.image_input, url: '' };
    const pic = { src: '/static/pic.png', media_id: 'picture' };
    for (const bad of [{ ...pic, src: '/static/other.png' }, { ...pic, media_id: 'sound' }, { ...pic, src: '/api/assets/9' },
      { ...pic, ticket: 'private-ticket' }, { src: '/static/temp.png', media_id: 'preview' }])
      expect((await create('image', bad)).status).toBe(400);
    expect((await create('news', { ...first, id: 102 })).status).toBe(404);
    expect((await create('news', { ...first, title: 'Forged' })).status).toBe(400);
    expect((await create('image', pic)).status).toBe(200);
    expect((await create('voice', { src: '/static/sound.mp3', media_id: 'sound' })).status).toBe(200);
    const reply = await create('news', first);
    expect(reply.status).toBe(200);
    const status = (value: number) => call(toggle + reply.data.id + '/' + value, manage, undefined, 'PUT');
    expect((await status(1)).status).toBe(200);
    expect((await status(0)).status).toBe(200);
    await f.db.update(wechatNewsCategory).set({ status: 0 }).where(eq(wechatNewsCategory.id, 201));
    expect((await status(1)).status).toBe(404);
    expect((await call(toggle + '404/1', manage, undefined, 'PUT')).status).toBe(400);
    expect((await snapshot()).replies.every(row => row.id >= 401 || row.status === 0)).toBe(true);
  });
  it('does not repurpose reserved replies or edit hidden rows', async () => {
    const before = await snapshot();
    for (const [id, key] of [['401', 'subscribe'], ['403', 'subscribe'], ['403', 'ordinary'], ['0', 'default,ordinary']])
      expect((await call(keyword + id, manage, { ...text, key })).status).toBe(400);
    for (const [id, status] of [[402, 404], [403, 400], [999, 404]]) {
      expect((await call(keyword + id, manage, undefined, 'DELETE')).status).toBe(status);
      expect((await call(toggle + id + '/0', manage, undefined, 'PUT')).status).toBe(status);
    }
    expect((await call(keyword + '402', manage, text)).status).toBe(404);
    expect(await snapshot()).toEqual(before);
    expect((await call(keyword + '403', manage, { ...text, key: 'default' })).status).toBe(200);
    expect((await call(keyword + '0', manage, { ...text, key: 'subscribe' })).status).toBe(200);
  });
  it('rolls back every article, body, group, keyword, status and delete on a late audit failure', async () => {
    const before = await snapshot();
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT deny_wechat CHECK (type <> 'wechat_content')");
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [path, method] of writes) {
        const body = method === 'POST' ? path === news ? bundle : text : undefined;
        expect(await call(path, manage, body, method), path).toMatchObject({ status: 500, data: null });
        expect(await snapshot()).toEqual(before);
      }
    } finally {
      errors.mockRestore();
      await f.exec('ALTER TABLE system_log DROP CONSTRAINT deny_wechat');
    }
  });
});
