import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type CacheReceipt = { request_id:string; cleared:number; more:boolean };

/** One explicit operator confirmation per run, including when more keys remain. */
export async function clearSystemCache(requestId:string, confirmation:string, signal?:AbortSignal) {
  if (confirmation !== '确认清除平台系统缓存' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId))
    throw Error('请确认清除平台系统缓存');
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted) throw Error('请登录后清理');
  const data = await getData<CacheReceipt>(request.get('/system/refresh_cache/cache',{
    headers:{'Idempotency-Key':requestId,'X-Admin-Confirmed':'clear-system-cache:'+requestId},signal,
  }));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal?.aborted)
    throw Error('登录状态已变化，请核对清理记录');
  if (data?.request_id !== requestId || !Number.isSafeInteger(data.cleared) || data.cleared < 0 || data.cleared > 768
    || typeof data.more !== 'boolean' || (data.more && data.cleared !== 768)) throw Error('清理回执无效');
  return data;
}
