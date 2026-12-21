import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Account = { account:string; status:number; num:number; surp:number; sign:string; sign_status:number };
type Filter = { page?:number; limit?:number; type?:0|1|2|3 };
type Entry = { id:number; title:string; content:string; mark:string; status:number; temp_type:number };
type Template = Entry & { plat:string; type:string; temp_id:string; templateid:string; created_at:string };
type Application = Entry & { add_time:string; sign_type:number; templ:null|{apply_id:number;temp_id:string} };
type Page<T> = { page:number; limit:number; count:number; data:T[] };
const invalid = () => Error('短信服务响应无效');
const natural = (n:number) => Number.isSafeInteger(n) && n >= 0;

function guard(signal?:AbortSignal) {
  const token = getToken();
  if (!token || signal?.aborted) throw Error('请重新登录后查询');
  return () => { if (token !== getToken() || signal?.aborted) throw Error('短信服务查询已失效'); };
}

export async function smsAccount(signal?:AbortSignal) {
  const current = guard(signal);
  const result = await getData<Account>(request.get('/notify/sms/data', { signal }));
  current();
  if (!result || typeof result.account !== 'string' || !/^1[3-9]\d\*{4}\d{4}$/u.test(result.account)
    || !natural(result.num) || !natural(result.surp) || ![0,1].includes(result.status)
    || ![0,1].includes(result.sign_status) || typeof result.sign !== 'string') throw invalid();
  const {account,status,num,surp,sign,sign_status}=result;
  return {account,status,num,surp,sign,sign_status};
}

export async function smsRemaining(signal?:AbortSignal) {
  const current = guard(signal);
  const result = await getData<{number:number}>(request.get('/notify/sms/number', { signal }));
  current();
  if (!natural(result?.number)) throw invalid();
  return result.number;
}

function paramsFor({page=1,limit=20,type=0}:Filter) {
  if (!natural(page) || !page || page > 99999 || !natural(limit) || !limit || limit > 100
    || (page-1)*limit > 100000 || ![0,1,2,3].includes(type)) throw Error('短信模板筛选无效');
  return {page,limit,type};
}

function checkPage<T extends Entry>(value:Page<T>, params:ReturnType<typeof paramsFor>, applications:boolean) {
  if (value?.page !== params.page || value.limit !== params.limit || !natural(value.count)
    || !Array.isArray(value.data) || value.data.length !== Math.max(0,Math.min(value.count-(value.page-1)*value.limit,value.limit)))
    throw invalid();
  const seen = new Set<number>();
  for (const row of value.data) {
    if (!row || !natural(row.id) || !row.id || seen.has(row.id) || !natural(row.status)
      || row.status > (applications ? 2 : 4) || !(applications ? [1,2,3] : [1,2,3,30]).includes(row.temp_type)
      || (params.type && params.type !== (row.temp_type === 30 ? 3 : row.temp_type))
      || typeof row.title !== 'string' || !row.title || typeof row.content !== 'string' || !row.content
      || typeof row.mark !== 'string') throw invalid();
    seen.add(row.id);
  }
}

export async function smsTemplates(filter:Filter={},signal?:AbortSignal) {
  const current=guard(signal), params=paramsFor(filter);
  const result=await getData<Page<Template>>(request.get('/serve/sms/temps', { params, signal }));
  current();
  checkPage(result,params,false);
  for (const row of result.data) {
    if (typeof row.temp_id !== 'string' || row.templateid !== row.temp_id || (row.status === 1 && !row.temp_id)
      || typeof row.plat !== 'string' || typeof row.created_at !== 'string' || typeof row.type !== 'string') throw invalid();
  }
  return result;
}

export async function smsApplications(filter:Filter={},signal?:AbortSignal) {
  const current=guard(signal), params=paramsFor(filter);
  const result=await getData<Page<Application>>(request.get('/serve/sms/apply_record', { params, signal }));
  current();
  checkPage(result,params,true);
  for (const row of result.data) {
    if (typeof row.add_time !== 'string' || ![0,2,3].includes(row.sign_type)
      || (row.templ !== null && (row.templ?.apply_id !== row.id || typeof row.templ.temp_id !== 'string' || !row.templ.temp_id)))
      throw invalid();
  }
  return result;
}

type NotificationTemplate = Entry & { temp_id:string; templateid:string; type:string };

export async function notificationTemplates(filter:Filter={},signal?:AbortSignal) {
  const current=guard(signal), params=paramsFor(filter);
  const result=await getData<Page<NotificationTemplate>>(request.get('/notify/sms/temp', { params, signal }));
  current();
  checkPage(result,params,false);
  const data=result.data.map(row=>{
    const { id, title, content, mark, temp_type, status, temp_id, templateid, type }=row;
    const expected=temp_type===1?'验证码':temp_type===2?'通知':'营销短信';
    if (typeof temp_id !== 'string' || templateid !== temp_id || (status === 1 && !templateid) || type !== expected)
      throw invalid();
    return { id, title, content, mark, temp_type, status, temp_id, templateid, type };
  });
  return { count:result.count, page:result.page, limit:result.limit, data };
}

/** Verify only the platform SMS connection. No delivery or account details. */
export async function smsLoginStatus(signal?: AbortSignal): Promise<boolean> {
  const current = guard(signal);
  const result = await getData<{is_login:boolean}>(request.get('/notify/sms/is_login', { signal }));
  current();
  if (typeof result?.is_login !== 'boolean' || Object.keys(result).length !== 1) throw invalid();
  return result.is_login;
}
