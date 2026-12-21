import { createHmac } from 'node:crypto';
import type { Env } from '@/env';
import { readOnePassEnvelope } from '@/services/waybill/OnePassUsage';
import { ApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';

export type CodeAction = 'serve' | 'sms' | 'check';
type CodeEnv = Env & {
  CRMEB_ONEPASS_ACCOUNT?: string;
  CRMEB_ONEPASS_SMS_ACCOUNT?: string;
  CRMEB_ONEPASS_VERIFICATION_PHONES?: string;
};
export const mobile = /^1[3-9]\d{9}$/u;

export function codeScope(key:string,phone:string) {
  return createHmac('sha256',key).update('cinashop.onepass.code.v1\0').update(phone).digest('hex') + ':';
}

// Registration can precede application credentials. Only accept an explicitly
// configured recipient or the mobile account of this particular service.
export function checkRecipient(env: CodeEnv, action: CodeAction, phone: string) {
  const account = action === 'sms' ? env.CRMEB_ONEPASS_SMS_ACCOUNT : env.CRMEB_ONEPASS_ACCOUNT;
  const extra = env.CRMEB_ONEPASS_VERIFICATION_PHONES?.split(',') ?? [];
  if (!env.APP_KEY || extra.length > 10 || extra.some(value => !mobile.test(value)))
    throw new ServiceUnavailableException('请核对一号通验证手机号配置');
  if (account !== phone && !extra.includes(phone)) throw new ValidateException('请使用已配置的一号通验证手机号');
}

// These three endpoints are pre-login operations. Never forward an admin
// bearer, API secret, caller-controlled host, redirect or provider text.
export async function requestOnePassCode(action: CodeAction, phone: string, code?: string) {
  const base = 'https://sms.crmeb.net/api/';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const options: RequestInit = { redirect:'manual', signal:controller.signal, cache:'no-store' };
    let response: Response;
    if (action === 'sms') {
      const url = new URL('sms/captcha', base);
      url.searchParams.set('phone',phone);
      response = await fetch(url, { ...options, method:'GET' });
    } else {
      const body = new URLSearchParams({ phone });
      if (action === 'check') {
        if (!code) throw Error();
        body.set('verify_code',code);
      } else body.set('types','0');
      response = await fetch(base + (action === 'check' ? 'user/code/verify' : 'user/code'),
        { ...options, method:'POST', body });
    }
    const envelope = await readOnePassEnvelope(response,8192);
    // The user SDK returns [] when data is omitted. A successful status
    // must not conceal an explicit failure or a different recipient.
    const data = envelope.data;
    const parts = [envelope];
    if (data != null && data !== true && !(Array.isArray(data) && data.length === 0)) {
      if (typeof data !== 'object' || Array.isArray(data)) throw Error();
      const payload = data as Record<string,unknown>;
      if (Object.keys(payload).some(key => !['success','verified','phone','message'].includes(key)) ||
        ('message' in payload && (action !== 'sms' || typeof payload.message !== 'string' || !payload.message.trim()))) throw Error();
      parts.push(payload);
    }
    for (const part of parts) {
      if (('phone' in part && part.phone !== phone) || ('success' in part && part.success !== true) ||
        ('verified' in part && part.verified !== true) || 'error' in part) throw Error();
    }
    if (controller.signal.aborted) throw Error();
  } catch {
    throw new ApiException(action === 'check' ? '未通过一号通验证码校验' : '未确认发送结果，请勿立即重发',502);
  } finally { clearTimeout(timer); }
}
