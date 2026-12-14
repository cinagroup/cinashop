import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCategory, qrcode, systemAdmin, systemLog, systemMenus, systemRole, user, userLabel,
  wechatQrcode as channel, wechatQrcodeCate } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { OfficialAccountQrcodeService } from '@/services/wechat/OfficialAccountQrcodeService';
import { WechatQrcodeAdminService } from '@/services/wechat/WechatQrcodeAdminService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/app/wechat_qrcode/', path = root + 'save/';
const action = 'wechat_channel_text.manage', manage = 'wechat_qrcode.manage', grant = manage + ',' + action;
const other = grant + ',user.view', divided = grant + ',activity.view';
const denied = [action, manage, manage + ',wechat_content.manage', manage + ',4242', divided];
const original = JSON.stringify({ content: '原文字' });
const row = { id: 11, uid: 65, name: '门店活动码', cateId: 21, labelId: '53,51', type: 'text', status: 1, scan: 23,
  follow: 5, addTime: 1212, content: original, data: original, image: 'https://example.invalid/qr?ticket=PRIVATE' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const spies = [vi.spyOn(OfficialAccountQrcodeService.prototype, 'status'), vi.spyOn(OfficialAccountQrcodeService.prototype, 'requestPermanent'),
  vi.spyOn(WechatQrcodeAdminService.prototype, 'saveChannel'), vi.spyOn(WechatQrcodeAdminService.prototype, 'provisionChannel')];
const state = async () => ({ channels: await f.db.select().from(channel).orderBy(channel.id), log: await f.db.select().from(systemLog),
  labels: await f.db.select().from(userLabel).orderBy(userLabel.id), tickets: await f.db.select().from(qrcode),
  roles: await f.db.select().from(systemRole).orderBy(systemRole.id) });
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No calls'));
  f = await adminLegacyHttp([legacyCategory, qrcode, userLabel, systemLog, user, channel, wechatQrcodeCate], [grant, other, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8101 + denied.length));
  await f.db.insert(systemMenus).values({ id: 4242, authType: 2, access: 1, methods: 'POST', apiUrl: path + ':id', uniqueAuth: action });
  await f.db.insert(legacyCategory).values([{ id: 1 }, { id: 2, ownerId: 1 }]);
  await f.db.insert(userLabel).values([{ id: 53, labelCate: 1 }, { id: 51, labelCate: 1 }, { id: 55, labelCate: 2 }]);
  await f.db.insert(user).values([{ uid: 65, nickname: '甲' }, { uid: 66, status: 0 }]);
  await f.db.insert(wechatQrcodeCate).values([{ id: 21 }, { id: 22, isDel: 1 }]);
  await f.db.insert(qrcode).values({ thirdId: 11, thirdType: 'wechatqrcode', ticket: 'PRIVATE', url: row.image });
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(channel); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
  const link = JSON.stringify({ content: 'https://example.invalid/info' });
  const rows = [{}, { image: '' }, { continueTime: 1, endTime: 999 }, { endTime: 999 }, { isDel: 1 },
    { type: 'url', content: link, data: link }, { uid: 66 }, { labelId: '55' }, { cateId: 22 },
    { data: '{"content":"changed"}' }, { status: 0 }, { type: 'image' }];
  await f.db.insert(channel).values(rows.map((patch, i) => ({ ...row, ...patch, id: 11 + i })));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
type Details = { version?: string; info: { uid: number; name: string; cate_id: number; labelIds: number[]; time: number;
  status: number; type: string; data: { content: string } } };
async function read(id = 11, role = grant) {
  const response = await f.request(root + 'info/' + id, role);
  const result = await response.json<{ status: number; data: Details }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|ticket|image_url/u);
  return result;
}
async function form(id = 11) {
  const { data: { version, info } } = await read(id);
  expect(version).toMatch(/^[0-9a-f]{64}$/u);
  return { version, uid: info.uid, name: info.name, cate_id: info.cate_id, label_id: info.labelIds, type: info.type,
    content: info.data, time: info.time, status: info.status };
}
async function post(value: unknown, id = '11', role: string | null = grant, extra?: Record<string, string>) {
  const response = await f.request(path + id, role, 'POST', typeof value === 'string' ? value : JSON.stringify(value), extra);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; msg: string; data: { version: string } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|ticket|SELECT |UPDATE |constraint|原文字/u);
  return result;
}

