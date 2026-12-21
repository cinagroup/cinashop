import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { kefuVisitorSession, legacyCategory, storeService as staff, storeServiceLog, storeServiceRecord,
  storeServiceSpeechcraft, storeServiceTransfer, systemAdmin, systemAttachment, systemAttachmentCategory,
  systemLog, systemMenus, systemRole, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/app/wechat/kefu/';
const grant = 'service_account_delete.manage';
const editor = 'service.manage,service_directory.view,service_profile.manage';
const disable = editor + ',service_account_disable.manage';
const full = disable + ',' + grant, second = full + ',user.view', divided = full + ',order.view';
const denied = [disable, grant, editor + ',' + grant, disable + ',92410', divided];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external sessions'));
  const roles = [full, second, ...denied];
  f = await adminLegacyHttp([staff, user, systemLog, storeServiceRecord, storeServiceLog, storeServiceTransfer,
    legacyCategory, storeServiceSpeechcraft, systemAttachment, systemAttachmentCategory], roles);
  await f.exec(readFileSync(resolve(import.meta.dirname, '../migrations/0104_kefu_visitor_session.sql'), 'utf8'));
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values({ id: 92410, apiUrl: root + ':id', methods: 'DELETE', uniqueAuth: grant,
    access: 1, authType: 2, type: 1 });
}, 30000);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function seed(id: number, fields: Partial<typeof staff.$inferInsert> = {}) {
  await f.db.insert(user).values({ uid: 100 + id, nickname: 'private-user' });
  await f.db.insert(staff).values({ id, uid: 100 + id, account: 'private-' + id,
    password: 'private-password', nickname: '甲', accountStatus: 0, ...fields });
}

type Form = { id: number; action: string; method: string; if_match: string };
async function call(path: string, role: string | null, method: string, headers?: Record<string, string>, body?: string) {
  const response = await f.request(root + path, role, method, body, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: Form | null }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private-|store_service|SELECT |password|token_hash|kefu_visitor_session/iu);
  return result;
}
const form = (id: number, role = full) => call(id + '/edit?action=delete', role, 'GET');
async function version(id: number, role = full) {
  const result = await form(id, role);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toStrictEqual({ id, action: 'app/wechat/kefu/' + id, method: 'DELETE',
    if_match: expect.stringMatching(/^"[0-9a-f]{64}"$/u) });
  return result.data!.if_match;
}
const remove = (id: number, proof: string, role = full, extra: Record<string, string> = {}, body?: string) =>
  call(String(id), role, 'DELETE', { 'if-match': proof, ...extra }, body);
async function snapshot(id: number) {
  const [account] = await f.db.select().from(staff).where(eq(staff.id, id));
  const [owner] = await f.db.select().from(user).where(eq(user.uid, id + 100));
  return { account, owner, logs: await f.db.select().from(systemLog).orderBy(systemLog.id) };
}

