import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, getTableName, inArray, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderStatus as history, storeOrderOutbox as outbox,
  storeOrderRefund, storeOrderRefundPayment, storeOrderWriteoff, storeOrderFulfillmentBranch, storeDeliveryOrder,
  customerCityDeliveryBinding, customerCityDeliveryJob, supplierFlowingWater as flow, supplierTransactions as trade,
  systemLog, systemSupplier, user, userBill, userBrokerage, memberRight, systemConfig } from '@/models/schema';
import { calculateReceiptRewards } from '@/services/order/OrderRewardService';
import { decimalToCents, loadOrderReceiptSettlementContext, lockOrderSettlement, lockOrderSettlementUsers,
  settleCompletedOrderInTx } from '@/services/order/OrderBrokerageService';
import { ORDER_PAID_EVENT, orderPaidEventKey } from '@/services/order/OrderOutboxService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { validateMerchantTracking } from './AdminLegacyOrderTrackingService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { excludeDelegatedOrders, verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion } from './AdminSupplierTrackingScope';

const scopes = {
  platform: { grant: 'order_take.manage', title: '平台确认自营订单收货', path: 'order/take/' },
  supplier: { grant: 'supplier_order_take.manage', title: '平台确认供应商订单收货', path: 'supplier/order/take/' },
} as const;
export type ReceiptDomain = keyof typeof scopes;
type Order = typeof order.$inferSelect;
const missing = () => new NotFoundException('没有可确认收货的快递订单');
const conflict = () => new HttpApiException('收货凭据或订单状态已变化，请重新核对', 409, 409);

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'order.manage')))
    throw new AuthException('无权确认收货', ApiErrorCode.ERR_AUTH);
}
function sign(env: Env, actor: AdminAuthorityActor, domain: ReceiptDomain, data: unknown) {
  if (!env.APP_KEY) throw new ServiceUnavailableException('未配置收货确认签名');
  return createHmac('sha256', env.APP_KEY).update(JSON.stringify(['admin.order.take.v1',
    actor.id, actor.authVersion, actor.expiresAt, domain, data])).digest('hex');
}

// Never issue a new settlement from a filtered view of a refund, an assignment or a prior credit.
async function guard(db: DbClient, lock: boolean) {
  const guards: readonly string[] = [storeOrderRefund, storeOrderRefundPayment, storeOrderWriteoff, storeOrderFulfillmentBranch,
    storeDeliveryOrder, customerCityDeliveryBinding, customerCityDeliveryJob, cart, systemConfig, memberRight].map(t => getTableName(t));
  const required = [...guards, ...[order, history, flow, trade, outbox, user, userBill, userBrokerage, systemSupplier, systemLog].map(t => getTableName(t))];
  const optional = 'store_order_fulfillment_assignment';
  const tables = await db.execute<{ name: string }>(sql`SELECT relname AS name FROM pg_catalog.pg_class
    WHERE relnamespace='public'::regnamespace AND relname IN ${[...required, optional]} AND relkind='r' AND relpersistence='p'
    AND NOT relrowsecurity AND NOT relforcerowsecurity AND pg_catalog.has_table_privilege(oid,'SELECT')
    AND pg_catalog.to_regclass(quote_ident(relname))=oid ORDER BY relname`);
  if (!required.every(name => tables.some(t => t.name === name))) throw new ServiceUnavailableException('收货结算记录无法核实');
  if (lock) {
    const held = tables.filter(t => guards.includes(t.name) || t.name === optional).map(t => sql`ONLY public.${sql.identifier(t.name)}`);
    await db.execute(sql`LOCK TABLE ${sql.join(held, sql`, `)} IN SHARE MODE NOWAIT`);
  }
}

