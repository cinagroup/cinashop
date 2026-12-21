import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment, systemConfig, systemGroup, systemGroupData, systemLog, systemMenus, systemRole, user } from '@/models/schema';
import { UserSpreadPosterDataService } from '@/services/user/UserSpreadPosterDataService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/setting/poster_data', grant = 'poster_images.manage';
const view = 'group_definition.view,distribution.view', config = view + ',config.manage', full = config + ',' + grant;
const alternate = full + ',product.view', division = full + ',user.view', key = crypto.randomUUID();
const pic = 'https://cdn.example.test/new.png', override = 'https://cdn.example.test/configured.png';
const original = JSON.stringify({ pic: { type: 'upload', value: '/api/assets/71', other: 'PRIVATE' }, meta: 'PRIVATE' });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network'));
  f = await adminLegacyHttp([systemConfig, systemGroup, systemGroupData, systemLog, systemAttachment, user],
    [full, alternate, division, view, config, grant, config + ',801', config + ',order_images.manage'], key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 801, type: 1, authType: 2, access: 1, apiUrl: base, methods: 'POST', uniqueAuth: grant });
  await f.db.insert(user).values({ uid: 11, nickname: '海报测试', pwd: 'synthetic' });
  const fields = JSON.stringify([{ title: 'pic', name: '海报', type: 'upload' }]);
  await f.db.insert(systemGroup).values([{ id: 12, configName: 'routine_spread_banner', fields }, { id: 13, configName: 'other', fields }]);
  await f.db.insert(systemAttachment).values([
    { attId: 71, name: 'attachments/admin/1/poster.jpg', attDir: '/api/assets/71', attType: 'image/jpeg', imageType: 8, fileType: 1, moduleType: 1, type: 1, relationId: 0 },
    { attId: 72, name: 'attachments/supplier/7/private.jpg', attDir: '/api/assets/72', attType: 'image/jpeg', imageType: 8, fileType: 1, moduleType: 1, type: 4, relationId: 7 },
  ]);
}, 30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.delete(systemGroupData);
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values([{ id: 1, menuName: 'spread_banner', value: '[]' },
    { id: 2, menuName: 'spread_banner', isStore: 1, sort: 99, value: JSON.stringify([override]) }]);
  await f.db.insert(systemGroupData).values([{ id: 101, gid: 12, value: original, status: 0 }, { id: 102, gid: 13, value: original }]);
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
const consumer = () => new UserSpreadPosterDataService(f.session.container, { APP_KEY: key }).read({
  uid: 11, authVersion: md5('synthetic'), expiresAt: Math.floor(Date.now() / 1000) + 3600 });
const state = async () => ({ rows: await f.db.select().from(systemGroupData).orderBy(systemGroupData.id),
  logs: await f.db.select().from(systemLog), settings: await f.db.select().from(systemConfig).orderBy(systemConfig.id) });
async function call(suffix: string, method = 'GET', body?: unknown, role: string | null = full) {
  const res = await f.request(base + suffix, role, method, JSON.stringify(body));
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{ status: number; msg: string; data: { id: number; rules: { field: string; value: unknown }[] } }>();
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  return result;
}
async function form(id = 0) {
  const response = await call((id ? `/${id}/edit` : '/create') + '?gid=12');
  expect(response.status, response.msg).toBe(200);
  return Object.fromEntries(response.data.rules.map(r => [r.field, r.value]));
}
const intent = (input: Record<string, unknown>) => ({ gid: 12, request_id: input.request_id, revision: input.revision });

it('publishes through the actual consumer fallback and replays without duplicating rows', async () => {
  const input = { ...await form(), pic }, before = await state();
  const result = await call('', 'POST', input);
  expect(result.status, result.msg).toBe(200);
  const id = result.data.id;
  expect((await consumer()).spread).toEqual([{ pic }]);
  expect((await call('', 'POST', input)).data).toMatchObject({ replayed: true, id });
  expect((await call('', 'POST', input, alternate)).status).toBe(409);
  expect((await call('', 'POST', { ...input, sort: 9 })).status).toBe(409);
  const edit = await form(101);
  expect((await call('/101', 'PUT', { ...edit, sort: 7, status: 1 })).status).toBe(200);
  const effective = await consumer();
  expect(effective.spread[0].pic).toMatch(/^\/api\/assets\/71\?/);
  expect(effective.spread[1]).toEqual({ pic });
  expect(JSON.parse((await state()).rows.find(r => r.id === 101)!.value!)).toEqual(JSON.parse(original));
  const hide = intent(await form(101));
  expect((await call('/set_status/101/0', 'PUT', hide)).status).toBe(200);
  expect((await consumer()).spread).toEqual([{ pic }]);
  const remove = intent(await form(id));
  expect((await call('/' + id, 'DELETE', remove)).status).toBe(200);
  expect((await call('/' + id, 'DELETE', remove)).data).toMatchObject({ replayed: true });
  expect((await consumer()).spread).toEqual([]);
  const after = await state();
  expect(after.settings).toEqual(before.settings);
  expect(after.logs).toHaveLength(4);
  expect(after.rows.find(r => r.id === 102)).toEqual(before.rows[1]);
});

