import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { promoterApply, systemAdmin, systemLog, systemMenus, systemRole, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/agent/', index = base + 'index', stats = base + 'statistics';
const stair = base + 'stair', badges = stair + '/statistics', direct = '/adminapi/user/spread_list/';
const permission = 'promoter_directory.view', distribution = 'distribution.view', users = 'user.view';
const paths = [index, stats, stair + '?uid=10', badges + '?uid=10', direct + '10'];
const all = [permission, distribution, users].join(','), inherited = permission + ',user.manage,distribution.manage';
const menus = paths.map((path, i) => ({ id: 1900060100 + i, type: 1, access: 1, authType: 2, methods: 'GET',
  apiUrl: path.split('?')[0], uniqueAuth: permission }));
const numeric = menus.map(row => row.id).join(',');
const denied = [permission, distribution + ',' + users, permission + ',' + distribution, permission + ',' + users,
  numeric, numeric + ',user.manage,distribution.manage', 'division_statistics.view,division.manage'];
const download = '/adminapi/export/userAgent', exportKey = 'promoter_directory.export';
const exporter = all + ',' + exportKey;
const blockedExports = [all, inherited, exportKey, ...denied.map(role => role + ',' + exportKey)];
const start = Date.parse('2026-07-02T00:00:00+08:00') / 1000, stop = start + 86399;
const range = 'start=' + start + '&stop=' + stop;
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = () => f.db.select().from(user).orderBy(user.uid);
let before: Awaited<ReturnType<typeof snapshot>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([user, promoterApply, systemLog], [all, inherited, ...denied, exporter, ...blockedExports]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menus);
  const promoted = { isPromoter: 1, addTime: start };
  const child = { spreadUid: 10, addTime: start - 123, spreadTime: start,
    account: 'PRIVATE', phone: '13800000001', brokeragePrice: '513.21', avatar: 'https://example.invalid/PRIVATE',
  };
  await f.db.insert(user).values([
    { ...promoted, uid: 10, nickname: '上级%', spreadCount: 0 },
    { ...promoted, uid: 11, nickname: '无下级', addTime: stop, spreadCount: 951 },
    { ...promoted, uid: 12, nickname: '已禁用', status: 0, spreadOpen: 0, addTime: stop + 1 },
    { uid: 13, nickname: '仅历史人数', spreadCount: 999 },
    { ...child, uid: 21, nickname: '一级%', spreadTime: stop },
    { ...child, uid: 22, nickname: '一级_', status: 0 },
    { ...child, uid: 23, nickname: '138-0000-0001', spreadTime: start - 1 },
    { ...child, uid: 24, nickname: 'PRIVATE-deleted', isDel: 1, isPromoter: 1 },
    { ...child, uid: 25, nickname: 'PRIVATE-date', deleteTime: new Date(), isPromoter: 1 },
    { ...child, uid: 26, nickname: 'PRIVATE-division', divisionType: 1, isPromoter: 1 },
    { ...child, uid: 27, nickname: 'PRIVATE-agent', agentId: 10, isPromoter: 1 },
    { ...child, uid: 28, nickname: 'PRIVATE-partner', partnerId: 99, isPromoter: 1 },
    { ...child, uid: 29, nickname: 'PRIVATE-admin', adminid: 81, isPromoter: 1 },
    { ...child, uid: 31, nickname: '二级', spreadUid: 21 },
    { ...child, uid: 32, nickname: '二级', spreadUid: 22 },
    { ...child, uid: 33, nickname: 'PRIVATE-third', spreadUid: 31 },
    { ...child, uid: 34, nickname: 'PRIVATE-parent-deleted', spreadUid: 24 },
    { ...child, uid: 35, nickname: 'PRIVATE-parent-division', spreadUid: 26 },
    { ...child, uid: 36, nickname: 'PRIVATE-staff', spreadUid: 21, staffId: 3 },
    { ...child, uid: 37, nickname: '历史上级的直属', spreadUid: 13 },
  ]);
  before = await snapshot();
}, 30000);
afterAll(async () => {
  try {
    expect(await snapshot()).toEqual(before);
    expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); await f?.close(); }
});
type Page = { count: number; list: { uid: number; nickname: string }[] };
async function get(path: string, role: string | null = all) {
  const res = await f.request(path, role);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  const result = await res.json<{ status: number; data: Page }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|138|513\.21|account|phone|brokerage|avatar|spread_uid|pay_price/iu);
  return result;
}
async function data(path: string) {
  const result = await get(path);
  expect(result.status, path).toBe(200);
  return result.data;
}

