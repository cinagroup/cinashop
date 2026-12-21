import request, { getData } from '@/utils/request';
import { getToken,getAdminSession } from '@/utils/auth';
import type { RechargeOrderRow } from './rechargeOrders';

export function mayDeleteRecharge(row:RechargeOrderRow) {
  const session=getAdminSession();
  return !!getToken() && session?.userInfo.division_id===0 && (session.userInfo.level===0 ||
    ['recharge_order.view','recharge_order.delete'].every(key=>session.uniqueAuth.includes(key)))
    && row.paid===0 && row.pay_time===0 && row.refund_price==='0.00'
    && [row.id,row.uid,row.add_time].every(v=>Number.isSafeInteger(v) && v>0 && v<=2147483647)
    && /^cz[A-Za-z0-9_-]{1,30}$/u.test(row.order_id)
    && [row.price,row.give_price].every(v=>/^(0|[1-9]\d{0,9})\.\d{2}$/u.test(v)) && row.price!=='0.00'
    && ['routine','weixin','weixinh5','alipay'].includes(row.recharge_type);
}

type Receipt={id:number;deleted:true;replayed:boolean};
export async function deleteUnpaidRecharge(row:RechargeOrderRow,key:string,signal:AbortSignal) {
  const token=getToken(),session=localStorage.getItem('admin_session'),actor=getAdminSession()?.userInfo.id;
  const active=()=>!signal.aborted && mayDeleteRecharge(row) && token===getToken() && session===localStorage.getItem('admin_session');
  if (!actor || !active() || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key))
    throw Error('请重新核对删除审批');
  const {id,order_id,uid,price,give_price,add_time,recharge_type}=row;
  const receipt=await getData<Receipt>(request.delete(`/finance/recharge/${id}`,{signal,headers:{
    'X-Recharge-Delete-Scope':'v1:admin:'+actor,'Idempotency-Key':key,
    'X-Admin-Confirmed':['recharge-delete',id,order_id,uid,price,give_price,add_time,recharge_type,key].join(':'),
  }}));
  if (!active() || receipt?.id!==id || receipt.deleted!==true || typeof receipt.replayed!=='boolean')
    throw Error('删除回执不一致');
  return receipt;
}
