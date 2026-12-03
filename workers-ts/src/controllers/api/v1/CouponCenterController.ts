import type { Context } from 'hono';
import type { Env, AppVariables } from '@/env';
import { authMiddleware } from '@/middleware/auth';
import { CouponCenterReadService, couponCenterId, couponCenterQuery } from '@/services/activity/CouponCenterReadService';
import { ValidateException } from '@/utils/errors';
import { jsonFail, jsonOk } from '@/utils/json';
type C = Context<{ Bindings:Env; Variables:AppVariables }>;

function service(c:C) {
  const uid=c.get('uid') ?? 0, actor=uid?{uid,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0}:undefined;
  return new CouponCenterReadService(c.get('container'),actor,async()=>{
    if (!actor) return;
    await authMiddleware({force:true})(c,async()=>{});
    if(c.get('uid')!==actor.uid || c.get('socketAuthVersion')!==actor.authVersion || c.get('socketTokenExp')!==actor.expiresAt)
      throw new ValidateException('登录状态已变化');
  });
}
async function response(c:C, work:()=>Promise<unknown>) {
  c.header('Cache-Control','private, no-store'); c.header('Pragma','no-cache'); c.header('Referrer-Policy','no-referrer');
  try {
    if(new URL(c.req.url).pathname.includes('%')) throw new ValidateException('领券中心参数无效');
    return jsonOk(c,await work());
  } catch(error) { if(error instanceof ValidateException) return jsonFail(c,error.message); throw error; }
}
export const list=(c:C)=>response(c,()=>service(c).list(couponCenterQuery(c.req.url),c.env.APP_KEY));
export const receipt=(c:C)=>response(c,()=>{
  if(new URL(c.req.url).search) throw new ValidateException('领取记录不接受查询参数');
  return service(c).receipt(couponCenterId(c.req.param('id')));
});
