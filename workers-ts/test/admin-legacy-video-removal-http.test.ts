import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemConfig, systemAdmin, systemLog, systemMenus, systemRole, systemAttachment, video, videoComment, userRelation } from '@/models/schema';
import { ShortVideoService } from '@/services/activity/ShortVideoService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/marketing/video/', down = root + 'take_down/1', del = root + 'del/1';
const base = 'short_video.view,activity.manage,short_video_curate.manage';
const take = 'short_video_takedown.manage', remove = 'short_video_delete.manage', grants = take + ',' + remove;
const full = base + ',' + grants, other = full + ',config.view', downOnly = base + ',' + take, deleteOnly = base + ',' + remove;
const denied = [full + ',order.view', base, grants, base + ',9211,9212', 'short_video.view,activity.manage,' + grants];
const key = crypto.randomUUID(), tables = [video, videoComment, userRelation, systemLog];
const item = { id: 1, image: '/api/assets/1', videoUrl: '/api/assets/2', desc: '茶具', playNum: 9, isRecommend: 1 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([systemConfig, systemAttachment, ...tables], [full, other, downOnly, deleteOnly, ...denied], key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8104));
  await f.db.insert(systemMenus).values([down, del].map((url, i) => ({
    id: 9211 + i, type: 1, access: 1, authType: 2, apiUrl: url.slice(10), methods: i ? 'DELETE' : 'GET', uniqueAuth: i ? remove : take,
  })));
  await f.db.insert(systemConfig).values({ id: 1, menuName: 'video_func_status', value: '1' });
  await f.db.insert(systemAttachment).values([
    { attId: 1, imageType: 8, name: 'attachments/admin/1/test.png', attDir: '/api/assets/1', attType: 'image/png' },
    { attId: 2, name: 'attachments/admin/1/2026/02/12345678-1234-4567-8abc-123456789012.mp4',
      imageType: 8, fileType: 2, attType: 'video/mp4', attDir: '/api/assets/2' },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.insert(video).values(item);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.update(systemConfig).set({ value: '1' });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  const rows = [];
  for (const table of [...tables, systemAttachment, systemRole]) rows.push(await f.db.select().from(table));
  return rows;
}
const published = async () => (await new ShortVideoService(f.session.container, { APP_KEY: key } as Env)
  .listDiy(0, {})).list.some(row => row.id === 1);
async function version(role = full) {
  const response = await f.request(root + 'info/1', role);
  const result = await response.json<{ status: number; data: { revision: string } }>();
  expect(result.status).toBe(200);
  expect(result.data.revision).toMatch(/^[0-9a-f]{64}$/u);
  return result.data.revision;
}
async function request(url: string, role: string | null, method: string, headers: Record<string, string>, body?: string) {
  const response = await f.request(url, role, method, body, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return response.json<{ status: number; msg: string; data: { deletion_revision: string } }>();
}
const hide = (revision: string, role: string | null = full, extra: Record<string, string> = {}, url = down) =>
  request(url, role, 'GET', { 'X-Confirm-Marketing-Status': 'video_take_down:1', 'X-Admin-Revision': revision, ...extra });
const erase = (revision: string, role = full, extra = {}) => request(del, role, 'DELETE', {}, JSON.stringify({ revision, ...extra }));

it('requires explicit grants, interactive confirmation, exact inputs and a current actor-bound detail', async () => {
  expect(requiredAdminPermission('GET', down)).toBe(take);
  expect(requiredAdminPermission('HEAD', down)).toBeNull();
  expect(requiredAdminPermission('DELETE', del)).toBe(remove);
  expect(requiredAdminPermission('GET', del)).toBeNull();
  const before = await snapshot(), rev = await version();
  for (const role of denied) {
    expect((await hide(rev, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await erase(rev, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await hide(rev, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await hide(rev, deleteOnly)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await erase(rev, downOnly)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await erase(rev, other)).status).toBe(409);
  expect((await hide(rev, other)).status).toBe(409);
  for (const h of ['Sec-Purpose', 'Purpose', 'Origin', 'Sec-Fetch-Site', 'X-Supplier-Id', 'X-Confirm-Marketing-Status',
    'X-Admin-Operation-Id', 'X-Admin-Revision', 'Content-Length']) expect((await hide(rev, full, { [h]: '1' })).status).toBe(400);
  expect((await hide(rev, full, {}, down + '?id=1')).status).toBe(400);
  expect((await erase(rev, full, { force: true })).status).toBe(400);
  await f.request(down, full, 'HEAD', undefined, { 'X-Confirm-Marketing-Status': 'video_take_down:1', 'X-Admin-Revision': rev });
  expect(await snapshot()).toEqual(before);
});

it('removes both storefront placements, with no ordinary restore token, and retains the source and attachments', async () => {
  const before = await snapshot(), rev = await version();
  expect(await published()).toBe(true);
  const result = await hide(rev);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 1, is_show: 0, is_recommend: 0, is_del: 0 } });
  expect(result.data).not.toHaveProperty('revision');
  expect(await published()).toBe(false);
  const token = result.data.deletion_revision;
  expect(token).toMatch(/^[a-f0-9]{64}$/u);
  expect((await request(root + 'set_status/1/1', full, 'GET', {
    'X-Confirm-Marketing-Status': 'video_status:1:1', 'X-Admin-Revision': token })).status).toBe(409);
  expect((await erase(rev)).status).toBe(409);
  expect((await erase(token, other)).status).toBe(409);
  expect(await erase(token)).toStrictEqual({ status: 200, msg: 'ok', data: { id: 1, is_show: 0, is_recommend: 0, is_del: 1 } });
  expect((await erase(token)).status).toBe(404);
  const after = await snapshot();
  expect(after[0]).toEqual([{ ...before[0][0], isShow: 0, isRecommend: 0, isDel: 1 }]);
  expect(after[3]).toMatchObject([{ type: 'video_take_down' }, { type: 'video_delete' }]);
  expect(after[4]).toEqual(before[4]);
});

it('allows independently authorized direct soft deletion without issuing a hidden-page token', async () => {
  const rev = await version(deleteOnly);
  expect((await erase(rev, deleteOnly)).status).toBe(200);
  expect(await published()).toBe(false);
  expect((await snapshot())[0]).toMatchObject([{ isDel: 1, isShow: 0, isRecommend: 0, playNum: 9 }]);
});

it.each([
  "INSERT INTO video_comment(video_id,is_del) VALUES(1,1)",
  "INSERT INTO user_relation(category,relation_id,type) VALUES('video',1,'collect')",
  'UPDATE video SET like_num=1',
])('retains discussion and user history on forced removal: %s', async change => {
  await f.exec(change);
  const before = await snapshot();
  expect((await erase(await version())).status).toBe(409);
  const result = await hide(await version(downOnly), downOnly);
  expect(result.status).toBe(200);
  expect(result.data).not.toHaveProperty('deletion_revision');
  expect((await snapshot()).slice(1, 3)).toEqual(before.slice(1, 3));
});

it.each([
  'UPDATE video SET relation_id=5', 'UPDATE video SET is_verify=0', 'UPDATE video SET is_show=0',
  "UPDATE video SET product_id='11'", 'UPDATE video SET play_num=12', "UPDATE system_config SET value='0'",
])('rejects changed eligibility or stale versions on both paths: %s', async change => {
  const rev = await version();
  await f.exec(change);
  const before = await snapshot();
  for (const result of [await hide(rev), await erase(rev)]) expect([400, 404, 409]).toContain(result.status);
  expect(await snapshot()).toEqual(before);
});

it.each([
  "UPDATE system_role SET rules='activity.manage' WHERE id=8100", 'DELETE FROM system_log',
  "UPDATE video SET video_url='tampered'", 'UPDATE video SET is_recommend=1',
])('rolls back both operations on after-write interference: %s', async sql => {
  const before = await snapshot(), rev = await version();
  await f.exec(`CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER interfere AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION interfere()`);
  try {
    for (const result of [await hide(rev), await erase(rev)]) expect(result.status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER interfere ON system_log; DROP FUNCTION interfere()'); }
});
