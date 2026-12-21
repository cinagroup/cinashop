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
const root = '/adminapi/marketing/video/', review = root + 'info/1?review=1', approve = root + 'verify/1/1';
const base = 'short_video.view,activity.manage,short_video_curate.manage';
const grant = 'short_video_review.manage', full = base + ',' + grant, other = full + ',config.view';
const denied = [full + ',order.view', base, grant, base + ',9211,9212', 'short_video.view,activity.manage,' + grant];
const key = crypto.randomUUID(), tables = [video, videoComment, userRelation, systemLog];
const item = { id: 1, image: '/api/assets/1', videoUrl: '/api/assets/2', desc: '茶具', isVerify: 0, isShow: 0 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([systemConfig, systemAttachment, ...tables], [full, other, ...denied], key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([approve, root + 'verify/:id/:verify'].map((url, i) => ({
    id: 9211 + i, type: 1, access: 1, authType: 2, apiUrl: url.slice(10), methods: 'GET', uniqueAuth: grant,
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

async function request(url: string, role: string | null = full, headers: Record<string, string> = {}) {
  const response = await f.request(url, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json<{ status: number; msg: string; data: { revision: string } }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/attachments\/admin|xmin|att_dir|synthetic-|SELECT |PRIVATE/iu);
  return body;
}
async function preview() {
  const res = await request(review);
  expect(res, res.msg).toMatchObject({ status: 200, data: { id: 1, desc: '茶具', is_verify: 0, is_show: 0,
    is_recommend: 0, image: expect.stringMatching(/^\/api\/assets\/1\?/u), video_url: expect.stringMatching(/^\/api\/assets\/2\?/u),
    action: 'marketing/video/verify/1/1', method: 'GET', revision: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  return res.data.revision;
}
function confirm(revision: string, role: string | null = full, extra: Record<string, string> = {}, url = approve) {
  return request(url, role, { 'X-Confirm-Marketing-Status': 'video_verify:1:1', 'X-Admin-Revision': revision, ...extra });
}

it('requires a current preview and a separate explicit direct grant for approval', async () => {
  expect(requiredAdminPermission('GET', approve)).toBe(grant);
  expect(requiredAdminPermission('GET', root + 'verify/:id/:verify')).toBe(grant);
  for (const method of ['HEAD', 'POST', 'DELETE']) expect(requiredAdminPermission(method, approve)).toBeNull();
  const before = await snapshot();
  const revision = await preview();
  for (const role of denied) {
    expect((await request(review, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await confirm(revision, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await confirm(revision, other)).status).toBe(409);
  expect((await request(approve)).status).not.toBe(200);
  expect((await request(review + '&review=1')).status).toBe(400);
  expect((await request(review, full, { 'X-Store-Id': '0' })).status).toBe(400);
  for (const extra of [{ purpose: 'prefetch' }, { 'sec-fetch-site': 'cross-site' }, { 'X-Confirm-Marketing-Status': 'video_status:1:1' },
    { 'X-Admin-Revision': '' }, { 'X-Supplier-Id': '1' }, { 'X-Admin-Operation-Id': 'x' }] as Record<string, string>[]) {
    expect((await confirm(revision, full, extra)).status).not.toBe(200);
  }
  for (const url of [root + 'verify/01/1', root + 'verify/1/0', approve + '?force=1'])
    expect((await confirm(revision, full, {}, url)).status).toBe(400);
  await f.request(approve, full, 'HEAD', undefined, { 'X-Admin-Revision': revision, 'X-Confirm-Marketing-Status': 'video_verify:1:1' });
  expect(await snapshot()).toEqual(before);
});

it('only changes approval and never publishes, recommends or records a play', async () => {
  expect(await published()).toBe(false);
  const revision = await preview();
  expect(await confirm(revision)).toEqual({ status: 200, msg: 'ok', data: { id: 1, is_verify: 1, is_show: 0, is_recommend: 0 } });
  expect(await published()).toBe(false);
  expect((await request(review)).status).toBe(404);
  expect((await confirm(revision)).status).toBe(404);
  expect(await f.db.select().from(video)).toEqual([expect.objectContaining({ ...item, isVerify: 1, playNum: 0 })]);
  expect(await f.db.select().from(systemLog)).toEqual([expect.objectContaining({ type: 'video_review', adminId: 8100,
    method: 'GET', action: '{"id":1,"from":0,"to":1}' })]);
});

it.each(['UPDATE video SET relation_id=4','UPDATE video SET type=2','UPDATE video SET is_del=1',
  'UPDATE video SET is_show=1','UPDATE video SET is_recommend=1','UPDATE video SET is_verify=-1',
  "UPDATE video SET product_id='2'", "UPDATE video SET \"desc\"='电话13812345678'",
  'UPDATE video SET play_num=1', 'INSERT INTO video_comment(video_id,is_del) VALUES(1,1)',
  "UPDATE system_config SET value='0'"])('rejects unrelated or unsafe clips after preview %s', async sql => {
  const revision = await preview();
  await f.exec(sql);
  const before = await snapshot();
  expect((await request(review)).status).toBe(404);
  expect((await confirm(revision)).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it('invalidates preview on media replacement, draft change or revoked permissions', async () => {
  for (const sql of ['UPDATE system_attachment SET name=name WHERE att_id=2', 'UPDATE video SET sort=1']) {
    const revision = await preview();
    await f.exec(sql);
    expect((await confirm(revision)).status).toBe(409);
  }
  const current = await preview();
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  expect((await confirm(current)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
});

it.each(['DELETE FROM system_log', 'UPDATE video SET is_show=1', "UPDATE video SET \"desc\"='changed'",
  "UPDATE system_role SET rules='activity.view' WHERE id=8100"])('rolls back approval and audit on drift %s', async sql => {
  const revision = await preview(), before = await snapshot();
  await f.exec(`CREATE FUNCTION alter_video_review() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER mutate AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_video_review()`);
  try {
    expect((await confirm(revision)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER mutate ON system_log; DROP FUNCTION alter_video_review()'); }
});
