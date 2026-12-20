import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, getTableName, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { paymentReconciliationAction, paymentReconciliationCase, storeOrder, storeOrderCartInfo, storeOrderInvoice,
  storeOrderOutbox, storeOrderPromotions, storeOrderRefund, storeOrderStatus, systemLog, systemSupplier, user, userBill } from '@/models/schema';
import { assertOfflinePaymentEligible, offlinePaymentClock, offlinePaymentSource, settleOfflineOrder } from '@/services/order/OfflineOrderSettlement';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { lockLocalPaymentAdmissionTx } from '@/services/payment/LocalPaymentAdmission';
import { supplierPaymentCanonical, supplierPaymentConflict } from '@/services/supplier/SupplierOfflinePaymentInput';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion, independentSupplierParcel } from './AdminSupplierTrackingScope';

interface Target { id: number; supplier_id: number }
interface Confirmation extends Target {
  request_id: string; order_no: string; amount: string; revision: string; expires_at: number; cash_received: boolean;
}
const unavailable = () => new NotFoundException('没有可供平台确认线下收款的订单');
const grant = (target: Target) => target.supplier_id ? 'supplier_order_offline.manage' : 'order_offline.manage';
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'order.manage')))
    throw new AuthException('无权确认线下收款', ApiErrorCode.ERR_AUTH);
}
function sign(env: Env, actor: AdminAuthorityActor, purpose: string, value: unknown) {
  if (!env.APP_KEY) throw new ServiceUnavailableException('平台收款签名未配置');
  return createHmac('sha256', env.APP_KEY).update('cinashop.admin.offline.v1\0')
    .update(supplierPaymentCanonical([purpose, actor.id, actor.authVersion, actor.expiresAt, value])).digest('hex');
}

// A filtered absence of claims, refunds or prior receipts cannot admit payment.
async function requireFullEvidence(db: DbClient, supplier: number) {
  const tables = [paymentReconciliationAction, paymentReconciliationCase, storeOrder, storeOrderCartInfo,
    storeOrderInvoice, storeOrderOutbox, storeOrderPromotions, storeOrderRefund, storeOrderStatus, systemLog,
    user, userBill, ...(supplier ? [systemSupplier] : [])].map(table => getTableName(table));
  const rows = await db.execute(sql`SELECT relname FROM pg_catalog.pg_class
    WHERE relnamespace='public'::regnamespace AND relname IN ${tables}
    AND relkind='r' AND relpersistence='p' AND NOT relrowsecurity AND NOT relforcerowsecurity
    AND pg_catalog.has_table_privilege(oid,'SELECT') AND pg_catalog.to_regclass(quote_ident(relname))=oid`);
  if (rows.length !== tables.length) throw new ServiceUnavailableException('线下收款凭据无法完整核对');
}

async function scope(db: DbClient, env: Env, { id, supplier_id }: Target, lock: boolean) {
  const [row] = await db.select({ id: storeOrder.id, uid: storeOrder.uid, total: storeOrder.totalNum,
    supplierId: storeOrder.supplierId, number: storeOrder.orderId, version: sql<string>`xmin::text` }).from(storeOrder)
    .where(and(eq(storeOrder.supplierId, supplier_id), supplier_id ? independentSupplierParcel(id) : selfOperatedOrderScope([id]),
      eq(storeOrder.divisionId, 0), eq(storeOrder.divisionAgentId, 0), eq(storeOrder.divisionStaffId, 0),
      eq(storeOrder.activityId, 0), eq(storeOrder.pinkId, 0), eq(storeOrder.deliveryType, ''), eq(storeOrder.deliveryId, '')));
  if (!row || /^xx[0-9a-f]{30}$/u.test(row.number)
    || (await db.select({ id: storeOrder.id }).from(storeOrder).where(eq(storeOrder.orderId, row.number)).limit(2)).length !== 1)
    throw unavailable();
  await excludeDelegatedOrders(db, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, unavailable);
  if (supplier_id) return { row, owner: await activeSupplierParcelVersion(db, row, lock) };
  await verifySelfOperatedOrderContents(db, row, unavailable);
  return { row, owner: null };
}

async function review(db: DbClient, env: Env, actor: AdminAuthorityActor, target: Target,
  request: string, expires: number, write: boolean) {
  const ownership = await scope(db, env, target, write);
  const state = await offlinePaymentSource(db, target.id, { supplierId: target.supplier_id }, write);
  if (state.order.payTime !== 0) throw unavailable();
  await assertOfflinePaymentEligible(db, state, write);
  const revision = sign(env, actor, 'review', { ownership, state, request, expires });
  return { state, revision };
}

