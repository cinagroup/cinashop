import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Selection = { id: string; user_ids: string };
export type Preview = { request_id: string; plan: string; recipients: number;
  article: { id: number; title: string; description: string; image: string; url: string } };
export type Receipt = { request_id: string; total: number; accepted: number;
  state: 'accepted' | 'pending' | 'rejected' | 'unknown' };
type Step = { mode: 'preview'; body: Selection } | { mode: 'send'; body: Selection & { plan: string; index: number } }
  | { mode: 'check'; body: Record<string, never> };

export async function newsPush(id: string, signal: AbortSignal, step: Step) {
  const token = getToken();
  if (!token || signal.aborted) throw Error('登录已过期');
  const headers = { 'Idempotency-Key': id, 'X-Admin-Confirmed': 'wechat-push-' + step.mode,
    'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
  const options = { headers, signal, transformRequest: [(_: unknown, outgoing: Record<string, unknown>) => {
    if (signal.aborted || token !== getToken() || outgoing['Authori-zation'] !== 'Bearer ' + token) throw Error('登录已过期');
    return JSON.stringify(step.body);
  }] };
  const result = await getData<Preview | Receipt>(request.post('/app/wechat/push', undefined, options));
  const failed = () => Error('推送结果未确认');
  if (signal.aborted || token !== getToken() || result?.request_id !== id) throw failed();
  if (step.mode === 'preview') {
    if (!('plan' in result) || !/^\d{10}\.[a-f0-9]{64}$/u.test(result.plan) ||
        result.recipients !== step.body.user_ids.split(',').length || !result.article?.title ||
        !result.article.url || !result.article.image) throw failed();
  } else if (!('state' in result) || !['pending', 'accepted', 'unknown', 'rejected'].includes(result.state) ||
      !Number.isInteger(result.total) || result.total < 1 || result.total > 100 || !Number.isInteger(result.accepted) ||
      result.accepted < 0 || result.accepted > result.total || (result.state !== 'accepted' && result.accepted === result.total) ||
      (step.mode === 'send' && (result.state !== 'accepted' || result.accepted !== step.body.index + 1 ||
        result.total !== step.body.user_ids.split(',').length))) throw failed();
  return result;
}
