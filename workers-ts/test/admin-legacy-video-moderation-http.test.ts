import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemAdmin, systemConfig, systemLog, systemMenus, user, video, videoComment } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { ShortVideoService } from '@/services/activity/ShortVideoService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/marketing/video/comment', grant = 'short_video_moderate.manage';
const view = 'short_video.view,short_video_comment.view', base = view + ',activity.manage';
const all = base + ',' + grant, other = all + ',order.view', division = all + ',config.view';
const denied = [division, base, base + ',91631', base + ',short_video_curate.manage', view + ',' + grant + ',activity.view',
  'activity.manage,' + grant + ',short_video.view', 'activity.manage,' + grant + ',short_video_comment.view'];
const key = crypto.randomUUID();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const clips = () => f.db.select().from(video).orderBy(video.id);
const comments = () => f.db.select().from(videoComment).orderBy(videoComment.id);
const snapshot = async () => [await comments(), await clips(), await logs()];
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
  f = await adminLegacyHttp([systemConfig, systemLog, user, video, videoComment], [all, other, ...denied], key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 91631, type: 1, access: 1, authType: 2, methods: 'DELETE',
    uniqueAuth: grant, apiUrl: 'marketing/video/comment/<id>' });
  await f.db.insert(systemConfig).values({ id: 1, menuName: 'video_func_status', value: '1' });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(videoComment);
  await f.db.delete(video);
  await f.db.update(systemConfig).set({ value: '1' });
  await f.db.insert(video).values([{ id: 1, commentNum: 3, playNum: 8 }, { id: 2, commentNum: 1 }, { id: 3, commentNum: 1, type: 4 }]);
  await f.db.insert(videoComment).values([
    { id: 11 }, { id: 12, pid: 11, isReply: 1 }, { id: 13 }, { id: 14, isDel: 1, pid: 13, isReply: 1 },
    { id: 21, videoId: 2 }, { id: 31, videoId: 3, type: 4 },
  ].map(row => ({ uid: 81, videoId: 1, ip: 'PRIVATE', city: 'PRIVATE', nickname: 'PRIVATE', content: '茶壶好看', ...row })));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});

async function list(role = all, reply = false) {
  const res = await f.request(path + (reply ? '/reply/11' : '?video_id=1'), role);
  const data = await res.json<{ status: number; data: { list: Array<{ id: number; revision?: string; reply_count: number }> } }>();
  expect(data.status).toBe(200);
  expect(JSON.stringify(data)).not.toContain('PRIVATE');
  return data.data.list;
}
async function proof(id = 13) {
  const revision = (await list(all, id === 12)).find(row => row.id === id)?.revision;
  expect(revision).toMatch(/^[a-f0-9]{64}$/u);
  return { video_id: 1, revision };
}
async function remove(body: unknown, id = '13', role: string | null = all) {
  const res = await f.request(path + '/' + id, role, 'DELETE', typeof body === 'string' ? body : JSON.stringify(body));
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const data = await res.json<{ status: number; data: unknown }>();
  if (data.status !== 200) expect(data.data).toBeNull();
  return data;
}