it('requires an explicit editor plus QR management and never issues the version to an unrelated or scoped admin', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys('4242')).toEqual([]);
  for (const suffix of [':id', '11']) {
    expect(requiredAdminPermission('POST', path + suffix)).toBe(action);
    for (const method of ['PUT', 'GET', 'HEAD', 'DELETE']) expect(requiredAdminPermission(method, path + suffix)).toBeNull();
  }
  const body = await form(), before = await state();
  for (const role of denied) {
    expect((await read(11, role)).data?.version).toBeUndefined();
    expect((await post(body, '11', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await post(body, '11', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await post(body, '11', 'customer')).status).not.toBe(200);
  expect((await post(body, '11', other)).status).toBe(409);
  expect(await state()).toEqual(before);
});

it('round trips the editor fields with a new signed version and changes only the name and both copies of the reply', async () => {
  const before = await state(), body = await form();
  expect(await post(body)).toMatchObject({ status: 200, data: { changed: false, version: body.version, queued: false } });
  expect(await state()).toEqual(before);
  const content = { content: '门店活动\n欢迎参加' }, change = { ...body, name: '新活动', content };
  const result = await post(change);
  expect(result, result.msg).toMatchObject({ status: 200, data: { changed: true, id: 11, queued: false } });
  expect(result.data.version).not.toBe(body.version);
  expect(await form()).toEqual({ ...change, version: result.data.version });
  expect((await post(change)).status).toBe(409);
  const after = await state(), serialized = JSON.stringify(content);
  expect(after.log).toMatchObject([{ adminId: 8100, type: 'channel_text', method: 'POST', action: '{"id":11}' }]);
  expect(JSON.stringify(after.log)).not.toMatch(/PRIVATE|门店活动|新活动/u);
  expect(after).toEqual({ ...before, log: after.log, channels: [{ ...before.channels[0], name: change.name, content: serialized, data: serialized },
    ...before.channels.slice(1)] });
  const disabled = await form(21);
  expect((await post({ ...disabled, name: '未启用' }, '21')).status).toBe(200);
  expect((await form(21)).status).toBe(0);
});

it('rejects missing images, expiry, other formats, unverified sources, unsupported actions and unsafe bodies', async () => {
  const body = await form(), before = await state();
  for (const id of [12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 99]) {
    expect((await read(id)).data?.version).toBeUndefined();
    const result = await post(body, String(id));
    expect([404, 409]).toContain(result.status);
  }
  for (const id of ['0', '01', '2147483648', '11?uid=65', '%31%31']) expect((await post(body, id)).status, id).toBe(400);
  expect((await post(body, '11', grant, { 'x-supplier-id': '7' })).status).toBe(400);
  for (const patch of [{ uid: 3 }, { cate_id: 22 }, { label_id: [51, 53] }, { label_id: [53, 53, 51] }, { time: 1 },
    { type: 'image' }, { status: 0 }, { image: 'fake' }, { version: undefined }, { name: ' x' }, { scan: 0 }, { name: '<img>' },
    { content: { content: 'https://example.invalid/' } }, { content: { content: '新文字', extra: 'other' } },
    { content: { content: 'a'.repeat(32769) } }]) expect((await post({ ...body, ...patch })).status).toBe(400);
  expect((await post(JSON.stringify(body).replace('"uid":65', '"uid":65,"uid":65'))).status).toBe(400);
  expect(await state()).toEqual(before);
});

it('invalidates the signed editor on a concurrent counter change and refuses to overwrite it', async () => {
  const formData = await form();
  await f.db.update(channel).set({ follow: 24 }).where(eq(channel.id, 11));
  const before = await state();
  expect((await post({ ...formData, name: '改名' })).status).toBe(409);
  expect(await state()).toEqual(before);
});

it.each(["UPDATE system_role SET rules='wechat_qrcode.manage' WHERE id=8100", 'DELETE FROM system_log',
  "UPDATE wechat_qrcode SET image='other' WHERE id=11", "UPDATE wechat_qrcode SET data='{}' WHERE id=11",
  'UPDATE user_label SET status=0 WHERE id=53',
])('rolls back on audit or authorization drift: %s', async sql => {
  const before = await state(), body = await form();
  await f.exec(`CREATE FUNCTION disturb() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disturb AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disturb()`);
  try {
    expect((await post({ ...body, name: '改名' })).status).not.toBe(200);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disturb ON system_log; DROP FUNCTION disturb()'); }
});
