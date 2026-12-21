import { createHmac } from 'node:crypto';
import { and, eq, like, sql } from 'drizzle-orm';
import { withSupplierRefundTx } from './SupplierRefundTransaction';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { decimalToCents } from '@/services/order/OrderBrokerageService';
import { refusalConflict, refusalDecision, reviewOrderRefusal, verifyOrderRefusal } from '@/services/order/OrderRefusalReview';
import { StoreOrderRefundService } from '@/services/order/StoreOrderRefundService';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { supplierOrderRefusalGrants } from './SupplierPermissionService';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

const path = '/supplierapi/order/no_refund/';
const type = 'supplier_self_refusal';
const page = '供应商订单售后拒绝';

export class SupplierOrderRefusalService {
  constructor(private readonly container: Container, private readonly env: Env, private readonly actor: SupplierVideoActor) {}

  private transaction<T>(write: boolean, work: (tx: DbClient) => Promise<T>) {
    return withSupplierRefundTx(this.container, this.actor, supplierOrderRefusalGrants, write, work, refusalConflict);
  }

  form(id: number) {
    return this.transaction(false, async tx => {
      const { o, r, revision } = await reviewOrderRefusal(tx, id, this.actor, this.env, { supplierId: this.actor.supplierId });
      return { action: path + id, method: 'PUT', order_id: id, order_no: o.no, refund_id: r.id, refund_no: r.no,
        refund_price: r.amount, refund_num: r.quantity, apply_type: r.apply, revision,
        fields: [{ field: 'refuse_reason', type: 'textarea', title: '拒绝原因', required: true, maxlength: 240 }] };
    });
  }

  async save(id: number, key: string | undefined, body: Record<string, unknown>) {
    const { refundId, reason, revision } = refusalDecision(body);
    const { id: adminId, supplierId } = this.actor;
    const prefix = 'v1:' + normalizeOutRequestKey(key) + ':';
    const digest = createHmac('sha256', this.env.APP_KEY)
      .update(JSON.stringify([type, supplierId, adminId, prefix, id, refundId, reason, revision])).digest('hex');
    const action = prefix + refundId + ':' + digest;
    const result = { order_id: id, refund_id: refundId, outcome: 'refused' };
    return this.transaction(true, async tx => {
      // The same key must serialize even when a retry changes the order or application.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${[type, supplierId, adminId, prefix].join('/')}))`);
      const receipt = async () => {
        const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, adminId), eq(systemLog.merchantId, supplierId),
          eq(systemLog.type, type), like(systemLog.action, prefix + '%'))).limit(2);
        const row = rows[0];
        if (!row) return;
        if (rows.length !== 1 || row.id < 1 || row.method !== 'PUT' || row.action !== action || row.path !== path + id
          || row.page !== page || row.storeId !== 0 || row.addTime < 1) throw refusalConflict();
        return row;
      };
      if (await receipt()) return { ...result, replayed: true };
      const domain = { supplierId };
      const before = await reviewOrderRefusal(tx, id, this.actor, this.env, domain);
      const { o, r } = before;
      if (r.id !== refundId || before.revision !== revision) throw refusalConflict();
      await new StoreOrderRefundService(createContainerFromDb(tx), this.env).refuseRefund(refundId, reason, {
        expectedStoreId: 0, expectedSupplierId: supplierId, expectedUid: o.uid, expectedRefundOrderId: r.no,
        expectedStoreOrderId: id, expectedRefundAmountCents: decimalToCents(r.amount), expectedRefundedAmountCents: 0,
        requireSystemVisible: true, requirePaid: true,
        authorizeLockedDecision: async locked => {
          await assertSupplierVideoAuthority(locked, this.actor, supplierOrderRefusalGrants);
          if ((await reviewOrderRefusal(locked, id, this.actor, this.env, domain, true)).revision !== revision) throw refusalConflict();
        },
      });
      const addTime = Math.floor(Date.now() / 1000);
      const written = await tx.insert(systemLog).values({ type, adminId, merchantId: supplierId, action,
        method: 'PUT', path: path + id, page, addTime }).returning({ id: systemLog.id });
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const check = await receipt();
      if (!check || written.length !== 1 || written[0].id !== check.id || check.addTime !== addTime) throw refusalConflict();
      await verifyOrderRefusal(tx, before, reason, this.env);
      return { ...result, replayed: false };
    });
  }
}
