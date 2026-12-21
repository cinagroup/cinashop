import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderStatus as history, systemLog } from '@/models/schema';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { verifyUnpaidCancellationLines } from '@/services/order/UnpaidOrderCancellationEvidence';
import { lockStoreOrderPaymentBoundary } from '@/services/payment/StoreOrderPaymentBoundary';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { excludeDelegatedOrders, verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion } from './AdminSupplierTrackingScope';

const scopes = {
  platform: { grant: 'order_delete.manage', title: '删除已取消的自营订单', path: 'order/' },
  supplier: { grant: 'supplier_order_delete.manage', title: '平台删除已取消的供应商订单', path: 'supplier/order/' },
} as const;
export type DeletionDomain = keyof typeof scopes;
type Command = { key: string; method: string; orders: { id: number; version: string }[] };
const missing = () => new NotFoundException('没有可供平台删除的已取消订单');
const conflict = () => new HttpApiException('订单或删除请求已变化，请重新核对', 409, 409);

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'order.manage')))
    throw new AuthException('无权删除平台订单', ApiErrorCode.ERR_AUTH);
}
function sign(env: Env, actor: AdminAuthorityActor, domain: DeletionDomain, data: unknown) {
  if (!env.APP_KEY) throw new ServiceUnavailableException('未配置订单删除确认签名');
  return createHmac('sha256', env.APP_KEY).update(JSON.stringify(['admin.order.delete.v1',
    actor.id, actor.authVersion, actor.expiresAt, domain, data])).digest('hex');
}

// Absence of financial and fulfillment evidence is a precondition. RLS or a
// missing relation cannot be treated as an empty ledger.
const relations = [
  'store_order', 'store_order_cart_info', 'store_order_status', 'store_order_refund', 'store_order_refund_payment',
  'store_order_invoice', 'store_order_writeoff', 'store_order_fulfillment_branch', 'order_waybill_job',
  'store_delivery_order', 'customer_city_delivery_job', 'customer_city_delivery_binding', 'store_order_outbox',
  'payment_callback_event', 'payment_reconciliation_case',
];
async function checkCatalog(db: DbClient, domain: DeletionDomain) {
  const required = domain === 'supplier' ? [...relations, 'system_supplier'] : relations;
  const entries = await db.execute<{ name: string }>(sql`SELECT relname AS name FROM pg_catalog.pg_class
    WHERE relnamespace='public'::regnamespace AND relname IN ${required} AND relkind='r' AND relpersistence='p'
      AND NOT relrowsecurity AND NOT relforcerowsecurity AND pg_catalog.has_table_privilege(oid,'SELECT')
      AND pg_catalog.to_regclass(quote_ident(relname))=oid`);
  if (entries.length !== required.length) throw new ServiceUnavailableException('无法核实订单关联记录');
}

