import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { errorHandler } from '@/middleware/error';
import { user } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { promoterApplicationFixture } from './helpers/promoterApplicationFixture';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const base = 'https://admin.invalid/adminapi/agent/promoter/apply/';
const decision = 'examine/101/11/1', remove = 'del/101';
const confirmation = 'X-Confirm-Promoter-Review';

describe('explicit Admin review and soft deletion on old promoter application paths', () => {
  let f: Awaited<ReturnType<typeof promoterApplicationFixture>>;
  let app: Hono<{ Bindings: Env; Variables: AppVariables }>;
  const close = vi.fn(async () => {});
  beforeEach(async () => {
    f = await promoterApplicationFixture();
    app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', f.container); await next(); });
    app.onError(errorHandler); app.route('/adminapi', adminapiRoutes);
    openSession.mockClear().mockReturnValue({ container: f.container, close }); close.mockClear();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider I/O'));
  }, 30_000);
  afterEach(async () => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
    } finally { vi.restoreAllMocks(); await f?.close(); }
  });
  const headers = (value = '101:11:1', token = f.tokens.manager) => ({
    [confirmation]: value, Authorization: 'Bearer ' + token,
  });
  const request = async (path: string, supplied: Record<string, string>, method = 'GET', body?: string) => {
    const response = await app.request(base + path, { method, headers: supplied, body }, f.env);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return response;
  };
  const review = async (path = decision, supplied: Record<string, string> = headers()) =>
    (await request(path, supplied)).json<{ status: number; msg: string; data: unknown }>();
  const del = async (body?: unknown, token = f.tokens.manager, path = remove) =>
    (await request(path, { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      'DELETE', typeof body === 'string' ? body : JSON.stringify(body))).json<{ status: number; msg: string; data: unknown }>();

  it('never treats navigation, preload, HEAD, foreign origins or ambient credentials as approval', async () => {
    const before = await f.snapshot(), valid = headers();
    expect(await (await request(decision, valid, 'HEAD')).text()).toBe('');
    for (const supplied of [
      { Authorization: valid.Authorization }, headers('101:12:1'), headers('101:11:2'), headers('102:11:1'),
      ...Object.entries({ 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'document',
        Purpose: 'prefetch', 'Sec-Purpose': 'prefetch;prerender', 'X-Moz': 'prefetch', Origin: 'https://foreign.invalid',
        Referer: 'https://admin.invalid.foreign.invalid/', 'X-Purpose': 'preview' }).map(([key, value]) => ({ ...valid, [key]: value })),
    ] as const) expect(await review(decision, supplied)).toMatchObject({ status: 400, data: null });
    const invalidCredentials: Record<string, string>[] = [
      { [confirmation]: '101:11:1', Cookie: 'session=fixture' }, { ...valid, Authorization: f.tokens.manager },
      { ...valid, 'Authori-zation': valid.Authorization }, { ...valid, 'Sec-WebSocket-Protocol': 'cinashop-auth.' + f.tokens.manager },
    ];
    for (const supplied of invalidCredentials) expect(await review(decision, supplied)).toMatchObject({ status: ApiErrorCode.ERR_LOGIN, data: null });
    for (const actor of [f.tokens.reader, f.tokens.unrelated]) {
      expect(await review(decision, headers('101:11:1', actor))).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      expect(await del(undefined, actor)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    }
    expect(openSession).not.toHaveBeenCalled(); expect(await f.snapshot()).toEqual(before);
  });

  it('rejects malformed targets, ambiguous decisions, nonexistent applicants and stale deletion confirmations', async () => {
    const before = await f.snapshot();
    for (const path of ['examine/0/11/1','examine/101/01/1','examine/101/11/0','examine/101/11/3',
      'examine/2147483648/11/1','examine/101/2147483648/2','examine/%31%30%31/11/1','examine/101/11/%31']) {
      expect(requiredAdminPermission('GET', new URL(base + path).pathname)).toBeNull();
      expect((await review(path)).status, path).toBe(400);
    }
    for (const path of ['del/0','del/0101','del/%31%30%31','del/2147483648','del/101?uid=11'])
      expect((await del(undefined, f.tokens.manager, path)).status).toBe(400);
    expect(openSession).not.toHaveBeenCalled();
    for (const query of ['uid=12','status=2','refusal_reason=x','refusal_reason=%FF'])
      expect((await review(decision + '?' + query)).status).toBe(400);
    for (const reason of ['', '%00', 'x&refusal_reason=y', 'x'.repeat(1001), 'x'.repeat(12288)])
      expect((await review('examine/101/11/2?refusal_reason=' + reason, headers('101:11:2'))).status).toBe(400);
    expect((await review('examine/101/12/1', headers('101:12:1'))).status).toBe(404);
    expect((await review('examine/102/11/1', headers('102:11:1'))).status).toBe(404);
    const revision = await f.revision();
    for (const invalid of [{}, { revision, id: 101 }, { revision: '0'.repeat(64) }, '{"revision":null,"revision":"' + revision + '"}'])
      expect((await del(invalid)).status).toBe(400);
    const auth = { Authorization: 'Bearer ' + f.tokens.manager };
    const payload = JSON.stringify({ revision });
    for (const [name, value, body] of [
      ['Content-Length', '81', undefined], ['Transfer-Encoding', 'chunked', undefined],
      ['Content-Type', 'text/plain', payload], ['Content-Type', 'application/json', payload.padEnd(1025)],
    ] as const) {
      const response = await request(remove, { ...auth, [name]: value }, 'DELETE', body);
      expect(await response.json()).toMatchObject({ status: 400, data: null });
    }
    expect(await f.snapshot()).toEqual(before);
    await f.db.update(user).set({ status: 0 }).where(eq(user.uid, 11));
    expect((await review()).status).toBe(404);
    expect(await f.application()).toMatchObject({ status: 0, isDel: 0 });
  });

  it('applies a confirmed decision once and checks the current revision before soft deletion', async () => {
    const revision = await f.revision();
    const approved = await review(decision, { ...headers(), Origin: 'https://admin.invalid', Referer: 'https://admin.invalid/list',
      'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' });
    expect(approved).toEqual({ status: 200, msg: '审核通过', data: null });
    expect(await review()).toEqual(approved);
    expect((await review('examine/101/11/2', headers('101:11:2'))).status).toBe(400);
    expect((await del({ revision })).status).toBe(400);
    const current = await f.revision();
    expect(current).not.toBe(revision);
    expect(await del({ revision: current })).toEqual({ status: 200, msg: '删除成功', data: null });
    expect((await del({ revision: current })).status).toBe(200);
    const after = await f.snapshot();
    expect(after.applications).toMatchObject([{ id: 101, uid: 11, status: 1, isDel: 1 }]);
    expect(after.users).toMatchObject([{ uid: 11, isPromoter: 1 }, { uid: 12, isPromoter: 0 }]);
    expect(after.logs).toMatchObject([{ adminId: 2, method: 'GET', type: 'promoter_application' },
      { adminId: 2, method: 'DELETE', type: 'promoter_application' }]);
    expect(JSON.stringify(after.logs)).not.toContain('13800138000');
  });

  it.each(['', '资料不全'])('preserves the old rejection reason %j and bodyless soft deletion', async reason => {
    const path = 'examine/101/11/2' + (reason ? '?refusal_reason=' + encodeURIComponent(reason) : '');
    const auth = { 'Authori-zation': 'Bearer ' + f.tokens.manager, [confirmation]: '101:11:2' };
    expect(await review(path, auth)).toEqual({ status: 200, msg: '拒绝成功', data: null });
    expect((await review(path, auth)).status).toBe(200);
    expect((await del()).status).toBe(200);
    expect((await del()).status).toBe(200);
    const after = await f.snapshot();
    expect(after.applications[0]).toMatchObject({ status: 2, refusalReason: reason, isDel: 1 });
    expect(after.users[0].isPromoter).toBe(0); expect(after.logs).toHaveLength(2);
    if (reason) expect(JSON.stringify(after.logs)).not.toContain(reason);
  });

  it('rolls back the role change, application state and deletion if the audit insert fails', async () => {
    const before = await f.snapshot();
    await f.exec('ALTER TABLE system_log ADD CONSTRAINT reject_review_audit CHECK (false)');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await review()).toMatchObject({ status: 500, data: null });
      expect(await f.snapshot()).toEqual(before);
      expect(await del()).toMatchObject({ status: 500, data: null });
      expect(await f.snapshot()).toEqual(before);
    } finally { quiet.mockRestore(); }
  });
});
