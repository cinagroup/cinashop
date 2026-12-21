import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemLog, systemMenus, systemRole, systemStore, systemStoreStaff as staff, user } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { staffActionHash } from '@/services/admin/AdminStaffAuthorInput';
import { AdminStaffAuthorService } from '@/services/admin/AdminStaffAuthorService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { newStaffValues, type StaffAction } from '../../view/common/staffAuthor';
import { createAdminStaffFixture } from './helpers/adminStaffFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const env = { APP_KEY: crypto.randomUUID() } as AppHonoEnv['Bindings'];
const app = new Hono<AppHonoEnv>();
let f: Awaited<ReturnType<typeof createAdminStaffFixture>>;
const tokens = new Map<number, string>();
const grant = 'store_account.manage', full = 'store.manage,' + grant;
const prefix = '/adminapi/store/store/reset_admin/', path = prefix + 7;
const admin_password = crypto.randomUUID(), password = crypto.randomUUID(), pwd = bcrypt.hashSync(admin_password, 4);
const root = { storeId: 7, level: 0, isAdmin: 1, isManager: 1, verifyStatus: 1, account: 'Original', pwd: 'private-old' };
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote services'));
  f = await createAdminStaffFixture();
  session.mockReturnValue({ container: f.container, close: vi.fn() });
  app.use('*', async (c,next) => { c.set('container', f.container); await next(); });
  app.route('/adminapi', adminapiRoutes);
  app.onError(errorHandler);
}, 30000);
afterAll(async () => { expect(fetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); await f?.close(); });
beforeEach(async () => {
  tokens.clear();
  await f.reset();
  await f.db.insert(systemMenus).values({ id: 9101, type: 1, access: 1, authType: 2, methods: 'POST',
    apiUrl: 'store/store/reset_admin/:id', uniqueAuth: grant });
  for (const [index, rules] of [full, grant, 'store.manage', 'store.manage,9101', full, full].entries()) {
    const id = index + 1;
    await f.db.insert(systemRole).values({ id, rules });
    await f.db.insert(systemAdmin).values({ id, account: 'synthetic-' + id, roles: String(id), level: 1, pwd,
      divisionId: id === 5 ? 4 : 0 });
  }
  await f.db.insert(systemStore).values([{ id: 7, isStore: 1, isShow: 1 }, { id: 8, isStore: 1, isShow: 1 },
    { id: 9, isStore: 0 }, { id: 10, isStore: 1, isShow: 0 }, { id: 11, isStore: 1, isShow: 1, isDel: 1 }]);
});
async function request(url = path, method = 'GET', body?: unknown, id = 1, extra: Record<string, string> = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json', ...extra });
  // A form and its retries must use the same session, even across a second boundary.
  if (id && !tokens.has(id)) tokens.set(id, (await createToken(Math.abs(id), id < 0 ? 'api' : 'admin', md5(pwd), env.APP_KEY)).token);
  if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
  return f.asAdmin(async () => app.request(url, { headers, method, body: typeof body === 'string' ? body : JSON.stringify(body) }, env));
}
async function call(...args: Parameters<typeof request>) {
  const response = await request(...args);
  const raw = await response.text();
  for (const secret of [password, admin_password, 'private-old', '$2a$', '$2b$']) expect(raw).not.toContain(secret);
  return JSON.parse(raw);
}
async function form() {
  const result = await call();
  expect(result).toMatchObject({ status: 200, data: { action: path, method: 'POST', title: '门店重置账号密码' } });
  const values = Object.fromEntries(result.data.rules.map((r: { field: string; value: unknown }) => [r.field, r.value]));
  expect(values).toEqual({ staff_id: expect.any(Number), revision: expect.stringMatching(/^[0-9a-f]{64}$/),
    password: '', true_password: '', admin_password: '', account: expect.any(String) });
  return { ...values, staff_id: values.staff_id, revision: values.revision, account: 'Store-Alpha', password, true_password: password, admin_password };
}
const post = (body: unknown, id = 1, url = path) => call(url, 'POST', body, id);
const users = () => f.db.select().from(staff).orderBy(staff.id);
const logs = () => f.db.select().from(systemLog);

