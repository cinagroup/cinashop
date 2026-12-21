import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Receipt = {
  request_id:string; next_request_id:string|null; replayed:boolean;
  total:number; through:number; scanned:number; created:number; updated:number; current:number; skipped:number;
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;

export async function syncFollowers(id:string, previous:string, through:number, total:number|null, signal:AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  if (!token || !session || signal.aborted || !uuid.test(id) || (previous && !uuid.test(previous)))
    throw Error('登录或请求编号无效');
  const headers = { 'Idempotency-Key':id, 'X-Admin-Confirmed':'sync-followers:'+id+':'+(previous || 'start'),
    ...(previous ? {'X-Sync-Previous':previous} : {}) };
  const row = await getData<Receipt>(request.get('/user/user/syncUsers',{headers,signal}));
  if (token !== getToken() || session !== localStorage.getItem('admin_session') || signal.aborted)
    throw Error('登录已变化，请核对同步结果');
  if (row?.request_id !== id || typeof row.replayed !== 'boolean' || !Number.isSafeInteger(row.total) ||
    row.total < 0 || row.total > 2147483647 || (total !== null && total !== row.total) ||
    [row.scanned,row.created,row.updated,row.current,row.skipped].some(n=>!Number.isInteger(n) || n<0 || n>100) ||
    row.created+row.updated+row.current+row.skipped !== row.scanned || row.through !== through+row.scanned ||
    row.through > row.total || (!row.scanned && row.total) ||
    (row.through === row.total ? row.next_request_id !== null :
      typeof row.next_request_id !== 'string' || !uuid.test(row.next_request_id) || row.next_request_id === id))
    throw Error('同步回执不完整');
  return row;
}
