import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { storeService as staff, storeServiceLog as log, storeServiceRecord as record, systemAdmin, systemMenus, systemRole, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/app/wechat/kefu/', records = root + 'record/7', chat = root + 'chat_list';
const base = 'service.view,service_directory.view,user.view', summary = 'service_record.view', read = 'service_dialogue.view';
const viewer = base + ',' + summary, full = viewer + ',' + read;
const other = full + ',order.view', branch = full + ',product.view';
const denied = [base, base + ',' + read, summary + ',' + read, base + ',319,9919', base + ',service.manage',
  full.replace('user.view,', ''), full.replace('service.view,', ''), full.replace('service_directory.view,', ''), branch];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider requests'));
  f = await adminLegacyHttp([staff, record, log, user], [full, other, branch, viewer, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([
    { id: 319, apiUrl: 'app/wechat/kefu/record/', uniqueAuth: summary },
    { id: 9919, apiUrl: 'app/wechat/kefu/chat_list', uniqueAuth: read },
  ].map(m => ({ ...m, access: 1, type: 1, methods: 'GET', authType: 2 })));
  await f.db.insert(user).values(Array.from({ length: 20 }, (_, i) => ({
    uid: 101 + i, nickname: 'private', phone: '13810102020', status: i === 6 ? 0 : 1, divisionId: i === 8 ? 1 : 0,
  })));
  await f.db.insert(staff).values([{ id: 7, uid: 101, nickname: 'private staff' }, { id: 8, uid: 102 },
    { id: 9, uid: 103, merId: 1 }, { id: 10, uid: 104, accountStatus: 0 }]);
  await f.db.insert(record).values([
    { id: 41, toUid: 105, messageNum: 3, online: 1 }, { id: 42, toUid: 106 },
    { id: 43, toUid: 105, isTourist: 1 }, { id: 44, toUid: 107 }, { id: 45, toUid: 108, userId: 102 },
    { id: 46, toUid: 109 }, { id: 47, toUid: 110 }, { id: 48, toUid: 110, userId: 102 },
    { id: 49, toUid: 111 }, { id: 50, toUid: 112 }, { id: 51, toUid: 112 }, { id: 52, toUid: 102 },
    { id: 53, toUid: 101, userId: 113 }, { id: 54, toUid: 1001 },
  ].map(row => ({ userId: 101, addTime: 100, updateTime: 110, nickname: 'private', message: 'private preview', ...row })));
  await f.db.insert(log).values([
    { id: 1, msn: '请问什么时候发货' }, { id: 2, msn: '明天发货', uid: 101, toUid: 105, type: 1 },
    { id: 3, msn: 'private', msnType: 3 }, { id: 4, msn: '138 1010 2020' }, { id: 5, msn: '<script>' },
    { id: 6, msn: 'private', msnType: 6 }, { id: 7, msn: '验证码是零一二三' }, { id: 8, msn: '长'.repeat(800) },
    { id: 9, msn: 'private', isTourist: 1 }, { id: 10, msn: 'private', toUid: 102 },
    { id: 11, msn: 'private', uid: 111, merId: 1 }, { id: 12, msn: 'private', uid: 113 },
  ].map(row => ({ uid: 105, toUid: 101, addTime: 200 + row.id, ...row })));
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});

type Entry = { id: number; version: string; msn: string | null; direction: string; redacted: boolean };
async function get(path: string, role: string | null = full, headers: Record<string, string> = {}) {
  const response = await f.request(path, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const body = await response.json<{ status: number; data: { count: number; list: Entry[] } }>();
  expect(JSON.stringify(body)).not.toMatch(/private|138|script|验证码|store_service|"(uid|to_uid|avatar|phone|account|user_id|message)"/iu);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
const info = chat + '?service_id=7&record_id=41';
const select = async () => ({ 'If-Match': '"' + (await get(records + '?online=1')).data.list[0].version + '"' });

it('keeps personnel, supervision and transcript permissions separate from old numeric menus and staff identity', async () => {
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('319,9919');
  expect(keys).not.toContain(summary);
  expect(keys).not.toContain(read);
  const headers = await select();
  for (const [path, grant] of [[records, summary], [info, read]]) {
    const bare = path.split('?')[0];
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, bare)).toBe(grant);
    expect(requiredAdminPermission('POST', bare)).not.toBe(grant);
    expect((await get(path, null, headers)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await get(path, 'customer', headers)).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of denied) expect((await get(path, role, headers)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    const head = await f.request(path, full, 'HEAD', undefined, headers);
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), full)).status).toBe(404);
  }
  expect((await get(records, viewer)).status).toBe(200);
  expect((await get(info, viewer, headers)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await get(info, other, headers)).status).toBe(409);
});