it('requires a separate moderation grant, the same actor and an exact DELETE body', async () => {
  const before = await snapshot(), body = await proof();
  expect(runtimeBusinessPrivilegePlan('admin').tables.video_comment).toContain('UPDATE');
  for (const suffix of ['13', ':id']) {
    expect(requiredAdminPermission('DELETE', path + '/' + suffix)).toBe(grant);
    expect(requiredAdminPermission('GET', path + '/' + suffix)).not.toBe(grant);
  }
  expect((await list(base)).every(row => !row.revision)).toBe(true);
  expect((await list()).find(row => row.id === 11)).not.toHaveProperty('revision');
  for (const role of denied) expect((await remove(body, '13', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await remove(body, '13', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await remove(body, '13', other)).status).toBe(409);
  for (const id of ['013', '%31%33', '13?force=1', '2147483648']) expect((await remove(body, id)).status).toBe(400);
  for (const bad of [{ ...body, uid: 81 }, { ...body, video_id: '1' }, {}, { video_id: 1 }, 'null',
    '{"video_id":1,"video_id":1}', { ...body, revision: '0'.repeat(514) }]) expect((await remove(bad)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
}, 20000);

it('removes a reply then a leaf, preserving history and matching real storefront counts without cascade or replay', async () => {
  const storefront = new ShortVideoService(f.session.container, { APP_KEY: key } as Env);
  const current = () => storefront.comments(0, 1, 0, 1, 10);
  expect((await current()).find(row => row.id === 11)?.reply_count).toBe(1);
  const original = await comments(), before = await clips(), body = await proof(12);
  expect(await remove(body, '12')).toMatchObject({ status: 200, data: { id: 12, video_id: 1, pid: 11, comment_num: 2 } });
  expect((await remove(body, '12')).status).toBe(404);
  expect(await storefront.commentReplies(0, 11, 1, 10)).toEqual([]);
  expect((await current()).find(row => row.id === 11)?.reply_count).toBe(0);
  expect((await remove(await proof())).status).toBe(200);
  expect((await current()).map(row => row.id)).toEqual([11]);
  expect(await comments()).toEqual(original.map(row => [12, 13].includes(row.id) ? { ...row, isDel: 1 } : row));
  expect(await clips()).toEqual([{ ...before[0], commentNum: 1 }, ...before.slice(1)]);
  const audit = await logs();
  expect(audit.map(row => [row.adminId, row.method, row.type, JSON.parse(row.action)])).toEqual([
    [8100, 'DELETE', 'video_comment_delete', { id: 12, video_id: 1, pid: 11 }],
    [8100, 'DELETE', 'video_comment_delete', { id: 13, video_id: 1, pid: 0 }],
  ]);
  expect(JSON.stringify(audit)).not.toMatch(/PRIVATE|茶壶好看/u);
});

it('rejects changed text, hidden content, foreign clips, inactive roots and unavailable videos', async () => {
  const body = await proof(), reply = await proof(12);
  expect((await remove(body, '12')).status).toBe(409);
  expect((await remove(body, '21')).status).toBe(404);
  expect((await remove({ ...body, video_id: 2 }, '21')).status).toBe(409);
  expect((await remove({ ...body, video_id: 3 }, '31')).status).toBe(404);
  await f.db.update(videoComment).set({ content: '电话 13000001111' }).where(eq(videoComment.id, 13));
  expect((await list()).find(row => row.id === 13)).not.toHaveProperty('revision');
  expect((await remove(body)).status).toBe(409);
  await f.db.update(videoComment).set({ isDel: 1 }).where(eq(videoComment.id, 11));
  expect((await remove(reply, '12')).status).toBe(404);
  for (const patch of [{ isVerify: 0 }, { isShow: 0 }, { relationId: 1 }, { productId: '1' }, { isDel: 1 }]) {
    await f.db.update(video).set({ isVerify: 1, isShow: 1, relationId: 0, productId: '', isDel: 0, ...patch }).where(eq(video.id, 1));
    expect((await remove(reply, '12')).status).toBe(404);
  }
  await f.db.update(systemConfig).set({ value: '0' });
  expect((await remove({ ...body, video_id: 2 }, '21')).status).toBe(404);
  expect(await logs()).toEqual([]);
});

it('blocks live children, mixed subjects and stale counters before any write', async () => {
  const body = await proof();
  await f.db.insert(videoComment).values({ id: 15, pid: 13, isReply: 1, videoId: 2, uid: 1 });
  expect((await remove(body)).status).toBe(409);
  await f.db.update(videoComment).set({ pid: 0, videoId: 1, relationId: 8 }).where(eq(videoComment.id, 15));
  await f.db.update(video).set({ commentNum: 4 }).where(eq(video.id, 1));
  expect((await remove(body)).status).toBe(409);
  await f.db.update(videoComment).set({ relationId: 0, isDel: 1 }).where(eq(videoComment.id, 15));
  const before = await snapshot();
  expect((await remove(body)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('rolls back on missing audit, altered data and late revocation', async () => {
  const before = await snapshot(), body = await proof();
  for (const change of ["DELETE FROM system_log WHERE id=NEW.id", "UPDATE video SET play_num=99 WHERE id=1",
    "UPDATE video_comment SET content='changed' WHERE id=13", "UPDATE system_role SET rules='activity.manage' WHERE id=8100"]) {
    await f.exec('CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
      '; RETURN NEW; END $$; CREATE TRIGGER break_write AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()');
    try {
      expect((await remove(body)).status).toBe(change.startsWith('UPDATE system_role') ? ApiErrorCode.ERR_AUTH :
        change.startsWith('DELETE') ? 500 : 409);
    } finally { await f.exec('DROP TRIGGER break_write ON system_log; DROP FUNCTION sabotage()'); }
    expect(await snapshot()).toEqual(before);
  }
});
