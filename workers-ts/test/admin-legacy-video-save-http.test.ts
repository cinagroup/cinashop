import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemConfig, systemAdmin, systemLog, systemMenus, systemRole, systemAttachment, video } from '@/models/schema';
import { ShortVideoService } from '@/services/activity/ShortVideoService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/marketing/video/', path = root + 'save/1';
const edit = 'short_video_edit.manage', base = 'activity.manage,short_video.view,short_video_curate.manage';
const all = base + ',' + edit, other = all + ',config.view';
const denied = [all + ',order.view', base, edit, base + ',9231', 'activity.manage,short_video.view,' + edit];
const key = crypto.randomUUID();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([systemConfig, systemAttachment, systemLog, video], [all, other, ...denied], key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 9231, type: 1, access: 1, authType: 2,
    apiUrl: 'marketing/video/save/:id', methods: 'POST', uniqueAuth: edit });
  await f.db.insert(systemAttachment).values([
    { attId: 1, imageType: 8, name: 'attachments/admin/1/test.png', attDir: '/api/assets/1', attType: 'image/png' },
    { attId: 2, name: 'attachments/admin/1/2026/02/12345678-1234-4567-8abc-123456789012.mp4',
      imageType: 8, fileType: 2, attType: 'video/mp4', attDir: '/api/assets/2' },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(video); await f.db.delete(systemLog); await f.db.delete(systemConfig);
  await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemConfig).values({ menuName: 'video_func_status', value: '1' });
  await f.db.insert(video).values([1, 2].map(id => ({ id, image: '/api/assets/1', videoUrl: '/api/assets/2',
    desc: '精选茶具', playNum: 9, sort: id, isRecommend: 1 })));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { videos: await f.db.select().from(video).orderBy(video.id), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function read() {
  const res = await f.request(root + 'info/1', all);
  const result = await res.json<{ status: number; data: { revision: string; desc: string; desc_hidden: boolean } }>();
  expect(result.status).toBe(200);
  return result.data;
}
async function save(body: unknown, role: string | null = all, url = path, extra: Record<string, string> = {}) {
  const res = await f.request(url, role, 'POST', typeof body === 'string' ? body : JSON.stringify(body), extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  return res.json<{ status: number; msg: string; data: { revision: string } }>();
}

it('edits the exact visible video, keeps its counters, and drives storefront order and description', async () => {
  const before = await snapshot(), { revision } = await read();
  const result = await save({ revision, sort: 7, desc: '春季茶具搭配' });
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 1, changed: true } });
  const current = await read();
  expect(current).toMatchObject({ sort: 7, desc: '春季茶具搭配', desc_hidden: false, revision: result.data.revision });
  expect(current.revision).not.toBe(revision);
  const after = await snapshot();
  expect(after.videos).toEqual([{ ...before.videos[0], sort: 7, desc: current.desc }, before.videos[1]]);
  expect(after.logs).toMatchObject([{ type: 'video_edit', method: 'POST', adminId: 8100 }]);
  expect(JSON.stringify(after.logs)).not.toContain(current.desc);
  expect((await save({ revision, desc: '陈旧' })).status).toBe(409);
  expect(await save({ revision: current.revision, sort: 7 })).toMatchObject({ status: 200, data: { changed: false } });
  expect(await snapshot()).toEqual(after);
  const list = (await new ShortVideoService(f.session.container, { APP_KEY: key } as Env).listDiy(0, {})).list;
  expect(list[0]).toMatchObject({ id: 1, desc: current.desc });
});

it('rejects cross-scope revisions, numeric grants, metadata injection, masked text and unsafe edits', async () => {
  expect(requiredAdminPermission('POST', path)).toBe(edit);
  for (const method of ['GET', 'HEAD', 'DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
  const before = await snapshot(), { revision } = await read();
  for (const role of denied) expect((await save({ revision, sort: 9 }, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await save({ revision, sort: 9 }, other)).status).toBe(409);
  expect((await save({ revision, sort: 9 }, all, root + 'save/2')).status).toBe(409);
  for (const url of [path + '?id=1', root + 'save/0', root + 'save/01', root + 'save/%31'])
    expect((await save({ revision, sort: 2 }, all, url)).status).toBe(400);
  for (const patch of [{}, { sort: -1 }, { sort: 1.1 }, { desc: '联系电话' }, { desc: '<div>' }, { desc: '１８６５４３２３' },
    { desc: '甲'.repeat(1366) }, { sort: 2, image: '/api/assets/1' }, { is_show: 1 }, { video_url: 'X' }, { product_id: [2] }])
    expect((await save({ revision, ...patch })).status).toBe(400);
  expect((await save({ revision, sort: 3 }, all, path, { 'X-Store-Id': '7' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  await f.db.update(video).set({ desc: '原来包含联系电话' }).where(eq(video.id, 1));
  const hidden = await read();
  expect(hidden).toMatchObject({ desc: '', desc_hidden: true });
  expect((await save({ revision: hidden.revision, desc: '' })).status).toBe(409);
  expect((await snapshot()).videos[0].desc).toBe('原来包含联系电话');
});

it.each([
  "UPDATE system_role SET rules='activity.manage' WHERE id=8100", 'DELETE FROM system_log',
  'UPDATE video SET play_num=1 WHERE id=1', "UPDATE video SET product_id='16' WHERE id=1",
  `UPDATE video SET "desc"='changed' WHERE id=1`,
])('rejects and rolls back changes at the final audit: %s', async sql => {
  const before = await snapshot(), { revision } = await read();
  await f.exec(`CREATE FUNCTION disturb() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disturb AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disturb()`);
  try {
    expect((await save({ revision, sort: 12 })).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disturb ON system_log; DROP FUNCTION disturb()'); }
});
