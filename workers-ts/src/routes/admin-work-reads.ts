import { Hono, type MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminRuntimeAuthMiddleware } from '@/middleware/admin-runtime-auth';
import { privateExactAdminRead } from '@/middleware/private-exact-admin-read';
import { registerContactActionReadRoutes } from '@/controllers/api/v1/ContactActionReadHttp';
import { list as welcomeList } from '@/controllers/api/v1/AdminWelcomeReadController';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { discoverActionReservation } from '@/services/work/ContactActionDecisionGateway';
import {
  assertLockedContactActionScope, listContactActions, observeContactActionScope,
  readContactActionContext, type ActionReadGuard,
} from '@/services/work/ContactActionReadGateway';
import {
  ApiErrorCode, ApiException, AuthException, HttpApiException, ServiceUnavailableException, ValidateException,
} from '@/utils/errors';
import { jsonOk } from '@/utils/json';

// Keep the application's read surface separate from the candidate writers,
// which also register reservation, settlement and remote decision endpoints.
export const adminWorkReadRoutes = new Hono<AppHonoEnv>();
const authenticate = adminRuntimeAuthMiddleware();
const read: MiddlewareHandler<AppHonoEnv> = (c, next) => privateExactAdminRead(c, async () => {
  const headers = c.req.raw.headers;
  const context = c.req.routePath.endsWith('/decision-context');
  const welcome = c.req.routePath === '/adminapi/work/welcome/list';
  if (['corp-id', 'x-corp-id', 'x-tenant-id', 'x-admin-id', 'x-store-id', 'x-supplier-id', 'x-division-id',
    'if-match', 'idempotency-key', 'x-http-method-override', 'x-method-override', 'x-http-method'].some(h => headers.has(h))
    || (!context && headers.has('if-contact-action-context')) || (!welcome && headers.has('if-welcome-context'))) {
    throw new ValidateException('企微查询不接受身份覆盖或无关的上下文');
  }
  await authenticate(c, next);
});

const guard: ActionReadGuard = async (tx, actor, live, scope) => {
  if (live.divisionId !== 0) throw new AuthException('无权读取平台企微动作', ApiErrorCode.ERR_AUTH);
  await assertLockedContactActionScope(tx, scope);
  await assertAdminLegacyProductReadDeadline(tx, actor);
};

async function actionRead<T>(query: () => Promise<T>): Promise<T> {
  try { return await query(); }
  catch (error) {
    if (error instanceof ApiException) throw error;
    let cause = error;
    for (let i = 0; i < 5 && cause && typeof cause === 'object'; i++) {
      const code = 'code' in cause ? String(cause.code) : '';
      if (['55P03', '40001', '40P01'].includes(code)) throw new HttpApiException('配置正在变更，请重新读取', 409, 409);
      cause = 'cause' in cause ? cause.cause : undefined;
    }
    // No fallback to a global list when the scoped database functions are unavailable.
    throw new ServiceUnavailableException('企微动作读取条件未就绪');
  }
}

registerContactActionReadRoutes(adminWorkReadRoutes, {
  adminAuth: read,
  resolveScope: c => actionRead(() => observeContactActionScope(c.get('container'))),
  list: (c, db, scope, query) => actionRead(() => listContactActions(c, db, scope, query, guard)),
  context: (c, db, scope, id) => actionRead(() => readContactActionContext(c, db, scope, id, guard)),
});
adminWorkReadRoutes.get('/work/contact_action/reservation', read, async c => {
  if (new URL(c.req.url).search) throw new ValidateException('预留查询不接受查询参数');
  return jsonOk(c, await actionRead(() => discoverActionReservation(c, c.get('container'), guard)));
});
adminWorkReadRoutes.get('/work/welcome/list', read, welcomeList);
