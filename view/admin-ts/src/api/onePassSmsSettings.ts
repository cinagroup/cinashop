import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type SmsAction = 'open' | 'sign';
type Receipt = { request_id: string; status: 1; sign_status: 0 | 1 };
type Verification = { phone: string; code: string };

export async function changeSmsSettings(kind: SmsAction, sign: string, id: string, check: boolean,
  verification: Verification | undefined, signal: AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted || (kind !== 'open' && kind !== 'sign') ||
    (kind === 'sign' && !check) !== !!verification) throw Error('请核对申请参数');
  const headers = { 'X-Admin-Confirmed': 'sms-' + kind + (check ? '-check' : ''),
    'Idempotency-Key': id, 'Cache-Control': 'no-store' };
  const config = { headers, signal, transformRequest: [(_: unknown, outgoing: Record<string, unknown>) => {
    if (signal.aborted || token !== getToken() || outgoing['Authori-zation'] !== 'Bearer ' + token)
      throw Error('登录已过期');
    if (kind === 'open') return undefined;
    outgoing['Content-Type'] = 'application/json';
    return JSON.stringify(verification ? { sign, phone: verification.phone, code: verification.code } : { sign });
  }] };
  const result = await getData<Receipt>(kind === 'open'
    ? request.get('/serve/sms/open', { ...config, params: { sign } })
    : request.put('/serve/sms/sign', undefined, config));
  if (signal.aborted || token !== getToken() || result?.request_id !== id ||
    result.status !== 1 || ![0, 1].includes(result.sign_status)) throw Error('未核实签名状态');
  return result.sign_status;
}
