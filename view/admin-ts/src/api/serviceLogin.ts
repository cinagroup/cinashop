import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export function canOpenServiceLogin() {
  const auth = getAdminSession();
  return !!getToken() && auth?.userInfo.division_id === 0 && (auth.userInfo.level === 0 ||
    ['service.view','service_directory.view','service_login.view'].every(rule=>auth.uniqueAuth.includes(rule)));
}

interface Target { origin:string; service_id:number; target:string; expires_at:number }
export async function serviceLoginLink(id:number, signal:AbortSignal) {
  const token = getToken(), session = localStorage.getItem('admin_session');
  const invalid = () => Error('请重新选择客服');
  const current = () => !signal.aborted && canOpenServiceLogin() && token === getToken()
    && session === localStorage.getItem('admin_session');
  if (!current() || !Number.isInteger(id) || id < 1 || id > 2147483647) throw invalid();
  const data = await getData<Target>(request.get(`/app/wechat/kefu/login/${id}`,{signal}));
  const valid = () => current() && Number.isSafeInteger(data.expires_at) && data.expires_at > Date.now()/1000;
  if (!valid() || data.service_id !== id || typeof data.origin !== 'string' || !data.origin.startsWith('https://')
    || new URL(data.origin).origin !== data.origin || typeof data.target !== 'string'
    || !/^[1-9]\d{0,9}\.[1-9]\d{9}\.[a-f0-9]{64}$/u.test(data.target)
    || !data.target.startsWith(id+'.'+data.expires_at+'.')) throw invalid();
  return {url:data.origin+'/service-login#'+data.target,valid};
}