async function paidSource(db: DbClient, row: Order, lock: boolean) {
  const id = row.pid || row.id;
  let parentVersion: string | undefined;
  let number = row.orderId;
  if (row.pid > 0) {
    // Only payment-time allocation produces these children. A later shipment/refund split
    // has separate financial lineage and cannot settle against the original payment here.
    const parent = db.select({ number: order.orderId, version: sql<string>`xmin::text` }).from(order)
      .where(and(eq(order.id, id), eq(order.pid, -1), eq(order.uid, row.uid), eq(order.paid, 1),
        eq(order.isDel, 0), eq(order.isSystemDel, 0), eq(order.supplierId, 0), eq(order.supplierAllocationStatus, 2),
        eq(order.storeId, 0), eq(order.merId, 0), eq(order.divisionId, 0), eq(order.divisionStaffId, 0), eq(order.divisionAgentId, 0),
        eq(order.payTime, row.payTime), eq(order.payType, row.payType), eq(order.refundStatus, 0),
        sql`(SELECT count(*)>=2 AND count(*)=count(DISTINCT child.supplier_id)
          AND bool_and(child.uid=${order.uid} AND child.paid=1 AND child.supplier_allocation_status=2)
          AND sum(child.pay_price)=${order.payPrice} AND sum(child.total_num)=${order.totalNum}
          AND sum(child.pay_postage)=${order.payPostage} AND sum(child.gain_integral)=${order.gainIntegral}
          AND sum(child.one_brokerage)=${order.oneBrokerage} AND sum(child.two_brokerage)=${order.twoBrokerage}
          FROM public.store_order child WHERE child.pid=${id})`));
    const [source] = await (lock ? parent.for('share', { noWait: true }) : parent);
    if (!source || source.number === number) throw missing();
    const [mismatch] = await db.execute(sql`SELECT 1 FROM public.store_order_cart_info line WHERE line.oid=${row.id}
      AND (SELECT count(*) FROM public.store_order_cart_info src WHERE src.oid=${id} AND src.cart_id=line.old_cart_id
        AND src.uid=line.uid AND src.product_id=line.product_id AND src.type=line.type AND src.relation_id=line.relation_id
        AND src.cart_num=line.cart_num AND src.settle_price=line.settle_price AND src.split_status=2
        AND src.split_surplus_num=0)<>1 LIMIT 1`);
    if (mismatch) throw missing();
    parentVersion = source.version;
    number = source.number;
  }
  const eventKey = orderPaidEventKey(id);
  const query = db.select({ id: outbox.id, key: outbox.eventKey, kind: outbox.aggregateType, aggregate: outbox.aggregateId, type: outbox.eventType,
    state: outbox.status, processed: outbox.processedTime, version: sql<string>`xmin::text`,
    paid: sql<boolean>`${outbox.payload}->'orderId'=to_jsonb(${id}::int) AND ${outbox.payload}->>'orderNo'=${number}`,
  }).from(outbox).where(or(eq(outbox.eventKey, eventKey), and(eq(outbox.aggregateType, 'order'), eq(outbox.aggregateId, id),
    eq(outbox.eventType, ORDER_PAID_EVENT)))).limit(2);
  const events = await (lock ? query.for('share', { noWait: true }) : query);
  const [event] = events;
  if (events.length !== 1 || event.key !== eventKey || event.kind !== 'order' || event.aggregate !== id || event.type !== ORDER_PAID_EVENT
    || !event.paid || event.state !== 'COMPLETED' || event.processed < row.payTime) throw missing();
  return { parentVersion, event };
}

async function supplierPayment(db: DbClient, row: Order, done: boolean, lock: boolean) {
  const key = 'P' + row.orderId;
  const flows = db.select().from(flow).where(or(eq(flow.linkId, row.orderId), eq(flow.orderId, key))).limit(2);
  const trades = db.select().from(trade).where(or(eq(trade.linkId, row.orderId), eq(trade.orderId, key))).limit(2);
  const payments = await (lock ? flows.for('update', { noWait: true }) : flows);
  const transactions = await (lock ? trades.for('share', { noWait: true }) : trades);
  if (!row.supplierId) {
    if (payments.length || transactions.length) throw missing();
    return null;
  }
  const [payment] = payments, [transaction] = transactions;
  if (payments.length !== 1 || transactions.length !== 1 || payment.status !== (done ? 1 : 0)
    || (done ? payment.finishTime <= 0 : payment.finishTime !== 0)) throw missing();
  for (const record of [payment, transaction]) {
    if (record.supplierId !== row.supplierId || record.uid !== row.uid || record.isDel || record.pm !== 1 || record.type !== 1
      || record.orderId !== key || record.linkId !== row.orderId || record.payType !== row.payType || record.tradeTime !== row.payTime
      || record.payPrice !== row.payPrice || record.payPostage !== row.payPostage || record.totalPrice !== row.totalPrice) throw missing();
  }
  const [value] = await db.select({ valid: sql<boolean>`sum(${cart.settlePrice} * ${cart.cartNum})::numeric(12,2)
    + ${row.payPostage}::numeric = ${payment.number}::numeric AND min(${cart.settlePrice})>=0` }).from(cart).where(eq(cart.oid, row.id));
  if (!value.valid) throw missing();
  return { flow: payment.id, trade: transaction.id, amount: payment.number, finish: payment.finishTime };
}

