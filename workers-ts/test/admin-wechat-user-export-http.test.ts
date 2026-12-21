import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemRole, user, wechatUser } from '@/models/schema';
import { shanghaiTimestamp } from '@/services/admin/AdminLegacyBoundedExport';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/export/wechatUser', grant = 'wechat_user.export';
const base = 'statistic.view,user.view', full = base + ',' + grant;
const denied = [full + ',config.view', base, 'user.manage,' + grant, 'statistic.view,' + grant,
  base + ',wechat_base.manage', base + ',pickup_store.export'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Network disabled'));
  f = await adminLegacyHttp([user, wechatUser], [full, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(user).values([
    { uid: 5, phone: 'PRIVATE', nickname: 'PRIVATE', userType: 'h5' },
    { uid: 6, status: 0 }, { uid: 7, isDel: 1 }, { uid: 8, deleteTime: new Date(1000) },
    { uid: 9, userType: 'wechat' },
  ]);
  const row = (id: number, uid = 5) => ({ id, uid, openid: 'PRIVATE' + id, nickname: 'PRIVATE', unionid: 'PRIVATE',
    remark: 'PRIVATE', city: 'PRIVATE', userType: 'wechat', addTime: 1, subscribeTime: 2, subscribe: 1 });
  await f.db.insert(wechatUser).values([
    row(10), { ...row(11), subscribe: 0, subscribeTime: 0 }, row(12, 9), row(13, 0), row(14, 6), row(15, 7),
    row(16, 8), row(17, 50), { ...row(18), userType: 'routine' }, { ...row(19), isDel: 1 },
    { ...row(20), userType: 'h5' }, { ...row(21), subscribe: 2 }, { ...row(22), openid: ' ' },
  ]);
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
async function read(query = '', role: string | null = full, extra = {}) {
  const res = await f.request(path + query, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; data: { export: Record<string, string>[] } }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|phone|openid|unionid|nickname|location|tagid|remark|city/u);
  return body;
}
it('exports only active linked official-account records with no profile or provider identifiers', async () => {
  const before = await f.db.select().from(wechatUser);
  const first = { id: '10', uid: '5', subscribe: '已关注', subscribe_time: '1970-01-01 08:00:02', add_time: '1970-01-01 08:00:01' };
  // The raw dash is also a formula prefix, so the manifest must quote it.
  expect(shanghaiTimestamp(0)).toBe('-');
  const second = { ...first, id: '11', subscribe: '未关注', subscribe_time: "'-" };
  const third = { ...first, id: '12', uid: '9' };
  expect((await read()).data).toEqual({ filename: expect.stringMatching(/^微信用户_\d{14}$/u), bounded: true,
    header: ['微信记录ID', '用户UID', '关注状态', '关注时间', '添加时间'], filekey: Object.keys(first),
    export: [third, second, first] });
  expect((await read('?uid=5')).data.export).toEqual([second, first]);
  expect((await read('?uid=5&subscribe=0')).data.export).toEqual([second]);
  expect((await read('?start_id=10&end_id=11&subscribe=1')).data.export).toEqual([first]);
  expect((await read('?uid=8')).data.export).toEqual([]);
  expect(await (await f.request(path, full, 'HEAD')).text()).toBe('');
  expect(await f.db.select().from(wechatUser)).toEqual(before);
});
it('requires three current permissions and rejects invalid ranges, identity overrides and unapproved filters', async () => {
  for (const role of denied) expect((await read('', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read('', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const query of ['uid=01', 'uid=0', 'uid=2147483648', 'uid=5&uid=9', 'subscribe=', 'subscribe=2',
    'start_id=8', 'end_id=9', 'start_id=9&end_id=8', 'openid=5', 'phone=1', 'page=2', 'limit=2'])
    expect((await read('?' + query)).status, query).toBe(400);
  expect((await read('', full, { 'X-Merchant-Id': '2' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
});
it('never emits a misleading partial file and can narrow a large result by local row ID', async () => {
  await f.exec("INSERT INTO wechat_user (id,uid,openid,user_type,subscribe) SELECT i,9,'PRIVATE'||i,'wechat',1 FROM generate_series(100,1099) i");
  try {
    expect((await read('?uid=9')).status).toBe(400);
    expect((await read('?start_id=100&end_id=1099')).data.export).toHaveLength(1000);
  } finally { await f.exec('DELETE FROM wechat_user WHERE id>=100'); }
});