export function previewOfflinePayment(container: Container, env: Env, actor: AdminAuthorityActor, target: Target) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant(target)));
    await requireFullEvidence(db, target.supplier_id);
    const expires_at = Math.min(actor.expiresAt, await offlinePaymentClock(db) + 300);
    const request_id = crypto.randomUUID();
    const { state, revision } = await review(db, env, actor, target, request_id, expires_at, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { ...target, request_id, expires_at, revision, order_no: state.order.orderId, amount: state.order.payPrice };
  });
}

export function confirmOfflinePayment(container: Container, env: Env, actor: AdminAuthorityActor, intent: Confirmation) {
  const { id, supplier_id, order_no, request_id, expires_at, amount } = intent;
  const capability = grant(intent), type = 'order_offline', path = '/order/pay_offline/' + request_id;
  const page = supplier_id ? '平台确认供应商订单线下收款' : '平台确认自营订单线下收款';
  const audit = { changeType: 'admin_order_offline', changeMessage: `管理员 ${actor.id} 确认订单线下收款` };
  return withAdminAuthorityWriteTx(container, actor, capability, async (db, live) => {
    authorize(live);
    await lockLocalPaymentAdmissionTx(db);
    await db.execute(sql`LOCK TABLE ONLY public.store_order, ONLY public.store_order_cart_info, ONLY public.store_order_refund,
      ONLY public.payment_reconciliation_case IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const [assignment] = await db.execute(sql`SELECT to_regclass('public.store_order_fulfillment_assignment') IS NOT NULL AS installed`);
    if (assignment.installed) await db.execute(sql`LOCK TABLE ONLY public.store_order_fulfillment_assignment IN SHARE MODE NOWAIT`);
    await requireFullEvidence(db, supplier_id);
    await lockOrderSettlement(db, id);
    const check = async (tx: DbClient) => authorize(await loadAdminAuthorityLiveActor(tx, actor, capability));
    const logs = () => db.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.type, type), eq(systemLog.path, path))).limit(2);
    const proof = (time: number, primary: number, event: number) =>
      'id:' + id + ':' + sign(env, actor, 'receipt', { intent, time, primary, event });
    const replayed = (await logs()).length > 0;
    let outboxId: number | null = null;
    if (!replayed) {
      if (expires_at <= await offlinePaymentClock(db)) throw supplierPaymentConflict('收款预览已过期');
      const { state, revision } = await review(db, env, actor, intent, request_id, expires_at, true);
      if (!timingSafeEqual(Buffer.from(intent.revision), Buffer.from(revision))
        || state.order.orderId !== order_no || state.order.payPrice !== amount || intent.cash_received !== (amount !== '0.00'))
        throw supplierPaymentConflict();
      const result = await settleOfflineOrder(db, state, env.APP_KEY, audit, check, async (time, primary, event) => {
        if (time >= expires_at) throw supplierPaymentConflict('收款预览已过期');
        await recordLegacyMutation(db, { adminId: actor.id, page, path, type, method: 'POST', action: proof(time, primary.id, event.id) });
      });
      outboxId = result.outboxId;
    }
    // Delivery status can advance after commit. Replay only the original signed payment facts.
    const [order] = await db.select().from(storeOrder).where(eq(storeOrder.id, id));
    const entries = await logs();
    const primary = await db.select().from(storeOrderStatus).where(and(eq(storeOrderStatus.oid, id),
      eq(storeOrderStatus.changeType, audit.changeType))).limit(2);
    const events = await db.select().from(storeOrderOutbox).where(eq(storeOrderOutbox.eventKey, 'order.paid:' + id)).limit(2);
    const log = entries[0], event = events[0];
    if (!order || order.supplierId !== supplier_id || order.orderId !== order_no || order.paid !== 1 || order.payPrice !== amount
      || order.payType !== 'offline' || order.tradeNo !== '' || primary.length !== 1 || primary[0].changeTime !== order.payTime
      || primary[0].changeMessage !== audit.changeMessage || events.length !== 1 || event.aggregateId !== id
      || event.aggregateType !== 'order' || event.eventType !== 'order.paid'
      || supplierPaymentCanonical(event.payload) !== supplierPaymentCanonical({ orderId: id, orderNo: order_no })
      || entries.length !== 1 || log.page !== page || log.method !== 'POST' || log.storeId || log.merchantId || log.ip || log.adminName
      || log.action !== proof(order.payTime, primary[0].id, event.id)) throw supplierPaymentConflict();
    if (!replayed) await scope(db, env, intent, true);
    await check(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { outboxId, receipt: { id, supplier_id, order_no, request_id, amount, paid: 1, pay_time: order.payTime, replayed } };
  });
}
