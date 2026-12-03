import { asc, eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeOrderCartInfo, userMoney } from '@/models/schema';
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
): Promise<void> {
  const carts = await tx.select({ cartInfo: storeOrderCartInfo.cartInfo }).from(storeOrderCartInfo)
    .where(eq(storeOrderCartInfo.oid, order.id)).orderBy(asc(storeOrderCartInfo.id));
  const [entry] = await tx.insert(userMoney).values({
    uid: order.uid, linkId: String(order.id), type: 'pay_product', title: purchaseTitle(carts),
    number: amount, balance, pm: 0, status: 1, mark: `余额支付${amount}元购买商品`, addTime: now,
  }).returning({ id: userMoney.id });
  if (!entry) throw new ValidateException('余额消费明细未写入');
}
