import { compare } from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { outAccount, outInterface, systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { OutApiService } from '@/services/out/OutApiService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/setting/system_out/', appKey = crypto.randomUUID();
const grant = 'external_account.manage', manage = 'external_api.manage', full = manage + ',' + grant;
const other = full + ',order.view', division = full + ',config.manage';
const denied = [division, grant, manage, 'external_api.view,' + grant, 'config.manage', manage + ',91981,91982,91983,91984'];
const routes = [['save', 'POST'], ['update/7', 'POST'], ['set_status/7/2', 'PUT'], ['delete/7', 'DELETE']] as const;
const requestId = () => ({ request_id: crypto.randomUUID() });
const form = () => ({ ...requestId(), appid: 'synthetic-shop', title: '库存同步', rules: [21], status: 1, rotate_secret: false });
const edit = () => ({ ...form(), appid: 'legacy-shop' });
const suspend = () => ({ ...requestId(), rotate_secret: false });
type Result = { status: number; msg: string; data: { id: number; status: number; replayed: boolean; issued_secret?: string; title?: string } };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let out: OutApiService;
const accounts = () => f.db.select().from(outAccount).orderBy(outAccount.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const snapshot = async () => [await accounts(), await logs(), await f.db.select().from(outInterface).orderBy(outInterface.id)];
const current = async (id: number) => (await f.db.select().from(outAccount).where(eq(outAccount.id, id)))[0];

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Local synthetic accounts only'));
  f = await adminLegacyHttp([outAccount, outInterface, systemLog], [full, other, ...denied], appKey);
  session.mockReturnValue(f.session);
  out = new OutApiService(f.session.container, { APP_KEY: appKey, UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values(routes.map(([path, methods], i) => ({
    id: 91981 + i, type: 1, access: 1, authType: 2, methods, uniqueAuth: grant, apiUrl: 'setting/system_out/' + path,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(outAccount);
  await f.db.delete(outInterface);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(outInterface).values([
    { id: 20, type: 0, name: '仓储' },
    ...['/product/list', '/order/express_list', 'https://example.invalid', '/unsupported', '/product/list', '/category/list']
      .map((url, i) => ({ id: 21 + i, type: 1, pid: 20, method: 'GET', url, isDel: i === 5 ? 1 : 0 })),
  ]);
  await f.db.insert(outAccount).values([
    { id: 7, appid: 'legacy-shop', title: '旧标签', rules: '[21]', status: 1, apppwd: 'PRIVATE', ip: 'PRIVATE',
      pushPassword: 'PRIVATE', pushOpen: 1, pushTokenUrl: 'https://example.invalid/PRIVATE', appsecret: 'PRIVATE-import' },
    { id: 8, appid: 'other-shop', title: '未启用', rules: '[21]', status: 2 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function info(id: number, role = full) {
  const res = await f.request(base + 'info/' + id, role);
  const body = await res.json<Result>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|issued_secret|appsecret|apppwd/u);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  return { ...body, version: res.headers.get('etag') ?? '' };
}
async function write(path: string, value: unknown, tag?: string, role: string | null = full, headers: Record<string, string> = {}) {
  const method = path.startsWith('set_status/') ? 'PUT' : path.startsWith('delete/') ? 'DELETE' : 'POST';
  const res = await f.request(base + path, role, method, typeof value === 'string' ? value : JSON.stringify(value),
    { ...tag ? { 'if-match': tag } : {}, ...headers });
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const reply = await res.json<Result>();
  expect(JSON.stringify(reply)).not.toMatch(/PRIVATE|appsecret|apppwd|push_password|\$2[aby]\$/u);
  if (reply.status !== 200) expect(reply.data).toBeNull();
  return reply;
}

it('requires the live, explicit grant in addition to management and rejects copied numeric menus and cross-actor tags', async () => {
  expect((await info(7, manage)).version).toBe('');
  const before = await snapshot(), tag = (await info(7)).version;
  expect(tag).toMatch(/^"[a-f0-9]{64}"$/u);
  for (const [path, method] of routes) {
    expect(requiredAdminPermission(method, base + path)).toBe(grant);
    const data = path === 'save' ? form() : path.startsWith('update') ? edit() : path.startsWith('set_status') ? suspend() : requestId();
    for (const role of denied) expect((await write(path, data, path === 'save' ? undefined : tag, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await write(path, data, undefined, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await write(path, data, undefined, 'customer')).status).not.toBe(200);
  }
  expect((await write('update/7', edit(), tag, other)).status).toBe(409);
  expect((await write('update/8', { ...edit(), appid: 'other-shop', status: 2 }, tag)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it('rejects arbitrary fields, permissive rule parsing, unsupported routes, appid changes and stale decisions', async () => {
  const before = await snapshot(), tag = (await info(7)).version;
  for (const path of ['update/07', 'update/%37', 'update/2147483648', 'update/7?status=2', 'set_status/7/0', 'set_status/7/3'])
    expect((await write(path, edit(), tag)).status, path).toBe(400);
  for (const patch of [{ appsecret: 'PRIVATE' }, { request_id: 'abc' }, { status: 0 }, { rotate_secret: 1 }, { push_open: 1 },
    { title: 'https://example.invalid' }, { rules: [21, 21] }, { rules: ['21'] }, { rules: '21' }, { rules: [0] },
    { rules: [22] }, { rules: [21, 22], rotate_secret: false }])
    expect((await write('update/7', { ...edit(), ...patch }, tag)).status).toBe(400);
  for (const rules of [[20], [23], [24], [26], [27], [21, 25]])
    expect((await write('save', { ...form(), rules })).status).toBe(400);
  expect((await write('save', { ...form(), appid: 'LEGACY-shop' })).status).toBe(409);
  expect((await write('save', form(), tag)).status).toBe(400);
  expect((await write('update/7', '{"a":1,"a":2}', tag)).status).toBe(400);
  expect((await write('update/7', edit())).status).toBe(400);
  expect((await write('update/7', edit(), '*')).status).toBe(400);
  expect((await write('update/7', edit(), tag, full, { 'x-merchant-id': '8' })).status).toBe(400);
  expect((await write('update/7', { ...edit(), status: 2 }, tag)).status).toBe(409);
  expect((await write('update/7', { ...edit(), appid: 'change' }, tag)).status).toBe(409);
  expect((await write('delete/7', requestId(), tag)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
}, 20000);

it('preserves unrelated account and push data, detects intervening changes and prevents replay after revocation', async () => {
  const tag = (await info(7)).version, body = edit(), original = await current(7);
  const saved = await write('update/7', body, tag);
  expect(saved.status, saved.msg).toBe(200);
  expect(saved.data).toEqual({ id: 7, status: 1, secret_display: 'unchanged', replayed: false });
  expect(await current(7)).toEqual({ ...original, apppwd: '', title: body.title });
  const refreshed = await info(7);
  expect(refreshed.version).not.toBe(tag);
  expect(refreshed.data.title).toBe(body.title);
  expect((await write('update/7', body, tag)).data.replayed).toBe(true);
  expect((await write('update/7', { ...body, title: '变更' }, tag)).status).toBe(409);
  expect((await write('update/7', edit(), tag)).status).toBe(409);
  await f.db.update(outAccount).set({ pushPassword: 'PRIVATE-hidden' }).where(eq(outAccount.id, 7));
  expect((await write('update/7', edit(), refreshed.version)).status).toBe(409);
  await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  expect((await write('update/7', body, tag)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await logs()).toHaveLength(1);
  expect(JSON.stringify(await logs())).not.toMatch(/库存同步|PRIVATE|legacy-shop/u);
});

it('issues once, rotates on permission changes, suspends use, invalidates old sessions on reactivation and soft deletes', async () => {
  const create = form(), result = await write('save', create);
  expect(result.status, result.msg).toBe(200);
  const { id, issued_secret: first } = result.data;
  expect(first).toMatch(/^[a-f0-9]{64}$/u);
  const initial = await current(id);
  expect(await compare(first!, initial.appsecret)).toBe(true);
  expect(initial.apppwd).toBe('');
  const token = (await createToken(id, 'out', md5(initial.appsecret), appKey)).token;
  const who = await out.authenticateToken(token);
  await expect(out.assertInterfacePermission(who, 'GET', '/product/list')).resolves.toBeUndefined();
  await expect(out.assertInterfacePermission(who, 'GET', '/order/express_list')).rejects.toThrow();
  expect((await write('save', create)).data).toEqual({ id, status: 1, replayed: true, secret_display: 'already_issued' });
  const change = { ...form(), rotate_secret: true, rules: [22, 21] };
  const tag = (await info(id)).version, rotated = await write('update/' + id, change, tag);
  expect(rotated.status, rotated.msg).toBe(200);
  expect(rotated.data.issued_secret).not.toBe(first);
  expect((await write('update/' + id, change, tag)).data).not.toHaveProperty('issued_secret');
  const active = await current(id);
  expect(await compare(rotated.data.issued_secret!, active.appsecret)).toBe(true);
  await expect(out.authenticateToken(token)).rejects.toThrow();
  const second = (await createToken(id, 'out', md5(active.appsecret), appKey)).token;
  await out.assertInterfacePermission(await out.authenticateToken(second), 'GET', '/order/express_list');
  const pause = suspend(), enabledTag = (await info(id)).version;
  expect((await write('set_status/' + id + '/2', pause, enabledTag)).data).toMatchObject({ id, status: 2 });
  await expect(out.authenticateToken(second)).rejects.toThrow();
  const disabledTag = (await info(id)).version;
  expect((await write('set_status/' + id + '/1', suspend(), disabledTag)).status).toBe(400);
  const resume = await write('set_status/' + id + '/1', { ...requestId(), rotate_secret: true }, disabledTag);
  expect(resume.status, resume.msg).toBe(200);
  expect(await compare(resume.data.issued_secret!, (await current(id)).appsecret)).toBe(true);
  await expect(out.authenticateToken(second)).rejects.toThrow();
  expect((await write('set_status/' + id + '/2', suspend(), (await info(id)).version)).status).toBe(200);
  const remove = requestId(), originalTag = (await info(id)).version;
  expect((await write('delete/' + id, remove, originalTag))).toMatchObject({ status: 200, data: null });
  expect((await write('delete/' + id, remove, originalTag)).status).toBe(200);
  expect((await info(id)).status).toBe(404);
  expect(await current(id)).toMatchObject({ status: 2, isDel: 1, apppwd: '' });
  const journal = await logs();
  expect(journal).toHaveLength(6);
  for (const secret of [first, rotated.data.issued_secret, resume.data.issued_secret, initial.appsecret, active.appsecret])
    expect(JSON.stringify(journal)).not.toContain(secret!);
}, 20000);

it('rolls back a lost receipt, altered permissions, a modified endpoint and late revocation', async () => {
  const before = await snapshot(), tag = (await info(7)).version;
  for (const change of ["DELETE FROM system_log WHERE id=NEW.id", "UPDATE out_account SET rules='[]' WHERE id=7",
    "UPDATE out_interface SET url='/order/list' WHERE id=21", "UPDATE system_role SET rules='external_api.manage' WHERE id=8100"]) {
    await f.exec('CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
      '; RETURN NEW; END $$; CREATE TRIGGER break_write AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()');
    try {
      const saved = await write('update/7', edit(), tag);
      expect(saved.status, change).toBe(change.startsWith('DELETE') ? 500 :
        change.startsWith('UPDATE system_role') ? ApiErrorCode.ERR_AUTH : 409);
    } finally { await f.exec('DROP TRIGGER break_write ON system_log; DROP FUNCTION sabotage()'); }
    expect(await snapshot()).toEqual(before);
  }
});

it('sees a modern editor update and rejects an activation when the issuer loses authority or the catalog disappears', async () => {
  const original = (await info(7)).version;
  const { request_id: _, ...fields } = edit();
  const res = await f.request('/adminapi/system_out/update/7', manage, 'POST', JSON.stringify(fields));
  const saved = await res.json<Result>();
  expect(saved.status, saved.msg).toBe(200);
  expect(saved.data).toEqual({ id: 7, secret_display: 'unchanged' });
  expect((await write('update/7', edit(), original)).status).toBe(409);
  await f.db.update(outInterface).set({ isDel: 1 }).where(eq(outInterface.id, 21));
  const tag = (await info(8)).version;
  expect((await write('set_status/8/1', { ...requestId(), rotate_secret: true }, tag)).status).toBe(400);
  await f.db.update(outInterface).set({ isDel: 0 }).where(eq(outInterface.id, 21));
  const before = await snapshot();
  await f.exec("CREATE FUNCTION revoke_issuer() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE system_role SET rules='external_api.manage' WHERE id=8100; RETURN NEW; END $$; CREATE TRIGGER revoke_issuer AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_issuer()");
  try {
    expect((await write('set_status/8/1', { ...requestId(), rotate_secret: true }, tag)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER revoke_issuer ON system_log; DROP FUNCTION revoke_issuer()'); }
});

it('does not commit or disclose a credential when an insert trigger injects a push destination', async () => {
  const before = await snapshot();
  await f.exec("CREATE FUNCTION inject_push() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.push_token_url='https://example.invalid'; RETURN NEW; END $$; CREATE TRIGGER inject_push BEFORE INSERT ON out_account FOR EACH ROW EXECUTE FUNCTION inject_push()");
  try {
    expect((await write('save', form())).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER inject_push ON out_account; DROP FUNCTION inject_push()'); }
});

it('does not let a stale modern status update or deletion undo a legacy change', async () => {
  const stale = await current(7);
  const data = await write('set_status/7/2', suspend(), (await info(7)).version);
  expect(data.status).toBe(200);
  const before = await snapshot();
  // Simulate a modern request that already finished its own read before the above commit.
  const read = vi.spyOn(out as unknown as { accountRow: typeof current }, 'accountRow').mockResolvedValue(stale);
  try {
    await expect(out.setAdminAccountStatus(7, 1)).rejects.toThrow('账号已变化');
    await expect(out.deleteAdminAccount(7)).rejects.toThrow('账号已变化');
    expect(await snapshot()).toEqual(before);
  } finally { read.mockRestore(); }
  await expect(out.setAdminAccountStatus(7, 2)).resolves.toMatchObject({ status: 2 });
  await out.deleteAdminAccount(7);
  expect(await current(7)).toMatchObject({ status: 2, isDel: 1 });
});
