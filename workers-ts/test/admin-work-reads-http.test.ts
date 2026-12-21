import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import { ADMIN_AUTHORITY_OPERATION_SQL } from '@/migrations/adminAuthorityOperation';
import { systemAdmin, systemConfig, systemLog } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { readScopedWelcomeList } from '../../view/admin-ts/src/api/welcomeScopedList';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const open = vi.hoisted(() => vi.fn());
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(),
  createContainer: () => f.session.container,
  createAdminDatabaseSession: open,
}));

const app = createApp();
const actions = '/adminapi/work/contact_action';
const welcome = '/adminapi/work/welcome';
const list = actions + '/scoped-list?page=1&limit=20';
const context = actions + '/9/decision-context';
const reservation = actions + '/reservation';
const view = 'enterprise_wechat.view', manage = 'enterprise_wechat.manage';
const detail = 'work_welcome_detail.view', reader = detail + ',' + view;
const division = reader + ',' + manage;
const roles = [reader, view, manage, detail, division];
const tokens = new Map<string, string>();
const config = { menuName: 'wechat_work_corpid', value: JSON.stringify('corp1') };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

// These SQL doubles verify the wire contract and the authenticated actor/corp
// selected by the gateways. They do not install production grants or RPCs.
const row = { id: 9, actionType: 'WELCOME_SEND', status: 'UNKNOWN', attemptCount: 1, dispatchCount: 2,
  deadlineTime: 99, lastErrorCode: 'unknown', providerCode: null, processedTime: 0, updateTime: 100 };
const observation = { version: 1, kind: 'action-context', corpId: 'corp1', actionId: 9, actionKey: 'a'.repeat(64),
  actionVersion: 1, actionType: 'WELCOME_SEND', status: 'UNKNOWN', attemptCount: 1, dispatchCount: 2, updateTime: 100,
  leaseVersion: null, observedStateHash: 'b'.repeat(64), candidateOperations: ['CONFIRM_SUCCEEDED', 'CLOSE'], authorization: 'HOLD' };
const item = { id: 7, type: 1, content: '欢迎', attachments: [], sort: 5, create_time: 1, update_time: 2, delete_time: null,
  userList: [{ welcome_id: 7, userid: 'member1', member: { userid: 'member1', name: '客服' } }], revision: 4, ownerDigest: 'c'.repeat(64) };
