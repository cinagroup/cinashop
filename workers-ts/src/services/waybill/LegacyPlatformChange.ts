import type { Env } from '@/env';
import { checkRecipient, mobile } from '@/services/notification/OnePassVerification';
import { ApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { readOnePassEnvelope } from './OnePassUsage';
import { legacyAccountEnabled, withVerifiedLegacyAccount } from './LegacyPlatformAccount';

export type Change = 'password'|'phone';
type Settings = Env & {
  CRMEB_ONEPASS_ACCOUNT?:string;
  CRMEB_ONEPASS_LEGACY_LOGIN_SECRET?:string;
  CRMEB_ONEPASS_BOUND_PHONE?:string;
  CRMEB_ONEPASS_NEXT_PHONE?:string;
  CRMEB_ONEPASS_NEXT_PASSWORD_DIGEST?:string;
  CRMEB_ONEPASS_REGISTRATION_PASSWORD_DIGEST?:string;
};
export function changeConfig(env:Settings,kind:Change,account:string,phone:string) {
  const current=env.CRMEB_ONEPASS_BOUND_PHONE;
  const target=kind==='phone'?env.CRMEB_ONEPASS_NEXT_PHONE:current;
  const password=kind==='password'?env.CRMEB_ONEPASS_NEXT_PASSWORD_DIGEST:undefined;
  if (!legacyAccountEnabled(env) || !env.APP_KEY || !current || !mobile.test(current) || !target || !mobile.test(target) ||
    (kind==='phone' && target===current) || (kind==='password' && (!password || !/^[0-9a-f]{32}$/u.test(password) ||
      password===env.CRMEB_ONEPASS_LEGACY_LOGIN_SECRET || password===env.CRMEB_ONEPASS_REGISTRATION_PASSWORD_DIGEST)))
    throw new ServiceUnavailableException('请核对平台账号变更配置');
  if (account!==env.CRMEB_ONEPASS_ACCOUNT || phone!==target) throw new ValidateException('请使用预配置的账号和验证手机号');
  checkRecipient(env,'serve',phone);
  return {account,current,phone,password};
}

export async function changeLegacyAccount(env:Settings,kind:Change,config:ReturnType<typeof changeConfig>,code:string,
  authorize:()=>Promise<number>,claim:()=>Promise<void>) {
  const {account,phone,current,password}=config;
  return withVerifiedLegacyAccount(env,authorize,account,async ({profile,token,signal})=>{
    if (profile.phone!==current) throw new ValidateException('请核对当前绑定手机号');
    if (signal.aborted) throw new ApiException('平台账号核对超时',502);
    const body=new URLSearchParams({account,phone,verify_code:code});
    if (password) body.set('password',password);
    const headers:Record<string,string>=kind==='phone'?{Authorization:'Bearer-'+token}:{};
    await claim();
    try {
      if (signal.aborted) throw Error();
      const endpoint=kind==='phone'?'modify/phone':'modify';
      const response=await fetch('https://sms.crmeb.net/api/user/'+endpoint,{
        method:'POST',body,headers,signal,redirect:'manual',cache:'no-store',
      });
      const result=await readOnePassEnvelope(response,16384);
      const parts=[result], data=result.data;
      if (data!=null && data!==true && !(Array.isArray(data) && !data.length)) {
        if (typeof data!=='object' || Array.isArray(data)) throw Error();
        parts.push(data as Record<string,unknown>);
      }
      for (const row of parts) {
        if (Object.keys(row).some(key=>!['account','phone','status','msg','message','success','updated',
          ...(row===result?['data']:[])].includes(key)) || ('account' in row && row.account!==account) ||
          ('phone' in row && row.phone!==phone) || ('success' in row && row.success!==true) ||
          ('updated' in row && row.updated!==true) || ('status' in row && row.status!==200) || signal.aborted) throw Error();
      }
    } catch { throw new ApiException('未核实平台账号变更结果，请核对原请求',502); }
  });
}
