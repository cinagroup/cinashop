import type { DbClient } from '@/lib/di';
import { orderWaybillJob, storeOrder, storeOrderCartInfo, storeOrderStatus } from '@/models/schema';

export const labelTables = [orderWaybillJob, storeOrderStatus, storeOrderCartInfo, storeOrder];
export const labelUrl = (id: number) => 'https://labels.example/' + id + '.png';
export const labelResult = (id: number) => ({ id: id + 100, order_id: id, fulfilled_order_id: id, label_url: labelUrl(id) });
export async function issuedFixture(db: DbClient) {
  for (const table of labelTables) await db.delete(table);
  const base = { paid: 1, uid: 51, totalNum: 1, userPhone: 'PRIVATE', realName: 'PRIVATE' };
  await db.insert(storeOrder).values([
    { ...base, id: 20, orderId: 'WX20', pid: -1, supplierAllocationStatus: 2 },
    { ...base, id: 30, orderId: 'WX30', pid: -1, totalNum: 2 },
    { ...base, id: 40, orderId: 'WX40', pid: -1, totalNum: 2, supplierId: 7 },
  ]);
  for (const [id, supplierId, pid, split] of [[11,0,0,0],[12,7,0,0],[21,7,20,0],[22,8,20,0],[31,0,30,1],[41,7,40,1]]) {
    const jobId = id + 100, source = split ? pid : id, tracking = 'SF' + id;
    const dump = JSON.stringify({ com: 'SF', from_name: 'PRIVATE', from_tel: 'PRIVATE', from_addr: 'PRIVATE',
      temp_id: 'TEMP', waybill_job_id: jobId });
    await db.insert(storeOrder).values({ ...base, id, orderId: 'WX' + id, pid, supplierId, status: 1, deliveryType: 'express',
      deliveryName: '顺丰', deliveryCode: 'SF', deliveryId: tracking, expressDump: dump, kuaidiLabel: labelUrl(id), isStockUp: 1 });
    await db.insert(storeOrderCartInfo).values({ oid: id, cartId: String(id), uid: base.uid, cartNum: 1,
      productId: 55, type: supplierId ? 2 : 0, relationId: supplierId, splitStatus: split ? 2 : 0,
      oldCartId: split ? String(pid) : '', cartInfo: JSON.stringify({ oid: source, uid: base.uid, product: { id: 55, supplier_id: supplierId } }) });
    const key = crypto.randomUUID();
    await db.insert(orderWaybillJob).values({ id: jobId, eventKey: 'order.waybill:' + key, requestKey: key, requestHash: 'd'.repeat(64),
      actorType: supplierId ? 'supplier' : 'admin', actorId: 9, rootOrderId: pid || id, orderId: source, orderNo: 'WX' + source,
      fulfilledOrderId: id, fulfillmentMode: split ? 'split' : 'whole', supplierId, carrierId: 7, carrierCode: 'SF', carrierName: '顺丰',
      cartSelection: split ? JSON.stringify([{ cartId: String(source), cartNum: 1 }]) : '[]',
      templateId: 'TEMP', senderName: 'PRIVATE', senderPhone: 'PRIVATE', senderAddress: 'PRIVATE', carrierConfig: 'PRIVATE',
      status: 'SENT', sentTime: 123, trackingNumber: tracking, labelUrl: labelUrl(id), providerReference: 'PRIVATE' });
    await db.insert(storeOrderStatus).values({ oid: pid || id, changeType: 'waybill_delivery', changeTime: 122,
      changeMessage: JSON.stringify({ v: 1, account: jobId, request: 'd'.repeat(64), split: Boolean(split),
        order_id: id, remaining_order_id: split ? id + 1 : null }) });
  }
}

export async function labelSnapshot(db: DbClient) {
  return [await db.select().from(orderWaybillJob).orderBy(orderWaybillJob.id),
    await db.select().from(storeOrderStatus).orderBy(storeOrderStatus.id),
    await db.select().from(storeOrder).orderBy(storeOrder.id),
    await db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id)];
}
