import request,{getData} from '@/utils/request';
import {getToken} from '@/utils/auth';

export type Operation = 'phone'|'password';
type Input = {account:string;phone:string;code:string;challenge:string};
type Receipt = {request_id:string;operation:Operation;accepted:true};

export async function changeAccount(kind:Operation,id:string,signal:AbortSignal,input?:Input) {
  const token=getToken();
  if (!token || signal.aborted) throw Error('登录已过期');
  const headers={'Idempotency-Key':id,'X-Admin-Confirmed':'serve-'+kind+(input?'':'-check'),
    'Cache-Control':'no-store','Content-Type':'application/json',...(input?{'X-Admin-Challenge':input.challenge}:{})};
  const options={headers,signal,transformRequest:[(_:unknown,outgoing:Record<string,unknown>)=>{
    if(signal.aborted || token!==getToken() || outgoing['Authori-zation']!=='Bearer '+token) throw Error('登录已过期');
    return JSON.stringify(input?{account:input.account,phone:input.phone,verify_code:input.code}:{});
  }]};
  const result=await getData<Receipt>(kind==='phone'
    ?request.post('/serve/update_phone',undefined,options)
    :request.post('/serve/modify',undefined,options));
  if (signal.aborted || token!==getToken() || result?.request_id!==id || result.operation!==kind || result.accepted!==true)
    throw Error('平台账号变更未确认');
}
