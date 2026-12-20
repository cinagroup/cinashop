import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

export type Catalog = 'templates' | 'prices';
export type Owned = '' | '0' | '1';
type Template = { id:number; templateid:string; title:string; content:string; type:string; status:number; is_have:number };
type Price = { id:number; num:number; price:string };
export type Page = { page:number; limit:number; count:number; data:(Price|Template)[] };

export async function loadSmsCatalog(kind:Catalog, page:number, owned:Owned, signal:AbortSignal) {
  const token = getToken(), limit = 20;
  if (!token || signal.aborted) throw Error('请重新登录');
  const config = { signal, transformRequest:[(_:unknown, headers:Record<string,unknown>)=>{
    if (signal.aborted || getToken()!==token || headers['Authori-zation']!=='Bearer '+token) throw Error('登录已过期');
    return undefined;
  }] };
  const result = await getData<Page>(kind === 'templates'
    ? request.get('/notify/sms/public_temp', { ...config, params:{page,limit,is_have:owned} })
    : request.get('/notify/sms/price', { ...config, params:{page,limit} }));
  if (signal.aborted || getToken()!==token || result?.page!==page || result.limit!==limit ||
    !Number.isSafeInteger(result.count) || result.count<0 || !Array.isArray(result.data) ||
    result.data.length!==Math.min(limit,Math.max(0,result.count-(page-1)*limit)) ||
    result.data.some(item=>!Number.isSafeInteger(item?.id) || item.id<1 || (kind==='templates'
      ? !('templateid' in item) || !item.templateid || !item.title || !item.content || ![0,1].includes(item.status) ||
        ![0,1].includes(item.is_have) || (owned!=='' && Number(owned)!==item.is_have)
      : !('price' in item) || typeof item.price!=='string' || !/^(0|[1-9]\d{0,10})(\.\d{1,2})?$/u.test(item.price) ||
        !Number.isSafeInteger(item.num) || item.num<1))) throw Error('短信目录返回无效');
  return result;
}
