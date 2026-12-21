import { lockLocalPaymentAdmissionTx } from '@/services/payment/LocalPaymentAdmission';
import { sql } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { offlinePaymentClock as clock, offlinePaymentSource as source, assertOfflinePaymentEligible as eligible,
  settleOfflineOrder } from '@/services/order/OfflineOrderSettlement';
import { assertSupplierOfflinePaymentOperationReadable } from '@/migrations/supplierOfflinePaymentOperation';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';
import { prepareSupplierOfflinePayment, assertSupplierPaymentRevision, supplierPaymentConflict,
  supplierPaymentHash, supplierPaymentId, supplierPaymentOperationId, supplierPaymentRevision } from './SupplierOfflinePaymentInput';
import { appendSupplierOfflinePaymentOperation, readSupplierOfflinePaymentOperation, replaySupplierOfflinePaymentOperation,
  supplierOfflinePaymentReceipt, unknownSupplierOfflinePayment, lockSupplierOfflinePaymentOperation,
  type SupplierOfflinePaymentReceipt } from './SupplierOfflinePaymentOperation';
import { HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { emitOperationalEvent } from '@/utils/observability';

function failed(error: unknown): never {
  let cause = error;
  for (let depth = 0; depth < 8 && cause && typeof cause === 'object'; depth++) {
    const code = 'code' in cause ? String(cause.code) : '';
    if (['55P03', '40P01', '40001'].includes(code)) throw Object.assign(new HttpApiException('收款订单或权限正在变化，请核对原操作', 409, 409), { cause: error });
    if (['42501', '57014', '42P01', '42703', '23514'].includes(code)) throw Object.assign(new ServiceUnavailableException('供应商收款凭据或运行权限尚未就绪'), { cause: error });
    cause = 'cause' in cause ? cause.cause : undefined;
  }
  throw error;
}
export class SupplierOfflinePaymentService {
  constructor(private readonly container: Container, private readonly appKey: string,
    private readonly effects?: { dispatch(outboxId: number): Promise<void> }) {}
  private async transaction<T>(actor: SupplierVideoActor, write: boolean, run: (tx: DbClient) => Promise<T>): Promise<T> {
    try { return await withTx(this.container, async tx => {
      await tx.execute(sql.raw(write ? 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' : 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'));
      await tx.execute(sql`SELECT set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true)`);
      if (write) await lockLocalPaymentAdmissionTx(tx);
      if (write) await tx.execute(sql`LOCK TABLE ONLY public.system_admin, ONLY public.system_supplier, ONLY public.system_role, ONLY public.system_menus IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      await assertSupplierVideoAuthority(tx, actor, null);
      const result = await run(tx);
      await assertSupplierVideoAuthority(tx, actor, null);
      return result;
    }); } catch (error) { return failed(error); }
  }
  async seed(id: number, actor: SupplierVideoActor) {
    supplierPaymentId(id);
    return this.transaction(actor, false, async tx => {
      await assertSupplierVideoAuthority(tx, actor, 'supplier.order.view'); await assertSupplierOfflinePaymentOperationReadable(tx);
      const state = await source(tx, id, actor); await eligible(tx, state);
      return { id, order_no: state.order.orderId, amount: state.order.payPrice, gain_integral: state.order.gainIntegral,
        cash_required: state.order.payPrice !== '0.00', revision: supplierPaymentRevision(this.appKey, actor, state) };
    });
  }
  async pay(id: number, body: unknown, actor: SupplierVideoActor): Promise<SupplierOfflinePaymentReceipt> {
    const intent = prepareSupplierOfflinePayment(id, body, actor);
    const done = await this.transaction(actor, true, async tx => {
      const replay = await replaySupplierOfflinePaymentOperation(tx, intent, actor);
      if (replay) return { receipt: replay, outboxId: null };
      await assertSupplierVideoAuthority(tx, actor, 'supplier.order.manage');
      await tx.execute(sql`LOCK TABLE ONLY public.store_order, ONLY public.store_order_cart_info, ONLY public.store_order_refund,
        ONLY public.payment_reconciliation_case IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      await lockOrderSettlement(tx, id);
      const before = await source(tx, id, actor, true); await eligible(tx, before, true);
      assertSupplierPaymentRevision(intent.revision, supplierPaymentRevision(this.appKey, actor, before));
      if (intent.order_no !== before.order.orderId || intent.amount !== before.order.payPrice) throw supplierPaymentConflict('原订单或实际收款金额已变化');
      const audit = { changeType: 'supplier_order_offline', changeMessage: `供应商 ${actor.supplierId} / 管理员 ${actor.id} / 原请求 ${intent.operation_id} 确认实际线下收款` };
      return settleOfflineOrder(tx, before, this.appKey, audit,
        async db => { await assertSupplierVideoAuthority(db, actor, 'supplier.order.manage'); },
        (now, primary, event) => appendSupplierOfflinePaymentOperation(tx, { operation_id: intent.operation_id, actor_id: actor.id, supplier_id: actor.supplierId,
        order_id: id, request_hash: supplierPaymentHash(intent), state: 'committed', intent, source: before, source_hash: supplierPaymentHash(before),
        evidence: { primary_audit_id: primary.id, outbox_id: event.id }, result: { id, order_no: intent.order_no, paid: 1, pay_type: 'offline', pay_price: intent.amount, pay_time: now }, created_at: now }));
    });
    if (this.effects && done.outboxId !== null) try { await this.effects.dispatch(done.outboxId); }
    catch { emitOperationalEvent('error', { event: 'supplier_offline_payment_dispatch_failed', component: 'queue', outcome: 'retry', operation: 'supplier_offline_payment', errorCode: 'dispatch_pending' }); }
    return done.receipt;
  }
  async receipt(id: string, actor: SupplierVideoActor) {
    supplierPaymentOperationId(id);
    return this.transaction(actor, false, async tx => {
      const row = await readSupplierOfflinePaymentOperation(tx, id, actor);
      return row ? supplierOfflinePaymentReceipt(row) : unknownSupplierOfflinePayment(id, actor);
    });
  }
  async resolve(id: string, orderId: number, actor: SupplierVideoActor) {
    supplierPaymentOperationId(id); supplierPaymentId(orderId);
    return this.transaction(actor, true, async tx => {
      await lockSupplierOfflinePaymentOperation(tx, id);
      const row = await readSupplierOfflinePaymentOperation(tx, id, actor);
      if (row) {
        if (row.order_id !== orderId) throw supplierPaymentConflict('原收款订单不一致');
        return supplierOfflinePaymentReceipt(row);
      }
      return appendSupplierOfflinePaymentOperation(tx, { operation_id: id, actor_id: actor.id, supplier_id: actor.supplierId,
        order_id: orderId, request_hash: '', state: 'not_applied', intent: null, source: null, source_hash: '', evidence: null, result: null, created_at: await clock(tx) });
    });
  }
}
