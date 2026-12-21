import request, {getData} from '@/utils/request';
import {getAdminSession, getToken} from '@/utils/auth';
import {orderNumber} from '@/utils/orderRead';

type Identity = { id:number; order_id:string; request_id:string };
export type ShipmentReview = Identity & { preview:true; amount:string; revision:string };
export type ShipmentReceipt = Identity & { preview:false; state:'accepted'|'cancelled'|'uncertain'|'rejected';
  local_cancelled:boolean; replayed:boolean };

export function mayCancelShipment() {
  const s=getAdminSession();
  return !!getToken() && s?.userInfo.division_id===0 && (s.userInfo.level===0 ||
    ['order.manage','waybill.manage','shipment_cancel.manage'].every(k=>s.uniqueAuth.includes(k)));
}

export async function shipmentCancellation(id:number, orderNo:string, key:string, signal:AbortSignal,
  reason?:string, review?:ShipmentReview) {
  const invalid=()=>Error('请核对寄件任务及取消记录');
  const token=getToken(),session=localStorage.getItem('admin_session');
  const current=()=>!signal.aborted && mayCancelShipment() && token===getToken() && session===localStorage.getItem('admin_session');
  if (!current() || !Number.isSafeInteger(id) || id<1 || id>2147483647 || orderNumber(orderNo)!==orderNo
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (reason!==undefined && (!reason || reason.trim()!==reason || [...reason].length>100))
    || (review && (!reason || review.id!==id || review.order_id!==orderNo || review.request_id!==key ||
      !/^[0-9a-f]{64}$/u.test(review.revision)))) throw invalid();
  const body=reason ? {order_no:orderNo,cancel_msg:reason} : {order_no:orderNo};
  const result=await getData<ShipmentReview|ShipmentReceipt>(request.post(`/order/shipment_cancel_order/${id}`,body,{
    signal, headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['shipment-cancel',id,reason?review?.revision??'preview':'lookup',key].join(':'),
      ...(review?{'If-Match':'"'+review.revision+'"'}:{})},
  }));
  if (!current() || result?.id!==id || result.order_id!==orderNo || result.request_id!==key) throw invalid();
  if (result.preview===true) {
    if (review || !reason || typeof result.amount!=='string' || !/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/u.test(result.amount)
      || typeof result.revision!=='string' || !/^[a-f0-9]{64}$/u.test(result.revision)) throw invalid();
  } else if (result.preview!==false || !['accepted','cancelled','rejected','uncertain'].includes(result.state)
    || typeof result.local_cancelled!=='boolean' || typeof result.replayed!=='boolean') throw invalid();
  return result;
}
