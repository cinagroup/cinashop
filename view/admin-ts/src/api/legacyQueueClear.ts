import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { LegacyQueueItem } from './legacyRuntime';

type Identity={id:number;type:number;request_id:string};
export type QueueReview=Identity & {preview:true;total_num:number;surplus_num:number;finish_time:number;revision:string};
type Receipt=Identity & {preview:false;status:4;replayed:boolean};

export function mayClearLegacyQueue(row:LegacyQueueItem) {
  if(import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview')==='1') return false;
  const session=getAdminSession();
  const grants=['legacy_runtime.view','system.manage','queue_clear.manage'];
  if(row.type>=7) grants.push('order.manage');
  return row.runtime_authority==='legacy_history_only' && row.source==='admin' && row.status===3 && row.is_del===0 &&
    !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 || grants.every(k=>session.uniqueAuth.includes(k)));
}

export async function clearLegacyQueue(row:LegacyQueueItem,key:string,signal:AbortSignal,review?:QueueReview) {
  const {id,type}=row,token=getToken(),session=localStorage.getItem('admin_session');
  const current=()=>!signal.aborted && mayClearLegacyQueue(row) && token===getToken() && session===localStorage.getItem('admin_session');
  const matches=(r:QueueReview)=>r.preview===true && r.id===id && r.type===type && r.request_id===key
    && r.total_num===row.total_num && r.surplus_num===row.surplus_num && r.finish_time===row.finish_time
    && typeof r.revision==='string' && /^[a-f0-9]{64}$/u.test(r.revision);
  const invalid=()=>Error('历史批处理记录或登录状态已变化，请刷新列表');
  if(!current() || !Number.isSafeInteger(id) || id<1 || id>2147483647 || !Number.isInteger(type) || type<1 || type>10
    || (review && !matches(review)) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)) throw invalid();
  const result=await getData<QueueReview|Receipt>(request.get(`/queue/del/wrong_queue/${id}/${type}`,{
    signal,headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['queue-clear',id,type,review?.revision??'preview',key].join(':'),
      'Cache-Control':'no-store',...(review?{'If-Match':'"'+review.revision+'"'}:{})},
  }));
  if(!current() || result?.id!==id || result.type!==type || result.request_id!==key) throw invalid();
  if(review ? result.preview!==false || result.status!==4 || typeof result.replayed!=='boolean'
    : result.preview!==true || !matches(result)) throw invalid();
  return result;
}
