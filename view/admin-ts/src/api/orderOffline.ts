import request, { getData } from '@/utils/request';

type Order = { id: number; orderId: string; payPrice: string };
type Preview = { id: number; supplier_id: number; order_no: string; amount: string; request_id: string; expires_at: number; revision: string };
type Receipt = Omit<Preview, 'expires_at' | 'revision'> & { paid: 1; pay_time: number; replayed: boolean };
function send<T>(id: number, supplier: number, body: object, signal: AbortSignal, key?: string) {
  if (![id, supplier].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647) || !id || signal.aborted)
    throw Error('请重新核对订单归属');
  const headers = key ? { 'Idempotency-Key': key, 'X-Admin-Confirmed': 'order-offline' } : undefined;
  return supplier
    ? getData<T>(request.post(`/supplier/order/pay_offline/${id}`, body, { signal, headers }))
    : getData<T>(request.post(`/order/pay_offline/${id}`, body, { signal, headers }));
}
export async function reviewCollection(order: Order, supplier_id: number, signal: AbortSignal) {
  const row = await send<Preview>(order.id, supplier_id, { action: 'preview', supplier_id }, signal);
  if (row?.id !== order.id || row.supplier_id !== supplier_id || row.order_no !== order.orderId || row.amount !== order.payPrice
    || !/^(0|[1-9]\d{0,9})\.\d{2}$/.test(row.amount) || !Number.isSafeInteger(row.expires_at) || row.expires_at <= Date.now() / 1000
    || !/^[a-f0-9]{64}$/.test(row.revision) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(row.request_id))
    throw Error('订单或金额已变化，请刷新核对');
  return row;
}
export async function collectOffline(preview: Preview, confirmedAmount: string, signal: AbortSignal) {
  const { id, supplier_id, request_id, order_no, amount, expires_at, revision } = preview;
  if (confirmedAmount !== amount) throw Error('输入的实收金额不一致');
  const body = { action: 'confirm', supplier_id, request_id, order_no, amount, expires_at, revision, cash_received: amount !== '0.00' };
  const row = await send<Receipt>(id, supplier_id, body, signal, request_id);
  if (row?.id !== id || row.order_no !== order_no || row.supplier_id !== supplier_id || row.request_id !== request_id
    || row.amount !== amount || row.paid !== 1 || !Number.isSafeInteger(row.pay_time) || row.pay_time <= 0 || typeof row.replayed !== 'boolean')
    throw Error('回执不一致，请核对原订单');
  return row;
}
