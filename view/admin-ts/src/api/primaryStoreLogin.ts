import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export interface StoreLoginCode { store_id:number; code:string; expires_at:number }
export async function issueStoreCode(id:number,signal:AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  function current(){
    const auth = getAdminSession();
    return !signal.aborted && token && token === getToken() && session === localStorage.getItem('admin_session')
      && auth?.userInfo.division_id === 0 && (auth.userInfo.level === 0 ||
      ['store.manage','store_login.manage'].every(key=>auth.uniqueAuth.includes(key)));
  }
  const invalid = () => Error('请重新选择门店');
  if (!current() || !Number.isSafeInteger(id) || id<1 || id>2147483647) throw invalid();
  const data = await getData<StoreLoginCode>(request.get(`/store/store/login/${id}`,{signal,headers:{'X-Admin-Confirmed':'store-login:'+id}}));
  if (!current() || data?.store_id!==id || typeof data.code!=='string' || !data.code.startsWith(id+'.')
    || !/^[1-9]\d{0,9}\.[A-Za-z0-9_-]{32}$/u.test(data.code) || !Number.isSafeInteger(data.expires_at)
    || data.expires_at<=Date.now()/1000) throw invalid();
  return {code:data.code,expires_at:data.expires_at};
}
