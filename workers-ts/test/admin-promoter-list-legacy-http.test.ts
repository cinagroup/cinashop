import { drizzle } from 'drizzle-orm/pg-proxy';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { adminapiRoutes } from '@/routes/adminapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5, type TokenType } from '@/utils/jwt';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(),
  createAdminDatabaseSession: openSession,
}));

const base = '/adminapi/agent/promoter/apply';
const path = base + '/list';
const current = '/adminapi/promoter/apply/list';
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const account = {
  id: 17, account: 'fixture', realName: '', roles: '11', level: 1, pwd: crypto.randomUUID(),
  adminType: 1, status: 1, isDel: 0, relationId: 0, divisionId: 0,
};

function fixture(rules = 'distribution.view', overrides: Partial<typeof account> = {}) {
  const get = vi.fn(async () => ({ ...account, ...overrides }));
  const db = drizzle(async sql => {
    expect(sql).toContain('from "system_role"');
    return { rows: [[11, rules]] };
  });
  const statements: string[] = [];
  const reads: { sql: string; params: unknown[] }[] = [];
  const tx = drizzle(async (sql, params, method) => {
    if (method === 'execute') {
      statements.push(sql);
      return { rows: [] };
    }
    expect(sql).toContain('from "promoter_apply"');
    reads.push({ sql, params });
    if (sql.startsWith('select count(*)')) return { rows: [[5]] };
    if (params.at(-1) === 10_000) return { rows: [] };
    const status = sql.includes('"status" =') ? params[1] : 2;
    return { rows: [[73, 42, '测试%_\\', '合成用户', '00000', status, 1, 61, '需补充', 0, '33']] };
  });
  const transaction = vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => run(tx));
  const close = vi.fn(async () => {});
  openSession.mockReset().mockReturnValue({ container: { db: { transaction } }, close });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', { db, systemAdminDao: { get } } as unknown as Container);
    await next();
  });
  app.route('/adminapi', adminapiRoutes);
  app.onError(errorHandler);

  async function request(url = path, method = 'GET', type: TokenType | null = 'admin', issuedAt?: number) {
    const headers = new Headers();
    if (type) {
      const { token } = await createToken(account.id, type, md5(account.pwd), env.APP_KEY, 'cinashop', issuedAt);
      headers.set('Authori-zation', `Bearer ${token}`);
    }
    return app.request(url, { method, headers }, env);
  }
  return { request, get, statements, reads, transaction, close };
}

function checkPrivate(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
}

async function envelope(response: Response) {
  checkPrivate(response);
  return response.json();
}

