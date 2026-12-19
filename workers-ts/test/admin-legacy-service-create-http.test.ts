import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import bcrypt from 'bcryptjs';
import { KefuAuthService } from '@/services/kefu/KefuAuthService';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { legacyCategory, storeService as staff, storeServiceLog, storeServiceRecord,
  storeServiceSpeechcraft, storeServiceTransfer, systemAdmin, systemAttachment, systemAttachmentCategory,
  systemLog, systemMenus, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));

const root = '/adminapi/app/wechat/kefu', add = root + '/add';
const grant = 'service_account_create.manage';
const profile = 'service.manage,service_directory.view,service_profile.manage';
const choose = profile + ',user.view', full = choose + ',' + grant;
const divided = full + ',order.view', other = full + ',service.view';
const denied = [choose, grant, profile + ',' + grant, choose + ',92510', divided];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('no external sessions'));
  const roles = [full, other, ...denied];
  f = await adminLegacyHttp([staff, user, systemLog, storeServiceRecord, storeServiceLog, storeServiceTransfer,
    legacyCategory, storeServiceSpeechcraft, systemAttachment, systemAttachmentCategory], roles);
  await f.exec(readFileSync(resolve(import.meta.dirname, '../migrations/0104_kefu_visitor_session.sql'), 'utf8'));
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values({ id: 92510, apiUrl: root, methods: 'POST', uniqueAuth: grant,
    access: 1, authType: 2, type: 1 });
  await f.db.insert(user).values(Array.from({ length: 12 }, (_, i) => ({
    uid: i + 1, nickname: '候选人', account: 'private-' + i, status: i === 8 ? 0 : 1, divisionId: i === 9 ? 1 : 0,
  })));
  await f.db.insert(user).values({ uid: 1_000_000_000 });
  await f.db.insert(staff).values({ uid: 11, account: ' Legacy ', isDel: 1 });
}, 30000);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

type Form = { id: number; rules: { field: string; value: string }[] };
async function call(path: string, role: string | null = full, body?: unknown, headers?: Record<string,string>) {
  const response = await f.request(path, role, body === undefined ? 'GET' : 'POST',
    typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: Form | null }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private-|store_service|SELECT |synthetic-login|synthetic-pass|\$2[aby]\$/iu);
  return result;
}

const password = 'synthetic-password-only';
async function input(uid: number) {
  const result = await call(add + '?uid=' + uid);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toMatchObject({ action: 'app/wechat/kefu', method: 'POST', rules: [
    { field: 'version', value: expect.stringMatching(/^[0-9a-f]{64}$/u) }, { field: 'uid', value: uid },
    { field: 'nickname' }, { field: 'account' }, { field: 'password', props: { type: 'password' } },
    { field: 'confirm_password', props: { type: 'password' } },
  ] });
  return { uid, version: result.data!.rules[0].value, nickname: '售后甲', account: 'synthetic-login-' + uid,
    password, confirm_password: password };
}
async function snapshot() {
  return { users: await f.db.select().from(user).orderBy(user.uid), entries: await f.db.select().from(staff).orderBy(staff.id),
    logs: await f.db.select().from(systemLog).orderBy(systemLog.id) };
}

it('separates account creation from selection, editing, numeric rules and merchant roles', async () => {
  const before = await snapshot();
  expect(requiredAdminPermission('GET', add)).toBe(grant);
  expect(requiredAdminPermission('POST', root)).toBe(grant);
  expect(requiredAdminPermission('GET', root)).toBe('service_directory.view');
  expect(requiredAdminPermission('POST', add)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('92510')).not.toContain(grant);
  const body = await input(1);
  for (const [path, data] of [[add, undefined], [root, body]] as const) {
    expect((await call(path, null, data)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await call(path, 'customer', data)).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of denied) expect((await call(path, role, data)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), full, data ? 'POST' : 'GET')).status).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
  expect(runtimeBusinessPrivilegePlan('admin').tables.store_service).toContain('INSERT');
  expect(runtimeBusinessPrivilegePlan('app').tables.store_service).not.toContain('INSERT');
}, 20000);

