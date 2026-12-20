import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const grant = 'route_directory.view';
const methods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']);
type Registration = { method: string; path: string; handler: unknown };

function query(request: Request) {
  const invalid = () => new ValidateException('路由地址查询参数无效');
  if (['x-admin-id', 'x-tenant-id', 'x-store-id', 'x-user-id', 'x-division-id', 'x-supplier-id',
    'x-merchant-id', 'x-original-method', 'x-http-method', 'x-http-method-override', 'x-method-override']
    .some(key => request.headers.has(key))) throw invalid();
  const params = new URL(request.url).searchParams;
  const allowed = new Set(['method', 'keyword', 'page', 'limit']);
  for (const key of params.keys()) if (!allowed.delete(key)) throw invalid();
  const method = params.get('method'), keyword = params.get('keyword') ?? '';
  const page = params.get('page') ?? '1', limit = params.get('limit') ?? '20';
  if ((method !== null && !methods.has(method)) || !/^[a-zA-Z0-9_:/.-]{0,120}$/u.test(keyword)
    || !/^[1-9]\d{0,4}$/u.test(page) || !/^(?:[1-9]\d?|100)$/u.test(limit)) throw invalid();
  return { method, keyword: keyword.toLowerCase(), start: (Number(page) - 1) * Number(limit), limit: Number(limit) };
}

// Hono has one registration per middleware. Keep only the templates guarded
// by this router's own admin middleware. Never dispatch a listed operation.
export function createAdminRouteDirectory(routes: () => readonly Registration[], auth: MiddlewareHandler<AppHonoEnv>) {
  function registered() {
    const entries = new Map<string, { method: string; path: string; permission: string }>();
    for (const row of routes()) {
      if (row.handler !== auth || !methods.has(row.method) || !/^\/[a-zA-Z0-9_:/.-]+$/u.test(row.path)) continue;
      const path = '/adminapi' + row.path;
      const permission = requiredAdminPermission(row.method, path);
      if (permission) entries.set(path + ' ' + row.method, { method: row.method, path, permission });
    }
    return [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, value]) => value);
  }

  // Build after startup, when Hono has finished registering its routes.
  // The shared index never contains account data or a permission decision.
  let index: ReturnType<typeof registered> | undefined;
  async function list(c: Context<AppHonoEnv>) {
    const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
      expiresAt: c.get('socketTokenExp') ?? 0 };
    if (!actor.id || actor.id !== c.get('socketAuthId') || actor.id !== c.get('adminInfo')?.id)
      throw new AuthException('请重新登录');
    const { method, keyword, start, limit } = query(c.req.raw);
    const data = await adminReadSnapshot(c.get('container'), async ({ db }) => {
      const live = await loadAdminAuthorityReadActor(db, actor, grant);
      if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !live.keys.has('legacy_runtime.view'))))
        throw new AuthException('无权查看后台路由地址', ApiErrorCode.ERR_AUTH);
      const rows = (index ??= registered()).filter(row => (live.level === 0 || hasAdminPermission(live.keys, row.permission))
        && (!method || method === row.method) && row.path.toLowerCase().includes(keyword));
      await assertAdminLegacyProductReadDeadline(db, actor);
      return { count: rows.length, list: rows.slice(start, start + limit).map(({ method, path }) => ({ method, path })) };
    });
    return jsonOk(c, data);
  }
  return { list };
}