it('creates one independent manager and verifies a retry without rewriting the hash or placing credentials in the journal', async () => {
  const body = await form();
  expect(body.staff_id).toBe(0);
  const before = await f.db.select().from(systemAdmin);
  const saved = await post(body);
  expect(saved).toMatchObject({ status: 200, data: { replayed: false, staff_id: expect.any(Number) } });
  const rows = await users();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: saved.data.staff_id, uid: 0, account: 'Store-Alpha', storeId: 7, level: 0,
    isAdmin: 1, isManager: 1, isCashier: 1, verifyStatus: 1, status: 1, isDel: 0 });
  expect(bcrypt.getRounds(rows[0].pwd)).toBe(12);
  expect(await bcrypt.compare(password, rows[0].pwd)).toBe(true);
  expect(await post(body)).toMatchObject({ status: 200, data: { replayed: true, staff_id: rows[0].id } });
  const other = crypto.randomUUID();
  expect((await post({ ...body, password: other, true_password: other })).status).toBe(409);
  expect(await users()).toEqual(rows);
  expect(await f.db.select().from(user)).toEqual([]);
  expect(await f.db.select().from(systemAdmin)).toEqual(before);
  const entries = await logs();
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ adminId: 1, method: 'POST', type: 'store_admin_reset' });
  for (const value of [rows[0].pwd, password, admin_password, body.account]) expect(JSON.stringify(entries)).not.toContain(value);
}, 15000);

it('updates only the selected credentials, preserving UID, role, cashier, history and other stores', async () => {
  await f.db.insert(staff).values([{ ...root, id: 52, uid: 27, roles: '2', loginCount: 9, addTime: 77 },
    { ...root, id: 54, storeId: 8, account: 'Other' }, { ...root, id: 55, isDel: 1, account: 'Store-Alpha' }]);
  const before = await users(), body = await form();
  expect(body.staff_id).toBe(52);
  expect((await post({ ...body, staff_id: 54 })).status).toBe(409);
  expect((await post({ ...body, staff_id: 0 })).status).toBe(409);
  expect((await post({ ...body, account: 'other' })).status).toBe(409);
  expect((await post(body, 6)).status).toBe(409);
  const otherSession = await createToken(1, 'admin', md5(pwd), env.APP_KEY, 'cinashop', Math.floor(Date.now() / 1000) - 300);
  expect((await call(path, 'POST', body, 0, { Authorization: 'Bearer ' + otherSession.token })).status).toBe(409);
  expect((await post(body, 1, prefix + 8)).status).toBe(409);
  expect(await users()).toEqual(before);
  expect((await post({ ...body, staff_id: '52' })).status).toBe(200);
  const [saved, ...other] = await users();
  expect(saved).toEqual({ ...before[0], account: 'Store-Alpha', pwd: expect.any(String) });
  expect(await bcrypt.compare(password, saved.pwd)).toBe(true);
  expect(other).toEqual(before.slice(1));
  expect((await logs()).length).toBe(1);
});

