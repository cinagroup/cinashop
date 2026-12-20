import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type PurgeReceipt = { request_id: string; accepted: true; scope: 'city_area' };

export async function clearCityCache(requestId: string, confirmation: string, signal?: AbortSignal) {
  if (confirmation !== '确认清除商城地区缓存' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId))
    throw Error('请确认清除商城地区缓存');
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal?.aborted) throw Error('请登录后清理');
  const receipt = await getData<PurgeReceipt>(request.get('/setting/city/clean_cache', {
    headers: { 'Idempotency-Key': requestId, 'X-Admin-Confirmed': 'clear-city-cache:' + requestId }, signal,
  }));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal?.aborted)
    throw Error('登录状态已变化，请核对清理记录');
  if (receipt?.request_id !== requestId || receipt.accepted !== true || receipt.scope !== 'city_area')
    throw Error('地区缓存清理回执无效');
  return { request_id: requestId, accepted: true, scope: 'city_area' } as const;
}
