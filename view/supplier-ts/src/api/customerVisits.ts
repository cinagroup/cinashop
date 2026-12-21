import { apiRequest } from './http';
import { previewMode } from './supplier';
import { createSupplierSessionScope } from '@/utils/supplierSession';

type Item = { product_id: number; store_name: string; add_time: number; visit_count: number };
type Visits = { list: Item[]; count: number; page: number; limit: number };
const positive = (value: number, max = 2147483647) => Number.isSafeInteger(value) && value > 0 && value <= max;

export async function customerVisits(uid: number, page = 1, limit = 20, signal?: AbortSignal) {
  if (previewMode || !positive(uid, 999999999) || !positive(page, 500) || !positive(limit, 100))
    throw Error('请登录后核对顾客编号和分页参数');
  const session = createSupplierSessionScope();
  try {
    if (!session.isCurrent()) throw Error('请重新登录');
    const data = await apiRequest<Visits>({ method:'GET', url:`/user/visit_list/${uid}`, params:{page,limit}, signal });
    if (!session.isCurrent() || signal?.aborted) throw Error('查询已失效');
    const invalid = () => Error('顾客足迹响应无效');
    if (data?.page !== page || data.limit !== limit || !Number.isSafeInteger(data.count) || data.count < 0
      || !Array.isArray(data.list) || data.list.length !== Math.max(0, Math.min(limit, data.count - (page-1)*limit))) throw invalid();
    const ids = new Set<number>();
    const list = data.list.map(row => {
      if (!positive(row?.product_id) || ids.has(row.product_id) || !positive(row.add_time) || !positive(row.visit_count)
        || typeof row.store_name !== 'string' || [...row.store_name].length > 256) throw invalid();
      ids.add(row.product_id);
      return { product_id:row.product_id, store_name:row.store_name, add_time:row.add_time, visit_count:row.visit_count };
    });
    return { list, count:data.count, page, limit };
  } finally { session.dispose(); }
}