it('checks an independent roster grant plus both existing directory grants on all five reads', async () => {
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(permission);
  for (const path of paths) {
    const plain = path.split('?')[0];
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, plain)).toBe(permission);
    expect(requiredAdminPermission('POST', plain)).toBeNull();
    for (const role of [null, 'customer', ...denied])
      expect(await get(path, role), path + ' ' + role).toMatchObject({ status: role === null ? ApiErrorCode.ERR_LOGIN :
        role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
    expect((await get(path, inherited)).status).toBe(200);
    const head = await f.request(path, all, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), all)).status).toBe(404);
  }
}, 15000);

it('uses reviewed promoter status, with current direct counts independent of the cached counter', async () => {
  expect(await data(index)).toEqual({ count: 3, date_field: 'add_time', limit: 20, page: 1, list: [
    { uid: 12, nickname: '已禁用', add_time: stop + 1, addTime: stop + 1, status: 0, spreadCount: 0, spread_count: 0 },
    { uid: 11, nickname: '无下级', add_time: stop, addTime: stop, status: 1, spreadCount: 0, spread_count: 0 },
    { uid: 10, nickname: '上级%', add_time: start, addTime: start, status: 1, spreadCount: 3, spread_count: 3 },
  ] });
  expect(await data(stats + '?limit=1&page=11')).toEqual({ count: 3, enabled: 2, disabled: 1, spread_open: 2, date_field: 'add_time' });
  expect(await data(index + '?' + range + '&limit=1&page=2')).toMatchObject({ count: 2, list: [{ uid: 10 }] });
  expect(await data(stats + '?' + range)).toMatchObject({ count: 2, enabled: 2, disabled: 0 });
  expect(await data(index + '?nickname=%25')).toMatchObject({ count: 1, list: [{ uid: 10 }] });
  expect((await data(index + '?keyword=13800000001')).count).toBe(0);
});

it('traverses current, in-scope links, excluding historical events, removed intermediates and third levels', async () => {
  const first = await data(stair + '?uid=10');
  expect(first).toEqual(await data(direct + '10'));
  expect(first.list.map(row => row.uid)).toEqual([21, 22, 23]);
  expect(first.list[2].nickname).toBe('');
  expect(first.list[0]).toEqual({ uid: 21, nickname: '一级%', status: 1, is_promoter: 0, spread_time: stop, add_time: start - 123 });
  for (const key of ['138', '0000', '-0001']) {
    expect(await data(stair + '?uid=10&keyword=' + key)).toMatchObject({ count: 0, list: [] });
    expect(await data(badges + '?uid=10&nickname=' + key)).toMatchObject({ count: 0, total: 3 });
  }
  const second = await data(stair + '?uid=10&grade=1');
  expect(second.list.map(row => row.uid)).toEqual([32, 31]);
  expect(await data(stair + '?uid=10&grade=1&limit=1&page=3')).toMatchObject({ count: 2, list: [] });
  expect(await data(direct + '13')).toMatchObject({ count: 1, list: [{ uid: 37 }] });
  expect(await data(badges + '?uid=11')).toMatchObject({ count: 0, enabled: 0, disabled: 0, total: 0, total_level: 0 });
});

