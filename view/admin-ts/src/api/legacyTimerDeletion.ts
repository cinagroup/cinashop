import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { LegacyTimerItem } from './legacyRuntime';

type Identity={id:number;request_id:string};
export type TimerReview=Identity & {preview:true;name:string;mark:string;revision:string};
type Receipt=Identity & {preview:false;removed:true;replayed:boolean};

export function mayDeleteLegacyTimer() {
  if(import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview')==='1') return false;
  const session=getAdminSession();
  return !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
    ['legacy_runtime.view','system.manage','timer_delete.manage'].every(k=>session.uniqueAuth.includes(k)));
}

export async function deleteLegacyTimer(row:LegacyTimerItem,key:string,signal:AbortSignal,review?:TimerReview) {
  const {id,mark,name}=row,token=getToken(),session=localStorage.getItem('admin_session');
  const current=()=>!signal.aborted && mayDeleteLegacyTimer() && token===getToken() && session===localStorage.getItem('admin_session');
  const matches=(r:TimerReview)=>r.preview===true && r.id===id && r.request_id===key && r.name===name && r.mark===mark
    && typeof r.revision==='string' && /^[a-f0-9]{64}$/u.test(r.revision);
  const invalid=()=>Error('旧任务或登录状态已变化，请刷新目录');
  if (!current() || !Number.isSafeInteger(id) || id<1 || id>2147483647 || row.is_open!==0
    || !/^[A-Za-z0-9_.:-]{1,50}$/u.test(mark) || !name?.trim() || (review && !matches(review))
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)) throw invalid();
  const result=await getData<TimerReview|Receipt>(request.get(`/system/timer/del/${id}`,{
    signal,headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['timer-delete',id,review?.revision??'preview',key].join(':'),
      'Cache-Control':'no-store',...(review?{'If-Match':'"'+review.revision+'"'}:{})},
  }));
  if(!current() || result?.id!==id || result.request_id!==key) throw invalid();
  if(review ? result.preview!==false || result.removed!==true || typeof result.replayed!=='boolean'
    : result.preview!==true || !matches(result)) throw invalid();
  return result;
}
