import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import { mayReadCityReasons, type Reason } from './cityCancelForm';
import type { CityDeliveryRecord } from './cityDeliveryRecords';

export function mayCancelDada(record:CityDeliveryRecord) {
  const session=getAdminSession();
  return mayReadCityReasons() && record.station_type===1 && [0,2].includes(record.status) &&
    (session?.userInfo.level===0 || !!session?.uniqueAuth.includes('city_delivery_cancel.manage'));
}

type Preview={id:number;preview:true;request_id:string;revision:string;expires_at:number;delivery_no:string;
  status:number;reason_label:string;deduct_fee:null;fee_locked:false};
type Receipt={id:number;preview:false;request_id:string;submission:'ACCEPTED'|'UNKNOWN';provider_cancelled:boolean;
  deduct_fee:string|null;fee_disputed:boolean;may_retry:false;replayed:boolean};
export async function reviewDadaCancellation(record:CityDeliveryRecord,choice:Reason,note:string,signal:AbortSignal) {
  const {id,delivery_no,status}=record,token=getToken(),session=localStorage.getItem('admin_session');
  const invalid=()=>Error('无法核实配送请求，请刷新详情');
  const verify=()=>{
    if(signal.aborted || !mayCancelDada(record) || !token || token!==getToken() || session!==localStorage.getItem('admin_session')
      || record.id!==id || record.delivery_no!==delivery_no || record.status!==status)throw invalid();
  };
  verify();
  if(!Number.isInteger(id) || id<1 || id>2147483647 || !note || note!==note.trim() || [...note].length>255 ||
    /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(note) || !Number.isSafeInteger(choice.id) || choice.id<1)throw invalid();
  const request_id=crypto.randomUUID();
  const draft={request_id,delivery_no,cancel_reason_id:choice.id,cancel_reason:note};
  async function post<T>(body:object) {
    verify();
    const result=await getData<T>(request.post(`/order/delivery_order/cancel/${id}`,body,{signal,timeout:45000}));
    verify();
    return result;
  }
  const info=await post<Preview>({...draft,action:'preview'});
  if(info?.preview!==true || info.request_id!==request_id || info.id!==id || info.status!==status ||
    info.reason_label!==choice.reason || info.delivery_no!==delivery_no || info.deduct_fee!==null || info.fee_locked!==false ||
    !/^[0-9a-f]{64}$/u.test(info.revision) || !Number.isSafeInteger(info.expires_at) ||
    info.expires_at*1000<=Date.now())throw invalid();
  const {revision,expires_at}=info;
  let used=false;
  return {request_id,delivery_no,reason:choice.reason,note,expires_at,async confirm(accept:boolean){
    if(accept!==true || used || expires_at*1000<=Date.now())throw invalid();
    used=true;
    const result=await post<Receipt>({...draft,action:'confirm',revision,expires_at,accept_actual_fee:true});
    if(result?.preview!==false || result.request_id!==request_id || result.id!==id || result.may_retry!==false ||
      !['ACCEPTED','UNKNOWN'].includes(result.submission) || typeof result.provider_cancelled!=='boolean' ||
      typeof result.fee_disputed!=='boolean' || (result.deduct_fee!==null &&
        (result.fee_disputed || typeof result.deduct_fee!=='string' || !/^(0|[1-9]\d{0,5})\.\d{2}$/u.test(result.deduct_fee))))throw invalid();
    return result;
  }};
}
