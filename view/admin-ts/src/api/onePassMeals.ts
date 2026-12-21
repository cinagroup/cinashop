import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export const services = { sms: '短信', expr_query: '物流查询', dump: '电子面单', copy: '商品复制' } as const;
type Service = keyof typeof services;
type Meal = { id: number; title: string; price: string; num: number; type: Service };
const invalid = () => Error('服务套餐响应无效');

export async function serviceMeals(type: Service, signal: AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted || !Object.hasOwn(services, type)) throw invalid();
  const result = await getData<{ data: Meal[]; count: number }>(
    request.get('/serve/meal_list', { params: { type }, signal }));
  if (signal.aborted || token !== getToken() || !Array.isArray(result?.data) || result.count !== result.data.length ||
    result.count > 500) throw invalid();
  const ids = new Set<number>();
  return result.data.map(item => {
    const { id, title, price, num } = item;
    if (item.type !== type || !Number.isSafeInteger(id) || id < 1 || ids.has(id) ||
      !Number.isSafeInteger(num) || num < 1 || typeof title !== 'string' || !title || title !== title.trim() ||
      [...title].length > 128 || /[<>\p{Cc}\p{Cf}\p{Cs}]|1[3-9]\d{9}/u.test(title) ||
      typeof price !== 'string' || !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/u.test(price)) throw invalid();
    ids.add(id);
    return { id, title, price, num, type };
  });
}
