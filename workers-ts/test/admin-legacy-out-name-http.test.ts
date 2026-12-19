import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { outAccount, outInterface, systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/system_out/interface/', target = root + 'edit_name';
const grant = 'external_interface_name.manage', manage = 'external_api.manage', full = grant + ',' + manage;
const other = full + ',user.view';
const denied = [full + ',order.manage', manage, manage + ',external_account.manage', grant,
  'external_api.view,' + grant, manage + ',9101', 'config.manage'];
const child = { id: 21, pid: 20, name: '商品列表', type: 1, method: 'GET', url: '/product/list',
  describe: '分页', requestParams: '[{"name":"page"}]', requestExample: '{"secret":"PRIVATE"}' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([outInterface,outAccount,systemLog], [full,other,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values({ id: 9101, type: 1, authType: 2, access: 1,
    methods: 'PUT', apiUrl: target.slice(10), uniqueAuth: grant });
  await f.db.insert(outAccount).values({ id: 1, appid: 'test', rules: '[21]', appsecret: 'PRIVATE' });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  await f.db.delete(outInterface); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id,8100));
  await f.db.insert(outInterface).values([{ id: 20, name: '商品' }, child,
    { ...child, id: 22, name: '分类', url: '/category/list' },
    { ...child, id: 23, name: '孤立', pid: 99 },
    { ...child, id: 24, name: '失效', isDel: 1 },
    { ...child, id: 25, name: '远程', url: 'https://example.invalid/PRIVATE' },
    { ...child, id: 26, name: '认证', url: '/get_token' }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { catalog: await f.db.select().from(outInterface).orderBy(outInterface.id),
    accounts: await f.db.select().from(outAccount), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function read(id = 21, role = full) {
  const res = await f.request(root+'info/'+id,role);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
  return { ...body, tag: res.headers.get('etag') };
}
const request = (id = 21) => ({ id, name: '新目录名称', request_id: crypto.randomUUID() });
async function rename(input: unknown, version: string | null, role: string | null = full, headers: Record<string,string> = {}) {
  const res = await f.request(target,role,'PUT',typeof input === 'string' ? input : JSON.stringify(input),
    version === null ? headers : { ...headers, 'If-Match': version });
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|out_interface|UPDATE |SELECT /);
  return body;
}
it('reserves edit tags and writes for an explicitly authorized platform operator', async () => {
  expect(requiredAdminPermission('PUT',target)).toBe(grant);
  for (const method of ['GET','HEAD','POST','DELETE']) expect(requiredAdminPermission(method,target)).toBeNull();
  const before = await snapshot(), { tag } = await read(), input = request();
  expect(tag).toMatch(/^"[a-f0-9]{64}"$/);
  for (const role of denied) {
    expect((await read(21,role)).tag,role).toBeNull();
    expect((await rename(input,tag,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await rename(input,tag,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await rename(input,tag,other)).status).toBe(409);
  expect((await f.request(target.replace('/adminapi/','/api/admin/'),full,'PUT','{}')).status).toBe(404);
  const modern = await f.request(target.replace('/setting/','/'),full,'PUT','{}');
  expect((await modern.json<{status:number}>()).status).toBe(501);
  expect(await snapshot()).toEqual(before);
});
it.each([20,21])('changes just the display name at %i with exact retries and no credential, rule or route changes', async id => {
  const before = await snapshot(), { tag } = await read(id), input = request(id);
  expect(await rename(input,tag)).toMatchObject({ status: 200, data: { ...input, replayed: false } });
  expect((await read(id)).data).toMatchObject({ id, name: input.name, title: input.name });
  expect((await rename(input,tag)).data).toMatchObject({ replayed: true });
  expect((await rename({ ...input,name:'变更' },tag)).status).toBe(409);
  expect((await rename(request(id),tag)).status).toBe(409);
  const after = await snapshot();
  expect(after.catalog).toEqual(before.catalog.map(row => row.id === id ? { ...row, name: input.name } : row));
  expect(after.accounts).toEqual(before.accounts);
  expect(after.logs).toHaveLength(1);
  expect(JSON.stringify(after.logs)).not.toMatch(/PRIVATE|新目录名称/);
  await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id,8100));
  expect((await rename(input,tag)).status).toBe(ApiErrorCode.ERR_AUTH);
});
it('rejects ambiguous identities, stale parent and document revisions, inactive and unrecognized leaves', async () => {
  const { tag } = await read();
  for (const id of [23,24,25,26]) {
    expect((await read(id)).tag).toBeNull();
    expect((await rename(request(id),tag)).status).toBe(id===24?404:409);
  }
  expect((await rename(request(22),tag)).status).toBe(409);
  expect((await rename({ ...request(),name:'分类' },tag)).status).toBe(409);
  await f.db.update(outInterface).set({ name:'商品管理' }).where(eq(outInterface.id,20));
  expect((await rename(request(),tag)).status).toBe(409);
  const fresh = await read();
  await f.db.update(outInterface).set({ requestExample:'PRIVATE-changed' }).where(eq(outInterface.id,21));
  expect((await rename(request(),fresh.tag)).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(0);
});
it('rejects unsafe labels, overposting and malformed inputs', async () => {
  const before = await snapshot(), { tag } = await read(), input = request();
  for (const patch of [{ id:'21' },{ id:0 },{ url:'/order' },{ type:1 },{ method:'GET' },{ name:'' },{ name:'a'.repeat(256) },
    { name:'<script>' },{ name:'密钥' },{ name:'token' },{ name:' 目录' },{ request_id:'xxx' }])
    expect((await rename({ ...input,...patch },tag)).status).toBe(400);
  for (const version of [null,'*','"bad"']) expect((await rename(input,version)).status).toBe(400);
  expect((await rename(input,tag,full,{ 'X-Store-Id':'11' })).status).toBe(400);
  expect((await rename('{"id":2,'+JSON.stringify(input).slice(1),tag)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});
it.each(['DELETE FROM system_log', "UPDATE system_role SET rules='external_api.manage' WHERE id=8100",
  "UPDATE out_interface SET url='/order/list' WHERE id=21", "UPDATE out_interface SET request_example='changed' WHERE id=21",
])('rolls back the catalog and audit after %s', async sql => {
  const before = await snapshot(), { tag } = await read();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await rename(request(),tag)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});
it('changes the display column using only a restricted synthetic writer', async () => {
  await f.exec(`CREATE ROLE name_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,out_interface TO name_writer;
    GRANT UPDATE ON system_admin,system_role TO name_writer;
    GRANT INSERT ON system_log TO name_writer;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO name_writer`);
  const { tag } = await read(), input = request();
  async function change() {
    await f.exec('SET ROLE name_writer');
    try { return await rename(input,tag); }
    finally { await f.exec('RESET ROLE'); }
  }
  expect((await change()).status).toBe(503);
  await f.exec('GRANT UPDATE(name) ON out_interface TO name_writer');
  expect((await change()).status).toBe(200);
});
