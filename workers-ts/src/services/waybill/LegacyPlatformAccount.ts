import { createHmac } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { readOnePassEnvelope } from './OnePassUsage';
import { projectOnePassAccount } from './OnePassAccount';

type Settings = Env & { CRMEB_ONEPASS_ACCOUNT?:string; CRMEB_ONEPASS_LEGACY_LOGIN_SECRET?:string };
export const platformLoginType = 'onepass_login';

// Never downgrade a v2 request after a failed authentication. Enable the old
// protocol solely for sites provisioned with the dedicated account secret.
export const legacyAccountEnabled = (env:Settings) =>
  !!env.CRMEB_ONEPASS_LEGACY_LOGIN_SECRET && env.CRMEB_ONEPASS_ACCESS_KEY===undefined && env.CRMEB_ONEPASS_SECRET_KEY===undefined;
function credentials(env:Settings) {
  const account=env.CRMEB_ONEPASS_ACCOUNT, secret=env.CRMEB_ONEPASS_LEGACY_LOGIN_SECRET;
  if (!env.APP_KEY || !legacyAccountEnabled(env) || !account || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(account) ||
    !secret || !/^[a-f0-9]{32}$/u.test(secret))
    throw new ServiceUnavailableException('请核对旧一号通平台登录配置');
  return {account,secret};
}
export function loginBinding(env:Settings, actor:number, path:string) {
  const {account,secret}=credentials(env);
  return createHmac('sha256',env.APP_KEY).update('cinashop.onepass.login.v1\0')
    .update(JSON.stringify([account,secret,actor,path])).digest('hex');
}

export async function loginRevision(db:DbClient,env:Settings,required:boolean) {
  const [last]=await db.select().from(systemLog).where(eq(systemLog.type,platformLoginType)).orderBy(desc(systemLog.id)).limit(1);
  // An ambiguous external change fences login until independently reconciled.
  if (last?.action.startsWith('pending:')) throw new HttpApiException('平台账号变更待核对',409,409);
  if (required && (!last || !last.adminId || last.merchantId || last.storeId || last.method!=='POST' ||
    !/^\/onepass\/login\/[a-f0-9-]{36}$/u.test(last.path) || last.action!==loginBinding(env,last.adminId,last.path)))
    throw new HttpApiException('请先登录旧一号通平台账号',412,412);
  return last?.id??0;
}

export function readLegacyPlatform(env:Settings, authorize:()=>Promise<unknown>, expected?:string) {
  return withVerifiedLegacyAccount(env,authorize,expected,async ({result})=>result);
}

export async function withVerifiedLegacyAccount<T>(env:Settings, authorize:()=>Promise<unknown>, expected:string|undefined,
  run:(session:{result:ReturnType<typeof projectOnePassAccount>;profile:Record<string,unknown>;token:string;signal:AbortSignal})=>Promise<T>) {
  const before=await authorize();
  const {account,secret}=credentials(env);
  if (expected!==undefined && expected!==account) throw new ValidateException('请使用预配置的平台账号');
  const recheck=async()=>{
    if (before!==await authorize()) throw new HttpApiException('平台账号登录状态已变化',409,409);
  };
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),12000);
  const bad=()=>new ApiException('旧一号通平台账号核验未通过',502);
  async function request(path:'login'|'info', form:URLSearchParams, token?:string) {
    try {
      const response=await fetch('https://sms.crmeb.net/api/user/'+path,{method:'POST',body:form,
        headers:token?{Authorization:'Bearer-'+token}:{},cache:'no-store',redirect:'manual',signal:controller.signal});
      const envelope=await readOnePassEnvelope(response,16384);
      if (!envelope.data || typeof envelope.data!=='object' || Array.isArray(envelope.data) || controller.signal.aborted) throw bad();
      const data=envelope.data as Record<string,unknown>;
      for (const row of [envelope,data]) {
        if (('account' in row && row.account!==account) || ('success' in row && row.success!==true) ||
          'access_key' in row || 'error' in row) throw bad();
      }
      return data;
    } catch {throw bad();}
  }
  try {
    const login=await request('login',new URLSearchParams({account,secret}));
    const token=login.access_token;
    if (typeof token!=='string' || !/^[!-~]{1,2000}$/u.test(token) || token===secret) throw bad();
    await recheck();
    const profile=await request('info',new URLSearchParams(),token);
    if (profile.account!==account) throw bad();
    const result=projectOnePassAccount(profile,account,undefined);
    const serialized=JSON.stringify(result);
    if ([account,secret,token].some(value=>serialized.includes(JSON.stringify(value).slice(1,-1)))) throw bad();
    await recheck();
    return await run({result,profile,token,signal:controller.signal});
  } finally {clearTimeout(timer);}
}
