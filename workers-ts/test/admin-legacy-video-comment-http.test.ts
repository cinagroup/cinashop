import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemAdmin, systemConfig, systemLog, systemMenus, user, video, videoComment } from '@/models/schema';
import { ShortVideoService } from '@/services/activity/ShortVideoService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/marketing/video/comment', get = base + '/get_reply/', reply = base + '/reply/';
const create = base + '/fictitious/', post = base + '/save_fictitious';
const manage = 'activity.manage,short_video.view,short_video_comment.view';
const respond = 'short_video_reply.manage', sample = 'short_video_sample.manage';
const full = [manage, respond, sample, 'short_video_moderate.manage'].join(',');
const writer = manage + ',' + respond, author = manage + ',' + sample;
const divided = full + ',user.view', denied = [manage, respond + ',' + sample, manage + ',93611,93612', divided];
const key = crypto.randomUUID();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, store: ShortVideoService;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  const roles = [full, writer, author, ...denied];
  f = await adminLegacyHttp([video, videoComment, user, systemLog, systemConfig], roles, key);
  session.mockReturnValue(f.session);
  store = new ShortVideoService(f.session.container, { APP_KEY: key } as Env);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values([respond, sample].map((value, i) => ({ id: 93611 + i, type: 1, access: 1,
    authType: 2, methods: 'POST', uniqueAuth: value, apiUrl: i ? post : reply + ':id' })));
  await f.db.insert(systemConfig).values({ menuName: 'video_func_status', value: '1' });
}, 30000);
beforeEach(async () => {
  for (const table of [systemLog, videoComment, video]) await f.db.delete(table);
  await f.db.update(systemConfig).set({ value: '1' });
  await f.db.insert(video).values([{ id: 1, commentNum: 2 }, { id: 2, commentNum: 0 }, { id: 3, type: 2 },
    { id: 4, relationId: 8 }, { id: 5, isShow: 0 }, { id: 6, isVerify: 0 }, { id: 7, productId: '1' }]);
  await f.db.insert(videoComment).values([{ id: 111, videoId: 1, uid: 22, content: '请问高度', nickname: 'PRIVATE', ip: 'PRIVATE' },
    { id: 112, videoId: 1, uid: 23, content: '同问', pid: 111, isReply: 1 }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

type Result = { id: number; revision: string; rules: { value: string }[]; list: { id: number; revision?: string }[] };
async function call(path: string, role: string | null = full, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: Result }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|system_log|video_comment|SELECT |"uid"|nickname|admin_id|avatar/iu);
  return result;
}
async function snapshot() {
  return { clips: await f.db.select().from(video).orderBy(video.id), comments: await f.db.select().from(videoComment).orderBy(videoComment.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id) };
}
async function draft(isSample = false, role = full) {
  const result = await call(isSample ? create + 1 : get + 111, role);
  expect(result.status, result.msg).toBe(200);
  const revision = isSample ? result.data.rules[1].value : result.data.revision;
  expect(revision).toMatch(/^[0-9a-f]{64}$/u);
  return { video_id: 1, content: isSample ? '如何选择合适尺寸' : '高八厘米', revision };
}

it('uses independent permissions, never granting authorship to numeric menus, viewers or division staff', async () => {
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('93611,93612');
  const before = await snapshot();
  for (const isSample of [false, true]) {
    const read = isSample ? create + 1 : get + 111, save = isSample ? post : reply + 111;
    const grant = isSample ? sample : respond;
    expect(keys).not.toContain(grant);
    expect(requiredAdminPermission('GET', read)).toBe(grant);
    expect(requiredAdminPermission('POST', save)).toBe(grant);
    const body = await draft(isSample);
    for (const role of [...denied, isSample ? writer : author]) {
      expect((await call(read, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
      expect((await call(save, role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    }
    expect((await call(save, null, body)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await call(save, 'customer', body)).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await f.request(read.replace('/adminapi/', '/api/admin/'), full)).status).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
}, 20000);

it('reads, creates and edits a single attributable reply visible to the storefront without double counting', async () => {
  expect((await call(get + 111)).data).toMatchObject({ id: 0, pid: 111, question: '请问高度', content: '' });
  const body = await draft(false, writer);
  expect((await call(reply + 111, full, body)).status).toBe(409);
  const saved = await call(reply + 111, writer, body);
  expect(saved.status, saved.msg).toBe(200);
  const id = saved.data.id;
  expect(saved.data).toEqual({ id, video_id: 1, pid: 111, comment_num: 3 });
  expect((await call(reply + 111, writer, body)).status).toBe(409);
  expect((await call(get + 111)).data).toMatchObject({ id, content: '高八厘米' });
  const update = { ...await draft(), content: '高八厘米，含底座' };
  expect((await call(reply + 111, full, update)).data).toEqual(saved.data);
  const replies = await store.comments(0, 1, 111, 1, 10);
  expect(replies).toHaveLength(2);
  expect(replies).toContainEqual(expect.objectContaining({ uid: 0, nickname: '平台回复', id, content: update.content }));
  const { logs } = await snapshot();
  expect(logs.map(row => row.type)).toEqual(['video_reply','video_reply_edit']);
  expect(JSON.stringify(logs)).not.toMatch(/八厘米|请问高度|PRIVATE/u);
  await f.db.delete(systemLog);
  expect((await call(get + 111)).status).toBe(409);
});

it('publishes a labelled example, then permits independent audited moderation only for proven comments', async () => {
  const body = await draft(true, author);
  expect((await call(post, author, { ...body, nickname: '用户' })).status).toBe(400);
  const result = await call(post, author, body);
  expect(result.status, result.msg).toBe(200);
  const id = result.data.id;
  expect((await call(post, author, body)).status).toBe(409);
  expect(await store.comments(0, 1, 0, 1, 10)).toContainEqual(expect.objectContaining({
    id, uid: 0, nickname: '平台示例', content: body.content }));
  const list = await call(base + '?video_id=1');
  const revision = list.data.list.find(r => r.id === id)?.revision;
  expect(revision).toMatch(/^[a-f0-9]{64}$/u);
  expect((await call(base + '/' + id, full, { video_id: 1, revision }, 'DELETE')).status).toBe(200);
  expect((await snapshot()).clips[0].commentNum).toBe(2);
});

it('rejects ambiguous legacy records, hidden text, malformed payloads, disabled clips and stale counts', async () => {
  const body = await draft();
  expect((await call(reply + 111, full, { ...body, video_id: 2 })).status).toBe(404);
  expect((await call(reply + 111, full, { ...body, revision: '0'.repeat(64) })).status).toBe(409);
  for (const patch of [{ uid: 12 }, { content: '电话 1234567' },
    { content: '<img>' }, { content: 'a'.repeat(501) }, { content: '  ' }])
    expect((await call(reply + 111, full, { ...body, ...patch })).status).toBe(400);
  for (const id of [3,4,5,6,7]) expect((await call(create + id)).status).toBe(404);
  expect((await call(get + 112)).status).toBe(404);
  expect((await call(get + '111?video_id=1')).status).toBe(400);
  expect((await call(reply + 111, full, '{"content":"a","content":"b"}')).status).toBe(400);
  await f.db.update(video).set({ commentNum: 3 }).where(eq(video.id, 1));
  expect((await call(reply + 111, full, body)).status).toBe(409);
  await f.db.insert(videoComment).values({ pid: 111, videoId: 1, uid: 0, nickname: '平台回复', isReply: 1, content: '未核验回复' });
  expect((await call(get + 111)).status).toBe(409);
  await f.db.update(systemConfig).set({ value: '0' });
  expect((await call(create + 1)).status).toBe(404);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('rolls back votes, comments and counts on audit drift and late revocation', async () => {
  await f.exec(`CREATE FUNCTION corrupt_publication() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.type='video_reply' THEN UPDATE video SET like_num=9 WHERE id=1;
    ELSE UPDATE system_role SET rules='' WHERE id=8100; END IF; RETURN NEW; END $$;
    CREATE TRIGGER corrupt_after_write AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_publication();`);
  const before = await snapshot();
  expect((await call(reply + 111, full, await draft())).status).toBe(409);
  expect((await call(post, full, await draft(true))).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
});
