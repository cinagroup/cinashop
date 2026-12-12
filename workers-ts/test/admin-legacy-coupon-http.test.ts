import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUPON_PRODUCT_SCOPE_FENCE_SQL } from '@/migrations/couponProductScopeFence';
import { storeBrand, storeCouponIssue, storeCouponIssueUser, storeCouponUser, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { couponIssueBody } from './helpers/couponIssueFixture';
import { couponTemplateSnapshot, couponTemplateTables, publicationBody, seedCouponTemplates, templateBody } from './helpers/couponTemplateFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const issuer = 'coupon.manage', read = 'coupon.view', history = 'coupon_record.view';
const templates = 'coupon_template.manage', publish = 'coupon_template_issue.manage';
const both = 'coupon_template.view,' + publish;
const base = '/adminapi/marketing/coupon/';
const routes = [
  ['grant', 'GET', read, history], ['copy/46001', 'GET', read, templates],
  ['released/issue_log/46001', 'GET', history, issuer], ['user', 'GET', history, issuer],
  ['save_coupon', 'POST', issuer, read], ['released/status/46001', 'PUT', issuer, templates],
  ['released/46001', 'DELETE', issuer, read], ['save', 'POST', templates, issuer],
  ['del/45001', 'DELETE', templates, publish], ['status/45001', 'PUT', templates, issuer],
  ['issue/45001', 'POST', publish, templates],
] as const;
const menu = routes.map(([path, methods], i) => ({ id: 9100 + i, authType: 2, methods, apiUrl: base + path }));
const numeric = menu.map(row => row.id).join(',');
type Envelope = { status: number; msg: string; data: { id: number; issue_id: number; revision: string; copy_input: Record<string, unknown> } };

describe('historical coupon routes with isolated JWT and real ledger transactions', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No external I/O'));
    f = await adminLegacyHttp([...couponTemplateTables, storeBrand], [issuer, read, history, templates, publish, both, numeric]);
    session.mockReturnValue(f.session);
    await f.exec(COUPON_PRODUCT_SCOPE_FENCE_SQL);
    await seedCouponTemplates(f.db);
    await f.db.insert(systemMenus).values(menu);
    await f.db.insert(storeCouponIssue).values({ id: 46002, category: 2, couponTitle: '会员' });
    await f.db.insert(storeCouponIssueUser).values([
      { issueCouponId: 46001, uid: 4110, addTime: 9 }, { issueCouponId: 46001, uid: 4110, addTime: 9 },
      { issueCouponId: 46001, uid: 4910, addTime: 7 }, { issueCouponId: 46002, uid: 4999, addTime: 11 },
    ]);
    await f.db.insert(storeCouponUser).values([
      { issueCouponId: 46001, uid: 4910, couponTitle: '历史孤券', receiveTime: 1 },
      { issueCouponId: 46002, uid: 4110, couponTitle: '测试%_券', status: 3, receiveSource: 'constructor', receiveTime: 12 },
    ]);
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

  async function call(path: string, role: string | null, method = 'GET', body?: unknown) {
    const res = await f.request(path.startsWith('/') ? path : base + path, role, method,
      typeof body === 'string' ? body : JSON.stringify(body));
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    return await res.json() as Envelope;
  }
  async function ok(path: string, role: string, method = 'GET', body?: unknown) {
    const response = await call(path, role, method, body);
    expect(response.status, path + ' ' + response.msg).toBe(200);
    return response.data;
  }
  const snapshot = () => couponTemplateSnapshot(f.db);

  it.each(routes)('binds %s only to %s and its declared capability', async (path, method, key, other) => {
    expect(requiredAdminPermission(method, base + path)).toBe(key);
    if (path === 'issue/45001') {
      expect(requiredAdminPermission('GET', base + path)).toBe(publish);
      expect(requiredAdminPermission('PUT', base + path)).toBeNull();
      expect(await call(path, publish)).toMatchObject({ status: 400011, data: null });
    } else expect(requiredAdminPermission(method === 'GET' ? 'POST' : 'GET', base + path)).toBeNull();
    for (const denied of [numeric, other]) expect(await call(path, denied, method)).toMatchObject({ status: 400011, data: null });
    for (const denied of [null, 'customer']) expect((await call(path, denied, method)).status).not.toBe(200);
    expect((await f.request('/api/admin/marketing/coupon/' + path, key, method)).status).toBe(404);
  });

  it('keeps global wallet history separate from repeated, missing-user and member claim sources', async () => {
    const before = await snapshot();
    for (const [path, modern, key] of [
      ['grant?status=', 'coupon-issues?status=', issuer], ['copy/46001', 'coupon-issues/46001/copy', read],
      ['released/issue_log/46001', 'coupon-issues/46001/claims', history],
      ['released/issue_log/46002', 'coupon-issues/46002/claims', history], ['user', 'coupon-records/list', history],
    ]) {
      expect(await ok(path, key)).toEqual(await ok('/adminapi/marketing/' + modern, key));
      const head = await f.request(base + path, key, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('no-store');
      expect(await head.text()).toBe('');
    }
    expect(await ok('released/issue_log/46001', history)).toMatchObject({
      count: 3, source: 'issue_log', list: [{ uid: 4110 }, { uid: 4110 }, { uid: 4910, missing_user: true }],
    });
    expect(await ok('released/issue_log/46002', history)).toMatchObject({ count: 1, source: 'owned', list: [{ uid: 4110 }] });
    const page = await ok('user?status=3&coupon_title=%25_&nickname=4110', history);
    expect(page).toMatchObject({ count: 1, list: [{ status: 3, uid: 4110, receive_source_label: '其他获取方式' }] });
    expect(JSON.stringify(page)).not.toContain('coupon-template-synthetic-user');
    for (const suffix of ['?page=01', '?limit=101', '?page=102&limit=100', '?uid=1', '?page=1&page=1', '?nickname=%ff'])
      for (const path of ['released/issue_log/46001', 'user']) expect((await call(path + suffix, history)).status).toBe(400);
    for (const path of ['copy/%31', 'copy/0', 'copy/46001?id=1', 'grant?uid=1']) expect((await call(path, read)).status).toBe(400);
    expect((await call('released/issue_log/99999', history)).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });

  it('creates, copies into a fresh identity, rejects stale updates and preserves receipts on deletion', async () => {
    const create = couponIssueBody();
    const { id } = await ok('save_coupon', issuer, 'POST', create);
    const first = await ok('copy/' + id, read);
    const copy = couponIssueBody({ ...first.copy_input, source_id: id, source_revision: first.revision, title: '副本' });
    const second = await ok('save_coupon', issuer, 'POST', copy);
    expect(second.id).not.toBe(id);
    const before = await snapshot();
    expect(await ok('save_coupon', issuer, 'POST', copy)).toEqual(second);
    expect((await call('save_coupon', issuer, 'POST', { ...copy, title: '重放冲突' })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    const stop = { request_id: crypto.randomUUID(), status: 0, revision: first.revision };
    await ok('released/status/' + id, issuer, 'PUT', stop);
    const stale = { request_id: crypto.randomUUID(), revision: first.revision };
    expect((await call('released/' + id, issuer, 'DELETE', stale)).status).toBe(400);
    const stopped = await ok('copy/' + id, read);
    expect(stopped).toMatchObject({ status: 0 });
    const command = { ...stale, revision: stopped.revision };
    await ok('released/' + id, issuer, 'DELETE', command);
    const after = await snapshot();
    expect(await ok('released/' + id, issuer, 'DELETE', command)).toEqual({ id });
    expect(await snapshot()).toEqual(after);
    expect(await ok('copy/' + id, read)).toMatchObject({ deleted: true, status: -1 });
    expect(await ok('copy/' + second.id, read)).toMatchObject({ deleted: false, status: 1 });
  });

  it('requires publication and template access, pins the URL identity, and invalidates proven children only', async () => {
    const { id } = await ok('save', templates, 'POST', templateBody());
    const detail = () => ok('/adminapi/marketing/coupon-templates/' + id, templates);
    const { revision } = await detail();
    const payload = publicationBody(id, revision);
    const { template_id, ...publication } = payload;
    const path = 'issue/' + template_id;
    const before = await snapshot();
    expect((await call(path, publish, 'POST', publication)).status).toBe(400011);
    expect((await call(path, both, 'POST', payload)).status).toBe(400);
    expect((await call(path, both, 'POST', { ...publication, admin_id: 7 })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    const published = await ok(path, both, 'POST', publication);
    expect(published).toMatchObject({ template_id: id, issue_id: expect.any(Number) });
    expect(await ok(path, both, 'POST', publication)).toEqual(published);
    await ok('status/' + id, templates, 'PUT', { revision, request_id: crypto.randomUUID() });
    expect(await ok('copy/' + published.issue_id, read)).toMatchObject({ status: -1 });
    expect(await ok('copy/46001', read)).toMatchObject({ status: 1 });
    await ok('del/' + id, templates, 'DELETE', { request_id: crypto.randomUUID(), revision: (await detail()).revision });
    expect(await detail()).toMatchObject({ deleted: true });
  });

  it('rejects malformed commands and rolls back actual inserts when the receipt fails', async () => {
    const before = await snapshot();
    for (const body of ['{"a":1,"a":2}', '{"a":', '[]', JSON.stringify({ ...couponIssueBody(), uid: 88 }), ' '.repeat(16385)])
      expect((await call('save_coupon', issuer, 'POST', body)).status).toBe(400);
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_issue CHECK (type <> 'coupon_issue') NOT VALID");
    try {
      const result = await call('save_coupon', issuer, 'POST', couponIssueBody({ title: '不能提交' }));
      expect(result).toMatchObject({ status: 500, data: null });
      expect(await snapshot()).toEqual(before);
    } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_issue'); }
  });
});
