import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import { parseOfflineList } from '@/utils/offlineOrderRead';
import { parseOfflineScan, type OfflineScanType } from '@/utils/offlineScan';

const invalid = () => Error('平台收银权限或数据已变化');
export function cashierAllowed(action: 'list'|'code', level: number, keys: string[]) {
  const grant = action === 'list' ? 'platform_cashier_records.view' : 'platform_cashier_code.view';
  return level === 0 || [grant,'supplier_order_statistics.view','order.view'].every(k => keys.includes(k));
}
function session(action: 'list'|'code', signal: AbortSignal) {
  const token = getToken(), stored = localStorage.getItem('admin_session');
  function check() {
    const current = getAdminSession();
    if (!token || signal.aborted || getToken() !== token || localStorage.getItem('admin_session') !== stored ||
      current?.userInfo.division_id !== 0 || !cashierAllowed(action,current.userInfo.level,current.uniqueAuth)) throw invalid();
  }
  check();
  const config = { signal, headers:{'X-Admin-Cashier-Scope':'platform'},
    transformRequest:[(_:unknown,h:Record<string,unknown>) => {
      check();
      if (h['Authori-zation'] !== 'Bearer '+token) throw invalid();
      return undefined;
    }] };
  return { check, config };
}
export type CashierFilters = { order_id: string; name: string; add_time: string };
export async function platformRecords(filters: CashierFilters, page: number, signal: AbortSignal) {
  const {check,config} = session('list',signal);
  if (!Number.isInteger(page) || page < 1 || page > 10000) throw invalid();
  const params = { order_id:filters.order_id.trim(), name:filters.name.trim(), add_time:filters.add_time, page, limit:20 };
  const data = await getData<Record<string,unknown>>(request.get('/supplier/order/scan_list',{ ...config, params }));
  check();
  const {scope, page:current, count, ...body} = data;
  if (scope !== 'platform' || current !== page || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw invalid();
  if (Object.hasOwn(body,'next_cursor')) throw invalid();
  const {list} = parseOfflineList({...body,next_cursor:''}, { limit:20, recorded_paid:'1', order_id:params.order_id || undefined });
  if (list.length !== Math.max(0,Math.min(20,count-(page-1)*20)) || list.some(r=>r.phone !== '')) throw invalid();
  return {list,count,page};
}
export async function platformScan(type: OfflineScanType, signal: AbortSignal) {
  const {check,config} = session('code',signal);
  if (type !== 0 && type !== 1) throw invalid();
  const data = await getData<Record<string,unknown>>(request.get('/supplier/order/offline_scan',{...config,params:{type}}));
  check();
  const {scope,...body} = data;
  if (scope !== 'platform') throw invalid();
  return parseOfflineScan(body,type);
}
