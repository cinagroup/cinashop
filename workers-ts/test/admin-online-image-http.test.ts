import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment as image, systemAttachmentCategory as category, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const path = '/adminapi/file/online/upload', origin = 'https://images.example.org', url = origin + '/library/a.png';
const grant = 'attachment_remote.manage', manage = 'attachment.manage', author = grant + ',' + manage;
const division = author + ',order.view', store = author + ',user.view', menu = manage + ',7621';
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'));
const raster = () => new Response(png, { headers: { 'Content-Type': 'image/png' } });
const clean = vi.fn(async (_name: string) => {});
const put = vi.fn(async (_name: string, body: ReadableStream) => ({ size: (await new Response(body).arrayBuffer()).byteLength }));
const output = vi.fn(async () => ({ response: raster }));
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external traffic'));
  f = await adminLegacyHttp([image, category, systemLog], [author, division, store, grant, manage, menu, manage + ',attachment_scan.manage']);
  open.mockReturnValue(f.session);
  Object.assign(f.env, { ASSETS_BUCKET: { put, delete: clean }, WECHAT_FOLLOW_IMAGE_ORIGINS: 'https://wechat.example.org',
    IMAGES: { info: async () => ({ width: 1, height: 1 }), input: () => ({ output }) } });
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 4 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 7621, type: 1, access: 1, authType: 2, uniqueAuth: grant, apiUrl: path, methods: 'POST' });
  await f.db.insert(category).values([{ id: 2 }, { id: 3, type: 4, relationId: 8 }, { id: 4, fileType: 2 }]);
}, 30000);
beforeEach(async () => {
  vi.clearAllMocks();
  Object.assign(f.env, { ADMIN_IMAGE_IMPORT_ORIGINS: origin });
  await f.db.delete(systemLog);
  await f.db.delete(image);
  await f.db.update(systemRole).set({ rules: author }).where(eq(systemRole.id, 8100));
});
afterEach(() => { expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
async function post(body: unknown = { url, pid: 2 }, role: string | null = author, headers?: Record<string, string>) {
  const r = await f.request(path, role, 'POST', typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const text = await r.text();
  expect(text).not.toMatch(/example\.org|cookie|system_log|system_admin|attachments\/admin|secret|bearer/iu);
  const result = JSON.parse(text);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it('checks platform scope, a dedicated grant, configured sources and category before a network call', async () => {
  expect(requiredAdminPermission('POST', path)).toBe(grant);
  for (const method of ['GET', 'HEAD', 'DELETE', 'PUT']) expect(requiredAdminPermission(method, path)).toBeNull();
  for (const role of [null, 'customer', division, store, manage, grant, menu, manage + ',attachment_scan.manage']) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN : role === store || role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await post({ url }, role)).status, String(role)).toBe(expected);
  }
  for (const pid of [3, 4, 5]) expect((await post({ url, pid })).status).toBe(404);
  for (const body of [{ url, pid: -1 }, { url, pid: '2' }, { url, supplier_id: 3 }, {}, '{"url":"a","url":"b"}'])
    expect((await post(body)).status).toBe(400);
  expect((await post({ url }, author, { 'X-Store-Id': '2' })).status).toBe(400);
  for (const target of ['http://images.example.org/a.png', 'https://wechat.example.org/a.png', 'https://images.example.org.evil.org/a.png',
    'https://user@images.example.org/a.png', 'https://127.0.0.1/x.png', 'https://images.example.org:9443/a.png',
    origin + '/x/../a.png', origin + '/x/%2e/a.png', url + '?signature=secret', url + '#x', origin + '/a.svg', origin + '/a.gif'])
    expect((await post({ url: target })).status, target).toBe(400);
  Object.assign(f.env, { ADMIN_IMAGE_IMPORT_ORIGINS: '' });
  expect((await post()).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('requests only the pinned raster without credentials and saves a sanitized private platform image', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(Uint8Array.from([...png, 99]), { headers: { 'Content-Type': 'image/png' } }));
  const result = await post();
  expect(result.status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [target, init] = vi.mocked(fetch).mock.calls[0];
  expect(target).toBe(url);
  expect(init).toMatchObject({ credentials: 'omit', redirect: 'manual' });
  expect(Object.keys(init!.headers!).sort()).toEqual(['Accept', 'Accept-Encoding']);
  const [row] = await f.db.select().from(image);
  expect(row).toMatchObject({ scanToken: '', pid: 2, relationId: 0, type: 1, imageType: 8, realName: 'online.png' });
  expect(result.data).toEqual({ att_id: row.attId, name: 'online.png', size: png.length, type: 'image/png',
    url: '/api/assets/' + row.attId, src: expect.stringContaining('signature=') });
  const [log] = await f.db.select().from(systemLog);
  expect(log).toMatchObject({ adminId: 8100, action: 'image:' + row.attId + ':category:2', path });
  expect(JSON.stringify(log)).not.toContain(origin);
  expect(clean).not.toHaveBeenCalled();
});

it('rejects redirects, mismatched files, encoded or oversized bodies and upstream failures without saving', async () => {
  for (const response of [new Response(null, { status: 302, headers: { Location: url } }), new Response(png),
    new Response('<svg onload="x"></svg>', { headers: { 'content-type': 'image/png' } }),
    new Response(png, { headers: { 'content-type': 'image/png', 'content-length': '10485761' } }),
    new Response(png, { headers: { 'content-type': 'image/png', 'content-encoding': 'gzip' } })]) {
    vi.mocked(fetch).mockResolvedValueOnce(response);
    expect([400, 503]).toContain((await post()).status);
  }
  vi.mocked(fetch).mockRejectedValueOnce(Error('secret'));
  expect((await post()).status).toBe(503);
  expect(put).not.toHaveBeenCalled();
  expect(await f.db.select().from(image)).toEqual([]);
});
it.each(['fetch', 'storage', 'audit'])('rejects changes during %s and cleans up unreferenced private objects', async stage => {
  const revoke = () => f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  vi.mocked(fetch).mockImplementationOnce(async () => {
    if (stage === 'fetch') await revoke();
    return raster();
  });
  if (stage === 'storage') put.mockImplementationOnce(async () => { await revoke(); return { size: png.length }; });
  if (stage === 'audit') await f.exec('ALTER TABLE system_log ADD CONSTRAINT reject_audit CHECK(false)');
  try {
    expect((await post()).status).toBe(stage === 'audit' ? 500 : ApiErrorCode.ERR_AUTH);
    expect(await f.db.select().from(image)).toEqual([]);
    expect(await f.db.select().from(systemLog)).toEqual([]);
    if (stage === 'fetch') expect(put).not.toHaveBeenCalled();
    else expect(clean).toHaveBeenCalledWith(put.mock.calls[0][0]);
  } finally { if (stage === 'audit') await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_audit'); }
});
