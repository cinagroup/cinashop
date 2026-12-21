import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Template = { id:number;templateid:string;title:string;content:string;type:string;status:number;is_have:0 };
export type Plan = { request_id:string;plan:string;templates:Template[] };
type Result = { request_id:string;is_login:boolean;remaining?:number };
export type Step = 'preview'|'login'|'logout';

export async function smsConnection(step:Step, id:string, account:string, approved:Plan|undefined, signal:AbortSignal) {
  const token = getToken();
  if (!token || signal.aborted || (step==='login' && approved?.request_id!==id)) throw Error('请核对登录请求');
  const body = step==='logout' ? undefined : JSON.stringify({sms_account:account,
    ...(step==='login' ? {plan:approved!.plan,targets:approved!.templates.map(t=>t.id)} : {})});
  const config = { signal, headers:{'X-Admin-Confirmed':'sms-'+step,'Idempotency-Key':id,'Cache-Control':'no-store'},
    transformRequest:[(_:unknown, headers:Record<string,unknown>)=>{
      if (signal.aborted || token!==getToken() || headers['Authori-zation']!=='Bearer '+token) throw Error('登录已过期');
      if (body) headers['Content-Type']='application/json';
      return body;
    }] };
  const result = await getData<Plan|Result>(step==='logout'
    ? request.get('/notify/sms/logout', config)
    : request.post('/notify/sms/config', undefined, config));
  const bad = () => Error('短信连接结果未确认');
  if (signal.aborted || token!==getToken() || result?.request_id!==id) throw bad();
  if (step==='preview') {
    if (!('plan' in result) || !/^\d{10}\.[0-9a-f]{64}$/u.test(result.plan) || !Array.isArray(result.templates) ||
      result.templates.length>1000 || result.templates.some(t=>!Number.isSafeInteger(t?.id) || t.id<=0 ||
        t.is_have!==0 || ![0,1].includes(t.status) || !t.title || !t.templateid || !t.content) ||
      new Set(result.templates.map(t=>t.id)).size!==result.templates.length) throw bad();
    return result;
  }
  if (!('is_login' in result) || (step==='logout' ? result.is_login!==false :
    !Number.isSafeInteger(result.remaining) || result.remaining!<0 || result.remaining!>approved!.templates.length ||
      result.is_login!==(result.remaining===0))) throw bad();
  return result;
}