async function parcel(db: DbClient, env: Env, domain: ReceiptDomain, id: number, done: boolean, lock: boolean) {
  const query = db.select({ row: order, version: sql<string>`xmin::text` }).from(order).where(and(eq(order.id, id),
    eq(order.paid, 1), eq(order.status, done ? 2 : 1), eq(order.type, 0), eq(order.productType, 0),
    eq(order.isSystemDel, 0), eq(order.isDel, 0), eq(order.supplierAllocationStatus, 2),
    eq(order.shippingType, 1), eq(order.deliveryType, 'express'), eq(order.deliveryUid, 0),
    eq(order.merId, 0), eq(order.storeId, 0), eq(order.staffId, 0), eq(order.clerkId, 0),
    eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
    eq(order.refundPrice, '0.00'), eq(order.refundType, 0), eq(order.refundStatus, 0),
    domain === 'supplier' ? sql`${order.supplierId}>0` : eq(order.supplierId, 0),
    sql`${order.pid}>=0 AND ${order.uid} BETWEEN 1 AND 999999999 AND ${order.payTime}>0
      AND ${order.payPostage} BETWEEN 0 AND ${order.payPrice} AND ${order.payPrice}<=9999999999.99
      AND octet_length(to_jsonb(${order})::text)<=262144
      AND NOT EXISTS (SELECT 1 FROM public.store_order WHERE pid=${id})`));
  const [result] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!result) throw missing();
  const { row, version } = result;
  validateMerchantTracking({ orderId: row.orderId, expressName: row.deliveryName, expressCode: row.deliveryCode, expressNo: row.deliveryId }, missing);
  const ids = row.pid ? [row.pid, id] : [id];
  await excludeDelegatedOrders(db, ids, env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, missing);
  const [blocked] = await db.execute(sql`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM public.store_order_refund WHERE store_order_id IN ${ids})
    OR EXISTS (SELECT 1 FROM public.store_order_refund_payment WHERE store_order_id IN ${ids})
    OR EXISTS (SELECT 1 FROM public.store_order_writeoff WHERE oid IN ${ids})
    OR EXISTS (SELECT 1 FROM public.store_order_fulfillment_branch WHERE ${id} IN (payment_order_id,source_order_id,child_order_id))
    OR EXISTS (SELECT 1 FROM public.store_delivery_order WHERE oid IN ${ids} OR order_id=${row.orderId})
    OR EXISTS (SELECT 1 FROM public.customer_city_delivery_job WHERE ${id} IN (requested_order_id,root_order_id,order_id))
    OR EXISTS (SELECT 1 FROM public.customer_city_delivery_binding WHERE ${id} IN (root_order_id,order_id))`);
  if (blocked) throw missing();
  const paid = await paidSource(db, row, lock);
  const lines = await db.select({ id: cart.id, version: sql<string>`xmin::text`, old: cart.oldCartId, key: cart.cartId,
    type: cart.type, refund: cart.refundNum, staff: cart.staffId, delivery: cart.deliveryId,
  }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  if (lines.length > 200 || lines.some(line => line.staff || line.delivery || line.refund
    || line.type !== (row.supplierId ? 2 : 0) || line.old !== (row.pid ? line.key : ''))) throw missing();
  const owner = { ...row, total: row.totalNum };
  let supplierVersion: string | undefined;
  try {
    if (row.supplierId) supplierVersion = await activeSupplierParcelVersion(db, owner, lock);
    else await verifySelfOperatedOrderContents(db, owner, missing);
  } catch (error) {
    if (error instanceof ValidateException || error instanceof NotFoundException) throw missing();
    throw error;
  }
  const events = await db.select({ id: history.id, type: history.changeType, time: history.changeTime, message: history.changeMessage })
    .from(history).where(and(eq(history.oid, id), inArray(history.changeType, ['pay_success', 'supplier_split_create_order',
      'delivery_goods', 'take_delivery', 'user_take_delivery', 'cancel', 'writeoff']))).orderBy(history.id).limit(4);
  const [payment, shipped, take] = events;
  if (events.length !== (done ? 3 : 2) || payment.type !== (row.pid ? 'supplier_split_create_order' : 'pay_success')
    || payment.time !== paid.event.processed || shipped.type !== 'delivery_goods' || shipped.time < payment.time
    || shipped.time > Math.floor(Date.now() / 1000) || (done && (take.type !== 'take_delivery' || take.time < shipped.time
      || take.message !== scopes[domain].title))) throw missing();
  const supplier = await supplierPayment(db, row, done, lock);
  if (done && supplier && supplier.finish !== take.time) throw conflict();
  const { status: _status, ...fixed } = row;
  return { row, version, supplier, take, shipped, evidence: { fixed, paid, supplierVersion, lines, payment, shipped,
    flow: supplier?.flow, transaction: supplier?.trade, amount: supplier?.amount } };
}

