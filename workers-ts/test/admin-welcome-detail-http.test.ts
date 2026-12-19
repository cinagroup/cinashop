import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ADMIN_AUTHORITY_OPERATION_SQL } from '@/migrations/adminAuthorityOperation';
import { systemAdmin, systemConfig, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createWelcomeCrudClient } from '../../view/admin-ts/src/utils/welcomeCrudProtocol';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const root = '/adminapi/work/welcome';
const grant = 'work_welcome_detail.view', view = 'enterprise_wechat.view', manage = 'enterprise_wechat.manage';
const editor = grant + ',' + manage, reader = grant + ',' + view;
const division = editor + ',product.view', merchant = editor + ',order.view';
const denied = [division, merchant, grant, view, manage, '9150', manage + ',9150', view + ',9151', 'work_history.view'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const config = { menuName: 'wechat_work_corpid', value: JSON.stringify('corp1') };
const detail = { version: 1, kind: 'welcome', welcomeId: 7, revision: 4, ownerDigest: 'a'.repeat(64),
  data: { type: 1, content: '欢迎', attachments: [{ type: 'link' }], userids: ['member1'], sort: 5 }, authorization: 'HOLD' };
// Isolated RPC doubles exercise the SQL call boundary, not the PG16 owner/profile installation.
const readSql = `CREATE FUNCTION public.wcb_welcome_read_v220(p_welcome integer, p_corp text)
 RETURNS jsonb LANGUAGE plpgsql AS $$
 DECLARE result jsonb;
 BEGIN
 SELECT receipt INTO result FROM fixture_welcome WHERE id=p_welcome AND corp=p_corp AND NOT deleted;
 IF NOT FOUND THEN RAISE EXCEPTION 'PRIVATE' USING ERRCODE='23514'; END IF;
 RETURN result;
 END $$;`;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemConfig, systemLog], [editor, ...denied, reader]);
  open.mockReturnValue(f.session);
  await f.exec(ADMIN_AUTHORITY_OPERATION_SQL);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 8102));
  const menu = { methods: 'GET', authType: 2, type: 1, access: 1, apiUrl: 'work/welcome/:id' };
  await f.db.insert(systemMenus).values([{ ...menu, id: 9150 }, { ...menu, id: 9151, uniqueAuth: grant }]);
  await f.db.insert(systemConfig).values(config);
  await f.exec(`CREATE TABLE fixture_welcome(id integer PRIMARY KEY, corp text, deleted boolean, receipt jsonb);
    INSERT INTO fixture_welcome VALUES (7,'corp1',false,'${JSON.stringify(detail)}'),
      (8,'corp2',false,'{}'),(9,'corp1',true,'{}');
    INSERT INTO fixture_welcome SELECT 10,corp,false,receipt FROM fixture_welcome WHERE id=7;
    INSERT INTO fixture_welcome SELECT 11,corp,false,receipt || '{"welcomeId":11,"authorization":"SEND"}'
      FROM fixture_welcome WHERE id=7;
    ${readSql}
    CREATE TABLE fixture_pending(actor integer, corp text, pending jsonb);
    CREATE FUNCTION public.wcb_welcome_discover_v227(p_corp text,p_actor integer) RETURNS jsonb LANGUAGE sql AS $$
      SELECT jsonb_build_object('version',1,'kind','welcome-reservation','authorization','HOLD',
        'reservation',(SELECT pending FROM fixture_pending WHERE actor=p_actor AND corp=p_corp))
    $$;`);
}, 30000);
afterEach(async () => {
  expect(fetch).not.toHaveBeenCalled();
  expect(await f.db.select().from(systemLog)).toEqual([]);
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function read(id: string, role: string | null = editor, headers?: Record<string, string>) {
  const r = await f.request(root + '/' + id, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const body = await r.json<{ status: number; data: { scopeKey: string } }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|synthetic-|system_admin|SELECT |password/i);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
async function context(role = editor) {
  const result = await read('context', role);
  expect(result).toMatchObject({ status: 200, data: { kind: 'welcome-context', version: 2, authorization: 'HOLD',
    corpId: 'corp1', scopeKey: expect.stringMatching(/^[0-9a-f]{64}$/) } });
  return { 'If-Welcome-Context': '"' + result.data.scopeKey + '"' };
}
it('requires both current platform grants with no numeric menu inheritance and leaves writes closed', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  // Preserve the existing relative menu's basic view only. Neither token grants detail.
  expect(requiredAdminPermission('GET', 'work/welcome/:id')).toBe(view);
  expect(await permissions.resolveManyRulePermissionKeys(['9150', '9151'])).toEqual([[view], []]);
  const bound = await context();
  for (const id of ['7', 'context', 'reservation']) {
    expect(requiredAdminPermission('GET', root + '/' + id)).toBe(grant);
    for (const role of [null, 'customer', ...denied]) {
      const expected = role === null ? ApiErrorCode.ERR_LOGIN :
        role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      const headers = id === '7' ? bound : undefined;
      expect((await read(id, role, headers)).status, id + ':' + role).toBe(expected);
    }
  }
  for (const verb of ['PUT', 'DELETE']) {
    expect(requiredAdminPermission(verb, root + '/7')).toBe(manage);
    const response = await f.request(root + '/7', editor, verb);
    expect(await response.json()).toMatchObject({ status: 501, data: { runtime_status: 'not_migrated_requires_idempotent_outbox' } });
  }
  expect((await read('7', reader, await context(reader))).data).toEqual(detail);
  expect((await read('reservation', reader)).status).toBe(ApiErrorCode.ERR_AUTH);
});

function client() {
  const session = {}, paths: string[] = [];
  const unexpected = (): never => { throw Error('unexpected write'); };
  const reserve = vi.fn(async () => {});
  const protocol = createWelcomeCrudClient({
    currentSession: () => session, newRequestId: unexpected, newOwnerNonce: () => crypto.randomUUID(), fingerprint: unexpected,
    pendingStore: { exclusive: fn => fn(), load: async () => null, reserve, completeMatching: unexpected,
      reconcileConfirmed: unexpected, clearVoided: unexpected, assertMatch: unexpected, listHistory: unexpected },
    async request(wire, captured) {
      expect(captured).toBe(session);
      expect(wire.method).toBe('GET');
      paths.push(wire.path);
      const r = await f.request('/adminapi' + wire.path, editor, wire.method, wire.body, { ...wire.headers });
      expect(r.headers.get('cache-control')).toBe('private, no-store');
      return { httpStatus: r.status, headers: { etag: r.headers.get('etag') ?? undefined }, body: JSON.parse(await r.text()) };
    },
  });
  return { protocol, paths, reserve };
}
it('round-trips trusted context, operator discovery, detail and ETag through the actual editor protocol', async () => {
  const { protocol, paths, reserve } = client();
  await protocol.loadContext();
  expect(await protocol.loadDetail(7)).toEqual(detail);
  expect(paths).toEqual(['/work/welcome/context', '/work/welcome/reservation', '/work/welcome/7']);
  expect(reserve).not.toHaveBeenCalled();
});

it('rejects overrides, stale contexts, deleted or foreign IDs, malformed receipts and unavailable RPCs', async () => {
  const headers = await context();
  for (const id of ['0', '07', '-1', '%37', '2147483648', '7?corp_id=corp2', 'context', 'reservation'])
    expect((await read(id, editor, headers)).status, id).toBe(400);
  for (const input of [undefined, { ...headers, 'X-Corp-Id': 'corp2' }, { ...headers, 'If-Match': '"4"' }])
    expect((await read('7', editor, input)).status).toBe(400);
  for (const id of ['8', '9', '12']) expect((await read(id, editor, headers)).status).toBe(404);
  for (const id of ['10', '11']) expect((await read(id, editor, headers)).status).toBe(503);
  await f.db.insert(systemConfig).values({ id: 60, menuName: 'param_filter_type', value: '1' });
  try { expect((await read('7', editor, headers)).status).toBe(409); }
  finally { await f.db.delete(systemConfig).where(eq(systemConfig.id, 60)); }
  await f.db.insert(systemConfig).values({ id: 61, ...config });
  try { expect((await read('context')).status).toBe(503); }
  finally { await f.db.delete(systemConfig).where(eq(systemConfig.id, 61)); }
  await f.exec('DROP FUNCTION public.wcb_welcome_read_v220(integer,text)');
  try { expect((await read('7', editor, headers)).status).toBe(503); }
  finally { await f.exec(readSql); }
});

it('blocks the client on outstanding intent and refuses mismatched reservation evidence', async () => {
  const pending = { actorId: 8100, corpId: 'corp1', operation: 'update', welcomeId: 7, expectedRevision: 4,
    state: 'reserved', requestId: crypto.randomUUID(), fingerprint: 'a'.repeat(64) };
  await f.exec(`INSERT INTO fixture_pending VALUES(8100,'corp1','${JSON.stringify(pending)}')`);
  try {
    const { protocol, paths, reserve } = client();
    await protocol.loadContext();
    expect(reserve).toHaveBeenCalledOnce();
    await expect(protocol.loadDetail(7)).rejects.toThrow();
    expect(paths).toEqual(['/work/welcome/context', '/work/welcome/reservation']);
    await f.exec(`UPDATE fixture_pending SET pending=pending || '{"actorId":8101}'`);
    expect((await read('reservation')).status).toBe(503);
  } finally { await f.exec('DELETE FROM fixture_pending'); }
});
