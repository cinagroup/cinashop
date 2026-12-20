import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type Sender = Record<'com' | 'temp_id' | 'siid' | 'to_name' | 'to_tel' | 'to_address', string>;
type Receipt = { request_id: string; committed: boolean; cache_status: 'cleared' | 'pending' };

export async function setupExpress(sender: Sender, id: string, signal: AbortSignal) {
  const token = getToken(), body = JSON.stringify(sender);
  if (!token || signal.aborted) throw Error('登录已过期');
  const receipt = await getData<Receipt>(request.post('/serve/opn_express', undefined, {
    signal, headers: { 'X-Admin-Confirmed': 'onepass-open-express', 'Idempotency-Key': id,
      'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    transformRequest: [(_: unknown, outgoing: Record<string, unknown>) => {
      if (signal.aborted || token !== getToken() || outgoing['Authori-zation'] !== 'Bearer ' + token)
        throw Error('登录已过期');
      return body;
    }],
  }));
  if (signal.aborted || token !== getToken() || receipt?.request_id !== id || receipt.committed !== true ||
    (receipt.cache_status !== 'cleared' && receipt.cache_status !== 'pending')) throw Error('未核实保存结果');
  return receipt.cache_status;
}
