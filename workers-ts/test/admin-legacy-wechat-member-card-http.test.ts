import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemMenus, systemRole, wechatCard as card } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/app/wechat/card', view = 'wechat_member_card.view', manage = 'wechat_member_card.manage';
const divided = view + ',user.view', denied = [divided, 'wechat_content.manage', 'wechat_qrcode.manage', 'paid_membership.manage',
  'wechat_menu.manage', '7842'];
const row = { id: 11, cardId: 'WX1PRIVATE123', brandName: '云店', title: '平台会员', codeType: 'CODE_TYPE_QRCODE',
  status: 1, color: 'Color010', addTime: 111, servicePhone: '13912341234', description: 'PRIVATE',
  centerUrl: 'https://example.invalid/?token=PRIVATE', prerogative: '{"openid":"PRIVATE"}', especial: 'PRIVATE',
  logoUrl: '/api/assets/PRIVATE', backgroundPicUrl: 'PRIVATE' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote card calls'));
  // Deliberately omit claims, applications and external accounts.
  f = await adminLegacyHttp([card], [view, manage, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 7842, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: path });
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(card); await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  await f.db.insert(card).values([row, { ...row, id: 12, isDel: 1 }, { ...row, id: 13, cardType: 'coupon' }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function read(role: string | null = view, query = '', extra?: Record<string, string>) {
  const response = await f.request(path + query, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; msg: string; data: { list: Record<string, unknown>[]; count: number; info: unknown } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13912341234|service_phone|prerogative|openid|logo_url|description|center_url|SELECT /u);
  return result;
}

it('keeps the card permission independent, honors management and denies stale, numeric or unrelated grants', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
  for (const method of ['PUT', 'PATCH', 'DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
  expect(requiredAdminPermission('POST', path)).toBe(manage);
  for (const role of [view, '7842', 'wechat_content.manage'])
    expect(await (await f.request(path, role, 'POST', '{}')).json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('7842')).toEqual([]);
  for (const role of denied) expect((await read(role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read(null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('customer')).status).not.toBe(200);
  expect((await read(manage)).status).toBe(200);
  await f.db.update(systemRole).set({ rules: 'wechat_content.manage' }).where(eq(systemRole.id, 8100));
  expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('returns exactly the masked columns used by the card configuration table and no claim or account fields', async () => {
  const before = await f.db.select().from(card).orderBy(card.id);
  const result = await read();
  const expected = { id: 11, brand_name: row.brandName, title: row.title, code_type: row.codeType, card_type: 'member_card',
    status: 1, color: row.color, add_time: row.addTime, remote_card_id_masked: 'WX1***123' };
  expect(result, result.msg).toMatchObject({ status: 200, data: { catalog_authority: 'postgresql_imported_history',
    callback_authority: 'disabled', remote_write_authority: 'not_migrated_requires_idempotent_outbox', pii_display: 'masked', count: 1 } });
  expect(result.data.info).toStrictEqual(expected); expect(result.data.list).toStrictEqual([expected]);
  const modern = await (await f.request('/adminapi/wechat/card', view)).json<{ data: { list: Record<string, unknown>[] } }>();
  expect(modern.data.list.find(item => item.id === 11)).toMatchObject(expected);
  const head = await f.request(path, view, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  expect(await f.db.select().from(card).orderBy(card.id)).toEqual(before);
});

it('does not infer a default, expose short remote identifiers or return unsafe display text', async () => {
  await f.db.insert(card).values([{ ...row, id: 14, cardId: 'abcde', status: 0, title: 'prefix-abcde', brandName: row.servicePhone,
    color: 'PRIVATE', codeType: 'PRIVATE' }, { ...row, id: 19, cardId: '', title: '<b>PRIVATE</b>', addTime: 5 }]);
  const { data } = await read();
  expect(data.info).toBeNull(); expect(data.count).toBe(3);
  expect(data.list.map(item => item.id)).toEqual([14, 11, 19]);
  expect(data.list[0]).toMatchObject({ remote_card_id_masked: '***', status: 0, brand_name: '', title: '', color: '', code_type: '' });
  expect(data.list[2]).toMatchObject({ remote_card_id_masked: '', title: '' });
  await f.db.delete(card);
  expect((await read()).data).toMatchObject({ list: [], count: 0, info: null });
});

it('requires a no-argument read, fails on invalid history or truncation and leaves the remote write closed', async () => {
  for (const query of ['?page=2', '?card_id=11', '?uid=12', '?status=0', '?is_del=1', '?keyword=x&keyword=y'])
    expect((await read(view, query)).status).toBe(400);
  for (const key of ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'content-length'])
    expect((await read(view, '', { [key]: '1' })).status).toBe(400);
  expect(await (await f.request(path, manage, 'POST', '{}')).json()).toMatchObject({ status: 501 });
  await f.db.update(card).set({ status: 2 }).where(eq(card.id, 11));
  expect((await read()).status).toBe(400);
  await f.db.delete(card);
  await f.db.insert(card).values(Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })));
  expect((await read()).data.count).toBe(100);
  await f.db.insert(card).values({ id: 101 });
  expect((await read()).status).toBe(400);
});
