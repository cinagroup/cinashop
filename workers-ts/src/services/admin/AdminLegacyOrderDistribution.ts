import { createHmac } from 'node:crypto';
import { and, eq, getTableName, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { customerCityDeliveryBinding, customerCityDeliveryJob, expressCompany as company, orderNotificationDelivery,
  orderWaybillJob, storeDeliveryOrder, storeOrder as order, storeOrderCartInfo as cart, storeOrderFulfillmentBranch,
  storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus as history, systemConfig, systemSupplier } from '@/models/schema';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { ORDER_DELIVERY_NOTICE_EVENT, orderDeliveryNoticeEventKey } from '@/services/order/OrderNotificationOutboxService';
import { assertDistributionRevision, distributionCanonical, distributionConflict, distributionInput } from '@/services/supplier/SupplierOrderDistributionInput';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { validateMerchantTracking } from './AdminLegacyOrderTrackingService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { supplierParcelScope, verifySupplierParcel } from './AdminSupplierTrackingScope';

const domains = {
  platform: { permission: 'order_distribution.manage', tracking: 'order_tracking.view', title: '自营手填快递',
    path: 'order/distribution/', log: 'order_distribution' },
  supplier: { permission: 'supplier_order_distribution.manage', tracking: 'supplier_order_tracking.view', title: '供应商手填快递',
    path: 'supplier/order/distribution/', log: 'supplier_order_distribution' },
} as const;
type Domain = keyof typeof domains;
const missing = () => new NotFoundException('没有可修订的手填快递包裹');
const invalid = () => new ValidateException('请从当前目录选择快递公司并提交有效运单号');
const unavailable = () => new ServiceUnavailableException('无法核对配送渠道、任务或公司目录');
function authorize(live: AdminAuthorityLiveActor, domain: Domain) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'order.manage')
    || !hasAdminPermission(live.keys, domains[domain].tracking))))
    throw new AuthException('无权修订此手填运单', ApiErrorCode.ERR_AUTH);
}

// A missing task table is not evidence of a manual shipment. Only the optional store assignment extension
// has an explicit pre-installation state, checked separately by excludeDelegatedOrders.
const guards = [company, systemConfig, cart, storeOrderRefund, storeOrderRefundPayment, storeOrderFulfillmentBranch,
  orderWaybillJob, storeDeliveryOrder, customerCityDeliveryJob, customerCityDeliveryBinding, storeOrderOutbox,
  orderNotificationDelivery].map(table => getTableName(table));
async function guardTables(db: DbClient, lock: boolean) {
  const names = [...guards, 'store_order_fulfillment_assignment'];
  const entries = await db.execute<{ name: string; readable: boolean }>(sql`SELECT relname AS name,
    relkind='r' AND relpersistence='p' AND NOT relrowsecurity AND NOT relforcerowsecurity
      AND pg_catalog.has_table_privilege(oid,'SELECT') AS readable FROM pg_catalog.pg_class
    WHERE relnamespace='public'::regnamespace AND relname IN ${names} ORDER BY relname`);
  if (entries.some(row => !row.readable) || guards.some(table => !entries.some(row => row.name === table))) throw unavailable();
  if (lock) {
    // Keep absence checks valid until commit. Never wait for a concurrent provider, refund or notification writer.
    const tables = entries.map(row => sql`ONLY public.${sql.identifier(row.name)}`);
    await db.execute(sql`LOCK TABLE ${sql.join(tables, sql`, `)} IN SHARE MODE NOWAIT`);
  }
}