it('requires a distinct direct grant and keeps active, online, merchant and manager accounts out', async () => {
  await seed(1);
  const before = await snapshot(1);
  const proof = await version(1);
  expect(requiredAdminPermission('DELETE', root + '1')).toBe(grant);
  expect(requiredAdminPermission('DELETE', root + ':id')).toBe(grant);
  expect(requiredAdminPermission('DELETE', root + '1/edit')).toBeNull();
  expect(requiredAdminPermission('PUT', root + '1')).toBe('service_profile.manage');
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('92410')).not.toContain(grant);
  for (const role of denied) {
    expect((await form(1, role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await remove(1, proof, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  let id = 2;
  for (const fields of [{ accountStatus: 1 }, { merId: 1 }, { customer: 1 }, { status: 0 }, { isDel: 1 }]) {
    await seed(id, fields);
    expect((await form(id)).status).toBe(404);
    expect((await remove(id++, proof)).status).toBe(404);
  }
  await seed(7, { online: 1 });
  expect((await form(7)).status).toBe(409);
  expect(await snapshot(1)).toEqual(before);
  const tables = runtimeBusinessPrivilegePlan('admin').tables;
  for (const table of ['store_service','store_service_record','store_service_log','store_service_speechcraft',
    'kefu_visitor_session','category','system_attachment','system_attachment_category'])
    expect(tables[table]).toEqual(expect.arrayContaining(['SELECT','UPDATE']));
  expect(tables.store_service_transfer).toContain('SELECT');
  expect(tables.store_service).not.toContain('DELETE');
});

it('validates the exact request and actor-bound version, then changes only is_del once', async () => {
  await seed(8);
  const proof = await version(8), before = await snapshot(8);
  expect((await remove(8, proof, second)).status).toBe(409);
  expect((await remove(8, proof, full, { 'X-Supplier-Id': '7' })).status).toBe(400);
  expect((await remove(8, proof, full, {}, '{}')).status).toBe(400);
  expect((await remove(8, '*')).status).toBe(400);
  expect((await call('8?force=1', full, 'DELETE', { 'if-match': proof })).status).toBe(400);
  expect((await call('8/edit?action=delete&action=delete', full, 'GET')).status).toBe(400);
  await f.exec('UPDATE store_service SET nickname=nickname WHERE id=8');
  expect((await remove(8, proof)).status).toBe(409);
  expect(await snapshot(8)).toEqual(before);
  const current = await version(8);
  expect(await remove(8, current)).toEqual({ status: 200, msg: '删除成功', data: null });
  expect((await remove(8, current)).status).toBe(404);
  expect((await form(8)).status).toBe(404);
  before.account.isDel = 1;
  expect(await snapshot(8)).toEqual({ ...before, logs: [...before.logs, expect.objectContaining({ adminId: 8100,
    method: 'DELETE', type: 'service_delete', action: '{"id":8,"is_del":1}', path: root + ':id' })] });
});

it('rechecks dependencies added between confirmation and deletion without reading their contents', async () => {
  const now = Math.floor(Date.now() / 1000);
  const add = [
    () => f.db.insert(storeServiceRecord).values({ userId: 50, toUid: 110 }),
    () => f.db.insert(storeServiceLog).values({ uid: 111, toUid: 50, msn: 'private-message' }),
    () => f.db.insert(storeServiceTransfer).values({ requestKey: crypto.randomUUID(), customerUid: 50,
      fromKefuUid: 112, fromServiceId: 12, toKefuUid: 99, toServiceId: 99, sourceRecordId: 1, targetRecordId: 2, createdAt: now }),
    () => f.db.insert(kefuVisitorSession).values({ sessionId: crypto.randomUUID(), serviceId: 13, kefuUid: 113,
      tokenHash: 'a'.repeat(64), createdAt: now, lastSeenAt: now, expiresAt: now + 300 }),
    () => f.db.insert(storeServiceSpeechcraft).values({ kefuId: 14, message: 'private-message' }),
    () => f.db.insert(legacyCategory).values({ ownerId: 15, group: 1, type: 0 }),
    () => f.db.insert(systemAttachment).values({ moduleType: 2, relationId: 16 }),
    () => f.db.insert(systemAttachmentCategory).values({ type: 1, relationId: 17 }),
  ];
  for (const [index, insert] of add.entries()) {
    const id = index + 10;
    await seed(id);
    const proof = await version(id);
    const before = await snapshot(id);
    await insert();
    expect((await remove(id, proof)).status, String(id)).toBe(409);
    expect((await form(id)).status, String(id)).toBe(409);
    expect(await snapshot(id)).toEqual(before);
  }
});

it('checks live roles and rolls back unexpected account changes made by audit triggers', async () => {
  await seed(20);
  const proof = await version(20), other = await version(20, second);
  const before = await snapshot(20);
  await f.db.update(systemRole).set({ rules: disable }).where(eq(systemRole.id, 8101));
  expect((await remove(20, other, second)).status).toBe(ApiErrorCode.ERR_AUTH);
  await f.exec(`CREATE FUNCTION alter_deleted_staff() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_service SET password='changed' WHERE id=20; RETURN NEW; END $$;
    CREATE TRIGGER fixture_changed AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_deleted_staff();`);
  expect((await remove(20, proof)).status).toBe(409);
  expect(await snapshot(20)).toEqual(before);
});
