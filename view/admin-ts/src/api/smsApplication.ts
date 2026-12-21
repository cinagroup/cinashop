import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type SmsApplication = { title: string; content: string; type: 1 | 2 | 3 };
type Receipt = { request_id: string; submitted: true };

export async function applySmsTemplate(route: 'notification' | 'service', draft: SmsApplication,
  id: string, signal: AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted) throw Error('请重新登录');
  const config = {
    signal, headers: { 'Idempotency-Key': id },
    transformRequest: [(body: SmsApplication, headers: Record<string, unknown>) => {
      if (signal.aborted || token !== getToken() || headers['Authori-zation'] !== 'Bearer ' + token)
        throw Error('登录已过期');
      headers['Content-Type'] = 'application/json';
      return JSON.stringify({ title: body.title, content: body.content, type: body.type });
    }],
  };
  const result = await getData<Receipt>(route === 'notification'
    ? request.post('/notify/sms/temp', draft, config)
    : request.post('/serve/sms/apply', draft, config));
  if (signal.aborted || token !== getToken() || result?.request_id !== id || result.submitted !== true)
    throw Error('申请回执无效');
}
