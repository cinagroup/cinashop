import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody, privateExactAdminWrite } from '@/middleware/private-exact-admin-write';
import { legacyRechargeRefundAccess } from '@/services/admin/AdminLegacyRechargeRefund';
import { captureAdminRechargeRefundActor } from '@/services/admin/AdminRechargeRefundActor';
import { executeAdminRechargeRefund } from '@/services/admin/AdminRechargeRefundExecutionService';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { rechargeRefundId } from '@/services/payment/RechargeRefundMoney';
import { captureRechargeRefundRequest } from '@/services/payment/RechargeRefundRequest';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const invalid = () => new ValidateException('充值退款请求无效');
const scopeError = () => new HttpApiException('请核对充值退款操作身份并保留原申请', 412, 412);

// The dynamic PUT must not turn the existing statistics path into an ID.
export const exactSubmit: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  if (new URL(c.req.url).pathname === '/adminapi/finance/recharge/user_recharge') {
    c.header('Cache-Control','private, no-store');
    return c.json({status:501,msg:'充值统计不支持修改',data:null});
  }
  return privateExactAdminWrite(c, next);
};

export const boundary: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Referrer-Policy', 'no-referrer');
  const h = c.req.raw.headers, url = new URL(c.req.url);
  const tokens = [h.get('Authorization'),h.get('Authori-zation')].filter(value => value !== null);
  if (tokens.length !== 1 || !/^Bearer [a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/u.test(tokens[0] ?? ''))
    throw new AuthException('请使用管理员令牌', ApiErrorCode.ERR_LOGIN);
  if (!/^v1:admin:[1-9]\d{0,9}$/u.test(h.get('X-Recharge-Refund-Scope') ?? '')) throw scopeError();
  if (url.search || !['GET','PUT'].includes(c.req.method)
    || ['x-admin-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-http-method-override',
      'x-method-override','x-original-method','x-http-method','purpose','sec-purpose','x-purpose','x-moz',
      'sec-websocket-protocol','content-encoding','range'].some(key => h.has(key))
    || (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' || (h.get('origin') ?? url.origin) !== url.origin) throw invalid();
  if (h.has('referer')) {
    try {
      const source = new URL(h.get('referer')!);
      if (source.origin !== url.origin || source.username || source.password) throw invalid();
    } catch { throw invalid(); }
  }
  if (c.req.method === 'GET' && (h.has('Idempotency-Key') || h.has('X-Admin-Confirmed'))) throw invalid();
  await next();
};

function identity(c: C) {
  const id = c.get('adminId');
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id
    || c.req.header('X-Recharge-Refund-Scope') !== `v1:admin:${id}`) throw scopeError();
  return captureAdminRechargeRefundActor({id,legacyPlatform:true,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0});
}

export async function form(c: C) {
  const actor = identity(c), id = rechargeRefundId(Number(c.req.param('id')));
  return jsonOk(c, await legacyRechargeRefundAccess(c.get('container'),actor,id));
}

export async function submit(c: C) {
  const actor = identity(c), id = rechargeRefundId(Number(c.req.param('id')));
  const key = normalizeOutRequestKey(c.req.header('Idempotency-Key'));
  const request = captureRechargeRefundRequest(await legacyWriteBody(c.req.raw,4096));
  if (id !== request.rechargeId || c.req.header('X-Admin-Confirmed') !==
    `recharge-refund:${id}:${key}:${request.recoverGift ? 'recover' : 'retain'}:${request.quoteFingerprint}`) throw invalid();
  const container = c.get('container');
  await legacyRechargeRefundAccess(container, actor);
  return jsonOk(c, await executeAdminRechargeRefund(container,c.env,actor,id,key,request));
}
