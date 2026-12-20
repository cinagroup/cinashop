import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { CityDeliveryRecord } from './cityDeliveryRecords';

export type Reason = { id:number; reason:string };
type Field = { field:string; type:string; required:boolean; options?:Reason[]; maxLength?:number };
type Form = { id:number; provider:string; delivery_no:string; status:number; fields:Field[]; can_submit:false; deduct_fee:null };

export function mayReadCityReasons() {
  const session=getAdminSession();
  return !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
    ['city_delivery_record.view','order.manage','city_delivery_cancel_form.view'].every(k=>session.uniqueAuth.includes(k)));
}

export async function cityCancelReasons(record:CityDeliveryRecord,signal:AbortSignal):Promise<Reason[]> {
  const { id,station_type,delivery_no,status }=record;
  const token=getToken(), session=localStorage.getItem('admin_session');
  const valid=()=>!signal.aborted && mayReadCityReasons() && token===getToken() && session===localStorage.getItem('admin_session');
  const invalid=()=>Error('配送记录或登录状态已变化，请刷新后重试');
  if (!valid() || !Number.isSafeInteger(id) || id<1 || id>2147483647 || ![0,2,100].includes(status) ||
    ![1,2].includes(station_type) || !/^[A-Za-z0-9._:-]{1,32}$/u.test(delivery_no)) throw invalid();
  const form=await getData<Form>(request.get(`/order/delivery_order/cancelForm/${id}`,{signal}));
  const dada=station_type===1;
  if (!valid() || form?.id!==id || form.status!==status || form.delivery_no!==delivery_no ||
    form.provider!==(dada?'dada':'uu') || form.deduct_fee!==null || form.can_submit!==false ||
    !Array.isArray(form.fields) || form.fields.length!==(dada?2:1)) throw invalid();
  const reason=form.fields[dada?1:0];
  if (reason?.field!=='cancel_reason' || reason.type!=='textarea' || reason.required!==!dada ||
    reason.maxLength!==255) throw invalid();
  if (!dada) return [];
  const list=form.fields[0], rows=list?.options;
  if (list?.field!=='cancel_reason_id' || list.type!=='select' || list.required!==true ||
    !Array.isArray(rows) || !rows.length || rows.length>100 || new Set(rows.map(row=>row?.id)).size!==rows.length) throw invalid();
  return rows.map(row=>{
    if (!Number.isSafeInteger(row?.id) || row.id<1 || row.id>2147483647 || typeof row.reason!=='string' ||
      !row.reason.trim() || [...row.reason].length>120 || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(row.reason)) throw invalid();
    return {id:row.id,reason:row.reason};
  });
}
