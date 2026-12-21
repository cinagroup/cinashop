import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';

export const smsPayGrants = ['sms_pay_code.manage','sms_price.view','sms_account.view','notification.manage'];
export type SmsQuote = { id:number; num:number; price:string };
export type SmsApplication = { quote:SmsQuote; page:number; id:string };
type Reply = { request_id:string; price:string; number:number; state:'issued'|'pending'|'notified';
  code_url?:string; display_until?:number };

export async function smsMeal(application:SmsApplication, mode:'issue'|'read', signal:AbortSignal) {
  const {quote:{id:mealId,num,price},page,id} = application;
  const token = getToken(), session = localStorage.getItem('admin_session');
  const body = JSON.stringify({mealId,price,payType:'weixin'});
  const invalid = () => Error('请核对短信套餐申请或登录状态');
  function check() {
    const current = getAdminSession();
    if (!token || signal.aborted || token!==getToken() || session!==localStorage.getItem('admin_session') ||
      current?.userInfo.division_id!==0 || (current.userInfo.level!==0 &&
        !smsPayGrants.every(key=>current.uniqueAuth.includes(key)))) throw invalid();
  }
  check();
  const reply = await getData<Reply>(request.post('/notify/sms/pay_code',body,{
    signal,headers:{'Content-Type':'application/json','Idempotency-Key':id,'X-Sms-Receipt':mode,
      'X-Sms-Price-Page':String(page),'X-Sms-Price-Number':String(num),
      'X-Admin-Confirmed':['sms-meal',mode,page,mealId,num,price,'weixin',id].join(':')},
    transformRequest:[(_:unknown,headers:Record<string,unknown>)=>{
      check();
      if (headers['Authori-zation']!=='Bearer '+token) throw invalid();
      return body;
    }],
  }));
  check();
  if (reply.request_id!==id || reply.number!==num || reply.price!==price) throw invalid();
  if (mode==='read') {
    if (!['issued','pending','notified'].includes(reply.state)) throw invalid();
    return {state:reply.state};
  }
  const {code_url,display_until} = reply, now = Date.now()/1000;
  if (reply.state!=='issued' || !display_until || !Number.isSafeInteger(display_until) ||
    display_until<=now || display_until>now+86400 || !code_url || code_url.length>262144 ||
    !((code_url.length<=2048 && /^https:\/\/sms\.crmeb\.net\/[A-Za-z0-9_/-][A-Za-z0-9_./-]*(?:\?[A-Za-z0-9_=&-]+)?$/u.test(code_url)
      && new URL(code_url).href===code_url) || /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/u.test(code_url)))
    throw invalid();
  return {state:reply.state,image:code_url,until:display_until};
}