const listSql = `CREATE FUNCTION public.wcb_action_list_v229(corp text,q jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('version',1,'kind','action-list','authorization','HOLD','list','${JSON.stringify([row])}'::jsonb,
    'count',1,'page',1,'limit',20) WHERE corp='corp1' AND q->>'page'='1' AND q->>'limit'='20' AND q->>'status' IS DISTINCT FROM 'DEAD'
  $$;`;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemConfig, systemLog], roles);
  open.mockReturnValue(f.session);
  for (const { id, pwd } of await f.db.select().from(systemAdmin)) {
    tokens.set(roles[id - 8100], (await createToken(id, 'admin', md5(pwd), f.env.APP_KEY)).token);
  }
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8104));
  await f.db.insert(systemConfig).values(config);
  await f.exec(ADMIN_AUTHORITY_OPERATION_SQL);
  await f.exec(listSql + `
    CREATE FUNCTION public.wcb_action_context_v229(corp text, id integer) RETURNS jsonb LANGUAGE sql AS $$
      SELECT '${JSON.stringify(observation)}'::jsonb WHERE corp='corp1' AND id=9 $$;
    CREATE FUNCTION public.wcb_action_discover_v231(corp text, actor integer) RETURNS jsonb LANGUAGE sql AS $$
      SELECT jsonb_build_object('version',1,'kind','action-reservation','authorization','HOLD','reservation',null)
      WHERE corp='corp1' AND actor=8102 $$;
    CREATE FUNCTION public.wcb_welcome_list_v224(corp text, p integer, n integer, users jsonb, since text)
    RETURNS jsonb LANGUAGE sql AS $$
      SELECT jsonb_build_object('version',1,'kind','welcome-list','authorization','HOLD','list','${JSON.stringify([item])}'::jsonb,
        'count',1,'page',p,'limit',n)
      WHERE corp='corp1' AND since='' AND users IN ('[]'::jsonb,'["member1","member2"]'::jsonb) $$;
  `);
}, 30000);
afterEach(async () => {
  expect(fetch).not.toHaveBeenCalled();
  expect(await f.db.select().from(systemLog)).toEqual([]);
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function read(path: string, role: string | null, extra: Record<string, string> = {}) {
  const headers = new Headers(extra);
  if (role) headers.set('Authori-zation', 'Bearer ' + tokens.get(role));
  const r = await app.request(path, { headers }, f.env);
  expect(r.headers.get('cache-control'), path).toContain('no-store');
  const body = await r.json<{ status: number; data: { scopeKey: string } }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('serves the actual scoped list, preconditioned decision context and actor reservation', async () => {
  const result = await read(list + '&status=UNKNOWN&action_type=WELCOME_SEND', manage);
  expect(result).toMatchObject({ status: 200, data: { actorId: 8102, corpId: 'corp1', readOnly: true,
    authorization: 'HOLD', list: [row], count: 1 } });
  const headers = { 'If-Contact-Action-Context': '"' + result.data.scopeKey + '"' };
  expect(await read(context, manage, headers)).toMatchObject({ status: 200, data: { ...observation, readOnly: true } });
  expect(await read(reservation, manage)).toMatchObject({ status: 200, data: { kind: 'action-reservation', reservation: null } });
  expect((await read(context, manage)).status).toBe(400);
  expect((await read(context, manage, { 'If-Contact-Action-Context': '"stale"' })).status).toBe(400);
});

it('binds list, decision context and discovery to separate live grants and denies divisions', async () => {
  expect(requiredAdminPermission('GET', context)).toBe(manage);
  expect(requiredAdminPermission('HEAD', reservation)).toBe(manage);
  expect((await read(list, view)).status).toBe(200);
  for (const path of [list, context, reservation]) {
    expect((await read(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    if (path !== list) expect((await read(path, view)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await read(list, division)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read(reservation, division)).status).toBe(ApiErrorCode.ERR_AUTH);
  for (const path of [list + '&page=2', list + '&corp_id=corp2', reservation + '?actor=1', actions + '/09/decision-context']) {
    expect((await read(path, manage)).status, path).toBe(400);
  }
  expect((await read(list, manage, { 'X-Corp-Id': 'corp2' })).status).toBe(400);
});

const page = welcome + '/list?page=1&limit=15';
async function welcomeContext() {
  const r = await read(welcome + '/context', reader);
  expect(r.status).toBe(200);
  return { 'If-Welcome-Context': '"' + r.data.scopeKey + '"' };
}

it('matches the list before :id and preserves repeated member filters under the quoted context', async () => {
  const headers = await welcomeContext();
  for (const url of [page, page + '&userids=member1&userids=member2']) {
    expect(await read(url, reader, headers)).toMatchObject({ status: 200, data: { kind: 'welcome-list',
      count: 1, list: [item], authorization: 'HOLD', page: 1, limit: 15 } });
  }
  expect((await read(page, reader)).status).toBe(400);
  for (const role of [view, detail, division]) expect((await read(page, role, headers)).status).toBe(ApiErrorCode.ERR_AUTH);
  for (const suffix of ['&userids=', '&userids=' + 'a'.repeat(65), '&add_time=1', '&page=1', '&corp_id=corp2']) {
    expect((await read(page + suffix, reader, headers)).status).toBe(400);
  }
  expect((await read(welcome + '/list?page=0&limit=1000', reader, headers)).status).toBe(400);
});

it('round-trips the Admin list client through both Worker requests', async () => {
  const session = {};
  const result = await readScopedWelcomeList({
    currentSession: () => session,
    async request(wire, captured) {
      expect(captured).toBe(session);
      const headers = new Headers(wire.headers);
      headers.set('Authori-zation', 'Bearer ' + tokens.get(reader));
      const response = await app.request('/adminapi' + wire.path, { method: wire.method, headers }, f.env);
      return { httpStatus: response.status, headers: {}, body: await response.json() };
    },
  }, { page: 1, limit: 15, userids: ['member1', 'member2'] }, () => true);
  expect(result.list).toEqual([{ id: 7, type: 1, content: '欢迎', sort: 5, createTime: 1,
    revision: 4, members: [{ userid: 'member1', name: '客服' }] }]);
});

it('rejects observations from the previous corporation without falling back to global rows', async () => {
  const current = await read(list, manage);
  const actionHeaders = { 'If-Contact-Action-Context': '"' + current.data.scopeKey + '"' };
  const welcomeHeaders = await welcomeContext();
  const key = eq(systemConfig.menuName, config.menuName);
  await f.db.update(systemConfig).set({ value: JSON.stringify('corp2') }).where(key);
  try {
    expect((await read(context, manage, actionHeaders)).status).toBe(400);
    expect((await read(page, reader, welcomeHeaders)).status).toBe(409);
    expect((await read(list, view)).status).toBe(503);
    expect((await read(reservation, manage)).status).toBe(503);
  } finally { await f.db.update(systemConfig).set({ value: config.value }).where(key); }
});

it('stops on changed or ambiguous config, unsupported filters, missing RPCs and invalid evidence', async () => {
  const headers = await welcomeContext();
  await f.db.insert(systemConfig).values({ id: 20, menuName: 'param_filter_data', value: '"configured"' });
  try {
    expect((await read(page, reader, headers)).status).toBe(409);
    expect((await read(page, reader, await welcomeContext())).status).toBe(503);
    await f.db.insert(systemConfig).values({ id: 22, menuName: 'param_filter_type', value: '1' });
    try { expect((await read(page, reader, await welcomeContext())).status).toBe(200); }
    finally { await f.db.delete(systemConfig).where(eq(systemConfig.id, 22)); }
  } finally { await f.db.delete(systemConfig).where(eq(systemConfig.id, 20)); }
  await f.db.insert(systemConfig).values({ id: 21, ...config });
  try { expect((await read(list, view)).status).toBe(503); }
  finally { await f.db.delete(systemConfig).where(eq(systemConfig.id, 21)); }
  expect((await read(list + '&status=DEAD', view)).status).toBe(503);
  await f.exec('DROP FUNCTION public.wcb_action_list_v229(text,jsonb)');
  try { expect((await read(list, view)).status).toBe(503); }
  finally { await f.exec(listSql); }
});

it('does not mount any new write handlers', () => {
  for (const path of [reservation, reservation + '/settle', actions + '/outcome', welcome + '/reservation', welcome + '/outcome']) {
    const concrete = app.router.match('POST', path)[0].map(([[, r]]) => r).filter(r => r.method === 'POST');
    expect(concrete, path).toEqual([]);
  }
});
