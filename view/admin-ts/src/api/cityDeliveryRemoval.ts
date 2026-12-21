import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { CityDeliveryRecord } from './cityDeliveryRecords';

type Identity = { id:number; request_id:string };
export type CityArchiveReview = Identity & { preview:true; order_id:string; status:number; fee:string; deduct_fee:string; revision:string };
type Receipt = Identity & { preview:false; removed:true; replayed:boolean };

export function mayArchiveCityRecord() {
  const session=getAdminSession();
  return !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
    ['city_delivery_record.view','order.manage','city_delivery_archive.manage'].every(k=>session.uniqueAuth.includes(k)));
}

export async function archiveCityRecord(record:CityDeliveryRecord,key:string,signal:AbortSignal,review?:CityArchiveReview) {
  const {id,order_id,status,fee,deduct_fee}=record;
  const token=getToken(), session=localStorage.getItem('admin_session');
  const valid=()=>!signal.aborted && mayArchiveCityRecord() && token===getToken() && session===localStorage.getItem('admin_session');
  const matches=(r:CityArchiveReview)=>r.preview===true && r.id===id && r.request_id===key && r.order_id===order_id &&
    r.status===status && r.fee===fee && r.deduct_fee===deduct_fee && typeof r.revision==='string' && /^[0-9a-f]{64}$/u.test(r.revision);
  const invalid=()=>Error('配送记录或登录状态已变化，请重新核对');
  if (!valid() || !Number.isSafeInteger(id) || id<1 || id>2147483647 || ![-1,4,6,10,1000].includes(status)
    || !/^[A-Za-z0-9._:-]{1,32}$/u.test(order_id) || fee===null || deduct_fee===null || (review && !matches(review))
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)) throw invalid();
  const result=await getData<CityArchiveReview|Receipt>(request.delete(`/order/delivery_order/${id}`,{
    signal,headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['city-record',id,review?.revision??'preview',key].join(':'),
      ...(review?{'If-Match':'"'+review.revision+'"'}:{})},
  }));
  if (!valid() || result?.id!==id || result.request_id!==key) throw invalid();
  if (review ? result.preview!==false || result.removed!==true || typeof result.replayed!=='boolean'
    : result.preview!==true || !matches(result)) throw invalid();
  return result;
}