it('keeps absolute referral levels separate from filtered badges and aligns date endpoints with the list', async () => {
  for (const [query, n] of [[range, 2], ['nickname=_', 1], ['grade=1&keyword=二级', 2], ['keyword=未知', 0]] as const) {
    const args = '?uid=10&' + query + '&limit=1&page=2';
    expect((await data(stair + args)).count).toBe(n);
    expect(await data(badges + args)).toMatchObject({ count: n, total: 3, total_level: 2, date_field: 'spread_time' });
  }
  expect(await data(badges + '?uid=10&' + range)).toEqual({ owner_uid: 10, grade: 0, count: 2,
    total: 3, total_level: 2, enabled: 1, disabled: 1, date_field: 'spread_time' });
});

it('does not count the owner as a child through a malformed self-link or a mutual parent link', async () => {
  try {
    for (const spreadUid of [10, 21, 31]) {
      await f.db.update(user).set({ spreadUid }).where(eq(user.uid, 10));
      for (const grade of [0, 1]) {
        const { list } = await data(stair + '?uid=10&grade=' + grade);
        expect(list.map(row => row.uid)).not.toContain(10);
        expect(list.map(row => row.uid)).not.toContain(spreadUid);
      }
    }
  } finally { await f.db.update(user).set({ spreadUid: 0 }).where(eq(user.uid, 10)); }
});

it('rejects malformed query scope and does not substitute the current user, a disabled or a foreign owner', async () => {
  for (const path of [index + '?uid=10', stats + '?start=1&stop=2', index + '?stop=0', index + '?keyword=x&nickname=x',
    index + '?page=501', index + '?limit=101', index + '?page=1&page=2', stair, stair + '?uid=10&grade=2',
    stair + '?uid=01', badges + '?uid=10&grade=01', direct + '10?uid=11', direct + '10?grade=1', direct + '%31%30'])
    expect(await get(path), path).toMatchObject({ status: 400, data: null });
  for (const id of [12, 13, 24, 25, 26, 27, 28, 29, 999])
    expect(await get(stair + '?uid=' + id)).toMatchObject({ status: 404, data: null });
  for (const id of [12, 24, 25, 26, 27, 28, 29, 999])
    expect(await get(direct + id)).toMatchObject({ status: 404, data: null });
});

