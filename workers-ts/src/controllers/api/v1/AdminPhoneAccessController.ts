import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { ADMIN_LOGIN_POLICY, enforceAdminAccountBudget, enforceAdminLoginAccountLimit,
  enforceAdminLoginSourceLimit } from '@/middleware/admin-login-security';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminAuthService } from '@/services/admin/AdminAuthService';
import { AdminPhoneAccess, enabledPhoneActions, type PhoneAction } from '@/services/admin/AdminPhoneAccess';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { validateLoginRequest } from './AdminLoginCaptchaController';

type C=Context<AppHonoEnv>;
const invalid=()=>new ValidateException('手机验证请求无效');

async function handle(c:C,action:PhoneAction) {
  validateLoginRequest(c);
  await enforceAdminLoginSourceLimit(c);
  if(/[?#]/.test(c.req.url) || !enabledPhoneActions(c.env).includes(action) ||
    ['x-moz','x-purpose','range','sec-websocket-protocol'].some(h=>c.req.raw.headers.has(h))) throw invalid();
  const origin=new URL(c.req.url).origin;
  if((c.req.header('Origin')??origin)!==origin) throw invalid();
  const referrer=c.req.header('Referer');
  if(referrer!==undefined) {
    let url:URL;
    try { url=new URL(referrer); } catch { throw invalid(); }
    if(url.origin!==origin || url.username || url.password) throw invalid();
  }
  const body=await legacyWriteBody(c.req.raw,ADMIN_LOGIN_POLICY.bodyLimitBytes);
  const {phone,step}=body;
  if(typeof phone!=='string' || !/^1[3-9]\d{9}$/.test(phone)) throw invalid();
  const container=c.get('container');
  if(step==='send') {
    if(Object.keys(body).length!==2) throw invalid();
    await enforceAdminLoginAccountLimit(c,phone);
    const secure_key=crypto.randomUUID();
    const service=new AdminPhoneAccess(container,c.env,c.req.raw,action,phone,secure_key);
    c.executionCtx.waitUntil(service.deliver().catch(()=>undefined));
    return jsonOk(c,{accepted:true,secure_key,expires_in:300});
  }
  const {secure_key,code,new_pwd,conf_pwd}=body;
  if(step!=='confirm' || Object.keys(body).length!==(action==='reset'?6:4) ||
    typeof secure_key!=='string' || typeof code!=='string') throw invalid();
  await enforceAdminAccountBudget(c,phone);
  if(action==='login') {
    const auth=new AdminAuthService(container,c.env);
    return jsonOk(c,await auth.mobile(phone,secure_key,code,c.req.raw),'登录成功');
  }
  if(typeof new_pwd!=='string' || typeof conf_pwd!=='string') throw invalid();
  await new AdminPhoneAccess(container,c.env,c.req.raw,action,phone,secure_key).confirm(code,{new_pwd,conf_pwd});
  return jsonOk(c,{reset:true},'密码已重置，请重新登录');
}
export const login=(c:C)=>handle(c,'login');
export const reset=(c:C)=>handle(c,'reset');