it('links the selection step and saves one login-compatible account without issuing any token', async () => {
  expect((await call(add)).data).toEqual({ title: '添加平台客服', method: 'GET',
    candidates: 'app/wechat/kefu/create', next: 'app/wechat/kefu/add?uid=:uid' });
  expect((await call(root + '/create?uid=1')).data).toMatchObject({ list: [{ uid: 1, nickname: '候选人' }] });
  const body = await input(1);
  const before = await snapshot();
  const result = await call(root, full, body);
  expect(result.status, result.msg).toBe(200);
  const id = result.data!.id;
  expect(result.data).toEqual({ id });
  const after = await snapshot();
  expect(after.users).toEqual(before.users);
  const saved = after.entries[1];
  expect(saved).toMatchObject({ id, uid: 1, nickname: body.nickname, account: body.account, online: 0, merId: 0,
    status: 1, accountStatus: 1, customer: 0, notify: 0, phone: '', avatar: '', isDel: 0 });
  expect(saved.password).not.toBe(password);
  expect(await bcrypt.compare(password, saved.password)).toBe(true);
  const auth = new KefuAuthService(f.session.container, { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' });
  await expect(auth.login({ account: body.account, password: password + 'x' })).rejects.toThrow('账号或密码错误');
  expect(after.logs).toEqual([expect.objectContaining({ type: 'service_create', path: root, method: 'POST',
    action: JSON.stringify({ id }), adminId: 8100 })]);
  expect((await call(root + '/create?uid=1')).data).toMatchObject({ list: [] });
  expect((await call(root, full, body)).status).toBe(404);
  expect(await snapshot()).toEqual(after);
}, 15000);

it('rejects malformed data, stale owner selection and confirmation replay by a different actor', async () => {
  for (const q of ['uid=1&uid=2', 'uid=01', 'uid=2147483648', 'uid=1&mer_id=2'])
    expect((await call(add + '?' + q)).status).toBe(400);
  for (const uid of [9,10,11,99,1_000_000_000]) expect((await call(add + '?uid=' + uid)).status).toBe(404);
  const body = await input(2);
  for (const patch of [{ uid: true }, { account: 'x' }, { nickname: '13800138000' }, { account_status: 1 }, { mer_id: 0 },
    { password: 'a', confirm_password: 'a' }, { password: '甲'.repeat(25), confirm_password: '甲'.repeat(25) },
    { confirm_password: '' }, { version: '' }]) expect((await call(root, full, { ...body, ...patch })).status).toBe(400);
  expect((await call(root, full, '{"uid":2,"uid":2}')).status).toBe(400);
  expect((await call(root, full, body, { 'x-supplier-id': '7' })).status).toBe(400);
  expect((await call(root, other, body)).status).toBe(409);
  expect((await call(root, full, { ...body, uid: 3 })).status).toBe(409);
  await f.db.update(user).set({ nickname: '已变更' }).where(eq(user.uid, 2));
  expect((await call(root, full, body)).status).toBe(409);
}, 15000);

it('preserves retired accounts, messages and audit integrity even on post-write revocation', async () => {
  const before = await snapshot();
  expect((await call(root, full, { ...await input(3), account: 'legacy' })).status).toBe(409);
  await f.db.insert(storeServiceLog).values({ uid: 4, toUid: 42, msn: 'private-message' });
  expect((await call(root, full, await input(4))).status).toBe(409);
  await f.exec(`CREATE FUNCTION alter_created_staff() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_service SET notify=1 WHERE uid=5;
    IF EXISTS(SELECT 1 FROM store_service WHERE uid=6) THEN UPDATE system_role SET rules='' WHERE id=8100; END IF;
    RETURN NEW; END $$;
    CREATE TRIGGER fixture_changed AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_created_staff();`);
  expect((await call(root, full, await input(5))).status).toBe(409);
  expect((await call(root, full, await input(6))).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
}, 20000);
