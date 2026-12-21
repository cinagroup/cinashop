import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment, systemGroup, systemGroupData, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/setting/order_data', grant = 'order_images.manage';
const read = 'group_definition.view,order.view', permissions = `${read},config.manage`, full = `${permissions},${grant}`;
const alternate = full + ',product.view', division = full + ',user.view';
const fields = [{ title: 'order_status', type: 'select', name: '状态', param: '-1=>退款\r\n0=>待付款\n1=>待发货' },
  { title: 'pic', type: 'upload', name: '图片' }];
const draft = { order_status: '0', pic: '/images/new.png', sort: 3, status: 1 };
const prior = JSON.stringify({ order_status: { value: '1', type: 'select' }, pic: { value: '/old.png', type: 'upload', extra: 'PRIVATE' }, hidden: 'PRIVATE' });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network'));
  f = await adminLegacyHttp([systemGroup, systemGroupData, systemLog, systemAttachment],
    [full, alternate, division, read, permissions, grant, permissions + ',811', 'group_definition.view,order.view,' + grant]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 811, type: 1, authType: 2, access: 1, apiUrl: base, methods: 'POST', uniqueAuth: grant });
  await f.db.insert(systemGroup).values([{ id: 11, configName: 'order_details_images', fields: JSON.stringify(fields) },
    { id: 12, configName: 'other', fields: JSON.stringify(fields) }]);
  await f.db.insert(systemAttachment).values([
    { attId: 71, name: 'attachments/admin/1/banner.jpg', attDir: '/api/assets/71', attType: 'image/jpeg', imageType: 8, fileType: 1, moduleType: 1, type: 1, relationId: 0 },
    { attId: 72, name: 'attachments/supplier/77/private.jpg', attDir: '/api/assets/72', attType: 'image/jpeg', imageType: 8, fileType: 1, moduleType: 1, type: 4, relationId: 77 },
  ]);
}, 30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.delete(systemGroupData);
  await f.db.insert(systemGroupData).values([{ id: 101, gid: 11, value: prior, status: 0 }, { id: 102, gid: 12, value: prior }]);
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

type Form = { id: number; revision: string; request_id: string; rules: { field: string; value: unknown }[] };
async function call(suffix: string, method = 'GET', body?: unknown, role: string | null = full) {
  const response = await f.request(base + suffix, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; msg: string; data: Form }>();
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  return result;
}
async function form(id = 0) {
  const result = await call((id ? `/${id}/edit` : '/create') + '?gid=11');
  expect(result.status, result.msg).toBe(200);
  return Object.fromEntries(result.data.rules.map(r => [r.field, r.value]));
}
const intent = (values: Record<string, unknown>) => ({ gid: 11, request_id: values.request_id, revision: values.revision });
const state = async () => ({ rows: await f.db.select().from(systemGroupData).orderBy(systemGroupData.id), logs: await f.db.select().from(systemLog) });

it('creates, edits, toggles and deletes with actor-bound replay and no cross-group changes', async () => {
  const input = { ...await form(), ...draft };
  const created = await call('', 'POST', input);
  expect(created.status, created.msg).toBe(200);
  const id = created.data.id;
  expect((await call('', 'POST', input)).data).toMatchObject({ id, replayed: true });
  expect((await call('', 'POST', { ...input, sort: 4 })).status).toBe(409);
  expect((await call('', 'POST', input, alternate)).status).toBe(409);
  const edit = await form(id);
  expect(edit).toMatchObject(draft);
  expect((await call('/' + id, 'PUT', { ...edit, order_status: '-1', pic: '/api/assets/71' })).status).toBe(200);
  expect((await call(`/${id}/edit?gid=11`)).data.rules).toContainEqual(expect.objectContaining({ field: 'pic', value: '/api/assets/71' }));
  const hide = intent(await form(id));
  expect((await call(`/set_status/${id}/0`, 'PUT', hide)).status).toBe(200);
  expect((await call(`/set_status/${id}/0`, 'PUT', hide)).data).toMatchObject({ replayed: true });
  expect((await form(id)).status).toBe(0);
  const remove = intent(await form(id));
  expect((await call('/' + id, 'DELETE', remove)).status).toBe(200);
  expect((await call('/' + id, 'DELETE', remove)).data).toMatchObject({ replayed: true });
  const after = await state();
  expect(after.logs).toHaveLength(4);
  expect(after.rows.map(r => [r.id, r.value])).toEqual([[101, prior], [102, prior]]);
});

it('preserves unknown wrapper metadata and rejects stale forms for other actions or rows', async () => {
  const create = await form(), edit = await form(101);
  expect((await call('/101', 'PUT', { ...edit, pic: '/new.png' })).status).toBe(200);
  const after = await state();
  expect(JSON.parse(after.rows[0].value!)).toMatchObject({ hidden: 'PRIVATE', pic: { extra: 'PRIVATE', value: '/new.png' } });
  expect((await call('', 'POST', { ...create, ...draft })).status).toBe(409);
  expect((await call('/101', 'DELETE', { ...intent(edit), request_id: crypto.randomUUID() })).status).toBe(409);
  expect((await call('/102', 'DELETE', intent(await form(101)))).status).toBe(404);
  expect(await state()).toEqual(after);
});

