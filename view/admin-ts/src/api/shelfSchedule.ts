import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import { maySwitchShelfTimer, shelfGrants } from './shelfTimer';
import type { LegacyTimerItem } from './legacyRuntime';

export type Definition={mark:'auto_show';type:1;name:string;title:string;cycle:string;is_open:0|1};
type Result={request_id:string;id:number;managed:boolean;definition:Definition};
export type ScheduleReview=Result & {preview:true;revision:string;current:Definition|null};
type Receipt=Result & {preview:false;changed_ms:number;replayed:boolean};

export function mayDefineShelf(row:LegacyTimerItem|null) {
  if(import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview')==='1')return false;
  const session=getAdminSession();
  return !!getToken() && (!row || maySwitchShelfTimer(row)) && session?.userInfo.division_id===0 &&
    (session.userInfo.level===0 || [...shelfGrants,row?'shelf_schedule.update':'shelf_schedule.create']
      .every(k=>session.uniqueAuth.includes(k)));
}
function same(a:Definition|null,b:Definition|LegacyTimerItem|null) {
  if(!a || !b)return a===b;
  return a.type===b.type && a.mark===b.mark && a.name===b.name && a.title===b.title &&
    a.cycle===b.cycle && a.is_open===b.is_open;
}
export function scheduleRequest(row:LegacyTimerItem|null,draft:Definition,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session'),key=crypto.randomUUID();
  const id=row?.id??0, definition={...draft};
  const valid=()=>!signal.aborted && token===getToken() && session===localStorage.getItem('admin_session')
    && mayDefineShelf(row) && (!row || (Number.isSafeInteger(id) && id>0 && id<=2147483647));
  const invalid=()=>Error('任务或登录信息已变化，请重新核对');
  const matches=(r:ScheduleReview)=>r.preview===true && r.id===id && r.request_id===key &&
    same(r.definition,definition) && same(r.current,row) && typeof r.managed==='boolean' &&
    typeof r.revision==='string' && /^[a-f0-9]{64}$/u.test(r.revision);
  return async (review?:ScheduleReview)=>{
    if(!valid() || !same(definition,draft) || (review && !matches(review)))throw invalid();
    const options={signal,headers:{'Idempotency-Key':key,
      'X-Admin-Confirmed':['shelf-schedule',id,review?.revision??'preview',key].join(':'),
      ...(review?{'If-Match':'"'+review.revision+'"'}:{})}};
    const result=await getData<ScheduleReview|Receipt>(id
      ? request.post(`/system/timer/update/${id}`,definition,options)
      : request.post('/system/timer/save',definition,options));
    if(!valid() || !same(definition,draft) || result?.request_id!==key || !same(result.definition,definition))throw invalid();
    if(review ? result.preview!==false || result.managed!==true || typeof result.replayed!=='boolean' ||
      !Number.isSafeInteger(result.id) || result.id<1 || result.id>2147483647 || (id && result.id!==id) ||
      !Number.isSafeInteger(result.changed_ms) || result.changed_ms<1 : result.preview!==true || !matches(result))throw invalid();
    return result;
  };
}
