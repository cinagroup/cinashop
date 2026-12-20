import request,{getData} from '@/utils/request';
import {getAdminSession,getToken} from '@/utils/auth';
import type {LegacyQueueItem} from './legacyRuntime';

const required=['legacy_runtime.view','system.manage','order.manage','order_dispatch.manage','order_batch_dispatch.manage','waybill.manage'];
export function mayOperateWaybill(row:LegacyQueueItem){
  if(import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview')==='1')return false;
  const user=getAdminSession();
  return row.type===8 && row.source==='admin' && row.is_del===0 && [1,3].includes(row.status)
    && row.surplus_num>0 && row.surplus_num<=10 && row.surplus_num<=row.total_num && row.total_num<=1000
    && row.runtime_authority==='legacy_history_only' && !!getToken() && user?.userInfo.division_id===0
    && (user.userInfo.level===0 || [...required,row.status===1?'queue_stop.manage':'queue_retry.manage']
      .every(key=>user.uniqueAuth.includes(key)));
}
type Order={id:number;order_id:string;total_num?:number;job_id?:number;status?:string};
type Reply={queue_id:number;type:number;request_id:string;stage:string;revision:string;carrier?:string;orders:Order[];
  order_ids:number[];jobs:{order_id:number;job_id:number;status:string}[];idempotent:boolean};
const invalid=()=>Error('面单任务、确认信息或会话已变化');
const positive=(n:unknown)=>Number.isSafeInteger(n) && Number(n)>0 && Number(n)<=2147483647;

export async function reviewQueueWaybill(row:LegacyQueueItem,signal:AbortSignal){
  const {id,status}=row,stop=status===1,key=crypto.randomUUID(),token=getToken(),session=localStorage.getItem('admin_session');
  const current=()=>!signal.aborted && id===row.id && status===row.status && token===getToken() && !!session
    && session===localStorage.getItem('admin_session') && mayOperateWaybill(row);
  async function send(revision?:string){
    if(!current())throw invalid();
    const headers={'Idempotency-Key':key,'X-Admin-Confirmed':[stop?'queue-stop':'queue-retry',id,8,revision??'pending',key].join(':'),
      ...(revision?{'If-Match':'"'+revision+'"'}:{})};
    const result=await getData<Reply>(stop
      ? request.get(`/queue/stop/wrong_queue/${id}`,{signal,headers})
      : request.get(`/queue/again/do_queue/${id}/8`,{signal,headers}));
    if(!current() || result?.queue_id!==id || result.type!==8 || result.request_id!==key)throw invalid();
    return result;
  }
  const {orders,revision,carrier,stage}=await send();
  if(stage!=='review' || typeof revision!=='string' || !/^[a-f0-9]{64}$/u.test(revision) ||
    !Array.isArray(orders) || !orders.length || orders.length>row.surplus_num ||
    (!stop && (orders.length!==row.surplus_num || typeof carrier!=='string' || !carrier.trim())) ||
    orders.some((o,i)=>!positive(o?.id) || (i>0 && o.id<=orders[i-1].id) || typeof o.order_id!=='string' ||
      !/^[A-Za-z0-9_-]{1,64}$/u.test(o.order_id) || (stop ? !positive(o.job_id) ||
        !['PENDING','ENQUEUED','RETRYABLE'].includes(o.status??'') : !positive(o.total_num))))throw invalid();
  const ids=orders.map(o=>o.id);
  return {orders,stop,carrier,async confirm(){
    const result=await send(revision);
    if(typeof result.idempotent!=='boolean' || result.stage!==(stop?'stopped':'queued') ||
      (stop ? JSON.stringify(result.order_ids)!==JSON.stringify(ids) : !Array.isArray(result.jobs) ||
        result.jobs.length!==ids.length || new Set(result.jobs.map(j=>j.job_id)).size!==ids.length ||
        result.jobs.some((j,i)=>!positive(j?.job_id) || j.order_id!==ids[i])))throw invalid();
    return result;
  }};
}
