import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type Target = 'query' | 'copy';
export async function openService(target: Target, id: string, signal: AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted || (target !== 'query' && target !== 'copy')) throw Error('无法确认开通请求');
  const type = target === 'copy' ? 1 : 0;
  const result = await getData<{ type: number; request_id: string; isOpen: boolean }>(
    request.get('/serve/open', {
      params: { type }, signal,
      headers: { 'X-Admin-Confirmed': 'onepass-open-' + target, 'Idempotency-Key': id, 'Cache-Control': 'no-store' },
      transformRequest: [(_, headers) => {
        if (signal.aborted || getToken() !== token || headers['Authori-zation'] !== 'Bearer ' + token)
          throw Error('开通请求已过期');
        return undefined;
      }],
    }));
  if (token !== getToken() || signal.aborted || result?.request_id !== id || result.type !== type || result.isOpen !== true)
    throw Error('未确认服务状态');
}
