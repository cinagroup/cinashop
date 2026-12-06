import { and, eq, sql } from 'drizzle-orm';
import { withTx, type Container } from '@/lib/di';
import { otherOrder, storeIntegralOrder, storeOrder, storeOrderRefund, userRecharge } from '@/models/schema';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { actorInDatabase, type BuyerReviewActor } from './BuyerReviewSession';
import { NotFoundException, ValidateException } from '@/utils/errors';

const MAX_INT32 = 2_147_483_647;

export type OrderNoticeKind = 'order' | 'membership';

export function parseOrderNoticeReferenceQuery(raw: string): string {
  const match = /^\?order_no=([A-Za-z0-9_-]{1,32})$/u.exec(raw);
  if (!match || match[0] !== raw) throw new ValidateException('订单通知链接无效');
  return match[1]!;
}

interface ReferenceRow { uid: number; orderNo: string }
interface GoodsRow extends ReferenceRow { isDel: number; isSystemDel: number }
interface MembershipRow extends ReferenceRow { type: number; paid: number; isDel: number }
export interface OrderNoticeDomains {
  orders: readonly GoodsRow[];
  other: readonly MembershipRow[];
  recharge: readonly ReferenceRow[];
  integral: readonly ReferenceRow[];
  refund: readonly ReferenceRow[];
}

/** The original Mini notification used the same goods-detail URL for
 * membership settlement. Domain and ownership are facts of stored rows,
 * not consequences of numeric appearance, order prefixes or checkout keys.
 * Count even ineligible same-owner exact matches, so an ambiguous reference
 * cannot silently choose a surviving order or the wrong domain. */
export function customerOrderNoticeReference(domains: OrderNoticeDomains, uid: number, reference: string) {
  const { orders, other, recharge, integral, refund } = domains;
  const all = [...orders, ...other, ...recharge, ...integral, ...refund];
  if (!Number.isInteger(uid) || uid <= 0 || uid > MAX_INT32
      || parseOrderNoticeReferenceQuery('?order_no=' + reference) !== reference
      || all.length !== 1 || all[0]?.uid !== uid || all[0].orderNo !== reference) {
    throw new NotFoundException('订单通知不可用');
  }
  let kind: OrderNoticeKind;
  if (orders.length === 1 && orders[0]?.isDel === 0 && orders[0].isSystemDel === 0) kind = 'order';
  else if (other.length === 1 && (other[0]?.type === 0 || other[0]?.type === 1)
      && other[0].paid === 1 && other[0].isDel === 0) kind = 'membership';
  else throw new NotFoundException('订单通知不可用');
  return { version: 1 as const, owner_uid: uid, order_no: reference, kind };
}

/** A private minimal resolution snapshot; no detail read, payment state
 * change, receipt projection, fallback routing or provider invocation. */
export class CustomerOrderNoticeReferenceService {
  constructor(private readonly container: Container, private readonly actor: BuyerReviewActor,
    private readonly authorize: () => Promise<void>) {}

  async read(rawQuery: string) {
    const reference = parseOrderNoticeReferenceQuery(rawQuery), uid = this.actor.uid;
    await this.authorize();
    const result = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      await actorInDatabase(tx, this.actor);
      const orders = await tx.select({ uid: storeOrder.uid, orderNo: storeOrder.orderId,
        isDel: storeOrder.isDel, isSystemDel: storeOrder.isSystemDel }).from(storeOrder)
        .where(and(eq(storeOrder.uid, uid), eq(storeOrder.orderId, reference))).limit(2);
      const other = await tx.select({ uid: otherOrder.uid, orderNo: otherOrder.orderId,
        type: otherOrder.type, paid: otherOrder.paid, isDel: otherOrder.isDel }).from(otherOrder)
        .where(and(eq(otherOrder.uid, uid), eq(otherOrder.orderId, reference))).limit(2);
      const recharge = await tx.select({ uid: userRecharge.uid, orderNo: userRecharge.orderId }).from(userRecharge)
        .where(and(eq(userRecharge.uid, uid), eq(userRecharge.orderId, reference))).limit(2);
      const integral = await tx.select({ uid: storeIntegralOrder.uid, orderNo: storeIntegralOrder.orderId }).from(storeIntegralOrder)
        .where(and(eq(storeIntegralOrder.uid, uid), eq(storeIntegralOrder.orderId, reference))).limit(2);
      const refund = await tx.select({ uid: storeOrderRefund.uid, orderNo: storeOrderRefund.orderId }).from(storeOrderRefund)
        .where(and(eq(storeOrderRefund.uid, uid), eq(storeOrderRefund.orderId, reference))).limit(2);
      return customerOrderNoticeReference({ orders, other, recharge, integral, refund }, uid, reference);
    });
    await this.authorize();
    return result;
  }
}
