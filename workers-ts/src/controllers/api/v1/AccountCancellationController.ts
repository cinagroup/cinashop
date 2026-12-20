import type { Context,MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { isAllowedCorsOrigin } from '@/services/auth/TrustedAuthClient';
import { cancellationSession,cancelAccount,prepareCancellation } from '@/services/auth/AccountCancellation';
import { AuthException,RateLimitException,ServiceUnavailableException,ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C=Context<AppHonoEnv>;
const invalid=()=>new ValidateException('请在账户设置中重新核对注销请求');

export const privateResponse:MiddlewareHandler<AppHonoEnv>=async(c,next)=>{
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  c.header('Referrer-Policy','no-referrer');
  if (c.req.method==='HEAD') return c.body(null,405,{Allow:'GET'});
  const req=c.req.raw,h=req.headers,origin=h.get('origin');
  const bearer=[h.get('authorization'),h.get('authori-zation')].filter(x=>x!==null);
  if (bearer.length!==1 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(bearer[0]??''))
    throw new AuthException('请重新登录');
  if (/[?#]/u.test(req.url) || c.req.path!==(req.method==='GET'?'/api/cancel/user':'/api/cancel/user/prepare')
    || (origin!==null && origin!==new URL(req.url).origin && !isAllowedCorsOrigin(origin,c.env))
    || (h.get('sec-fetch-dest')??'empty')!=='empty' || !['cors','same-origin'].includes(h.get('sec-fetch-mode')??'cors')
    || ['sec-websocket-protocol','content-encoding','purpose','sec-purpose','x-purpose','x-moz','x-user-id','x-uid',
      'x-admin-id','x-store-id','x-tenant-id','x-supplier-id','x-original-method','x-http-method-override','x-method-override',
      'x-http-method'].some(name=>h.has(name))) throw invalid();
  await next();
};

async function limit(c:C,uid:number,action:string) {
  const decision=await Promise.resolve().then(()=>c.env.TOKEN_BUCKET.getByName('cancel-user:'+uid)
    .consumeRateLimit([{key:action,limit:5}],300)).catch(()=>null);
  if (!decision) throw new ServiceUnavailableException('账号注销暂不可用');
  if (decision.allowed!==true) throw new RateLimitException('请稍后再试',300,false);
}

export async function prepare(c:C) {
  if (c.req.header('Idempotency-Key')!==undefined || !/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(c.req.header('Content-Type')??''))
    throw invalid();
  const session=await cancellationSession(c.env,extractToken(c)!);
  if (session.uid!==c.get('uid')) throw invalid();
  await limit(c,session.uid,'verify');
  const text=await readBoundedUtf8Text(c.req.raw,512);
  let body:unknown;
  try { body=parseLevelActivationJson(text); } catch { throw invalid(); }
  if (!body || typeof body!=='object' || Object.keys(body).length!==1 || !('password' in body) ||
    typeof body.password!=='string' || !body.password || body.password.length>128) throw invalid();
  return jsonOk(c,await prepareCancellation(c.get('container'),c.env,session,body.password));
}
export async function confirm(c:C) {
  const req=c.req.raw,h=req.headers;
  const match=/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.([1-9]\d{9})\.([a-f0-9]{64})$/u
    .exec(h.get('Idempotency-Key')??'');
  if (req.method!=='GET' || req.body!==null || h.has('transfer-encoding') || (h.get('content-length')??'0')!=='0'
    || h.get('X-Requested-With')!=='confirm-account-cancellation' || !match) throw invalid();
  const session=await cancellationSession(c.env,extractToken(c)!);
  await limit(c,session.uid,'confirm');
  return jsonOk(c,await cancelAccount(c.get('container'),c.env,session,
    {key:match[1],until:Number(match[2]),revision:match[3]}),'注销成功');
}
