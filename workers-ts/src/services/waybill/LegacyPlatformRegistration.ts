import type { Env } from '@/env';
import { checkRecipient, mobile } from '@/services/notification/OnePassVerification';
import { ApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { readOnePassEnvelope } from './OnePassUsage';

type RegistrationEnv = Env & {
  CRMEB_ONEPASS_ACCOUNT?:string;
  CRMEB_ONEPASS_REGISTRATION_PASSWORD_DIGEST?:string;
  CRMEB_ONEPASS_LEGACY_LOGIN_SECRET?:string;
};

export function platformRegistrationConfig(env:RegistrationEnv,input:Record<string,unknown>) {
  const phone=env.CRMEB_ONEPASS_ACCOUNT, password=env.CRMEB_ONEPASS_REGISTRATION_PASSWORD_DIGEST;
  if (!phone || !mobile.test(phone) || !password || !/^[a-f0-9]{32}$/u.test(password) ||
    password===env.CRMEB_ONEPASS_LEGACY_LOGIN_SECRET || password===env.CRMEB_ONEPASS_SECRET_KEY)
    throw new ServiceUnavailableException('请核对一号通平台注册配置');
  checkRecipient(env,'serve',phone);
  // The original platform controller assigns the phone as the account.
  if (input.phone!==phone || input.account!==phone) throw new ValidateException('请使用预配置的平台注册手机号');
  return {account:phone,phone,password};
}

export async function registerPlatform(config:ReturnType<typeof platformRegistrationConfig>,code:string) {
  const abort=new AbortController(), timer=setTimeout(()=>abort.abort(),8000);
  try {
    const response=await fetch('https://sms.crmeb.net/api/user/register',{
      method:'POST',body:new URLSearchParams({...config,verify_code:code}),
      cache:'no-store',redirect:'manual',signal:abort.signal,
    });
    const result=await readOnePassEnvelope(response,16384);
    const data=result.data, parts=[result];
    // The legacy controller tests the SDK result itself for success. Empty
    // data and success envelopes carrying a negative result do not qualify.
    if (data!==true && data!==1) {
      if (!data || typeof data!=='object' || Array.isArray(data)) throw Error();
      const row=data as Record<string,unknown>;
      if (row.success!==true && row.registered!==true && row.account!==config.account) throw Error();
      parts.push(row);
    }
    for(const row of parts) {
      if (Object.keys(row).some(key=>!['account','phone','status','msg','message','success','registered',
        ...(row===result?['data']:[])].includes(key)) ||
        ('account' in row && row.account!==config.account) || ('phone' in row && row.phone!==config.phone) ||
        ('success' in row && row.success!==true) || ('registered' in row && row.registered!==true) ||
        ('status' in row && row.status!==200) || abort.signal.aborted) throw Error();
    }
  } catch {throw new ApiException('一号通注册结果未确认，请核对原请求',502);}
  finally {clearTimeout(timer);}
}
