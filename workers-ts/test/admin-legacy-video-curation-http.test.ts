import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemConfig, systemAdmin, systemLog, systemMenus, systemRole, systemAttachment, video } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { ShortVideoService } from '@/services/activity/ShortVideoService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/marketing/video/', action = 'short_video_curate.manage', view = 'short_video.view';
const base = view + ',activity.manage', all = base + ',' + action, other = all + ',config.view';
const denied = [base, view + ',' + action + ',activity.view', action + ',activity.manage', base + ',91611,91612', all + ',order.view'];
const key = crypto.randomUUID();
const good = { image: '/api/assets/1', videoUrl: '/api/assets/2', desc: '茶具', playNum: 9, likeNum: 3 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
  f = await adminLegacyHttp([systemConfig, systemLog, systemAttachment, video], [all, other, ...denied], key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 12 }).where(eq(systemAdmin.id, 8106));
  await f.db.insert(systemMenus).values(['status', 'recommend'].map((kind, i) => ({
    id: 91611 + i, type: 1, access: 1, authType: 2, apiUrl: 'marketing/video/set_' + kind + '/<id>/<' + kind + '>',
    uniqueAuth: action, methods: 'GET' })));
  await f.db.insert(systemConfig).values({ id: 1, menuName: 'video_func_status', value: '1' });
  const clip = { name: 'attachments/admin/1/2026/02/12345678-1234-4567-8abc-123456789012.mp4', imageType: 8,
    fileType: 2, attType: 'video/mp4' };
  await f.db.insert(systemAttachment).values([
    { attId: 1, imageType: 8, name: 'attachments/admin/1/test.png', attDir: '/api/assets/1', attType: 'image/png' },
    { ...clip, attId: 2, attDir: '/api/assets/2' },
    { ...clip, attId: 3, attDir: '/api/assets/3', type: 4, relationId: 9 },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(video);
  await f.db.insert(video).values([{}, { isShow: 0 }, { isVerify: 0 }, { isDel: 1 }, { type: 1 }, { relationId: 2 },
    { videoUrl: '/api/assets/3' }, { image: 'https://example.invalid/test.png' }, { productId: 'invalid' },
    { isRecommend: 3 }].map((patch, i) => ({ id: i + 1, ...good, ...patch })));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
const rows = () => f.db.select().from(video).orderBy(video.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
async function read(id = 1, role = all) {
  const response = await f.request(root + 'info/' + id, role);
  return response.json<{ status: number; data: { revision?: string } }>();
}
async function change(kind: string, value: number, revision?: string, id = '1', role: string | null = all,
  headers: Record<string, string> = {}, query = '') {
  const res = await f.request(root + 'set_' + kind + '/' + id + '/' + value + query, role, 'GET', undefined, {
    'X-Confirm-Marketing-Status': 'video_' + kind + ':' + id + ':' + value,
    ...(revision ? { 'X-Admin-Revision': revision } : {}), ...headers,
  });
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; data: { revision: string } }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('requires explicit curator and existing grants, a canonical confirmed GET and actor-bound version', async () => {
  const before = await rows();
  expect(runtimeBusinessPrivilegePlan('admin').tables.video).toContain('UPDATE');
  const version = (await read()).data.revision;
  expect(version).toMatch(/^[a-f0-9]{64}$/u);
  expect((await read(1, base)).data).not.toHaveProperty('revision');
  for (const kind of ['status', 'recommend']) {
    const url = root + 'set_' + kind + '/';
    for (const suffix of ['1/1', ':id/:' + kind]) expect(requiredAdminPermission('GET', url + suffix)).toBe(action);
    for (const role of denied) expect((await change(kind, 1, version, '1', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await change(kind, 1, version, '1', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await change(kind, 1, version, '1', other)).status).toBe(409);
    expect((await change(kind, 1)).status).toBe(400);
    for (const header of ['sec-purpose', 'purpose', 'origin', 'sec-fetch-site', 'X-Confirm-Marketing-Status',
      'X-Admin-Operation-Id', 'content-length']) {
      expect((await change(kind, 1, version, '1', all, { [header]: '1' })).status).toBe(400);
    }
    for (const id of ['01', '%31', '0', '2147483648']) expect((await change(kind, 1, version, id)).status).toBe(400);
    expect((await change(kind, 2, version)).status).toBe(400);
    expect((await change(kind, 1, version, '1', all, {}, '?status=1')).status).toBe(400);
    const head = await f.request(url + '1/0', all, 'HEAD', undefined, {
      'X-Confirm-Marketing-Status': 'video_' + kind + ':1:0', 'X-Admin-Revision': version! });
    expect(await head.text()).toBe('');
    expect((await f.request(url.replace('/adminapi/', '/api/admin/') + '1/1', all)).status).toBe(404);
  }
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
}, 20000);

it('changes the recommendation filter and visible storefront, allowing only a receipt-bound restore', async () => {
  const before = await rows();
  const published = async () => (await new ShortVideoService(f.session.container, { APP_KEY: key } as Env)
    .listDiy(0, {})).list.some(row => row.id === 1);
  const version = (await read()).data.revision;
  const add = await change('recommend', 1, version);
  expect(add).toMatchObject({ status: 200, data: { id: 1, is_show: 1, is_recommend: 1 } });
  expect((await change('recommend', 0, version)).status).toBe(409);
  expect((await change('recommend', 1, add.data.revision)).status).toBe(200);
  expect(await (await f.request(root + 'index?order_type=2', base)).json()).toMatchObject({ data: { count: 1, list: [{ id: 1 }] } });
  const hide = await change('status', 0, add.data.revision);
  expect(hide).toMatchObject({ status: 200, data: { id: 1, is_show: 0, is_recommend: 1 } });
  expect(await published()).toBe(false);
  expect((await read()).status).toBe(404);
  expect((await change('recommend', 0, hide.data.revision)).status).toBe(409);
  expect((await change('status', 1, add.data.revision)).status).toBe(409);
  expect((await change('status', 1, hide.data.revision, '2')).status).toBe(409);
  const show = await change('status', 1, hide.data.revision);
  expect(show.status).toBe(200);
  expect(await published()).toBe(true);
  expect((await change('recommend', 0, show.data.revision)).status).toBe(200);
  expect(await rows()).toEqual(before);
  expect((await logs()).map(row => [row.adminId, row.type, JSON.parse(row.action)])).toEqual([
    [8100, 'video_recommend', { id: 1, from: 0, to: 1 }], [8100, 'video_status', { id: 1, from: 1, to: 0 }],
    [8100, 'video_status', { id: 1, from: 0, to: 1 }], [8100, 'video_recommend', { id: 1, from: 1, to: 0 }],
  ]);
});

it('fails closed for foreign, deleted, pending, malformed, linked and disabled clips', async () => {
  const before = await rows(), revision = (await read()).data.revision;
  for (const id of [3, 4, 5, 6, 10, 999])
    expect((await change('status', 1, revision, String(id))).status).toBe(404);
  for (const id of [7, 8, 9]) {
    const current = (await read(id)).data.revision;
    expect((await change('recommend', 1, current, String(id))).status).toBe(400);
    expect((await change('status', 0, current, String(id))).status).toBe(400);
  }
  await f.db.update(systemConfig).set({ value: '0' });
  try { expect((await change('recommend', 1, revision)).status).toBe(404); }
  finally { await f.db.update(systemConfig).set({ value: '1' }); }
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('rolls back audit loss, unrelated row changes and late revocation', async () => {
  const before = await rows(), revision = (await read()).data.revision;
  for (const body of ["DELETE FROM system_log WHERE id=NEW.id", "UPDATE video SET play_num=99 WHERE id=1",
    "UPDATE system_role SET rules='activity.manage' WHERE id=8100"]) {
    await f.exec('CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + body +
      '; RETURN NEW; END $$; CREATE TRIGGER break_write AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()');
    try {
      const result = await change('recommend', 1, revision);
      expect(result.status).toBe(body.startsWith('UPDATE system_role') ? ApiErrorCode.ERR_AUTH :
        body.startsWith('DELETE') ? 500 : 409);
    } finally { await f.exec('DROP TRIGGER break_write ON system_log; DROP FUNCTION sabotage()'); }
    expect(await rows()).toEqual(before);
    expect(await logs()).toEqual([]);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(all);
  }
});