it('paginates only current unambiguous platform assignments, filtering before counting', async () => {
  const first = await get(records + '?limit=1');
  expect(first.data).toEqual({ count: 2, page: 1, limit: 1, list: [{ id: 42, service_id: 7, online: 0,
    add_time: 100, update_time: 110, message_type: 1, mssage_num: 0, version: expect.stringMatching(/^[a-f0-9]{64}$/u) }] });
  expect((await get(records + '?limit=1&page=2')).data.list[0].id).toBe(41);
  expect((await get(records + '?online=1&unread=1')).data).toMatchObject({ count: 1, list: [{ id: 41, mssage_num: 3 }] });
  for (const id of [9, 10, 101]) expect((await get(root + 'record/' + id)).status).toBe(404);
  const headers = await select();
  for (const id of [43, 44, 45, 46, 47, 49, 50, 52, 53, 54])
    expect((await get(chat + '?service_id=7&record_id=' + id, full, headers)).status).toBe(404);
});

it('returns the two message directions without rendering media, consuming unread counts or joining guest traffic', async () => {
  const headers = await select();
  const before = await f.db.select().from(log).orderBy(log.id);
  const { data } = await get(info, full, headers);
  expect(data.count).toBe(8);
  expect(data.list.map(x => x.id)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  for (const entry of data.list.slice(0, 6)) expect(entry).toMatchObject({ msn: null, redacted: true });
  expect(data.list.slice(-2)).toEqual([
    { id: 2, direction: 'service', msn: '明天发货', msn_type: 1, type: 1, add_time: 202, redacted: false },
    { id: 1, direction: 'customer', msn: '请问什么时候发货', msn_type: 1, type: 0, add_time: 201, redacted: false },
  ]);
  expect((await get(info + '&msn_type=1&limit=2&page=3', full, headers)).data).toMatchObject({ count: 6, list: [{ id: 2 }, { id: 1 }] });
  expect(await f.db.select().from(log).orderBy(log.id)).toEqual(before);
  expect((await get(records + '?unread=1')).data.list[0].version).toBe(headers['If-Match'].slice(1, -1));
});

it('rejects method and principal overrides, malformed pagination, duplicate keys and missing selection versions', async () => {
  const headers = await select();
  for (const q of ['page=01', 'page=5001&limit=2', 'online=1&online=0', 'unread=true', 'limit=51', 'uid=105', 'is_tourist=1'])
    expect((await get(records + '?' + q)).status).toBe(400);
  for (const path of [chat, info + '&msn_type=8', info + '&record_id=41', info + '&to_uid=105'])
    expect((await get(path, full, headers)).status).toBe(400);
  expect((await get(info)).status).toBe(400);
  expect((await get(info, full, { ...headers, 'x-tenant-id': '1' })).status).toBe(400);
  expect((await get(records, full, { 'x-http-method-override': 'POST' })).status).toBe(400);
});

it('revokes stale selections after a record move, a role change or an agent deactivation', async () => {
  const headers = await select();
  await f.db.update(record).set({ messageNum: 4 }).where(eq(record.id, 41));
  expect((await get(info, full, headers)).status).toBe(409);
  const latest = await select();
  await f.db.update(record).set({ userId: 102 }).where(eq(record.id, 41));
  expect((await get(info, full, latest)).status).toBe(404);
  await f.db.update(staff).set({ accountStatus: 0 }).where(eq(staff.id, 7));
  expect((await get(records)).status).toBe(404);
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  expect((await get(records)).status).toBe(ApiErrorCode.ERR_AUTH);
});
