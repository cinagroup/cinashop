import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { LegacyTimerItem } from './legacyRuntime';

type Identity={id:number;request_id:string;mark:'auto_show';is_open:number;managed:boolean};
export type ShelfReview=Identity & {preview:true;name:string;cycle:string;was_open:number;revision:string};
type Receipt=Identity & {preview:false;changed_ms:number;replayed:boolean};

export const shelfGrants=['legacy_runtime.view','system.manage','product.manage','shelf_timer.manage'];
export function maySwitchShelfTimer(row:LegacyTimerItem) {
  if(import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview')==='1') return false;
  const session=getAdminSession();
  return row.mark==='auto_show' && row.type===1 && /^([1-9]|[1-5][0-9])$/u.test(row.cycle) && row.worker_job==='product_auto_shelf'
    && !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
    shelfGrants.every(k=>session.uniqueAuth.includes(k)));
}

export function shelfTimerRequest(row:LegacyTimerItem,signal:AbortSignal) {
  const {id,mark,name,is_open:wasOpen}=row,token=getToken(),session=localStorage.getItem('admin_session');
  const key=crypto.randomUUID();
  const current=()=>!signal.aborted && maySwitchShelfTimer(row) && token===getToken() && session===localStorage.getItem('admin_session');
  const invalid=()=>Error('任务或登录状态已变化，请重新核对');
  return async (target:0|1,review?:ShelfReview)=>{
    const matches=(r:ShelfReview)=>r.preview===true && r.id===id && r.request_id===key && r.name===name && r.mark===mark && r.cycle===row.cycle
      && typeof r.managed==='boolean' && r.was_open===wasOpen && r.is_open===target && (!r.managed || target!==wasOpen)
      && typeof r.revision==='string' && /^[a-f0-9]{64}$/u.test(r.revision);
    if (!current() || !Number.isSafeInteger(id) || id<1 || id>2147483647 || !name.trim() || ![0,1].includes(wasOpen)
      || ![0,1].includes(target) || (review && !matches(review))) throw invalid();
    const result=await getData<ShelfReview|Receipt>(request.get(`/system/timer/set_show/${id}/${target}`,{
      signal,headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['shelf-timer',id,target,review?.revision??'preview',key].join(':'),
        'Cache-Control':'no-store',...(review?{'If-Match':'"'+review.revision+'"'}:{})},
    }));
    if(!current() || result?.id!==id || result.request_id!==key || result.mark!==mark || result.is_open!==target) throw invalid();
    if(review ? result.preview!==false || result.managed!==true || typeof result.replayed!=='boolean'
      || !Number.isSafeInteger(result.changed_ms) || result.changed_ms<=0 : result.preview!==true || !matches(result)) throw invalid();
    return result;
  };
}
