import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type UsageQuery = { type: 2 | 3; page: number; limit: number; num?: string; created_at?: string };
type Entry = { code: string; number_tail: string; add_time: string; status: string };
export type UsagePage = { type: 2 | 3; page: number; limit: number; count: number; list: Entry[] };
const invalid = () => Error('物流消费记录无效');

export async function getUsage(input: UsageQuery, signal: AbortSignal): Promise<UsagePage> {
  const token = getToken(), { type, page, limit, num, created_at } = input;
  if (!token || signal.aborted || (type !== 2 && type !== 3) || !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || (page - 1) * limit > 10000 ||
    (type === 3 ? !/^[A-Za-z0-9_-]{5,64}$/u.test(num ?? '') : num !== undefined)) throw invalid();
  const params = { type, page, limit, ...(num ? {num} : {}), ...(created_at ? {created_at} : {}) };
  const result = await getData<UsagePage>(request.get('/serve/record', { params, signal }));
  if (signal.aborted || getToken() !== token || result?.type !== type || result.page !== page || result.limit !== limit ||
    !Number.isSafeInteger(result.count) || result.count < 0 || !Array.isArray(result.list) ||
    result.list.length !== Math.max(0,Math.min(limit,result.count - (page-1)*limit))) throw invalid();
  const list = result.list.map(item => {
    if (!item || Object.keys(item).length !== 4 || typeof item.code !== 'string' || !/^[A-Za-z0-9_-]{1,50}$/u.test(item.code)
      || typeof item.number_tail !== 'string' || !/^[A-Za-z0-9_-]{4}$/u.test(item.number_tail)
      || (num && num.slice(-4) !== item.number_tail) || typeof item.add_time !== 'string'
      || !/^20\d{2}-\d\d-\d\d \d\d:\d\d:\d\d$/u.test(item.add_time) || typeof item.status !== 'string'
      || !/^(?:成功|失败|打印成功|打印失败|查询成功|查询失败|已签收|在途|派件中|已揽收|无记录|其他|\d{1,4})$/u.test(item.status))
      throw invalid();
    return { code:item.code, number_tail:item.number_tail, add_time:item.add_time, status:item.status };
  });
  return { type, page, limit, count:result.count, list };
}
