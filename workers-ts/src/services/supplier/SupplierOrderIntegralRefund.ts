import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { integralConfirmation, integralConflict, returnDiscountPoints, reviewIntegralRefund } from '@/services/order/OrderIntegralRefund';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { supplierIntegralRefundGrants } from './SupplierPermissionService';
import { withSupplierRefundTx } from './SupplierRefundTransaction';
import type { SupplierVideoActor } from './SupplierVideoAuthority';

const type = 'supplier_integral_refund', page = '本店订单补退抵扣积分';
export class SupplierOrderIntegralRefund {
  constructor(private readonly container: Container, private readonly env: Env, private readonly actor: SupplierVideoActor) {}

  form(id: number) {
    return withSupplierRefundTx(this.container, this.actor, supplierIntegralRefundGrants, false, async tx => {
      const { supplierId } = this.actor;
      const { source: { o, used, back, remaining }, revision } = await reviewIntegralRefund(tx, this.env, id, { supplierId }, this.actor);
      return { title: page, action: '/supplierapi/order/refund_integral/' + id, method: 'PUT', order_id: id, order_no: o.no,
        supplier_id: supplierId, use_integral: used, back_integral: back, request_id: crypto.randomUUID(), rules: [
          { field: 'revision', type: 'hidden', value: revision },
          { field: 'integral', type: 'inputNumber', value: remaining, title: '确认补退抵扣积分',
            props: { min: remaining, max: remaining, precision: 0 } },
        ] };
    }, integralConflict);
  }

  save(id: number, request: string | undefined, body: Record<string, unknown>) {
    const { supplierId, id: adminId } = this.actor;
    const { integral, revision } = integralConfirmation(body);
    const key = normalizeOutRequestKey(request);
    const path = '/supplierapi/order/refund_integral/request/' + key;
    const action = (bill: number) => {
      const digest = createHmac('sha256', this.env.APP_KEY).update(JSON.stringify(
        [type, supplierId, adminId, id, key, integral, revision, bill])).digest('hex');
      return ['v1', id, integral, bill, digest].join(':');
    };
    return withSupplierRefundTx(this.container, this.actor, supplierIntegralRefundGrants, true, async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${[supplierId, adminId, key].join(':')}))`);
      const receipt = async () => {
        const rows = await tx.select().from(systemLog).where(and(eq(systemLog.adminId, adminId),
          eq(systemLog.merchantId, supplierId), eq(systemLog.path, path), eq(systemLog.type, type))).limit(2);
        if (!rows.length) return null;
        const [row] = rows;
        const bill = Number(row.action.split(':')[3]);
        if (rows.length !== 1 || row.id < 1 || !Number.isSafeInteger(bill) || bill < 1 || bill > 2147483647
          || row.action !== action(bill) || row.method !== 'PUT' || row.page !== page || row.storeId || row.addTime < 1)
          throw integralConflict();
        return { bill, row };
      };
      const prior = await receipt();
      if (prior) return { order_id: id, integral, bill_id: prior.bill, replayed: true };
      const scope = { supplierId };
      const current = await reviewIntegralRefund(tx, this.env, id, scope, this.actor, true);
      if (current.revision !== revision || current.source.remaining !== integral) throw integralConflict();
      const result = await returnDiscountPoints(tx, this.env, scope, current.source);
      const addTime = Math.floor(Date.now() / 1000);
      const [written] = await tx.insert(systemLog).values({ type, adminId, merchantId: supplierId, path,
        method: 'PUT', action: action(result.billId), page, addTime }).returning({ id: systemLog.id });
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const saved = await receipt();
      if (!written || !saved || saved.row.id !== written.id || saved.bill !== result.billId || saved.row.addTime !== addTime)
        throw integralConflict();
      await result.verify();
      return { order_id: id, integral, bill_id: result.billId, replayed: false };
    }, integralConflict);
  }
}
