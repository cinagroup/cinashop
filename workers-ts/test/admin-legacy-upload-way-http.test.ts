import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const manage = 'attachment.manage', view = 'attachment.view', other = 'config.manage,product.manage', numeric = '1900040991';
const base = '/adminapi/file/set/way_data/', get = '/adminapi/file/get/way_data', header = 'X-Admin-Confirmed';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Upload preferences must never fetch objects'));
  f = await adminLegacyHttp([systemLog], [manage, view, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({
    id: Number(numeric), apiUrl: base + ':is_way', methods: 'GET', type: 1, access: 1, authType: 2,
  });
  await f.db.update(systemAdmin).set({ isWay: 2, phone: 'SECRET-OTHER' }).where(eq(systemAdmin.id, 8101));
}, 30000);
beforeEach(async () => {
  session.mockClear();
  f.session.close.mockClear();
  await f.exec('TRUNCATE system_log RESTART IDENTITY');
  await f.db.update(systemAdmin).set({ isWay: 0, phone: 'SECRET-SELF' }).where(eq(systemAdmin.id, 8100));
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function snapshot() {
  return {
    admins: await f.db.select().from(systemAdmin).orderBy(asc(systemAdmin.id)),
    logs: await f.db.select().from(systemLog).orderBy(asc(systemLog.id)),
  };
}
async function save(raw = '1', role: string | null = manage, confirm = 'upload-way:1', extra: Record<string, string> = {}) {
  const response = await f.request(base + raw, role, 'GET', undefined, confirm ? { [header]: confirm, ...extra } : extra);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const body = await response.json<{ status: number; data: unknown; msg: string }>();
  expect(response.status).toBe(body.status === 409 ? 409 : 200);
  expect(JSON.stringify(body)).not.toContain('SECRET-');
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('requires management on this exact Admin GET without promoting a legacy menu or mounting customer and supplier paths', async () => {
  const before = await snapshot();
  for (const raw of [':is_way', '0', '1', '2']) expect(requiredAdminPermission('GET', base + raw)).toBe(manage);
  for (const raw of ['01', '3', '%31', '1/extra']) expect(requiredAdminPermission('GET', base + raw)).toBeNull();
  for (const verb of ['POST', 'HEAD', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, base + '1')).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(manage);
  for (const role of [view, other, numeric]) expect((await save('1', role)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await save('1', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await save('1', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const prefix of ['/api/admin', '/supplierapi'])
    expect((await f.request(prefix + '/file/set/way_data/1', manage, 'GET', undefined, { [header]: 'upload-way:1' })).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it('blocks accidental visits, malformed choices, foreign origins, prefetch and target overrides before creating a session', async () => {
  const before = await snapshot();
  for (const raw of ['-1', '3', '01', '1.0', '%31', '1?is_way=2', '1?id=8101', '1?admin_id=8101', '1?bad=%ff'])
    expect((await save(raw)).status, raw).toBe(400);
  for (const wrong of ['', '1', 'upload-way:0', 'upload-way:1, upload-way:1', 'logout-current-admin'])
    expect((await save('1', manage, wrong)).status, wrong).toBe(400);
  for (const [key, value] of Object.entries({
    'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site',
    'Sec-Purpose': 'prefetch;prerender', Purpose: 'prefetch', Origin: 'https://foreign.invalid', Referer: 'https://foreign.invalid/',
    'Transfer-Encoding': 'chunked', 'Content-Length': '1', 'X-Admin-Operation-Id': crypto.randomUUID(), 'X-Admin-Revision': '1',
  })) expect((await save('1', manage, 'upload-way:1', { [key]: value })).status, key).toBe(400);
  const head = await f.request(base + '1', manage, 'HEAD', undefined, { [header]: 'upload-way:1' });
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect(session).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});

it('writes only the actor preference, returns the existing projection and skips duplicate writes and audits', async () => {
  const before = await snapshot();
  for (const way of [1, 2, 0]) {
    const result = await save(String(way), manage, 'upload-way:' + way);
    expect(result).toEqual({ status: 200, msg: '保存成功', data: {
      is_way: way, upload_file_size_max: 10240, upload_type: '1', storage_type: '8', binding: 'ASSETS_BUCKET',
    } });
    expect(await (await f.request(get, manage)).json()).toMatchObject({ status: 200, data: result.data });
    const after = await snapshot();
    expect(after.admins).toEqual([{ ...before.admins[0], isWay: way }, ...before.admins.slice(1)]);
    expect(after.logs.at(-1)).toMatchObject({
      adminId: 8100, method: 'GET', path: base + way, type: 'attachment', action: 'upload-way:' + way,
    });
    expect(JSON.stringify(after.logs)).not.toContain('SECRET-');
    expect(await save(String(way), manage, 'upload-way:' + way)).toEqual(result);
    expect(await snapshot()).toEqual(after);
  }
  expect((await snapshot()).logs).toHaveLength(3);
});

it('rechecks the current platform identity and role even after the request was admitted', async () => {
  const before = await snapshot(), db = f.session.container.db, run = db.transaction.bind(db);
  for (const revoke of ['grant', 'owner']) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      if (revoke === 'grant') await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
      else await f.db.update(systemAdmin).set({ relationId: 70 }).where(eq(systemAdmin.id, 8100));
      return run(callback);
    });
    try {
      expect((await save()).status).toBe(revoke === 'grant' ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_BANNED);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
      await f.db.update(systemAdmin).set({ relationId: 0 }).where(eq(systemAdmin.id, 8100));
    }
    expect(await snapshot()).toEqual(before);
  }
});

it('rejects damaged history and rolls back when auditing or the final read-back fails', async () => {
  await f.db.update(systemAdmin).set({ isWay: 7 }).where(eq(systemAdmin.id, 8100));
  const corrupt = await snapshot();
  expect((await save()).status).toBe(409);
  expect(await snapshot()).toEqual(corrupt);
  await f.db.update(systemAdmin).set({ isWay: 0 }).where(eq(systemAdmin.id, 8100));
  const before = await snapshot();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT refuse_way CHECK(type <> 'attachment')");
  try {
    expect(await save()).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT refuse_way'); }
  await f.exec('CREATE FUNCTION alter_way() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE system_admin SET is_way=2 WHERE id=8100; RETURN NEW; END $$');
  await f.exec('CREATE TRIGGER alter_way AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_way()');
  try {
    expect((await save()).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  } finally {
    await f.exec('DROP TRIGGER alter_way ON system_log');
    await f.exec('DROP FUNCTION alter_way()');
  }
});