describe('legacy Admin promoter application list', () => {
  it('matches the current DTO, binds literal search terms and counts the same read-only snapshot', async () => {
    const f = fixture();
    const query = '?page=3&limit=2&status=2&keyword=' + encodeURIComponent('  测试%_\\  ');
    const result = await envelope(await f.request(path + query));
    expect(result).toEqual({ status: 200, msg: 'ok', data: { count: 5, page: 3, limit: 2, list: [{
      id: 73, uid: 42, nickname: '测试%_\\', real_name: '合成用户', phone: '00000', status: 2,
      add_time: '1970-01-01 00:00:01', status_time: '1970-01-01 00:01:01', refusal_reason: '需补充',
      revision: expect.stringMatching(/^[a-f0-9]{64}$/),
    }] } });
    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.statements).toEqual(['SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY',
      expect.stringContaining('statement_timeout')]);
    expect(f.reads).toHaveLength(2);
    const [list, count] = f.reads;
    const pattern = '%测试\\%\\_\\\\%';
    expect(count.params).toEqual([0, 2, pattern, pattern, pattern, pattern]);
    expect(list.params).toEqual([...count.params, 2, 4]);
    expect(list.sql.split(' where ')[1].split(' order by ')[0]).toBe(count.sql.split(' where ')[1]);
    expect(list.sql).toContain('"is_del" = $1');
    expect(list.sql).toContain('"status" = $2');
    expect(list.sql).toMatch(/CAST\(.*"uid" AS TEXT\) ILIKE .*"nickname" ilike .*"real_name" ilike .*"phone" ilike /i);
    expect(list.sql).toContain('order by "promoter_apply"."id" desc limit $7 offset $8');
    expect(await envelope(await f.request(current + query))).toEqual(result);
  });

  it.each(['0', '1', '2', 'all', ''])('binds status "%s" and defaults to page 1 of 15', async status => {
    const f = fixture();
    const filtered = status !== '' && status !== 'all';
    expect(await envelope(await f.request(path + '?status=' + status))).toMatchObject({
      status: 200, data: { page: 1, limit: 15, list: [{ status: filtered ? Number(status) : 2 }] },
    });
    expect(f.reads[1].params).toEqual(filtered ? [0, Number(status)] : [0]);
    expect(f.reads[0].params).toEqual([...f.reads[1].params, 15]);
  });

  it('allows the maximum offset, page size and keyword length for a manager', async () => {
    const f = fixture('distribution.manage');
    const url = path + '?page=101&limit=100&keyword=' + encodeURIComponent('🌱'.repeat(100));
    expect(await envelope(await f.request(url))).toMatchObject({
      status: 200, data: { page: 101, limit: 100, count: 5, list: [] },
    });
    expect(f.reads[0].params.slice(-2)).toEqual([100, 10_000]);
  });

  it('rejects duplicate, unsupported or out-of-range parameters before business reads', async () => {
    const f = fixture();
    for (const query of ['page=0', 'page=01', 'page=1e2', 'limit=0', 'limit=101', 'page=102&limit=100',
      'status=3', 'status=01', 'status[]=1', 'uid=42', 'page=1&page=1', 'limit=1&limit=2',
      'status=0&status=1', 'keyword=a&keyword=b', 'keyword=%00', 'keyword=%0A', 'keyword=' + '字'.repeat(101)]) {
      expect(await envelope(await f.request(path + '?' + query)), query).toMatchObject({ status: 400, data: null });
    }
    expect(f.transaction).not.toHaveBeenCalled();
    expect(f.reads).toHaveLength(0);
  });

  it('requires distribution.view on both GET and HEAD and omits the HEAD body', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe('distribution.view');
    for (const [grant, calls] of [['distribution.view', 1], ['division.view', 0]] as const) {
      const f = fixture(grant);
      const response = await f.request(path, 'HEAD');
      checkPrivate(response);
      expect(await response.text()).toBe('');
      expect(openSession).toHaveBeenCalledTimes(calls);
      expect(f.transaction).toHaveBeenCalledTimes(calls);
      expect(f.reads).toHaveLength(calls * 2);
    }
  });

  it('rejects missing, expired or non-Admin tokens before account lookup', async () => {
    const f = fixture();
    for (const [type, status, issuedAt] of [[null, ApiErrorCode.ERR_LOGIN, undefined],
      ['admin', ApiErrorCode.ERR_EXPIRED, 1], ['api', ApiErrorCode.ERR_BANNED, undefined],
      ['supplier', ApiErrorCode.ERR_BANNED, undefined], ['kefu', ApiErrorCode.ERR_BANNED, undefined]] as const) {
      expect(await envelope(await f.request(path, 'GET', type, issuedAt))).toMatchObject({ status, data: null });
    }
    expect(f.get).not.toHaveBeenCalled();
    expect(openSession).not.toHaveBeenCalled();
    expect(f.reads).toHaveLength(0);
  });

  it('keeps disabled, deleted, non-platform and unrelated accounts outside the Admin session', async () => {
    for (const patch of [{ status: 0 }, { isDel: 1 }, { adminType: 2 }, { pwd: crypto.randomUUID() }]) {
      const f = fixture('distribution.view', patch);
      const status = 'pwd' in patch ? ApiErrorCode.ERR_EXPIRED : ApiErrorCode.ERR_BANNED;
      expect(await envelope(await f.request())).toMatchObject({ status, data: null });
      expect(openSession).not.toHaveBeenCalled();
    }
    for (const rules of ['', 'division.view', 'agent_level.manage', 'agent_agreement.view', 'product.view']) {
      const f = fixture(rules);
      expect(await envelope(await f.request())).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      expect(openSession).not.toHaveBeenCalled();
      expect(f.reads).toHaveLength(0);
    }
  });

  it('blocks unconfirmed review before Admin I/O and keeps unsupported methods unregistered', async () => {
    const f = fixture('distribution.manage');
    expect(await envelope(await f.request(base + '/examine/73/42/1'))).toMatchObject({ status: 400, data: null });
    for (const [method, suffix] of [['POST', '/examine/73/42/2'],
      ['GET', '/del/73'], ['GET', '/list/73'], ['POST', '/list'], ['DELETE', '/list']]) {
      expect(requiredAdminPermission(method, base + suffix)).toBeNull();
      expect(await (await f.request(base + suffix, method)).json()).toMatchObject({ status: 501, data: null });
    }
    expect(f.get).not.toHaveBeenCalled();
    expect(openSession).not.toHaveBeenCalled();
    const reader = fixture('distribution.view');
    expect(await envelope(await reader.request(base + '/del/73', 'DELETE'))).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect(openSession).not.toHaveBeenCalled();
  });
});