it('blocks writes when a higher-priority platform value takes over, even after opening the form', async () => {
  const input = { ...await form(), pic };
  await f.db.insert(systemConfig).values({ id: 3, menuName: 'spread_banner', value: JSON.stringify([override]) });
  const before = await state();
  expect((await consumer()).spread).toEqual([{ pic: override }]);
  expect((await call('/create?gid=12')).status).toBe(409);
  expect((await call('', 'POST', input)).status).toBe(409);
  expect(await state()).toEqual(before);
  await f.db.update(systemConfig).set({ value: '[]' }).where(eq(systemConfig.id, 3));
  expect((await call('', 'POST', input)).status).toBe(409);
});

it('rejects other groups, invalid references, injected fields and missing or revoked grants', async () => {
  const input = { ...await form(), pic }, before = await state();
  for (const role of [null, 'customer', config, view, division, grant, config + ',801', config + ',order_images.manage']) {
    expect((await call('/create?gid=12', 'GET', undefined, role)).data).toBeNull();
    expect((await call('', 'POST', input, role)).data).toBeNull();
  }
  for (const patch of [{ pic: '/api/assets/72' }, { pic: '/api/assets/71?signature=invalid' }, { pic: '/relative.png' },
    { pic: 'javascript:alert(1)' }, { gid: 13 }, { order_status: 1 }, { status: 2 }])
    expect([400, 404]).toContain((await call('', 'POST', { ...input, ...patch })).status);
  expect((await call('/102/edit?gid=12')).status).toBe(404);
  await f.db.update(systemRole).set({ rules: config }).where(eq(systemRole.id, 8100));
  try { expect((await call('', 'POST', input)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
  expect(await state()).toEqual(before);
});

it('applies the 30 active poster limit on enabling and creating, not on hidden drafts', async () => {
  await f.db.insert(systemGroupData).values(Array.from({ length: 30 }, (_, i) => ({ id: 200 + i, gid: 12, status: 1, value: JSON.stringify({ pic }) })));
  const input = { ...await form(), pic };
  expect((await call('', 'POST', input)).status).toBe(400);
  expect((await call('/set_status/101/1', 'PUT', intent(await form(101)))).status).toBe(400);
  expect((await call('', 'POST', { ...input, status: 0 })).status).toBe(200);
  expect((await consumer()).spread).toHaveLength(30);
});

it('rolls back a late override and its journal entry together', async () => {
  const input = { ...await form(), pic }, before = await state();
  await f.exec(`CREATE FUNCTION override_poster() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE system_config SET value='["https://cdn.example.test/other.png"]' WHERE id=1; RETURN NEW; END $$;
    CREATE TRIGGER override_poster AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION override_poster()`);
  try {
    expect((await call('', 'POST', input)).status).toBe(409);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER override_poster ON system_log; DROP FUNCTION override_poster()'); }
});

it('rolls back an attachment reassigned during the audit, including on a hidden draft', async () => {
  const input = { ...await form(), pic: '/api/assets/71' }, before = await state();
  await f.exec(`CREATE FUNCTION move_poster() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_attachment SET relation_id=7 WHERE att_id=71; RETURN NEW; END $$;
    CREATE TRIGGER move_poster AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION move_poster()`);
  try {
    for (const status of [0, 1]) {
      expect((await call('', 'POST', { ...input, status })).status).toBe(400);
      expect(await state()).toEqual(before);
      const [asset] = await f.db.select().from(systemAttachment).where(eq(systemAttachment.attId, 71));
      expect(asset.relationId).toBe(0);
    }
  } finally { await f.exec('DROP TRIGGER move_poster ON system_log; DROP FUNCTION move_poster()'); }
});
