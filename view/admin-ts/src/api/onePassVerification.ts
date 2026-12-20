import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type Channel = 'serve' | 'sms';
type Receipt = { request_id: string; sent?: true; verified?: true };
type Action = { kind: Channel } | { kind: 'check'; challenge: string; code: string };

export async function onePassCode(phone: string, action: Action, id: string, signal: AbortSignal) {
  const token = getToken(), kind = action.kind;
  if (!token || signal.aborted) throw Error('登录已过期');
  const body = JSON.stringify(action.kind === 'check' ? { phone, verify_code: action.code } : { phone });
  const headers = { 'X-Admin-Confirmed': 'onepass-code-' + kind, 'Idempotency-Key': id,
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    ...(action.kind === 'check' ? { 'X-Admin-Challenge': action.challenge } : {}) };
  const options = { headers, signal, transformRequest: [(_: unknown, outgoing: Record<string, unknown>) => {
    if (signal.aborted || token !== getToken() || outgoing['Authori-zation'] !== 'Bearer ' + token)
      throw Error('登录已过期');
    return body;
  }] };
  const result = await getData<Receipt>(kind === 'serve'
    ? request.post('/serve/captcha', undefined, options)
    : kind === 'sms'
      ? request.post('/notify/sms/captcha', undefined, options)
      : request.post('/serve/checkCode', undefined, options));
  if (signal.aborted || token !== getToken() || result?.request_id !== id ||
    (kind === 'check' ? result.verified !== true : result.sent !== true)) throw Error('验证码操作未确认');
}