async function state(db: DbClient, id: number, env: Env, lock: boolean, domain: Domain) {
  if (lock) await lockOrderSettlement(db, id);
  await guardTables(db, lock);
  const scope = domain === 'platform' ? selfOperatedOrderScope([id])
    : and(supplierParcelScope(id, undefined), eq(order.pid, 0), eq(order.type, 0),
        sql`NOT EXISTS (SELECT 1 FROM ${cart} line WHERE line.oid=${order.id}
          AND (line.type<>2 OR line.relation_id<>${order.supplierId} OR line.old_cart_id<>''))`);
  const query = db.select({ id: order.id, uid: order.uid, total: order.totalNum, orderId: order.orderId, supplierId: order.supplierId,
    expressName: order.deliveryName, expressCode: order.deliveryCode, expressNo: order.deliveryId,
    version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${order})-'delivery_name'-'delivery_code'-'delivery_id')::text,'UTF8')),'hex')`,
  }).from(order).where(and(scope, eq(order.paid, 1), eq(order.status, 1), eq(order.deliveryType, 'express'),
    eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
    eq(order.refundStatus, 0), eq(order.refundType, 0), eq(order.refundPrice, '0.00'),
    eq(order.erpOrderId, ''), eq(order.isStockUp, 0), eq(order.kuaidiLabel, ''), eq(order.kuaidiOrderId, 0), eq(order.kuaidiTaskId, ''),
    eq(order.fictitiousContent, ''), sql`coalesce(${order.expressDump},'')='' AND coalesce(${order.virtualInfo},'')=''`,
    sql`octet_length(to_jsonb(${order})::text)<=262144`,
    sql`NOT EXISTS (SELECT 1 FROM unnest(ARRAY[${order.orderId},${order.deliveryName},${order.deliveryCode},${order.deliveryId}]) t(v)
        WHERE v <> '' AND v IN (${order.userPhone},${order.verifyCode},${order.tradeNo},${order.realName},${order.userAddress}))`));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw missing();
  validateMerchantTracking(row, missing);
  await excludeDelegatedOrders(db, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, missing);
  const event = orderDeliveryNoticeEventKey(id);
  const [blocked] = await db.execute(sql`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM public.store_order_status WHERE oid=${id} AND change_type IN (
      'out_order_distribution','out_order_delivery','out_order_split_delivery','admin_order_delivery',
      'admin_order_split_delivery','kefu_order_delivery','kefu_order_split_delivery','customer_city_delivery_actor'))
    OR EXISTS (SELECT 1 FROM public.store_order_refund WHERE store_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_refund_payment WHERE store_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_fulfillment_branch WHERE ${id} IN (payment_order_id,source_order_id,child_order_id))
    OR EXISTS (SELECT 1 FROM public.order_waybill_job WHERE ${id} IN (root_order_id,order_id,fulfilled_order_id,remaining_order_id) OR order_no=${row.orderId})
    OR EXISTS (SELECT 1 FROM public.store_delivery_order WHERE oid=${id} OR order_id=${row.orderId})
    OR EXISTS (SELECT 1 FROM public.customer_city_delivery_job WHERE ${id} IN (requested_order_id,root_order_id,order_id))
    OR EXISTS (SELECT 1 FROM public.customer_city_delivery_binding WHERE ${id} IN (root_order_id,order_id))
    OR EXISTS (SELECT 1 FROM public.store_order_outbox WHERE event_key=${event} OR
      (event_type=${ORDER_DELIVERY_NOTICE_EVENT} AND aggregate_id=${id}))
    OR EXISTS (SELECT 1 FROM public.order_notification_delivery WHERE event_key=${event}
      OR (order_id=${id} AND (channel='wechat_shipping' OR event_key LIKE 'order.delivery.notice:%')))`);
  if (blocked) throw missing();
  let supplierVersion: string | null = null;
  if (domain === 'supplier') {
    const owner = db.select({ version: sql<string>`xmin::text` }).from(systemSupplier)
      .where(and(eq(systemSupplier.id, row.supplierId), eq(systemSupplier.isShow, 1), eq(systemSupplier.isDel, 0),
        sql`btrim(${systemSupplier.supplierName})<>''`));
    const [active] = await (lock ? owner.for('share', { noWait: true }) : owner);
    if (!active) throw missing();
    supplierVersion = active.version;
    await verifySupplierParcel(db, row);
  } else {
    await verifySelfOperatedOrderContents(db, row, missing);
  }
  const lines = await db.select({ id: cart.id, held: cart.refundNum, version: sql<string>`xmin::text` })
    .from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  if (!lines.length || lines.length > 200 || lines.some(line => line.held !== 0)) throw missing();
  const channel = normalizeConfigScalar(await createContainerFromDb(db).systemConfigDao.getValue('logistics_type'));
  if (!['', '0', '1'].includes(channel)) throw unavailable();
  const companies = await db.select({ id: company.id, name: company.name, code: company.code, version: sql<string>`xmin::text` })
    .from(company).where(and(eq(company.status, 1), eq(company.isShow, 1))).orderBy(company.id).limit(1001);
  if (!companies.length || companies.length > 1000 || new Set(companies.map(c => c.name)).size !== companies.length
    || new Set(companies.map(c => c.code)).size !== companies.length) throw unavailable();
  for (const c of companies) {
    if (c.id < 1 || !c.code) throw unavailable();
    validateMerchantTracking({ ...row, expressName: c.name, expressCode: c.code }, unavailable);
  }
  if (!companies.some(c => c.name === row.expressName && (!row.expressCode || row.expressCode === c.code))) throw missing();
  return { domain, supplierVersion, row, channel, lines, companies };
}
type State = Awaited<ReturnType<typeof state>>;
function version(actor: AdminAuthorityActor, key: string, data: State) {
  return createHmac('sha256', key).update(distributionCanonical(['admin.order.distribution.v1',
    actor.id, actor.authVersion, actor.expiresAt, data])).digest('hex');
}
function form(actor: AdminAuthorityActor, key: string, data: State) {
  const { row, companies } = data;
  const scope = domains[data.domain];
  return { title: '修订' + scope.title + '信息', method: 'PUT', action: scope.path + row.id, status: true,
    ...(data.domain === 'supplier' ? { supplier_id: row.supplierId } : {}),
    id: row.id, order_id: row.orderId, rules: [
      { type: 'hidden', field: 'expected_revision', value: version(actor, key, data) },
      { type: 'select', field: 'delivery_name', title: '快递公司', value: row.expressName,
        options: companies.map(c => ({ label: c.name, value: c.name })) },
      { type: 'input', field: 'delivery_id', title: '快递单号', value: row.expressNo },
      { type: 'hidden', field: 'fictitious_content', value: '' },
    ] };
}
export function distributionForm(container: Container, actor: AdminAuthorityActor, env: Env, id: number, domain: Domain) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, domains[domain].permission), domain);
    const data = await state(db, id, env, false, domain);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return form(actor, env.APP_KEY, data);
  }).catch(adminAuthorityWriteError);
}

export function updateDistribution(container: Container, actor: AdminAuthorityActor, env: Env, id: number, domain: Domain, value: unknown) {
  const scope = domains[domain];
  const input = distributionInput(value);
  if (input.fictitious_content) throw invalid();
  return withAdminAuthorityWriteTx(container, actor, scope.permission, async (tx, live) => {
    authorize(live, domain);
    const before = await state(tx, id, env, true, domain);
    assertDistributionRevision(input.expected_revision, version(actor, env.APP_KEY, before));
    const carrier = before.companies.find(c => c.name === input.delivery_name);
    if (!carrier) throw invalid();
    const next = { ...before.row, expressName: carrier.name, expressCode: carrier.code, expressNo: input.delivery_id };
    validateMerchantTracking(next, invalid);
    const changed = next.expressName !== before.row.expressName || next.expressCode !== before.row.expressCode
      || next.expressNo !== before.row.expressNo;
    let result = before;
    if (changed) {
      const saved = await tx.update(order).set({ deliveryName: next.expressName, deliveryCode: next.expressCode, deliveryId: next.expressNo })
        .where(and(eq(order.id, id), eq(order.uid, next.uid), eq(order.supplierId, next.supplierId),
          eq(order.status, 1), eq(order.deliveryType, 'express'),
          sql`xmin::text=${before.row.version}`)).returning({ id: order.id });
      if (saved.length !== 1 || saved[0].id !== id) throw distributionConflict();
      const entry = { oid: id, changeType: 'distribution', changeMessage: '平台修订手填快递信息', changeTime: Math.floor(Date.now() / 1000) };
      const [record] = await tx.insert(history).values(entry).returning({ id: history.id });
      if (!record || record.id < 1) throw distributionConflict();
      const audit = [id, carrier.id, record.id];
      if (domain === 'supplier') audit.push(next.supplierId);
      await recordLegacyMutation(tx, { adminId: actor.id, path: '/' + scope.path + ':id', type: scope.log,
        page: scope.title, method: 'PUT', action: audit.join(':') });
      const [log] = await tx.select().from(history).where(eq(history.id, record.id));
      if (!log || distributionCanonical(log) !== distributionCanonical({ ...entry, id: record.id })) throw distributionConflict();
      result = await state(tx, id, env, false, domain);
      if (distributionCanonical(result) !== distributionCanonical({ ...before, row: { ...next, version: result.row.version } }))
        throw distributionConflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, scope.permission), domain);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, changed, revision: version(actor, env.APP_KEY, result) };
  });
}