async function state(db: DbClient, env: Env, domain: DeletionDomain, id: number, deleted: 0 | 1, lock: boolean, shop?: number) {
  const query = db.select({
    id: order.id, uid: order.uid, total: order.totalNum, supplierId: order.supplierId, orderNo: order.orderId,
    cartId: order.cartId, promotionsGive: order.promotionsGive, useIntegral: order.useIntegral,
    created: order.addTime, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${order})-'is_system_del')::text,'UTF8')),'hex')`,
  }).from(order).where(and(eq(order.id, id), eq(order.pid, 0), eq(order.isSystemDel, deleted), eq(order.isDel, 1),
    shop === undefined ? undefined : eq(order.supplierId, shop),
    eq(order.paid, 0), eq(order.status, -2), eq(order.payTime, 0), eq(order.tradeNo, ''),
    eq(order.refundStatus, 0), eq(order.refundType, 0), eq(order.refundPrice, '0.00'),
    eq(order.merId, 0), eq(order.storeId, 0), eq(order.staffId, 0), eq(order.clerkId, 0),
    eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
    eq(order.type, 0), eq(order.productType, 0), eq(order.activityId, 0), eq(order.pinkId, 0),
    eq(order.shippingType, 1), eq(order.deliveryUid, 0), eq(order.deliveryId, ''), eq(order.deliveryCode, ''),
    eq(order.deliveryName, ''), eq(order.deliveryType, ''), eq(order.fictitiousContent, ''), eq(order.isStockUp, 0),
    eq(order.erpId, 0), eq(order.erpOrderId, ''), eq(order.kuaidiLabel, ''), eq(order.kuaidiTaskId, ''), eq(order.kuaidiOrderId, 0),
    eq(order.supplierAllocationStatus, 0), domain === 'supplier' ? sql`${order.supplierId}>0` : eq(order.supplierId, 0),
    sql`coalesce(${order.expressDump},'')='' AND coalesce(${order.virtualInfo},'')=''
      AND octet_length(to_jsonb(${order})::text)<=262144`));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row || row.uid < 1 || row.total < 1 || row.created < 1 || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/u.test(row.orderNo)
    || /^0+$|^xx[0-9a-f]{30}$/u.test(row.orderNo)) throw missing();
  if (lock) await lockStoreOrderPaymentBoundary(db, row.orderNo);
  await excludeDelegatedOrders(db, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, missing);
  const [blocked] = await db.execute(sql`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM public.store_order WHERE pid=${id})
    OR EXISTS (SELECT 1 FROM public.payment_callback_event WHERE order_no=${row.orderNo})
    OR EXISTS (SELECT 1 FROM public.payment_reconciliation_case WHERE order_no=${row.orderNo})
    OR EXISTS (SELECT 1 FROM public.store_order_invoice WHERE order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_writeoff WHERE oid=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_refund WHERE store_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_refund_payment WHERE store_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_fulfillment_branch WHERE ${id} IN (payment_order_id,source_order_id,child_order_id))
    OR EXISTS (SELECT 1 FROM public.order_waybill_job WHERE ${id} IN (root_order_id,order_id,fulfilled_order_id,remaining_order_id)
      OR order_no=${row.orderNo})
    OR EXISTS (SELECT 1 FROM public.store_delivery_order WHERE oid=${id} OR order_id=${row.orderNo})
    OR EXISTS (SELECT 1 FROM public.customer_city_delivery_job WHERE ${id} IN (requested_order_id,root_order_id,order_id))
    OR EXISTS (SELECT 1 FROM public.customer_city_delivery_binding WHERE ${id} IN (root_order_id,order_id))
    OR EXISTS (SELECT 1 FROM public.store_order_outbox WHERE aggregate_type='order' AND aggregate_id=${id})`);
  if (blocked) throw missing();
  const events = db.select({ id: history.id, type: history.changeType, time: history.changeTime,
    version: sql<string>`xmin::text` }).from(history).where(eq(history.oid, id)).orderBy(asc(history.id)).limit(4);
  const timeline = await (lock ? events.for('share', { noWait: true }) : events);
  const types = timeline.map(event => event.type).join(',');
  if (!['cache_key_create_order,cancel', 'cache_key_create_order,cancel,remove_order'].includes(types)
    || timeline.some((event, index) => event.time < (timeline[index - 1]?.time ?? row.created))) throw missing();
  const contents = db.select({
    id: cart.id, version: sql<string>`xmin::text`, oid: cart.oid, uid: cart.uid, cartId: cart.cartId, oldCartId: cart.oldCartId,
    productId: cart.productId, skuUnique: cart.skuUnique, cartNum: cart.cartNum, refundNum: cart.refundNum,
    splitStatus: cart.splitStatus, splitSurplusNum: cart.splitSurplusNum, surplusNum: cart.surplusNum,
    isWriteoff: cart.isWriteoff, isGift: cart.isGift, staff: cart.staffId, delivery: cart.deliveryId,
    type: cart.type, supplier: cart.relationId,
    cartInfo: sql<string | null>`CASE WHEN octet_length(${cart.cartInfo}) <= 65536 THEN ${cart.cartInfo} END`,
  }).from(cart).where(eq(cart.oid, id)).orderBy(asc(cart.id)).limit(201);
  const items = await (lock ? contents.for('share', { noWait: true }) : contents);
  if (items.some(line => line.staff || line.delivery || line.supplier !== row.supplierId
    || line.type !== (domain === 'supplier' ? 2 : 0))) throw missing();
  let owner: string | null = null;
  try {
    verifyUnpaidCancellationLines({ ...row, totalNum: row.total, type: 0, refundStatus: 0, refundType: 0 }, items);
    if (domain === 'supplier') owner = await activeSupplierParcelVersion(db, row, lock);
    else await verifySelfOperatedOrderContents(db, row, missing);
  } catch (error) {
    // Invalid private cart contents must not reveal the reason for exclusion.
    if (error instanceof ValidateException || error instanceof NotFoundException) throw missing();
    throw error;
  }
  const { version, cartId: _ids, promotionsGive: _gifts, useIntegral: _points, ...fixed } = row;
  const lines = items.map(({ id, version }) => ({ id, version }));
  return { version, evidence: { fixed, owner, timeline, lines } };
}

// Tenant callers share only the read-only eligibility evidence, never the platform mutation.
export async function supplierCancellationEvidence(db: DbClient, env: Env, supplierId: number, lock: boolean) {
  if (!Number.isSafeInteger(supplierId) || supplierId < 1) throw missing();
  await checkCatalog(db, 'supplier');
  return (id: number) => state(db, env, 'supplier', id, 0, lock, supplierId);
}

export function previewOrderDeletion(container: Container, actor: AdminAuthorityActor, env: Env, domain: DeletionDomain, id: number) {
  const scope = scopes[domain];
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, scope.grant));
    await checkCatalog(db, domain);
    const current = await state(db, env, domain, id, 0, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { id, method: 'DELETE', action: scope.path + 'del/' + id, supplier_id: current.evidence.fixed.supplierId,
      cancelled_at: current.evidence.timeline[1].time, version: sign(env, actor, domain, current) };
  }).catch(adminAuthorityWriteError);
}

export function deleteOrders(container: Container, actor: AdminAuthorityActor, env: Env, domain: DeletionDomain, command: Command) {
  const { grant, title } = scopes[domain];
  const ids = command.orders.map(item => item.id);
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await checkCatalog(tx, domain);
    // Commands are sorted and deduplicated before taking any settlement lock.
    for (const id of ids) await lockOrderSettlement(tx, id);
    const type = 'order_delete', path = '/order/delete/' + command.key;
    const receipts = () => tx.select().from(systemLog).where(and(eq(systemLog.type, type),
      eq(systemLog.adminId, actor.id), eq(systemLog.path, path))).limit(2);
    const digest = (data: unknown) => sign(env, actor, domain, data);
    // Keep both full MACs and all 20 internal IDs within system_log.action (255 characters).
    const receiptMac = (data: unknown) => Buffer.from(digest(data), 'hex').toString('base64url');
    const prefix = 'ids36:' + ids.map(id => id.toString(36)).join(',') + ':' + receiptMac(command) + ':';
    const previous = await receipts();
    if (previous.length && (previous.length !== 1 || !previous[0].action.startsWith(prefix))) throw conflict();
    const replayed = previous.length > 0;
    let action = previous[0]?.action;
    if (!replayed) {
      const expected = [];
      for (const entry of command.orders) {
        const before = await state(tx, env, domain, entry.id, 0, true);
        if (!timingSafeEqual(Buffer.from(entry.version), Buffer.from(digest(before)))) throw conflict();
        expected.push(before.evidence);
      }
      if (domain === 'supplier' && new Set(expected.map(item => item.fixed.supplierId)).size !== 1) throw conflict();
      const changed = await tx.update(order).set({ isSystemDel: 1 })
        .where(and(inArray(order.id, ids), eq(order.isSystemDel, 0), eq(order.isDel, 1), eq(order.paid, 0), eq(order.status, -2)))
        .returning({ id: order.id });
      if (changed.length !== ids.length || changed.some(row => !ids.includes(row.id))) throw conflict();
      action = prefix + receiptMac(expected);
      await recordLegacyMutation(tx, { type, page: title, adminId: actor.id, path, method: command.method, action });
    }
    const actual = [];
    for (const id of ids) {
      try { actual.push((await state(tx, env, domain, id, 1, replayed)).evidence); }
      catch (error) { if (error instanceof NotFoundException) throw conflict(); throw error; }
    }
    const logs = await receipts();
    if (action !== prefix + receiptMac(actual) || logs.length !== 1 || logs[0].action !== action || logs[0].method !== command.method
      || logs[0].page !== title || logs[0].ip || logs[0].adminName || logs[0].merchantId || logs[0].storeId) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { ids, count: ids.length, request_id: command.key, replayed };
  });
}