// Use the transaction's configuration, including member rights, without reading or filling an external KV.
async function settlement(db: DbClient) {
  return loadOrderReceiptSettlementContext(createContainerFromDb(db), {
    CONFIG_KV: { async get() { return null; }, async put() {}, async delete() {} },
  });
}
async function credits(db: DbClient, id: number) {
  const link = String(id);
  const rewards = await db.select().from(userBill).where(and(eq(userBill.linkId, link),
    inArray(userBill.eventKey, ['pay_give_integral', 'order_give_integral', 'order_give_exp']))).orderBy(userBill.id).limit(4);
  const brokerage = await db.select().from(userBrokerage).where(and(eq(userBrokerage.linkId, link),
    inArray(userBrokerage.type, ['self_brokerage', 'one_brokerage', 'two_brokerage', 'staff_brokerage',
      'agent_brokerage', 'division_brokerage']))).orderBy(userBrokerage.id).limit(3);
  return { rewards, brokerage };
}

async function admission(db: DbClient, env: Env, domain: ReceiptDomain, id: number, lock: boolean) {
  const config = await settlement(db);
  const current = await parcel(db, env, domain, id, false, lock);
  const { row } = current;
  if (lock) await lockOrderSettlementUsers(db, row);
  const [buyer] = await db.select({ active: user.levelStatus, member: user.isMoneyLevel, deleted: user.deleteTime })
    .from(user).where(and(eq(user.uid, row.uid), eq(user.status, 1), eq(user.isDel, 0)));
  const prior = await credits(db, id);
  if (!buyer || buyer.deleted || prior.rewards.length || prior.brokerage.length) throw missing();
  return { current, config, buyer };
}

export function previewReceipt(container: Container, actor: AdminAuthorityActor, env: Env, domain: ReceiptDomain, id: number) {
  const scope = scopes[domain];
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, scope.grant));
    await guard(db, false);
    const data = await admission(db, env, domain, id, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { id, method: 'PUT', action: scope.path + id, supplier_id: data.current.row.supplierId,
      shipped_at: data.current.shipped.time, version: sign(env, actor, domain, data) };
  }).catch(adminAuthorityWriteError);
}

async function settled(db: DbClient, env: Env, domain: ReceiptDomain, id: number) {
  const result = await parcel(db, env, domain, id, true, true);
  const income = await credits(db, id);
  if (income.rewards.length > 3 || income.brokerage.length > 2 || income.rewards.some(entry => entry.uid !== result.row.uid)
    || [...income.rewards, ...income.brokerage].some(entry => entry.pm !== 1 || entry.status !== 1 || entry.addTime !== result.take.time))
    throw conflict();
  return { evidence: result.evidence, take: result.take, income };
}

function balances(db: DbClient, row: Order) {
  const ids = [row.uid, row.spreadUid, row.spreadTwoUid].filter(uid => uid > 0);
  return db.select({ uid: user.uid, points: user.integral, experience: user.exp, brokerage: user.brokeragePrice })
    .from(user).where(inArray(user.uid, ids)).orderBy(user.uid);
}

// Check actual balance movements after the audit, while we still hold the ordered account locks.
// A replay deliberately does not compare today's balance to a historical receipt.
async function verifyBalances(db: DbClient, row: Order, before: Awaited<ReturnType<typeof balances>>,
  income: Awaited<ReturnType<typeof credits>>) {
  const after = await balances(db, row);
  if (before.length !== after.length) throw conflict();
  for (const [index, previous] of before.entries()) {
    const account = after[index];
    let points = previous.points, exp = decimalToCents(previous.experience), money = decimalToCents(previous.brokerage);
    for (const credit of income.rewards.filter(entry => entry.uid === previous.uid)) {
      const amount = decimalToCents(credit.number);
      if (credit.eventKey === 'order_give_exp') {
        exp += amount;
        if (credit.category !== 'exp' || decimalToCents(credit.balance) !== exp) throw conflict();
      } else {
        points += amount / 100;
        if (credit.category !== 'integral' || decimalToCents(credit.balance) !== points * 100) throw conflict();
      }
    }
    for (const entry of income.brokerage.filter(entry => entry.uid === previous.uid)) {
      money += decimalToCents(entry.number);
      if (decimalToCents(entry.balance) !== money) throw conflict();
    }
    if (account.uid !== previous.uid || points !== account.points || exp !== decimalToCents(account.experience)
      || money !== decimalToCents(account.brokerage)) throw conflict();
  }
  for (const entry of income.brokerage) {
    const second = entry.type === 'two_brokerage';
    if (!before.some(account => account.uid === entry.uid) || entry.uid !== (second ? row.spreadTwoUid : row.spreadUid)
      || entry.number !== (second ? row.twoBrokerage : row.oneBrokerage)
      || (!second && entry.type !== (row.uid === entry.uid ? 'self_brokerage' : 'one_brokerage'))) throw conflict();
  }
}

