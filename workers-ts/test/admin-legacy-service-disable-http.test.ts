import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { errorHandler } from '@/middleware/error';
import { kefuAuthMiddleware } from '@/middleware/kefu-auth';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { kefuVisitorSession, storeService as staff, storeServiceRecord, storeServiceTransfer,
  systemAdmin, systemLog, systemMenus, systemRole, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { KefuAuthService } from '@/services/kefu/KefuAuthService';
import { KefuRealtimeService, type ChatSocketSession } from '@/services/kefu/KefuRealtimeService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/app/wechat/kefu', prefix = root + '/set_status/', target = prefix + '1/0';
const grant = 'service_account_disable.manage', editor = 'service.manage,service_directory.view,service_profile.manage';
const full = editor + ',' + grant, second = full + ',user.view', divided = full + ',order.view';
const denied = [editor, grant, 'service_directory.view,service.manage,' + grant, 'service_directory.view,service_profile.manage,' + grant,
  'service.manage,service_profile.manage,' + grant, editor + ',91041,91042', divided];
const privateRow = { account: 'private-login', password: 'private-password', phone: '13712345678', uid: 101,
  uniqid: 'private-uid', nickname: '服务甲', notify: 0 };
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external sessions'));
  const roles = [full, second, ...denied];
  f = await adminLegacyHttp([staff, user, systemLog, storeServiceRecord, storeServiceTransfer], roles, env.APP_KEY);
  await f.exec(readFileSync(resolve(import.meta.dirname, '../migrations/0104_kefu_visitor_session.sql'), 'utf8'));
  session.mockReturnValue(f.session);
  app.onError(errorHandler);
  app.use('*', async (c, next) => { c.set('container', f.session.container); await next(); });
  app.get('/test', kefuAuthMiddleware, c => c.json({ status: 200, id: c.get('kefuId') }));
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values([target, prefix + ':id/:status'].map((apiUrl, i) => ({
    id: 91041 + i, apiUrl, methods: 'PUT', uniqueAuth: grant, access: 1, authType: 2, type: 1,
  })));
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog); await f.db.delete(staff); await f.db.delete(user);
  await f.db.delete(storeServiceRecord); await f.db.delete(kefuVisitorSession);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(user).values([{ uid: 101 }, { uid: 102 }, { uid: 103 }, { uid: 104, status: 0 }]);
  await f.db.insert(staff).values([{ ...privateRow, id: 1 }, { id: 2, uid: 102, account: 'private-b', online: 1 },
    { id: 3, uid: 103, account: 'private-c' }, { id: 4, uid: 104, account: 'private-d' }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

type Form = { account_disable?: { method: string; action: string; if_match: string }; rules: { value: string }[] };
async function call(path: string, role: string | null, method: string, headers?: Record<string, string>, body?: string) {
  const response = await f.request(path, role, method, body, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: Form | null }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private-|137123|store_service|SELECT |password|token_hash|kefu_visitor_session/iu);
  return result;
}
async function version(id = 1) {
  const form = await call(root + '/' + id + '/edit', full, 'GET');
  expect(form.status, form.msg).toBe(200);
  expect(form.data?.account_disable).toStrictEqual({ method: 'PUT', action: 'app/wechat/kefu/set_status/' + id + '/0',
    if_match: expect.stringMatching(/^"[0-9a-f]{64}"$/u) });
  return form.data!.account_disable!.if_match;
}
const disable = (proof: string, path = target, role: string | null = full, extra: Record<string, string> = {}, body?: string) =>
  call(path, role, 'PUT', { 'if-match': proof, ...extra }, body);
async function snapshot() {
  return { accounts: await f.db.select().from(staff).orderBy(staff.id), users: await f.db.select().from(user).orderBy(user.uid),
    logs: await f.db.select().from(systemLog), records: await f.db.select().from(storeServiceRecord),
    visitors: await f.db.select().from(kefuVisitorSession) };
}

it('restricts disabling to the exact combination of grants and offline, eligible, uniquely bound staff', async () => {
  const before = await snapshot(), proof = await version();
  const p = new AdminPermissionService(f.session.container);
  expect(await p.resolveRulePermissionKeys('91041,91042')).not.toContain(grant);
  for (const path of [target, prefix + ':id/:status']) {
    expect(requiredAdminPermission('PUT', path)).toBe(grant);
    for (const verb of ['GET', 'HEAD', 'POST', 'DELETE']) expect(requiredAdminPermission(verb, path)).toBeNull();
  }
  for (const path of ['1/1', '1/2', '0/0', '01/0', '2147483648/0', '1/00'])
    expect(requiredAdminPermission('PUT', prefix + path)).toBeNull();
  for (const role of denied) expect((await disable(proof, target, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await disable(proof, target, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await disable(proof, target, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await call(root + '/1/edit', editor, 'GET')).data).not.toHaveProperty('account_disable');
  expect((await call(root + '/2/edit', full, 'GET')).data).not.toHaveProperty('account_disable');
  expect((await disable(proof, prefix + '2/0')).status).toBe(409);
  expect((await disable(proof, prefix + '4/0')).status).toBe(404);
  expect(await snapshot()).toEqual(before);
  const tables = runtimeBusinessPrivilegePlan('admin').tables;
  expect(tables.store_service).toContain('UPDATE');
  for (const table of ['store_service_record','kefu_visitor_session']) expect(tables[table]).toEqual(expect.arrayContaining(['SELECT','UPDATE']));
});

it('disables only account_status and rejects existing HTTP, verified identity and realtime sessions on revalidation', async () => {
  const service = new KefuRealtimeService(f.session.container, env);
  const credential = md5(privateRow.password), token = (await createToken(1, 'kefu', credential, env.APP_KEY)).token;
  const request = async () => (await app.request('/test', { headers: { Authorization: 'Bearer ' + token } }, env)).json<{ status: number }>();
  const now = Math.floor(Date.now() / 1000);
  const socket: ChatSocketSession = { principalUid: 101, authId: 1, role: 2, toUid: 0, isTourist: 0,
    connectedAt: now, expiresAt: now + 120, tokenKey: md5(token), authVersion: credential };
  await service.assertSession(socket);
  await service.setOnline(socket, true);
  await service.setOnline(socket, false);
  expect(await request()).toEqual({ status: 200, id: 1 });
  const before = await snapshot(), proof = await version();
  const saved = await disable(proof);
  expect(saved, saved.msg).toMatchObject({ status: 200, data: null });
  expect((await request()).status).toBe(ApiErrorCode.ERR_BANNED);
  await expect(new KefuAuthService(f.session.container, env).loginByVerifiedIdentity(1, 101)).rejects.toThrow('禁止登录');
  await expect(service.assertSession(socket)).rejects.toThrow('客服登录状态已失效');
  await expect(service.setOnline(socket, true)).rejects.toThrow('客服登录状态已失效');
  expect((await call(root + '/1/edit', full, 'GET')).status).toBe(404);
  expect((await disable(proof)).status).toBe(404);
  expect((await disable(proof, prefix + '1/1')).status).toBe(400);
  before.accounts[0].accountStatus = 0;
  expect(await snapshot()).toEqual({ ...before, logs: [expect.objectContaining({ adminId: 8100, method: 'PUT',
    type: 'service_disable', action: '{"id":1,"account_status":0}', path: prefix + ':id/:status' })] });
});

it('rejects reuse across edits, accounts and actors, invalid paths, extra input and stale versions', async () => {
  const before = await snapshot(), proof = await version();
  const nickname = (await call(root + '/1/edit', full, 'GET')).data!.rules[0].value;
  expect((await call(target, full, 'PUT')).status).toBe(400);
  for (const value of ['', '*', proof.slice(1,-1), proof + ',' + proof]) expect((await disable(value)).status).toBe(400);
  for (const suffix of ['1/1','01/0','1/00','%31/0','1/0?uid=101','1/2','2147483648/0'])
    expect((await disable(proof, prefix + suffix)).status, suffix).toBe(400);
  for (const name of ['x-supplier-id','x-tenant-id','x-store-id','x-merchant-id','transfer-encoding','content-encoding','content-length'])
    expect((await disable(proof, target, full, { [name]: '1' })).status, name).toBe(400);
  expect((await disable(proof, target, full, {}, '{}')).status).toBe(400);
  expect((await disable('"' + nickname + '"')).status).toBe(409);
  expect((await disable(proof, prefix + '3/0')).status).toBe(409);
  expect((await disable(proof, target, second)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  await f.db.update(user).set({ nickname: '新名称' }).where(eq(user.uid, 101));
  expect((await disable(proof)).status).toBe(409);
  const current = await version();
  await f.db.update(staff).set({ notify: 1 }).where(eq(staff.id, 1));
  expect((await disable(current)).status).toBe(409);
  await f.db.update(systemRole).set({ rules: editor }).where(eq(systemRole.id, 8100));
  expect((await disable(current)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('refuses ambiguous logins, conversations in either direction, and active visitors identified by either key', async () => {
  const proof = await version();
  const reject = async () => { const before = await snapshot(); expect((await disable(proof)).status).toBe(409); expect(await snapshot()).toEqual(before); };
  await f.db.insert(staff).values({ id: 5, uid: 155, account: ' PRIVATE-LOGIN ' }); await reject();
  await f.db.delete(staff).where(eq(staff.id, 5));
  for (const [userId, toUid] of [[101, 8], [8, 101]]) {
    await f.db.insert(storeServiceRecord).values({ userId, toUid, message: 'private-chat' });
    await reject(); await f.db.delete(storeServiceRecord);
  }
  const now = Math.floor(Date.now() / 1000);
  for (const [serviceId, kefuUid] of [[3, 101], [1, 103]]) {
    await f.db.insert(kefuVisitorSession).values({ sessionId: crypto.randomUUID(), serviceId, kefuUid, tokenHash: 'a'.repeat(64),
      createdAt: now, lastSeenAt: now, expiresAt: now + 300 });
    await reject(); await f.db.delete(kefuVisitorSession);
  }
  await f.db.insert(staff).values({ id: 5, uid: 101, account: 'private-other' });
  expect((await disable(proof)).status).toBe(404);
  await f.db.delete(staff).where(eq(staff.id, 5));
  await f.db.update(staff).set({ merId: 4 }).where(eq(staff.id, 1));
  expect((await disable(proof)).status).toBe(404);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('rolls back lost audit, changes to protected fields, new sessions and late loss of administrator authority', async () => {
  const before = await snapshot(), proof = await version();
  for (const code of ["DELETE FROM system_log WHERE id=NEW.id", "UPDATE store_service SET password='changed' WHERE id=1",
    "UPDATE store_service SET account_status=1 WHERE id=1", "UPDATE public.user SET nickname='changed' WHERE uid=101",
    "INSERT INTO store_service_record(user_id,to_uid) VALUES(101,9)", "UPDATE system_role SET rules='service.manage' WHERE id=8100"]) {
    await f.exec('CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + code +
      '; RETURN NEW; END $$; CREATE TRIGGER disturb AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()');
    try {
      expect((await disable(proof)).status, code).not.toBe(200);
      expect(await snapshot()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER disturb ON system_log; DROP FUNCTION disrupt()'); }
  }
  expect((await disable(proof)).status).toBe(200);
});
