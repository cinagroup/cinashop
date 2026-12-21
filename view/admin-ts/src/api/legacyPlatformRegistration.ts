import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Application = { phone:string;code:string;challenge:string };
type Receipt = { request_id:string;registered:true };

export async function registerPlatform(id:string, signal:AbortSignal, application?:Application) {
  const token = getToken();
  if (!token || signal.aborted) throw Error('登录已过期');
  const body = JSON.stringify(application ? {
    account:application.phone,phone:application.phone,verify_code:application.code,
  } : {});
  const headers = { 'X-Admin-Confirmed':application?'serve-register':'serve-register-check',
    'Content-Type':'application/json','Cache-Control':'no-store','Idempotency-Key':id,
    ...(application ? {'X-Admin-Challenge':application.challenge} : {}) };
  const options = { signal, headers, transformRequest:[(_:unknown,outgoing:Record<string,unknown>)=>{
    if (signal.aborted || token!==getToken() || outgoing['Authori-zation']!=='Bearer '+token) throw Error('登录已过期');
    return body;
  }] };
  const result = await getData<Receipt>(request.post('/serve/register',undefined,options));
  if (signal.aborted || token!==getToken() || result?.request_id!==id || result.registered!==true)
    throw Error('注册结果未确认');
}
