import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { legacyMidThumbnailVariant } from '@/services/content/DiyHomeCompatibilityService';
import { readPcBaseRuntimeInTx } from '@/services/pc/PcBaseRuntimeConfig';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/setting/config/', named = root + 'get_system/', logo = named + 'pc_logo', image = root + 'image';
const pc = 'pc_base.view', media = 'attachment.view', config = 'config.view', thumbnails = media + ',' + config;
const all = pc + ',' + thumbnails, inherited = 'pc_base.manage,attachment.manage,config.manage';
const roles = [all, pc, media, config, thumbnails, inherited, all + ',order.view', '91671,91672'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(systemConfig).orderBy(systemConfig.id),
  await f.db.select().from(systemAttachment).orderBy(systemAttachment.attId)];
const seed = [
  { id: 1, menuName: 'pc_logo', sort: 4, value: '"/api/assets/51"' },
  { id: 2, menuName: 'pc_logo', sort: 1, value: '"/PRIVATE-old.png"' },
  { id: 3, menuName: 'pc_logo', isStore: 1, sort: 5, value: '"/PRIVATE-store.png"' },
  { id: 4, menuName: 'image_thumb_status', value: '"1"' },
  { id: 5, menuName: 'thumb_mid_width', value: '300' }, { id: 6, menuName: 'thumb_mid_width', value: '"400"' },
  { id: 7, menuName: 'thumb_mid_height', value: '240' }, { id: 8, menuName: 'thumb_big_width', value: '800' },
  { id: 9, menuName: 'thumb_small_height', value: '-20' }, { id: 10, menuName: 'thumb_small_width', value: 'bad' },
  { id: 11, menuName: 'thumb_mid_width', value: '123', isStore: 1, sort: 3 },
  { id: 12, menuName: 'image', value: 'PRIVATE-fallback' },
  { id: 13, menuName: 'private_config', value: 'PRIVATE-config' },
  { id: 14, menuName: 'watermark_text', value: 'PRIVATE-credit' },
];
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemConfig, systemAttachment], roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8106));
  await f.db.insert(systemMenus).values([logo, image].map((apiUrl, i) =>
    ({ id: 91671 + i, apiUrl, methods: 'GET', authType: 2, access: 1, type: 1 })));
  await f.db.insert(systemAttachment).values([
    { attId: 51, attDir: '/api/assets/51', imageType: 8, attType: 'image/png', name: 'attachments/admin/1/PRIVATE.png' },
    { attId: 52, attDir: '/api/assets/52', imageType: 8, type: 4, relationId: 2, attType: 'image/png', name: 'attachments/supplier/2/PRIVATE.png' },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values(seed);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function get(path: string, role: string | null = all, headers?: Record<string, string>) {
  const res = await f.request(path, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|SELECT |system_config|attachments\/|watermark/);
  return body;
}

it('keeps dedicated PC and thumbnail reads distinct from generic settings, aliases and numeric menus', async () => {
  const before = await snapshot();
  for (const path of [logo, image]) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(path === logo ? pc : config);
    expect((await get(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await get(path, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of [media, config, path === logo ? thumbnails : pc, roles[6], roles[7]])
      expect((await get(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await get(path, inherited)).status).toBe(200);
    expect((await get(path + '?name=other')).status).toBe(400);
    expect((await get(path, all, { 'content-length': '1' })).status).toBe(400);
    const head = await f.request(path, all, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), all)).status).toBe(404);
  }
  for (const value of ['pc_logo%20', 'p%63_logo', 'pc_logo%2Ffoo', 'PC_LOGO'])
    expect((await get(named + value)).status).toBe(400);
  for (const value of ['private_config', 'contact_number', '1', 'image_thumb_status']) {
    expect(requiredAdminPermission('GET', named + value)).toBeNull();
    expect((await get(named + value)).status).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
});
it('uses the platform PC image policy, resolving only verified stable references without network access', async () => {
  const before = await snapshot();
  expect((await readPcBaseRuntimeInTx(f.session.container.db)).values.pc_logo).toBe('/api/assets/51');
  expect((await get(logo, pc)).data).toEqual({ pc_logo: expect.stringMatching(/^\/api\/assets\/51\?expires=\d+&signature=/u) });
  expect(await snapshot()).toEqual(before);
  for (const value of ['"/api/assets/52"', '"/api/assets/51?signature=PRIVATE"', '"/api/%61ssets/51"',
    '"/api/assets/999"', '"javascript:PRIVATE"', 'broken', '{"logo":"PRIVATE"}']) {
    await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.id, 1));
    expect((await get(logo)).data, value).toEqual({ pc_logo: '' });
  }
  const url = 'https://static.example.invalid/logo.png';
  await f.db.update(systemConfig).set({ value: JSON.stringify(url) }).where(eq(systemConfig.id, 1));
  expect((await get(logo)).data).toEqual({ pc_logo: url });
  await f.db.delete(systemConfig);
  expect((await get(logo)).data).toEqual({ pc_logo: '' });
});

it('returns only thumbnail dimensions and the active storefront variant, ignoring store overrides and invalid sizes', async () => {
  const live = await f.session.container.systemConfigDao.getValuesWithPresence(['image_thumb_status', 'thumb_mid_width', 'thumb_mid_height']);
  expect((await get(image, thumbnails)).data).toEqual({ image_thumb_status: 1, thumb_mid_width: 400,
    thumb_mid_height: 240, thumb_big_width: 800, thumb_big_height: null, thumb_small_height: null,
    thumb_small_width: null, effective_mid: legacyMidThumbnailVariant(live) });
  expect(legacyMidThumbnailVariant(live)).toEqual({ name: 'mid', width: 400, height: 240 });
  await f.db.update(systemConfig).set({ value: '2049' }).where(eq(systemConfig.id, 6));
  expect((await get(image)).data).toMatchObject({ image_thumb_status: 1, thumb_mid_width: 2049, effective_mid: null });
  await f.db.delete(systemConfig).where(eq(systemConfig.id, 4));
  expect((await get(image)).data).toMatchObject({ image_thumb_status: 0, effective_mid: null });
});
it('fails on oversized configuration, missing asset metadata or a revoked snapshot grant', async () => {
  await f.db.update(systemConfig).set({ value: '图'.repeat(2731) }).where(eq(systemConfig.id, 1));
  expect((await get(logo)).status).toBe(503);
  await f.db.update(systemConfig).set({ value: seed[0].value }).where(eq(systemConfig.id, 1));
  await f.exec('ALTER TABLE system_attachment RENAME TO absent_attachments');
  try { expect((await get(logo)).status).toBe(500); }
  finally { await f.exec('ALTER TABLE absent_attachments RENAME TO system_attachment'); }
  for (const path of [image, logo]) {
    const db = f.session.container.db, run = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementationOnce(async cb => {
      await f.db.update(systemRole).set({ rules: config }).where(eq(systemRole.id, 8100));
      return run(cb);
    });
    try { expect((await get(path)).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { spy.mockRestore(); await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
  }
});
