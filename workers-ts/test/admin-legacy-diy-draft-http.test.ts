import { resolve } from 'node:path';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemDise as page, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const prefix = '/adminapi/diy/get_info/', grant = 'diy_draft.view', manage = 'dise.manage';
const author = grant + ',' + manage, division = author + ',user.manage';
const denied = [division, grant, manage, 'dise.view,' + grant, manage + ',91766'];
const saved = { name: '周末折扣', title: '精选', version: 'draft-2', type: 2, isDiy: 1, isShow: 0, status: 0,
  coverImage: 'PRIVATE-cover', defaultValue: 'PRIVATE-default', isBgColor: 1, colorPicker: '#abcdef' };
const excluded = [{ status: 1 }, { isShow: 1 }, { type: 3 }, { isDel: 1 }, { isDiy: 0 }, { templateName: 'member' },
  { templateName: ' Default ' }, { templateName: 'product_detail' }, { templateName: ' ' }, { content: 'PRIVATE-content' },
  { bgPic: 'PRIVATE-background' }, { isBgPic: 1 }];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let editor: typeof import('../../view/admin-ts/src/utils/diyPresentationEditor')
  & typeof import('../../view/admin-ts/src/utils/diyPageSettingsEditor');
let value: string;
type Reply = { status: number; msg: string; data: { id: number; version: string; name: string; value: string; color_picker: string } };
const snapshot = () => f.db.select().from(page).orderBy(page.id);

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
  const bundle = await build({ stdin: { resolveDir: resolve(import.meta.dirname, '../../view/admin-ts/src'),
    contents: "export * from './utils/diyPresentationEditor'; export * from './utils/diyPageSettingsEditor';" },
    bundle: true, write: false, format: 'esm', platform: 'browser' });
  editor = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  const title = editor.newPresentationBlock('titles', 10);
  title.titleConfig = { value: '上新 · 长袖' };
  value = JSON.stringify([title, editor.newPresentationBlock('blankPage', 11), editor.newPresentationBlock('guide', 12)]);
  f = await adminLegacyHttp([page, systemLog], [author, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 91766, access: 1, authType: 2, type: 1, methods: 'GET',
    apiUrl: 'diy/get_info/<id>', uniqueAuth: grant });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.update(systemRole).set({ rules: author }).where(eq(systemRole.id, 8100));
  await f.db.delete(page);
  await f.db.insert(page).values([{ id: 1, ...saved, value }, { id: 2, ...saved, value },
    { id: 3, ...saved, value: '[]', type: 1 }, ...excluded.map((patch, i) => ({ id: i + 4, ...saved, value, ...patch }))]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});

