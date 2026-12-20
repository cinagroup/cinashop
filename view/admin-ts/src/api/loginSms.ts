import request, { getData } from "@/utils/request";
import type { AdminLoginResult } from "@/types/admin";

interface PasswordChallenge { phone: string; secure_key: string }
export async function sendLoginSms(account: string, pwd: string, signal: AbortSignal, proof?: string) {
  const headers = proof ? { "X-Login-Captcha": proof } : undefined;
  const result = await getData<PasswordChallenge>(request.post("/login/secure", { account, pwd }, { headers, signal }));
  if (!/^1[3-9]\d\*{4}\d{4}$/.test(result?.phone) ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(result?.secure_key))
    throw Error("登录验证失败");
  const sent = await getData<{sent: boolean; expires_in: number}>(request.post("/verify", { account, secure_key: result.secure_key }, { signal }));
  if (sent?.sent !== true || !Number.isInteger(sent.expires_in) || sent.expires_in <= 0 || sent.expires_in > 300)
    throw Error("短信发送失败");
  return { account, phone: result.phone, secure_key: result.secure_key };
}

export function completeLoginSms(account: string, secure_key: string, code: string, signal: AbortSignal): Promise<AdminLoginResult> {
  return getData(request.post("/login", { account, secure_key, code }, { signal }));
}

export type PhoneMode="login"|"reset";
function phoneRequest<T>(action:PhoneMode,body:Record<string,string>,signal:AbortSignal,proof?:string) {
  const options={signal,headers:proof?{"X-Login-Captcha":proof}:undefined};
  return action==="login"
    ? getData<T>(request.post("/mobile_login",body,options))
    : getData<T>(request.post("/reset_pwd",body,options));
}
export async function requestPhoneCode(action:PhoneMode,phone:string,proof:string,signal:AbortSignal) {
  const result=await phoneRequest<{accepted:boolean;secure_key:string;expires_in:number}>(action,{step:"send",phone},signal,proof);
  if(result?.accepted!==true || result.expires_in!==300 ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(result.secure_key))
    throw Error("请重新申请验证码");
  return {action,account:phone,phone:phone.slice(0,3)+"****"+phone.slice(7),secure_key:result.secure_key};
}
export async function confirmPhoneLogin(phone:string,secure_key:string,code:string,signal:AbortSignal) {
  const result=await phoneRequest<AdminLoginResult>("login",{step:"confirm",phone,secure_key,code},signal);
  if(!result?.token || !result.user_info?.id || !Number.isSafeInteger(result.expires_time) ||
    result.expires_time<=Date.now()/1000 || !Array.isArray(result.unique_auth) || !Array.isArray(result.menus))
    throw Error("登录结果无效，请重新验证");
  return result;
}
export async function resetPhonePassword(phone:string,secure_key:string,code:string,new_pwd:string,conf_pwd:string,signal:AbortSignal) {
  const result=await phoneRequest<{reset:boolean}>("reset",{step:"confirm",phone,secure_key,code,new_pwd,conf_pwd},signal);
  if(result?.reset!==true) throw Error("请核对重置结果后重新登录");
}