it('rejects hidden duplicates, undefined status values, bad assets and ambiguous requests', async () => {
  const before = await state(), input = { ...await form(), ...draft };
  for (const patch of [{ order_status: 1 }, { order_status: 55 }, { status: 2 }, { sort: -1 }, { gid: 12 },
    { pic: 'javascript:alert(1)' }, { pic: '/api/assets/72' }, { pic: '/api/assets/71?signature=secret' }, { id: 102 }]) {
    expect([400, 404]).toContain((await call('', 'POST', { ...input, ...patch })).status);
  }
  expect((await call('', 'POST', JSON.stringify(input).replace('{', '{"pic":"/other.png",'))).status).toBe(400);
  expect((await call('/create?gid=12')).status).toBe(404);
  expect((await call('/create?gid=11&gid=11')).status).toBe(400);
  expect((await call('/102/edit?gid=11')).status).toBe(404);
  expect(await state()).toEqual(before);
});

it('requires explicit grants and rechecks the live account even on replay', async () => {
  const input = { ...await form(), ...draft };
  for (const role of [null, 'customer', division, read, permissions, grant, permissions + ',811', read + ',' + grant]) {
    const denied = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await call('/create?gid=11', 'GET', undefined, role)).status).toBe(denied);
    expect((await call('', 'POST', input, role)).status).toBe(denied);
  }
  expect((await call('', 'POST', input)).status).toBe(200);
  await f.db.update(systemRole).set({ rules: permissions }).where(eq(systemRole.id, 8100));
  try { expect((await call('', 'POST', input)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
  for (const [verb, suffix] of [['GET', '/101'], ['GET', '/set_status/101/1'], ['PUT', '/set_status/101/2'], ['DELETE', '/create']])
    expect(requiredAdminPermission(verb, base + suffix)).toBeNull();
});

it('rejects a changed status definition and an edit signature used for a different row', async () => {
  const input = { ...await form(), ...draft }, edit = await form(101);
  const before = await state();
  await f.db.update(systemGroup).set({ fields: JSON.stringify([...fields].reverse()) }).where(eq(systemGroup.id, 11));
  try { expect((await call('', 'POST', input)).status).toBe(409); }
  finally { await f.db.update(systemGroup).set({ fields: JSON.stringify(fields) }).where(eq(systemGroup.id, 11)); }
  expect((await call('', 'POST', { ...edit, ...draft })).status).toBe(409);
  expect(await state()).toEqual(before);
});

it('rolls back the status and journal when permission changes during audit', async () => {
  const input = intent(await form(101)), before = await state();
  await f.exec(`CREATE FUNCTION revoke_order_images() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_role SET rules='order.view' WHERE id=8100; RETURN NEW; END $$;
    CREATE TRIGGER revoke_order_images AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_order_images()`);
  try {
    expect((await call('/set_status/101/1', 'PUT', input)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER revoke_order_images ON system_log; DROP FUNCTION revoke_order_images()'); }
  expect((await call('/set_status/101/1', 'PUT', input)).status).toBe(200);
});

it('rolls back persisted rows when the audit receipt cannot be stored', async () => {
  const input = { ...await form(), ...draft }, before = await state();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT block_order_images CHECK(type <> 'order_images')");
  try {
    expect((await call('', 'POST', input)).status).toBe(500);
    expect(await state()).toEqual(before);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT block_order_images'); }
  expect((await call('', 'POST', input)).status).toBe(200);
});

it('rejects an edit form if its original status is no longer selectable', async () => {
  const narrowed = [{ ...fields[0], param: '0=>待付款' }, fields[1]];
  await f.db.update(systemGroup).set({ fields: JSON.stringify(narrowed) }).where(eq(systemGroup.id, 11));
  try { expect((await call('/101/edit?gid=11')).status).toBe(409); }
  finally { await f.db.update(systemGroup).set({ fields: JSON.stringify(fields) }).where(eq(systemGroup.id, 11)); }
});

it('rolls back a journal trigger changing the creation time of the picture being enabled', async () => {
  const input = intent(await form(101)), before = await state();
  await f.exec(`CREATE FUNCTION alter_picture_date() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_group_data SET add_time=add_time+1 WHERE id=101; RETURN NEW; END $$;
    CREATE TRIGGER alter_picture_date AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_picture_date()`);
  try {
    expect((await call('/set_status/101/1', 'PUT', input)).status).toBe(409);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER alter_picture_date ON system_log; DROP FUNCTION alter_picture_date()'); }
});
