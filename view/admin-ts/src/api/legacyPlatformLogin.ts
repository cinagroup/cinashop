import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Result = { request_id:string; is_login:true };

export async function loginOnePass(account:string,id:string,signal:AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted) throw Error('登录已过期');
  const options = { signal, headers:{
    'X-Admin-Confirmed':'serve-login','Idempotency-Key':id,'Cache-Control':'no-store','Content-Type':'application/json',
  }, transformRequest:[(_:unknown, headers:Record<string,unknown>)=>{
    if (signal.aborted || token!==getToken() || headers['Authori-zation']!=='Bearer '+token) throw Error('登录已过期');
    return JSON.stringify({account});
  }] };
  const result = await getData<Result>(request.post('/serve/login',undefined,options));
  if (signal.aborted || token!==getToken() || result?.request_id!==id || result.is_login!==true)
    throw Error('未核实平台登录状态');
}
