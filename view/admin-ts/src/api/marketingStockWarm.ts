import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export const stockWarmGrants=['system.manage','product.manage','marketing_stock_warm.manage'];
export async function warmMarketingStock(signal:AbortSignal) {
  const token=getToken(), session=localStorage.getItem('admin_session');
  function current(){
    const auth=getAdminSession();
    return !signal.aborted && token && token===getToken() && session===localStorage.getItem('admin_session')
      && auth?.userInfo.division_id===0 && (auth.userInfo.level===0 || stockWarmGrants.every(key=>auth.uniqueAuth.includes(key)));
  }
  const failed=()=>Error('营销库存预热未确认');
  if(!current()) throw failed();
  const data=await getData<{rows:number;shared_hits:number;shared_reads:number}>(
    request.post('/system/hot_product_stock',{}, {signal,headers:{'X-Admin-Confirmed':'warm-marketing-stock'}}));
  if(!current() || !data || ![data.rows,data.shared_hits,data.shared_reads].every(n=>Number.isSafeInteger(n)&&n>=0)
    || data.rows>50_000 || (data.rows && !data.shared_hits && !data.shared_reads)) throw failed();
  return {rows:data.rows,shared_hits:data.shared_hits,shared_reads:data.shared_reads};
}
