import { and, asc, eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeOrder, storeOrderCartInfo, userMoney } from '@/models/schema';
import { ValidateException } from '@/utils/errors';

/** PHP joins cart titles with "|" before choosing its single/multiple product label. */
function purchaseTitle(rows: { cartInfo: string | null }[]): string {
  let firstName: string | undefined;
  let multiple = false;
  for (const row of rows) {
    if (!row.cartInfo) continue;
    let snapshot: { product?: { storeName?: unknown }; productInfo?: { store_name?: unknown } } | null;
    try { snapshot = JSON.parse(row.cartInfo); }
    catch { continue; }
    const name = snapshot?.product?.storeName ?? snapshot?.productInfo?.store_name;
    if (typeof name !== 'string') continue;
    if (firstName !== undefined) { multiple = true; break; }
    const separator = name.indexOf('|');
    firstName = separator === -1 ? name : name.slice(0, separator);
    if (separator !== -1) { multiple = true; break; }
  }
  const name = firstName === '0' && !multiple ? '' : firstName ?? '';
  const prefix = Array.from(name).slice(0, multiple ? 9 : 10).join('');
  return `购买${prefix}${multiple ? '等' : ''}`;
}

/** Member balance history uses the physical order id for its refund-status lookup. */
export async function recordWalletOrderMoneyHistory(
  tx: DbClient, order: { id: number; uid: number }, amount: string, balance: string, now: number,
  type: 'pay_product' | 'pay_product_refund' = 'pay_product',
): Promise<void> {
  const carts = await tx.select({ cartInfo: storeOrderCartInfo.cartInfo }).from(storeOrderCartInfo)
    .where(eq(storeOrderCartInfo.oid, order.id)).orderBy(asc(storeOrderCartInfo.id));
  const refund = type === 'pay_product_refund';
  const [entry] = await tx.insert(userMoney).values({
    uid: order.uid, linkId: String(order.id), type, title: purchaseTitle(carts),
    number: amount, balance, pm: refund ? 1 : 0, status: 1, addTime: now,
    mark: refund ? `订单余额退款${amount}元` : `余额支付${amount}元购买商品`,
  }).returning({ id: userMoney.id });
  if (!entry) throw new ValidateException(refund ? '余额退款明细未写入' : '余额消费明细未写入');
}

/** A split order refunds through its original wallet payment, with that order's cart title. */
export async function recordWalletOrderRefundHistory(
  tx: DbClient, order: typeof storeOrder.$inferSelect, amount: string, balance: string, now: number,
): Promise<void> {
  let payment = { id: order.id, uid: order.uid };
  if (order.pid > 0) {
    const [parent] = await tx.select({ id: storeOrder.id, uid: storeOrder.uid }).from(storeOrder)
      .where(and(eq(storeOrder.id, order.pid), eq(storeOrder.uid, order.uid),
        eq(storeOrder.paid, 1), eq(storeOrder.payType, 'yue'))).limit(1);
    if (!parent) throw new ValidateException('无法核对余额退款的原支付订单');
    payment = parent;
  }
  await recordWalletOrderMoneyHistory(tx, payment, amount, balance, now, 'pay_product_refund');
}
