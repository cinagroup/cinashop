import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { qrcode, systemMenus, user, userLabel, wechatQrcode, wechatQrcodeCate, wechatQrcodeRecord } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { OfficialAccountQrcodeService } from '@/services/wechat/OfficialAccountQrcodeService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/app/wechat_qrcode', modern = '/adminapi/wechat_qrcode';
const view = 'wechat_qrcode.view', manage = 'wechat_qrcode.manage', adjacent = 'speechcraft.manage,wechat_content.manage';
const actions = [
  ['GET', '/list', view], ['GET', '/user_list/:qid', view], ['GET', '/statistic/:qid', view],
  ['POST', '/cate/save', manage], ['DELETE', '/cate/del/:id', manage],
  ['DELETE', '/del/:id', manage], ['PUT', '/set_status/:id/:status', manage],
] as const;
const menus = actions.map(([methods, path], index) => ({
  id: 9601 + index, authType: 2, apiUrl: base + path.replace(':qid', '<qid>').replace(':id', '<id>').replace(':status', '<status>'), methods,
}));
const numeric = menus.map(row => row.id).join(',');
const start = Date.parse('2026-09-30T00:00:00+08:00') / 1000;

describe('legacy WeChat QR categories, channel management, distinct visitors and event totals', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const observed = [
    vi.spyOn(OfficialAccountQrcodeService.prototype, 'status'),
    vi.spyOn(OfficialAccountQrcodeService.prototype, 'requestPermanent'),
    vi.spyOn(OfficialAccountQrcodeService.prototype, 'requestTemporaryProduct'),
  ];
  const snapshot = async () => ({
    categories: await f.db.select().from(wechatQrcodeCate).orderBy(wechatQrcodeCate.id),
    channels: await f.db.select().from(wechatQrcode).orderBy(wechatQrcode.id),
    entries: await f.db.select().from(wechatQrcodeRecord).orderBy(wechatQrcodeRecord.id),
    cache: await f.db.select().from(qrcode).orderBy(qrcode.id),
  });
  let original: Awaited<ReturnType<typeof snapshot>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external request'));
    f = await adminLegacyHttp([qrcode, user, userLabel, wechatQrcode, wechatQrcodeCate, wechatQrcodeRecord],
      [view, manage, numeric, adjacent, '9700']);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([...menus, { id: 9700, authType: 2, apiUrl: 'wechat_qrcode/cate/list', methods: 'GET' }]);
    await f.db.insert(user).values([
      { uid: 11, nickname: 'Visitor', userType: 'wechat', avatar: '/static/visitor.png' },
      { uid: 12, nickname: 'Agent', userType: 'wechat', avatar: '/api/assets/1?token=hidden' },
    ]);
    await f.db.insert(userLabel).values({ id: 51, name: 'Fixture label' });
    await f.db.insert(wechatQrcodeCate).values([
      { id: 21, cateName: 'Used' }, { id: 22, cateName: 'Retired', isDel: 1 },
    ]);
    await f.db.insert(wechatQrcode).values([
      { id: 31, uid: 12, cateId: 21, name: 'Entry%_', labelId: '51', follow: 3, scan: 5, type: 'text',
        content: '{"raw":"hidden"}', data: '{"token":"hidden"}' },
      { id: 32, uid: 11, cateId: 21, name: 'Entry plain', status: 0, image: '/static/a.png', type: 'text' },
      { id: 33, uid: 12, cateId: 21, name: 'Retired', isDel: 1 },
    ]);
    await f.db.insert(qrcode).values({ thirdType: 'wechatqrcode', thirdId: 31, ticket: 'hidden-ticket', url: 'https://fixture.invalid/show?ticket=hidden' });
    await f.db.insert(wechatQrcodeRecord).values([
      { qid: 31, uid: 11, isFollow: 1, addTime: start - 1 },
      { qid: 31, uid: 11, isFollow: 1, addTime: start },
      { qid: 31, uid: 11, isFollow: 0, addTime: start + 10 },
      { qid: 31, uid: 12, isFollow: 1, addTime: start + 86_399 },
      { qid: 31, uid: 13, isFollow: 0, addTime: start + 86_400 },
      { qid: 33, uid: 11, isFollow: 1, addTime: start },
    ]);
    original = await snapshot();
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    for (const spy of observed) expect(spy).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(original);
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call(path: string, actor: string | null = view, method = 'GET', data?: unknown) {
    const response = await f.request(base + path, actor, method, typeof data === 'string' ? data : JSON.stringify(data));
    expect(response.status, path).toBe(200);
    expect(response.headers.get('Cache-Control'), path).toBe('private, no-store');
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain('hidden');
    return body;
  }

  it.each(actions)('requires a dedicated grant for %s %s, never inferring one from a newly executable menu', async (verb, suffix, grant) => {
    const path = suffix.replace(':qid', '31').replace(':id', suffix.startsWith('/cate/') ? '21' : '31').replace(':status', '0');
    for (const value of [suffix, path]) expect(requiredAdminPermission(verb, base + value)).toBe(grant);
    for (const actor of [null, 'customer', adjacent, numeric, ...(grant === manage ? [view, '9700'] : [])]) {
      const status = actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect(await call(path, actor, verb, verb === 'POST' ? { cate_name: 'Denied' } : undefined)).toMatchObject({ status, data: null });
    }
    expect((await f.request('/api/admin/app/wechat_qrcode' + path, manage, verb)).status).toBe(404);
    expect(session).not.toHaveBeenCalled();
    if (grant === view) {
      const response = await f.request(base + path, manage, 'HEAD');
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await response.text()).toBe('');
      expect(session).toHaveBeenCalledTimes(1);
    }
  });

  it('filters literal channel names and returns public metadata without reply payloads or ticket URLs', async () => {
    expect(await call('/list')).toMatchObject({ status: 200, data: { count: 2, list: [
      { id: 32, image: '/static/a.png', avatar: '/static/visitor.png', provisioning: 'pending' },
      { id: 31, name: 'Entry%_', cateName: 'Used', label_name: ['Fixture label'], avatar: '', image: '', provisioning: 'ready' },
    ] } });
    expect(await call('/list?name=%25_&page=1&limit=1&cate_id=21&status=1', manage))
      .toMatchObject({ status: 200, data: { count: 1, list: [{ id: 31 }] } });
    expect(await call('/list?name=%25_')).toMatchObject({ data: { count: 1 } });
    const safe = '/list?status=0';
    expect(await call(safe, '9700')).toEqual(await (await f.request(modern + safe, view)).json());
  });

  it('deduplicates visitors while counting every scan and using half-open Shanghai days', async () => {
    expect(await call('/user_list/31')).toMatchObject({ status: 200, data: { count: 3, list: [
      { uid: 13, avatar: null, nickname: null, isFollow: 0 },
      { uid: 12, avatar: '', nickname: 'Agent', isFollow: 1 },
      { uid: 11, isFollow: 1, lastScanTime: start + 10, nickname: 'Visitor' },
    ] } });
    const userPage = '/user_list/31?page=3&limit=1';
    expect(await call(userPage)).toEqual(await (await f.request(modern + userPage, view)).json());
    const chart = '/statistic/31?time=2026-09-30%20-%202026-09-30';
    const result = await call(chart, manage);
    expect(result).toEqual(await (await f.request(modern + chart, view)).json());
    expect(result).toMatchObject({ status: 200, data: { all_scan: 5, all_follow: 3,
      trend: { xAxis: ['00', '23'], series: [{ data: [1, 1] }, { data: [2, 1] }] } } });
    for (const id of [33, 999]) for (const prefix of ['/user_list/', '/statistic/'])
      expect(await call(prefix + id)).toMatchObject({ status: 404, data: null });
  });

  it('creates, renames, soft-deletes and rejects a still-used or already retired category', async () => {
    const save = (data: unknown) => call('/cate/save', manage, 'POST', data);
    const remove = (id: number) => call('/cate/del/' + id, manage, 'DELETE');
    expect(await remove(21)).toMatchObject({ status: 400, data: null });
    expect(await remove(22)).toMatchObject({ status: 404, data: null });
    expect(await save({ id: 22, cate_name: 'Changed' })).toMatchObject({ status: 404, data: null });
    expect(await save({ cate_name: ' Used ' })).toMatchObject({ status: 400, data: null });
    const created = await save({ id: 0, cate_name: ' New ' }) as { data: { id: number } };
    expect(created).toEqual({ status: 200, msg: '保存成功', data: { id: expect.any(Number) } });
    const id = created.data.id;
    try {
      expect(await call('/cate/create/' + id)).toMatchObject({ data: { info: { id, cate_name: 'New' } } });
      expect(await save({ id: String(id), cate_name: 'Revised' })).toMatchObject({ status: 200, data: { id } });
      expect(await (await f.request(modern + '/cate/create/' + id, view)).json()).toMatchObject({ data: { info: { id, cate_name: 'Revised' } } });
      expect(await remove(id)).toEqual({ status: 200, msg: '删除成功', data: null });
      expect(await call('/cate/create/' + id)).toMatchObject({ status: 404, data: null });
      expect(await f.db.select().from(wechatQrcodeCate).where(eq(wechatQrcodeCate.id, id))).toMatchObject([{ cateName: 'Revised', isDel: 1 }]);
    } finally { await f.db.delete(wechatQrcodeCate).where(eq(wechatQrcodeCate.id, id)); }
  });

  it('switches only the target status and retires the channel without touching its cache, replies or visitor records', async () => {
    const set = (id: number, value: number) => call('/set_status/' + id + '/' + value, manage, 'PUT');
    const remove = (id: number) => call('/del/' + id, manage, 'DELETE');
    const expected = (status: number, isDel = 0) => ({
      ...original, channels: original.channels.map(row => row.id === 31 ? { ...row, status, isDel } : row),
    });
    for (const id of [33, 999]) {
      expect(await set(id, 1)).toMatchObject({ status: 404, data: null });
      expect(await remove(id)).toMatchObject({ status: 404, data: null });
    }
    try {
      for (const status of [0, 0, 1]) {
        expect(await set(31, status)).toEqual({ status: 200, msg: '设置成功', data: null });
        expect(await snapshot()).toEqual(expected(status));
        expect(await call('/list?name=Entry%25&status=' + status)).toMatchObject({ data: { count: 1, list: [{ id: 31, status }] } });
      }
      expect(await remove(31)).toEqual({ status: 200, msg: '删除成功', data: null });
      expect(await remove(31)).toMatchObject({ status: 404, data: null });
      expect(await set(31, 1)).toMatchObject({ status: 404, data: null });
      expect(await call('/list')).toMatchObject({ data: { count: 1, list: [{ id: 32 }] } });
      for (const suffix of ['/statistic/31', '/user_list/31']) expect(await call(suffix)).toMatchObject({ status: 404, data: null });
      expect(await snapshot()).toEqual(expected(0, 1));
    } finally {
      await f.db.update(wechatQrcode).set({ status: 1, isDel: 0 }).where(eq(wechatQrcode.id, 31));
    }
  });

  it('accepts no alternate target, state, payload, or declared request body for channel commands', async () => {
    for (const [verb, path] of [['PUT', '/set_status/31/0'], ['DELETE', '/del/31']]) {
      for (const id of ['0', '031', '%33%31', '-1', '2147483648'])
        expect(await call(path.replace('31', id), manage, verb)).toMatchObject({ status: 400, data: null });
      for (const suffix of ['?', '?id=32', '?status=1']) expect(await call(path + suffix, manage, verb)).toMatchObject({ status: 400, data: null });
      for (const body of [{}, { id: 32, status: 1 }, ' '])
        expect(await call(path, manage, verb, body)).toMatchObject({ status: 400, data: null });
      for (const header of ['content-length', 'transfer-encoding']) {
        const response = await f.request(base + path, manage, verb, undefined, { [header]: header === 'content-length' ? '12' : 'chunked' });
        expect(await response.json()).toMatchObject({ status: 400, data: null });
      }
    }
    for (const status of ['01', '2', '%30', '-1', 'false'])
      expect(await call('/set_status/31/' + status, manage, 'PUT')).toMatchObject({ status: 400, data: null });
  });

  it('rolls back a rejected channel update and protects SQL diagnostics', async () => {
    await f.exec('ALTER TABLE wechat_qrcode ADD CONSTRAINT reject_channel CHECK (id <> 31 OR status = 1)');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [verb, path] of [['PUT', '/set_status/31/0'], ['DELETE', '/del/31']]) {
        expect(await call(path, manage, verb)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
        expect(await snapshot()).toEqual(original);
      }
    } finally {
      quiet.mockRestore();
      await f.exec('ALTER TABLE wechat_qrcode DROP CONSTRAINT reject_channel');
    }
  });

  it('rejects malformed IDs, unknown or repeated filters, invalid calendar dates and ambiguous writes', async () => {
    for (const path of ['/list?uid=2', '/list?status=2', '/list?name=%FF', '/list?cate_id=01', '/list?limit=101',
      '/list?page=2&%70age=3', '/user_list/31?page=999&limit=80', '/user_list/31?qid=32', '/user_list/031',
      '/statistic/%33%31', '/statistic/0', '/statistic/2147483648', '/statistic/31?time=2026-02-30~2026-03-01',
      '/statistic/31?time=2024-01-01~2026-01-01', '/statistic/31?time=2026-02-12~2026-02-11']) {
      expect(await call(path), path).toMatchObject({ status: 400, data: null });
    }
    for (const body of ['{"id":1,"id":2,"cate_name":"A"}', { id: '021', cate_name: 'A' }, { id: null, cate_name: 'A' },
      { cate_name: 'x'.repeat(31) }, { cate_name: 'x\u0000' }, { cate_name: 'A', is_del: 1 }, { cate_name: ' ' }])
      expect(await call('/cate/save', manage, 'POST', body)).toMatchObject({ status: 400, data: null });
    expect(await call('/cate/del/21', manage, 'DELETE', { id: 22 })).toMatchObject({ status: 400, data: null });
    expect(await call('/cate/del/021', manage, 'DELETE')).toMatchObject({ status: 400, data: null });
  });
});