async function apply(db: DbClient, env: Env, domain: ReceiptDomain, id: number, data: Awaited<ReturnType<typeof admission>>) {
  const { current, config, buyer } = data;
  const [row] = await db.update(order).set({ status: 2 }).where(and(eq(order.id, id), eq(order.status, 1),
    eq(order.paid, 1), eq(order.refundStatus, 0), eq(order.supplierId, current.row.supplierId))).returning();
  if (!row || JSON.stringify({ ...row, status: 1 }) !== JSON.stringify(current.row)) throw conflict();
  const now = Math.floor(Date.now() / 1000);
  await settleCompletedOrderInTx(db, row, config, now, scopes[domain].title);
  const result = await settled(db, env, domain, id);
  if (JSON.stringify(result.evidence) !== JSON.stringify(current.evidence) || result.take.time !== now) throw conflict();
  const rewards = calculateReceiptRewards({ ...config.rewards, orderType: row.type, payCents: decimalToCents(row.payPrice),
    gainIntegral: row.gainIntegral, paidMember: config.rewards.memberCardEnabled && buyer.member > 0, levelActive: buyer.active === 1 });
  for (const [key, amount] of [['pay_give_integral', rewards.productIntegral * 100], ['order_give_integral', rewards.orderIntegral * 100],
    ['order_give_exp', rewards.expHundredths]] as const) {
    const entries = result.income.rewards.filter(entry => entry.eventKey === key);
    if (entries.length !== Number(amount > 0) || (amount && decimalToCents(entries[0].number) !== amount)) throw conflict();
  }
  return result;
}

export function confirmReceipt(container: Container, actor: AdminAuthorityActor, env: Env, domain: ReceiptDomain,
  id: number, key: string, version: string) {
  const { grant, title } = scopes[domain];
  return withAdminAuthorityWriteTx(container, actor, grant, async (db, live) => {
    authorize(live);
    await lockOrderSettlement(db, id);
    await guard(db, true);
    const path = '/order/take/' + key, type = 'order_take';
    const logs = () => db.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.adminId, actor.id),
      eq(systemLog.path, path))).limit(2);
    const prefix = 'id:' + id + ':' + sign(env, actor, domain, [id, key, version]) + ':';
    const prior = await logs(), replayed = prior.length > 0;
    let action: string;
    let check: { row: Order; before: Awaited<ReturnType<typeof balances>> } | undefined;
    if (replayed) {
      if (prior.length !== 1 || !prior[0].action.startsWith(prefix)) throw conflict();
      action = prior[0].action;
    } else {
      const data = await admission(db, env, domain, id, true);
      if (!timingSafeEqual(Buffer.from(version), Buffer.from(sign(env, actor, domain, data)))) throw conflict();
      check = { row: data.current.row, before: await balances(db, data.current.row) };
      action = prefix + sign(env, actor, domain, await apply(db, env, domain, id, data));
      await recordLegacyMutation(db, { type, page: title, method: 'PUT', path, adminId: actor.id, action });
    }
    const proof = await settled(db, env, domain, id).catch(error => {
      if (error instanceof NotFoundException) throw conflict();
      throw error;
    });
    if (check) await verifyBalances(db, check.row, check.before, proof.income);
    const entries = await logs();
    if (action !== prefix + sign(env, actor, domain, proof) || entries.length !== 1 || entries[0].action !== action
      || entries[0].page !== title || entries[0].method !== 'PUT' || entries[0].merchantId || entries[0].storeId
      || entries[0].ip || entries[0].adminName) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(db, actor, grant));
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { id, status: 2, received_at: proof.take.time, request_id: key, replayed };
  });
}
