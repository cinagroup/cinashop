import { and, eq, gt, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, supplierFlowingWater as flow, supplierTransactions as trade, user } from '@/models/schema';
import { NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { supplierCustomerReadGrants } from './SupplierPermissionService';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierReadSnapshot, supplierSnapshotObject } from './SupplierReadSupport';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

const missing = () => new NotFoundException('未找到本店付款顾客');
const tooLarge = () => new ServiceUnavailableException('本店付款记录过多，无法完整核对');

// Match the pair written by recordSupplierPayment for each paid fulfillment.
// A delivery recipient, an order header or either ledger alone is insufficient.
async function payments(db: DbClient, supplierId: number, uid: number) {
  const rows = await db.select({
    id: order.id, root: sql<number>`coalesce(nullif(${order.pid},0),${order.id})`, total: order.totalNum,
    paidAt: order.payTime, amount: order.payPrice,
  }).from(order)
    .innerJoin(flow, and(eq(flow.supplierId, order.supplierId), eq(flow.uid, order.uid), eq(flow.linkId, order.orderId),
      sql`${flow.orderId}='P'||${order.orderId}`, eq(flow.pm, 1), eq(flow.type, 1), eq(flow.isDel, 0), inArray(flow.status, [0, 1]),
      eq(flow.tradeTime, order.payTime), eq(flow.payType, order.payType), eq(flow.payPrice, order.payPrice),
      eq(flow.payPostage, order.payPostage), eq(flow.totalPrice, order.totalPrice)))
    .innerJoin(trade, and(eq(trade.orderId, flow.orderId), eq(trade.supplierId, flow.supplierId), eq(trade.uid, flow.uid),
      eq(trade.linkId, flow.linkId), eq(trade.type, 1), eq(trade.pm, 1), eq(trade.isDel, 0),
      eq(trade.tradeTime, flow.tradeTime), eq(trade.payType, flow.payType), eq(trade.payPrice, flow.payPrice),
      eq(trade.payPostage, flow.payPostage), eq(trade.totalPrice, flow.totalPrice)))
    .where(and(eq(order.supplierId, supplierId), eq(order.uid, uid), gt(order.id, 0), gte(order.pid, 0),
      eq(order.paid, 1), eq(order.isDel, 0), eq(order.isSystemDel, 0), eq(order.storeId, 0), eq(order.merId, 0),
      gt(order.payTime, 0), inArray(order.supplierAllocationStatus, [0, 2]),
      sql`${order.payPrice} BETWEEN 0 AND 9999999999.99 AND ${order.totalPrice} BETWEEN 0 AND 9999999999.99
        AND ${order.payPostage} BETWEEN 0 AND ${order.payPrice} AND btrim(${order.orderId}) NOT IN ('','0')
        AND NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${order.id})
        AND (${order.pid}=0 OR EXISTS (SELECT 1 FROM ${order} parent WHERE parent.id=${order.pid}
          AND parent.pid=-1 AND parent.uid=${order.uid} AND parent.is_del=0 AND parent.is_system_del=0
          AND parent.paid=1 AND parent.pay_type=${order.payType} AND parent.pay_time=${order.payTime}
          AND parent.store_id=0 AND parent.mer_id=0 AND (parent.supplier_id=${order.supplierId}
            OR (parent.supplier_id=0 AND parent.supplier_allocation_status=2))))`))
    .orderBy(order.id).limit(501);
  if (!rows.length) throw missing();
  if (rows.length > 500) throw tooLarge();
  const totals = new Map<number, number>();
  const seen = new Set<string>();
  const items = await boundedOrderCartRows(db, rows, 65536, 2000);
  for (const item of items) {
    if (item.oversized) throw tooLarge();
    const key = item.oid + ':' + item.cartId;
    if (item.uid !== uid || item.type !== 2 || item.relationId !== supplierId || item.productId <= 0 || item.cartNum <= 0
      || !item.cartId.trim() || seen.has(key) || ![0, 1].includes(item.isGift)) throw missing();
    const snapshot = parseSupplierSnapshot(item.cartInfo, 65536);
    if (!snapshot) throw missing();
    function match(value: unknown, expected: number) {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missing();
    }
    match(snapshot.uid, uid);
    match(snapshot.oid, item.oid);
    match(snapshot.product_id, item.productId);
    match(snapshot.productId, item.productId);
    for (const field of ['', 'product', 'productInfo', 'product_info']) {
      if (field && !Object.hasOwn(snapshot, field)) continue;
      const data = field ? supplierSnapshotObject(snapshot[field]) : snapshot;
      if (!data) throw missing();
      if (field) match(data.id, item.productId);
      for (const name of ['supplier_id', 'supplierId', 'relation_id', 'relationId']) match(data[name], supplierId);
      for (const name of ['store_id', 'storeId', 'mer_id', 'merId']) match(data[name], 0);
    }
    seen.add(key);
    totals.set(item.oid, (totals.get(item.oid) ?? 0) + item.cartNum);
  }
  if (rows.some(row => totals.get(row.id) !== row.total)) throw missing();
  return rows;
}

// Nicknames are free text. Suppress login fallbacks and common contact patterns.
function nickname(value: string) {
  const text = value.normalize('NFKC').trim();
  return /^[\p{L}][\p{L}\p{Nd}·_-]{0,31}$/u.test(text) && !/微信|手机|电话|wechat|password|token/iu.test(text)
    && (text.match(/[\p{Nd}零一二三四五六七八九〇幺]/gu)?.length ?? 0) < 5 ? text : '';
}

export function readSupplierCustomer(container: Container, actor: SupplierVideoActor, uid: number, detail: boolean) {
  return supplierReadSnapshot(container, async db => {
    await assertSupplierVideoAuthority(db, actor, supplierCustomerReadGrants);
    if (uid >= 1_000_000_000) throw missing();
    const records = await payments(db, actor.supplierId, uid).catch(error => {
      if (error instanceof ValidateException) throw missing();
      throw error;
    });
    const [buyer] = await db.select({ nickname: sql<string>`CASE WHEN lower(btrim(normalize(${user.nickname}, NFKC))) IN
      (lower(btrim(normalize(${user.account}, NFKC))), lower(btrim(normalize(${user.realName}, NFKC))), ${user.phone}, ${user.cardId})
      THEN '' ELSE ${user.nickname} END` }).from(user)
      .where(and(eq(user.uid, uid), eq(user.isDel, 0), isNull(user.deleteTime), eq(user.status, 1))).limit(1);
    if (!buyer) throw missing();
    const summary = { uid, nickname: nickname(buyer.nickname), pay_count: new Set(records.map(item => item.root)).size };
    const times = records.map(item => item.paidAt);
    const cents = records.reduce((sum, item) => sum + BigInt(item.amount.replace('.', '')), 0n);
    await assertSupplierVideoAuthority(db, actor, supplierCustomerReadGrants);
    return detail ? { ...summary, order_count: records.length, first_pay_time: Math.min(...times), last_pay_time: Math.max(...times),
      paid_amount: String(cents / 100n) + '.' + String(cents % 100n).padStart(2, '0') } : summary;
  });
}
