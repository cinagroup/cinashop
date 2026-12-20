import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { reviewLiveGoods } from '@/services/admin/AdminLiveGoodsReview';
import type { LiveReview } from '@/services/wechat/WechatLiveReview';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function target(c: Context<AppHonoEnv>, operation: LiveReview['operation']): LiveReview {
  const requestId = c.req.header('Idempotency-Key') ?? '';
  const parts = (c.req.header('X-Admin-Confirmed') ?? '').split(':');
  const [id,goodsId,auditId] = [c.req.param('id'),parts[3],parts[4]].map(Number);
  const url = new URL(c.req.url);
  assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',
    () => ['live-review',operation,id,goodsId,auditId,operation === 'audit' ? 0 : 1,requestId].join(':'));
  if (url.pathname !== '/adminapi/live/goods/'+operation+'/'+id || /[?#]/.test(url.href)
    || ![id,goodsId,auditId].every(n=>Number.isSafeInteger(n) && n > 0 && n <= 2147483647)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)
    || ['x-store-id','x-tenant-id','x-merchant-id','x-supplier-id','x-admin-id','content-encoding',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','range']
      .some(key=>c.req.raw.headers.has(key))) throw new ValidateException('请确认直播商品及当前审核单');
  return {id,goodsId,auditId,requestId,operation};
}

function confirm(operation: LiveReview['operation']): MiddlewareHandler<AppHonoEnv> {
  return async (c,next)=>{
    c.header('Cache-Control','private, no-store');
    c.header('Pragma','no-cache');
    c.header('Referrer-Policy','no-referrer');
    if (c.req.raw.method !== 'GET') {
      c.header('Allow','GET');
      return c.body(null,405);
    }
    target(c,operation);
    await next();
  };
}

function handle(operation: LiveReview['operation']) {
  return async (c: Context<AppHonoEnv>)=>{
    const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
    return jsonOk(c,await reviewLiveGoods(c.get('container'),c.env,actor,target(c,operation)));
  };
}

export const confirmAudit = confirm('audit');
export const confirmWithdrawal = confirm('resestAudit');
export const audit = handle('audit');
export const withdraw = handle('resestAudit');
