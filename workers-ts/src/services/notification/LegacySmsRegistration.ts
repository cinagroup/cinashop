import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { ApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { checkRecipient, mobile } from './OnePassVerification';
import type { ConnectionEnv } from './SmsConnection';

type RegistrationEnv = ConnectionEnv & {
  CRMEB_LEGACY_SMS_REGISTRATION_PASSWORD_DIGEST?:string;
  CRMEB_LEGACY_SMS_REGISTRATION_ORIGIN?:string;
  CRMEB_LEGACY_SMS_REGISTRATION_PHONE?:string;
};

export function registrationConfig(env:RegistrationEnv, input:Record<string,unknown>) {
  const account = env.CRMEB_LEGACY_SMS_ACCOUNT, password = env.CRMEB_LEGACY_SMS_REGISTRATION_PASSWORD_DIGEST;
  const phone = env.CRMEB_LEGACY_SMS_REGISTRATION_PHONE, url = env.CRMEB_LEGACY_SMS_REGISTRATION_ORIGIN;
  if (!account || !/^[A-Za-z0-9_.@-]{5,64}$/u.test(account) || !password || !/^[0-9a-f]{32}$/u.test(password) ||
    password===env.CRMEB_LEGACY_SMS_WIRE_TOKEN || !phone || !mobile.test(phone) || !url || url.length>253 ||
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u.test(url))
    throw new ServiceUnavailableException('请核对短信注册配置');
  checkRecipient(env,'sms',phone);
  const {sign} = input;
  if (input.account!==account || input.url!==url || input.phone!==phone || typeof sign!=='string' ||
    !/^(?=.*[a-zA-Z\p{Script=Han}])[a-zA-Z0-9\p{Script=Han}]{1,8}$/u.test(sign))
    throw new ValidateException('请核对短信注册账号、域名、手机号和签名');
  return {account,phone,url,sign,password};
}

export async function registerLegacySms(config:ReturnType<typeof registrationConfig>,code:string) {
  const abort = new AbortController(), timer = setTimeout(()=>abort.abort(),8000);
  try {
    const body = new FormData();
    for (const [field,value] of Object.entries({...config,code})) body.set(field,value);
    const response = await fetch('https://sms.crmeb.net/api/sms/register',{
      method:'POST',body,cache:'no-store',redirect:'manual',signal:abort.signal,
    });
    const result = await readOnePassEnvelope(response,16384);
    const parts = [result], data = result.data;
    if (data!=null && data!==true && !(Array.isArray(data) && !data.length)) {
      if (typeof data!=='object' || Array.isArray(data)) throw Error();
      parts.push(data as Record<string,unknown>);
    }
    for (const part of parts) {
      if (Object.keys(part).some(key=>!['status','success','account','phone','url','sign','registered','msg','message',
        ...(part===result?['data']:[])].includes(key)) || ('status' in part && part.status!==200) ||
        ('success' in part && part.success!==true) || ('registered' in part && part.registered!==true) ||
        ['account','phone','url','sign'].some(k=>k in part && part[k]!==config[k as keyof typeof config])) throw Error();
    }
    if (abort.signal.aborted) throw Error();
  } catch { throw new ApiException('短信注册结果未确认，请核对原请求',502); }
  finally {clearTimeout(timer);}
}
