import type { Context,MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { privateExactAdminWrite } from '@/middleware/private-exact-admin-write';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { deleteUnpaidRecharge } from '@/services/admin/AdminRechargeDeletion';
import { ApiErrorCode,AuthException,HttpApiException,ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid=()=>new ValidateException('未付充值单删除请求无效');
const mismatch=()=>new HttpApiException('请确认删除操作人和审批信息',412,412);
export const boundary:MiddlewareHandler<AppHonoEnv>=async(c,next)=>{
  const req=c.req.raw,h=req.headers;
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  c.header('Referrer-Policy','no-referrer');
  if (new URL(req.url).pathname==='/adminapi/finance/recharge/user_recharge')
    return c.json({status:501,msg:'充值统计不支持删除',data:null});
  const bearer=[h.get('authorization'),h.get('authori-zation')].filter(t=>t!==null);
  if (bearer.length!==1 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(bearer[0]??''))
    throw new AuthException('请使用管理员令牌',ApiErrorCode.ERR_LOGIN);
  if (!/^v1:admin:[1-9]\d{0,9}$/u.test(h.get('X-Recharge-Delete-Scope')??'')) throw mismatch();
  if (req.body!==null || (h.get('content-length')??'0')!=='0' || /[?#]/u.test(req.url)
    || ['transfer-encoding','content-encoding','x-admin-id','x-store-id','x-supplier-id','x-tenant-id','x-merchant-id',
      'x-http-method-override','x-http-method','x-method-override','x-original-method','range','X-Recharge-Refund-Scope']
      .some(key=>h.has(key))) throw invalid();
  return privateExactAdminWrite(c,next);
};

export async function remove(c:Context<AppHonoEnv>) {
  const actor=c.get('adminId'),id=Number(c.req.param('id'));
  if (!actor || actor!==c.get('socketAuthId') || actor!==c.get('adminInfo')?.id
    || c.req.header('X-Recharge-Delete-Scope')!=='v1:admin:'+actor) throw mismatch();
  const approval=c.req.header('Idempotency-Key');
  const fields=(c.req.header('X-Admin-Confirmed')??'').split(':');
  const [,,orderNo,uid,price,gift,created,channel]=fields;
  if (!approval || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(approval)
    || fields.length!==9 || !/^cz[A-Za-z0-9_-]{1,30}$/u.test(orderNo)
    || ![uid,created].every(v=>/^[1-9]\d{0,9}$/u.test(v) && Number(v)<=2147483647)
    || ![price,gift].every(v=>/^(0|[1-9]\d{0,9})\.\d{2}$/u.test(v)) || price==='0.00'
    || !['routine','weixin','weixinh5','alipay'].includes(channel)) throw invalid();
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',
    ['recharge-delete',id,orderNo,uid,price,gift,created,channel,approval].join(':'));
  const result=await deleteUnpaidRecharge(c.get('container'),{id:actor,authVersion:c.get('socketAuthVersion')??'',
    expiresAt:c.get('socketTokenExp')??0},{id,orderNo,uid:Number(uid),price,gift,created:Number(created),channel,approval});
  return jsonOk(c,result);
}