it('requires both grants, platform scope, a literal URL and fresh step-up credentials', async () => {
  const body = await form();
  for (const method of ['GET', 'HEAD', 'POST']) {
    expect(requiredAdminPermission(method, path)).toBe(grant);
    expect(requiredAdminPermission(method, prefix + ':id')).toBe(grant);
  }
  const head = await request(path, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  for (const id of [0, -1, 2, 3, 4, 5]) {
    expect((await call(path, 'GET', undefined, id)).status).not.toBe(200);
    expect((await post(body, id)).status).not.toBe(200);
  }
  for (const suffix of ['0', '07', '%37', '9', '10', '11', '12', '7?store_id=8'])
    expect((await call(prefix + suffix)).status).not.toBe(200);
  expect((await call(path, 'POST', body, 1, { 'X-Store-Id': '8' })).status).toBe(400);
  expect((await post({ ...body, admin_password: 'incorrect' })).status).toBe(400);
  for (const patch of [{ password: 'mismatch' }, { account: ' bad' }, { uid: 8 }, { staff_id: '00' }, { revision: '' },
    ...['short', '文'.repeat(25), admin_password, ' '.repeat(18)].map(value => ({ password: value, true_password: value }))])
    expect((await post({ ...body, ...patch })).status).toBe(400);
  expect((await post('{"staff_id":0,' + JSON.stringify(body).slice(1))).status).toBe(400);
  await f.db.update(systemRole).set({ rules: 'store.manage' }).where(eq(systemRole.id, 1));
  expect((await post(body)).status).not.toBe(200);
  expect(await users()).toEqual([]);
  expect(await logs()).toEqual([]);
});

it('refuses stale store or manager versions, disabled managers and ambiguous ownership', async () => {
  const initial = await form();
  await f.db.update(systemStore).set({ name: 'changed' }).where(eq(systemStore.id, 7));
  expect((await post(initial)).status).toBe(409);
  const second = await form();
  await f.db.insert(staff).values(root);
  expect((await post(second)).status).toBe(409);
  const body = await form();
  await f.db.update(staff).set({ status: 0 });
  expect((await call()).status).toBe(409);
  await f.db.update(staff).set({ status: 1, uid: 9 });
  expect((await post(body)).status).toBe(409);
  await f.db.insert(staff).values({ ...root, account: 'Another' });
  expect((await call()).status).toBe(409);
  expect(await logs()).toEqual([]);
});

it('rolls back if the journal refuses the reset', async () => {
  await f.db.insert(staff).values(root);
  const body = await form(), before = await users();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_store_reset CHECK (type <> 'store_admin_reset')");
  try {
    expect((await post(body)).status).toBe(503);
    expect(await users()).toEqual(before);
    expect(await logs()).toEqual([]);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_store_reset'); }
});

it('blocks an ordinary staff writer from assigning the new manager to a customer', async () => {
  await f.db.insert(staff).values({ ...root, id: 55 });
  const service = new AdminStaffAuthorService(f.container, env);
  const actor = { id: 3, authVersion: md5(pwd), expiresAt: Math.floor(Date.now() / 1000) + 300 };
  const list = await f.asAdmin(() => service.catalog(new URLSearchParams(), actor));
  const action: StaffAction = { operation_id: crypto.randomUUID(), actor_id: 3, operation: 'update', target_id: 55,
    payload: { ...newStaffValues(list.list[0]), uid: 42, staff_name: '员工', phone: '123456', user_selection: 'a'.repeat(64) },
    revision: list.revision, payload_hash: '' };
  action.payload_hash = staffActionHash(action);
  await expect(f.asAdmin(() => service.mutate(action, actor))).rejects.toThrow('普通店员编辑不能转移或启用门店管理员身份');
  expect((await users())[0].uid).toBe(0);
  await f.db.update(staff).set({ status: 0 });
  const disabled = await f.asAdmin(() => service.catalog(new URLSearchParams(), actor));
  const enable: StaffAction = { ...action, operation_id: crypto.randomUUID(), operation: 'status',
    payload: { status: 1 }, revision: disabled.revision };
  enable.payload_hash = staffActionHash(enable);
  await expect(f.asAdmin(() => service.mutate(enable, actor))).rejects.toThrow('普通店员编辑不能转移或启用门店管理员身份');
  expect((await users())[0].status).toBe(0);
});

it('rechecks platform authority after the write and rolls back both rows on revocation', async () => {
  const body = await form();
  await f.exec(`CREATE FUNCTION revoke_store_grant() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_role SET rules='store.manage' WHERE id=1; RETURN NEW; END $$;
    CREATE TRIGGER late_revocation AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_store_grant()`);
  try {
    expect((await post(body)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(await users()).toEqual([]);
    expect(await logs()).toEqual([]);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 1)))[0].rules).toBe(full);
  } finally { await f.exec('DROP TRIGGER late_revocation ON system_log; DROP FUNCTION revoke_store_grant()'); }
});
