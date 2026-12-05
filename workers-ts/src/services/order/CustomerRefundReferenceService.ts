import { and, eq, sql } from 'drizzle-orm';
import { withTx, type Container } from '@/lib/di';
import { storeOrder, storeOrderRefund } from '@/models/schema';
import { themeDeadlines } from '@/services/content/ThemeReadService';
import { actorInDatabase, type BuyerReviewActor } from './BuyerReviewSession';
import { NotFoundException, ValidateException } from '@/utils/errors';

const MAX_INT32 = 2_147_483_647;

/** Only the canonical unreserved business-reference transport proved by the
 * existing notification route. A numeric-looking reference remains text. */
export function parseRefundReferenceQuery(raw: string): string {
  const match = /^\?refund_no=([A-Za-z0-9_-]{1,50})$/u.exec(raw);
  if (!match || match[0] !== raw) throw new ValidateException('退款链接无效');
  return match[1]!;
}

export interface RefundReferenceRow { id: number; uid: number; refundNo: string }

export function customerRefundReference(rows: readonly RefundReferenceRow[], uid: number, reference: string) {
  const row = rows[0];
  if (!Number.isInteger(uid) || uid <= 0 || uid > MAX_INT32 || parseRefundReferenceQuery('?refund_no=' + reference) !== reference
      || rows.length !== 1 || !row || row.uid !== uid || row.refundNo !== reference
      || !Number.isInteger(row.id) || row.id <= 0 || row.id > MAX_INT32) {
    throw new NotFoundException('退款记录不可用');
  }
  return { version: 1 as const, owner_uid: uid, refund_no: reference, refund_id: row.id };
}

/** Minimal private reference resolution; never falls back to numeric PK,
 * legacy raw detail, search, or a different owner's receipt. */
export class CustomerRefundReferenceService {
  constructor(private readonly container: Container, private readonly actor: BuyerReviewActor,
    private readonly authorize: () => Promise<void>) {}

  async read(rawQuery: string) {
    const reference = parseRefundReferenceQuery(rawQuery), uid = this.actor.uid;
    await this.authorize();
    const result = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      await actorInDatabase(tx, this.actor);
      const rows = await tx.select({ id: storeOrderRefund.id, uid: storeOrderRefund.uid, refundNo: storeOrderRefund.orderId })
        .from(storeOrderRefund).innerJoin(storeOrder, and(eq(storeOrder.id, storeOrderRefund.storeOrderId),
          eq(storeOrder.uid, storeOrderRefund.uid), eq(storeOrder.isDel, 0)))
        .where(and(eq(storeOrderRefund.uid, uid), eq(storeOrderRefund.isDel, 0), eq(storeOrderRefund.orderId, reference)))
        .limit(2);
      return customerRefundReference(rows, uid, reference);
    });
    // A concurrent revoked/changed account may not publish this receipt.
    await this.authorize();
    return result;
  }
}
