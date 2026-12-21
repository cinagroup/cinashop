import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export function canOpenSupplierLogin() {
  const auth = getAdminSession();
  return !!getToken() && auth?.userInfo.division_id === 0 && (auth.userInfo.level === 0 ||
    ['supplier_directory.manage','supplier_login.manage'].every(rule=>auth.uniqueAuth.includes(rule)));
}

interface Target { origin:string; supplier_id:number; supplier_name:string; target:string; expires_at:number }
export async function supplierLoginLink(id:number, name:string, signal:AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  const invalid = () => Error('请重新选择供应商');
  const current = () => !signal.aborted && canOpenSupplierLogin() && token === getToken()
    && session === localStorage.getItem('admin_session');
  if (!current() || !Number.isInteger(id) || id < 1 || id > 2147483647) throw invalid();
  const data = await getData<Target>(request.get(`/supplier/supplier/login/${id}`,{signal,headers:{'X-Admin-Confirmed':'supplier-login:'+id}}));
  const valid = () => current() && Number.isSafeInteger(data.expires_at) && data.expires_at > Date.now()/1000;
  if (!valid() || data.supplier_id !== id || data.supplier_name !== name || typeof data.origin !== 'string' || !data.origin.startsWith('https://')
    || new URL(data.origin).origin !== data.origin || typeof data.target !== 'string'
    || !/^[1-9]\d{0,9}\.[1-9]\d{9}\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.[a-f0-9]{64}$/u.test(data.target)
    || !data.target.startsWith(id+'.'+data.expires_at+'.')) throw invalid();
  return {url:data.origin+'/login#supplier='+data.target,valid};
}
