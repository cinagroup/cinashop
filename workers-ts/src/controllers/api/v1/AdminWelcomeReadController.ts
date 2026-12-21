import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { authorizeWelcomeContext } from '@/services/work/AuthorizeWelcomeContext';
import { assertWelcomePlatformRead } from '@/services/work/WelcomePlatformRead';
import { readWelcome } from '@/services/work/EnterpriseWechatWelcomeCrudGateway';
import { observeRecoveryCorp } from '@/services/work/WelcomeOutcomeGateway';
import { discoverWelcomeReservation } from '@/services/work/WelcomeReservationGateway';
import { listWelcome } from '@/services/work/WelcomeListGateway';
import { inactiveWelcomeListFilter } from '@/services/work/WelcomePhpRequestFilter';
import { observeWelcomeAssembly } from '@/services/work/WelcomeTrustedAssembly';
import { ApiException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function request(c: C) {
  if (new URL(c.req.url).search || ['corp-id', 'x-corp-id', 'x-store-id', 'x-supplier-id', 'x-tenant-id',
    'if-match', 'idempotency-key'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('欢迎语读取不接受身份、写入或查询参数');
  return c.get('container');
}

function unavailable(error: unknown): never {
  if (error instanceof ApiException) throw error;
  let cause = error;
  for (let i = 0; i < 5 && cause && typeof cause === 'object'; i++) {
    const code = 'code' in cause ? String(cause.code) : '';
    if (code === '23514') throw new NotFoundException('找不到当前企业可用的欢迎语');
    if (['55P03', '40001', '40P01'].includes(code)) throw new HttpApiException('配置正在变更，请重新读取', 409, 409);
    cause = 'cause' in cause ? cause.cause : undefined;
  }
  // Invalid/missing RPC evidence, tenant configuration, grants and database profile
  // never fall back to a work_welcome lookup by global ID.
  throw new ServiceUnavailableException('企微欢迎语读取条件未就绪');
}

// Only discovery, list and bound detail reads are installed.
// Do not install its uncommissioned CRUD, recovery writes or dispatch routes.
export async function context(c: C) {
  const container = request(c);
  if (c.req.raw.headers.has('if-welcome-context')) throw new ValidateException('请重新获取欢迎语上下文');
  try {
    const scope = await observeWelcomeAssembly(container);
    return jsonOk(c, await authorizeWelcomeContext(c, container, scope, assertWelcomePlatformRead));
  } catch (error) { unavailable(error); }
}

export async function reservation(c: C) {
  const container = request(c);
  if (c.req.raw.headers.has('if-welcome-context')) throw new ValidateException('预留查询不接受外部上下文');
  try {
    const corp = await observeRecoveryCorp(container);
    return jsonOk(c, await discoverWelcomeReservation(c, container, corp, assertWelcomePlatformRead));
  } catch (error) { unavailable(error); }
}

export async function detail(c: C) {
  const container = request(c);
  const match = /^"([0-9a-f]{64})"$/u.exec(c.req.header('If-Welcome-Context') ?? '');
  if (!match) throw new ValidateException('缺少欢迎语配置上下文');
  try {
    const scope = await observeWelcomeAssembly(container);
    const result = await readWelcome(c, container, scope, Number(c.req.param('id')), async (tx, actor) => {
      await assertWelcomePlatformRead(tx, actor);
      if (scope.scopeKey !== match[1]) throw new HttpApiException('欢迎语配置已变化，请重新读取', 409, 409);
    });
    c.header('ETag', '"' + result.revision + '"');
    return jsonOk(c, result);
  } catch (error) { unavailable(error); }
}

export async function list(c: C) {
  const context = /^"([0-9a-f]{64})"$/u.exec(c.req.header('If-Welcome-Context') ?? '');
  if (!context) throw new ValidateException('缺少欢迎语配置上下文');
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) {
    if (!['page', 'limit', 'userids'].includes(key)) throw new ValidateException('欢迎语查询参数无效');
  }
  const positive = (key: string, max: number) => {
    const value = params.get(key);
    if (!value || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > max) {
      throw new ValidateException('欢迎语分页参数无效');
    }
    return Number(value);
  };
  const page = positive('page', 2147483647), limit = positive('limit', 100);
  const userids = params.getAll('userids');
  if (userids.some(id => !id.trim() || Array.from(id).length > 64)) {
    throw new ValidateException('欢迎语成员标识无效');
  }
  const container = c.get('container');
  try {
    const scope = await observeWelcomeAssembly(container);
    if (context[1] !== scope.scopeKey) throw new HttpApiException('欢迎语配置已变化，请重新读取', 409, 409);
    const result = await listWelcome(c, container, scope, { page, limit, userids, add_time: '' },
      inactiveWelcomeListFilter, { limitMax: 100 }, assertWelcomePlatformRead);
    return jsonOk(c, result);
  } catch (error) { unavailable(error); }
}
