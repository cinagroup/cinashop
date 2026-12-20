import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type SyncChannel = 'routine' | 'wechat';
type Result = {
  channel: SyncChannel; request_id: string;
  local: number; remote: number; updated: number; current: number; unmatched: number;
};

export async function syncWechatTemplates(channel: SyncChannel, requestId: string, confirmed: string, signal?: AbortSignal) {
  if ((channel !== 'routine' && channel !== 'wechat') || confirmed !== 'sync-templates:' + channel + ':' + requestId ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId))
    throw Error('请确认模板同步渠道');
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted) throw Error('请重新登录后同步');
  const options = { headers: { 'Idempotency-Key': requestId, 'X-Admin-Confirmed': confirmed }, signal };
  const result = await getData<Result>(channel === 'routine'
    ? request.get('/app/routine/syncSubscribe', options)
    : request.get('/app/wechat/syncSubscribe', options));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal?.aborted)
    throw Error('登录状态已变化，请核对同步记录');
  if (result?.request_id !== requestId || result.channel !== channel ||
    [result.local,result.remote,result.updated,result.current,result.unmatched].some(n => !Number.isSafeInteger(n) || n < 0 || n > 500) ||
    result.updated + result.current + result.unmatched !== result.local || result.updated > result.remote)
    throw Error('微信模板同步回执无效');
  const { local, remote, updated, current, unmatched } = result;
  return { local, remote, updated, current, unmatched };
}
