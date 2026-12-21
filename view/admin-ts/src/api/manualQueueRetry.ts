import request,{getData} from '@/utils/request';
import {getAdminSession,getToken} from '@/utils/auth';
import type {LegacyQueueItem} from './legacyRuntime';

const required=['legacy_runtime.view','system.manage','order.manage','manual_dispatch.manage','order_dispatch.manage','queue_retry.manage'];
export function mayRetryManualQueue(row:LegacyQueueItem){
  if(import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview')==='1')return false;
  const active=getAdminSession();
  return row.source==='admin' && [7,9,10].includes(row.type) && row.is_del===0 && row.status===3 && row.runtime_authority==='legacy_history_only'
    && row.surplus_num>=1 && row.surplus_num<=10 && row.total_num<=1000 && !!getToken() && active?.userInfo.division_id===0
    && (active.userInfo.level===0 || required.every(key=>active.uniqueAuth.includes(key)));
}
type Entry={id:number;order_id:string};
type Parcel=Entry & {delivery_code?:string;delivery_id?:string;delivery_name?:string;delivery_uid?:number;delivery_type?:string;total_num:number};
type Reply={queue_id:number;type:number;request_id:string;stage:string;orders:Parcel[];revision:string;order_ids:number[];idempotent:boolean};
const invalid=()=>Error('发货任务、交付信息或当前身份已变化');

export async function loadManualRetry(row:LegacyQueueItem,signal:AbortSignal){
  const {id,type}=row,key=crypto.randomUUID(),token=getToken(),session=localStorage.getItem('admin_session');
  const current=()=>!signal.aborted && id===row.id && type===row.type && !!session && token===getToken() &&
    session===localStorage.getItem('admin_session') && mayRetryManualQueue(row);
  async function send(stage:string,manifest?:string,tag?:string){
    if(!current())throw invalid();
    const headers={'Idempotency-Key':key,'X-Admin-Confirmed':['queue-retry',id,type,tag??stage,key].join(':'),
      ...(manifest?{'X-Dispatch-Manifest':manifest}:{}),...(tag?{'If-Match':'"'+tag+'"'}:{})};
    const reply=await getData<Reply>(request.get(`/queue/again/do_queue/${id}/${type}`,{headers,signal}));
    if(!current() || reply?.request_id!==key || reply.type!==type || reply.queue_id!==id || reply.stage!==stage)throw invalid();
    return reply;
  }
  const {orders}=await send('pending');
  if(!Array.isArray(orders) || orders.length!==row.surplus_num || orders.some((r,i)=>!Number.isSafeInteger(r?.id)
    || r.id<=0 || (i>0 && r.id<=orders[i-1].id) || typeof r.order_id!=='string' || !/^[A-Za-z0-9_-]{1,64}$/u.test(r.order_id)))throw invalid();
  const entries=orders.map(({id,order_id})=>({id,order_id,code:'',number:'',rider:'',content:''}));
  return {entries,async review(lines:typeof entries){
    const fields=lines.map(line=>({...line}));
    if(fields.length!==orders.length || fields.some((line,i)=>line.id!==orders[i].id || line.order_id!==orders[i].order_id)
      || (type===7 && new Set(fields.map(line=>line.number.toUpperCase())).size!==fields.length))throw invalid();
    const manifest=fields.map(({id,rider,content,code,number})=>{
      if(type===9){
        if(!/^[1-9]\d{0,9}$/u.test(rider) || Number(rider)>2147483647)throw invalid();
        return id+':'+rider;
      }
      if(type===10){
        if(!content || content.trim()!==content || [...content].length>500 || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(content))throw invalid();
        const encoded=btoa(String.fromCharCode(...new TextEncoder().encode(content)));
        return id+':'+encoded.replaceAll('+','-').replaceAll('/','_').replace(/=+$/u,'');
      }
      if(!/^[A-Za-z0-9_-]{1,50}$/u.test(code) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(number))throw invalid();
      return [id,code,number].join(':');
    }).join(',');
    if(manifest.length>4096)throw Error('交付内容合计过长，请核对后再试');
    const result=await send('review',manifest);
    if(typeof result.revision!=='string' || !/^[a-f0-9]{64}$/u.test(result.revision) || !Array.isArray(result.orders)
      || result.orders.length!==orders.length || result.orders.some((p,i)=>p?.id!==orders[i].id ||
        p.order_id!==orders[i].order_id || !Number.isSafeInteger(p.total_num) || p.total_num<1 ||
        (type===10 ? p.delivery_type!=='fictitious' : typeof p.delivery_name!=='string' || !p.delivery_name ||
          (type===9 ? p.delivery_uid!==Number(fields[i].rider) || p.delivery_id!==undefined :
            p.delivery_code!==fields[i].code || p.delivery_id!==fields[i].number))))throw invalid();
    return {orders:result.orders.map((p,i)=>({...p,content:type===10?fields[i].content:''})),async confirm(){
      const saved=await send('complete',manifest,result.revision);
      if(typeof saved.idempotent!=='boolean' || JSON.stringify(saved.order_ids)!==JSON.stringify(orders.map(o=>o.id)))throw invalid();
      return saved;
    }};
  }};
}
