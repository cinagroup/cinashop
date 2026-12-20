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