it('reflects the existing approval operation even before the applicant refers anyone', async () => {
  const path = base + 'promoter/apply/examine/101/81/1';
  await f.db.insert(user).values({ uid: 81, nickname: '新推广员', phone: '13800000081' });
  await f.db.insert(promoterApply).values({ id: 101, uid: 81, nickname: 'PRIVATE-application',
    realName: 'PRIVATE-name', phone: '13800000081', addTime: start });
  try {
    const confirm = { 'X-Confirm-Promoter-Review': '101:81:1' };
    expect((await data(index + '?keyword=新推广员')).count).toBe(0);
    const denied = await f.request(path, all, 'GET', undefined, confirm);
    expect(await denied.json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect((await data(stats)).count).toBe(3);
    const accepted = await f.request(path, inherited, 'GET', undefined, confirm);
    expect(await accepted.json()).toMatchObject({ status: 200 });
    expect(await data(index + '?keyword=新推广员')).toMatchObject({ count: 1, list: [
      { uid: 81, nickname: '新推广员', spread_count: 0 },
    ] });
    expect((await data(stats)).count).toBe(4);
    expect(await data(stair + '?uid=81')).toMatchObject({ list: [], count: 0 });
    expect(await f.db.select().from(systemLog)).toHaveLength(1);
  } finally {
    await f.db.delete(promoterApply).where(eq(promoterApply.id, 101));
    await f.db.delete(user).where(eq(user.uid, 81));
  }
});

it('rechecks division and permission state on the transaction connection', async () => {
  await f.db.update(systemAdmin).set({ divisionId: 44 }).where(eq(systemAdmin.id, 8100));
  try { for (const path of paths) expect((await get(path)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  const db = f.session.container.db, run = db.transaction.bind(db);
  for (const rules of [permission + ',' + users, permission + ',' + distribution, users + ',' + distribution]) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try {
      expect((await get(stair + '?uid=10')).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100));
    }
  }
});

it('requires an additional explicit export grant and rejects arbitrary row or column selection', async () => {
  for (const role of [null, 'customer', ...blockedExports]) {
    expect(await get(download, role), String(role)).toMatchObject({ status: role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
  }
  for (const query of ['limit=2', 'page=1', 'ids=10', 'uid=10', 'grade=1', 'fields=phone', 'start=0',
    'start=1&stop=7', 'nickname=x&keyword=y', 'keyword=x&keyword=x', 'supplier_id=9']) {
    expect(await get(download + '?' + query, exporter), query).toMatchObject({ status: 400, data: null });
  }
  expect((await f.request('/api/admin/export/userAgent', exporter)).status).toBe(404);
  const head = await f.request(download, exporter, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
});

it('exports matching promoters in list order with current direct counts and only the five review columns', async () => {
  const file = await get(download + '?' + range, exporter);
  expect(file.status).toBe(200);
  expect(file.data).toEqual({ filename: '平台推广员名册', bounded: true,
    header: ['UID', '昵称', '注册时间', '账号状态', '直属推广人数'],
    filekey: ['uid', 'nickname', 'add_time', 'status', 'spread_count'],
    export: [
      { uid: '11', nickname: '无下级', add_time: '2026-07-02 23:59:59', status: '启用', spread_count: '0' },
      { uid: '10', nickname: '上级%', add_time: '2026-07-02 00:00:00', status: '启用', spread_count: '3' },
    ],
  });
  expect(await get(download + '?keyword=禁用', exporter)).toMatchObject({ status: 200, data: {
    export: [{ uid: '12', status: '停用' }],
  } });
  expect(await get(download + '?keyword=一级', exporter)).toMatchObject({ status: 200, data: { export: [] } });
  try {
    await f.db.update(user).set({ nickname: '  =1+2', phone: '13800000001', account: 'PRIVATE' }).where(eq(user.uid, 11));
    await f.db.update(user).set({ nickname: '138-0000-0001' }).where(eq(user.uid, 10));
    expect(await get(download + '?' + range, exporter)).toMatchObject({ status: 200, data: {
      export: [{ uid: '11', nickname: "'=1+2" }, { uid: '10', nickname: '' }],
    } });
    expect(await get(download + '?keyword=138', exporter)).toMatchObject({ status: 200, data: { export: [] } });
  } finally {
    await f.db.update(user).set({ nickname: '无下级', phone: '', account: '' }).where(eq(user.uid, 11));
    await f.db.update(user).set({ nickname: '上级%' }).where(eq(user.uid, 10));
  }
});

it('returns a complete roster at the ceiling and never returns a partial file', async () => {
  try {
    await f.exec('INSERT INTO "user" (uid,is_promoter,nickname) SELECT 2000+n,1,\'合成\' FROM generate_series(1,998) n');
    const denied = await f.request(download, exporter);
    expect(await denied.json()).toMatchObject({ status: 400, msg: expect.stringContaining('1000'), data: null });
    await f.db.delete(user).where(eq(user.uid, 2998));
    const accepted = await f.request(download, exporter);
    const file = await accepted.json<{ data: { export: { uid: string }[] } }>();
    expect(file.data.export).toHaveLength(1000);
    expect(file.data.export.at(-1)?.uid).toBe('2001');
  } finally { await f.exec('DELETE FROM "user" WHERE uid BETWEEN 2001 AND 2998'); }
});

it('rechecks export privileges after authentication and before reading the roster', async () => {
  const [role] = await f.db.select().from(systemRole).where(eq(systemRole.rules, exporter));
  const db = f.session.container.db, run = db.transaction.bind(db);
  for (const removed of exporter.split(',')) {
    const rules = exporter.split(',').filter(key => key !== removed).join(',');
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, role.id));
      return run(callback);
    });
    try {
      expect(await get(download, exporter)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: exporter }).where(eq(systemRole.id, role.id));
    }
  }
});