async function read(id: string, role: string | null = author, headers?: Record<string, string>) {
  const res = await f.request(prefix + id, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const reply = await res.json<Reply>();
  expect(JSON.stringify(reply)).not.toMatch(/PRIVATE|synthetic-|secret|\/api\/assets/iu);
  if (reply.status !== 200) expect(reply.data).toBeNull();
  return reply;
}

it('requires the explicit grant and platform author even for a copied menu and for the next request after revocation', async () => {
  const before = await snapshot();
  expect(requiredAdminPermission('GET', prefix + '2')).toBe(grant);
  expect(requiredAdminPermission('HEAD', prefix + '2')).toBe(grant);
  expect(requiredAdminPermission('POST', prefix + '2')).toBeNull();
  for (const role of denied) expect((await read('2', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read('2', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('2', 'customer')).status).not.toBe(200);
  expect((await read('2')).status).toBe(200);
  await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  expect((await read('2')).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
});

it('rejects ambiguous inputs and cannot select published, reserved, nonordinary or media-bearing rows', async () => {
  const before = await snapshot();
  for (const id of ['0', '02', '2147483648', '%32', '2?type=1', '2?name=x&name=x']) expect((await read(id)).status, id).toBe(400);
  expect((await read('2', author, { 'content-length': '1' })).status).toBe(400);
  expect((await read('2', author, { 'x-supplier-id': '9' })).status).toBe(400);
  for (const id of [1, 999, ...excluded.map((_, i) => i + 4)]) expect((await read(String(id))).status).toBe(404);
  expect((await read('3')).data.value).toEqual('[]');
  const head = await f.request(prefix + '2', author, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect(await snapshot()).toEqual(before);
});

it('does not silently discard unknown controls, archived URLs, unsafe text or part of an imported document', async () => {
  const title = editor.newPresentationBlock('titles', 1);
  const bad = [editor.newPresentationBlock('videos', 5), editor.newPresentationBlock('richText', 6),
    { ...title, hidden: 'PRIVATE' }, { ...title, linkConfig: { value: '/api/assets/12' } },
    { ...title, titleConfigRight: { value: '<b>PRIVATE</b>' } }, { ...title, titleConfig: { value: '13800000001' } },
    { ...title, titleConfig: { value: '超过标题长度的测试字符串' } }, { ...title, fontSize: { val: '1e3' } },
    { ...title, fontSize: { val: -1 } }, { ...title, themeColor: { color: [{ item: 'url(PRIVATE)' }] } }];
  for (const raw of ['[', '{}', value.replace('"name":', '"name":"PRIVATE","name":'), JSON.stringify([title, title]),
    ...bad.map(item => JSON.stringify([title, { ...item, timestamp: 2 }]))]) {
    await f.db.update(page).set({ value: raw }).where(eq(page.id, 2));
    expect((await read('2')).status).toBe(409);
  }
  await f.db.update(page).set({ value, colorPicker: 'url(PRIVATE)' }).where(eq(page.id, 2));
  expect((await read('2')).status).toBe(409);
});

it('preserves exact imported numeric strings and independent JSON formatting while validating lengths', async () => {
  const block = editor.newPresentationBlock('guide', 9);
  block.topConfig = { val: '6.50' };
  const raw = JSON.stringify([block], null, 2);
  await f.db.update(page).set({ value: raw }).where(eq(page.id, 2));
  const before = await snapshot();
  expect((await read('2')).data.value).toBe(raw);
  expect(editor.presentationLength('6.50')).toBe(6.5);
  expect(await snapshot()).toEqual(before);
});

it('loads the author controls without a write and survives appearance edits through the existing editor and rename endpoint', async () => {
  const before = await snapshot(), reply = await read('2');
  expect(reply.status, reply.msg).toBe(200);
  expect(reply.data).toMatchObject({ id: 2, version: saved.version, title: saved.title, value, color_picker: saved.colorPicker,
    is_show: 0, bg_pic: '', is_bg_pic: 0, status: 0, content: '', template_name: '', type: 2, delete_protected: false });
  expect(editor.presentationDocument(reply.data.value)).toEqual(JSON.parse(value));
  expect(editor.canonicalPresentationValue(reply.data.value)).toBe(value);
  const appearance = editor.readDiyPageSettings(reply.data);
  const patch = editor.pageSettingsPatch(appearance, { ...appearance, color_picker: '#112233' });
  expect(patch).toEqual({ color_picker: '#112233' });
  expect(await snapshot()).toEqual(before);
  const result = await (await f.request('/adminapi/dise/save', manage, 'POST', JSON.stringify({ id: 2, ...patch }))).json<Reply>();
  expect(result.status, result.msg).toBe(200);
  const updated = await read('2');
  expect(updated.data).toMatchObject({ value, version: result.data.version, color_picker: '#112233' });
  const renamed = await (await f.request('/adminapi/diy/update/name/2', manage, 'POST',
    JSON.stringify({ name: '上新页', expected_version: updated.data.version }))).json<Reply>();
  expect(renamed.status, renamed.msg).toBe(200);
  expect((await read('2')).data).toMatchObject({ value, version: renamed.data.version, name: '上新页' });
  const [row] = await f.db.select().from(page).where(eq(page.id, 2));
  expect(row).toMatchObject({ value, coverImage: saved.coverImage, defaultValue: saved.defaultValue });
});
