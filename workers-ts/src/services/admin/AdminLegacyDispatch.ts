import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { expressCompany, orderWaybillJob, storePink, storeOrder as order, storeOrderOutbox as outbox, storeOrderStatus as history, systemLog } from '@/models/schema';
import { orderDeliveryNoticeEventKey, ORDER_DELIVERY_NOTICE_EVENT } from '@/services/order/OrderNotificationOutboxService';
import { SupplierFulfillmentService, type SupplierDeliveryInput } from '@/services/supplier/SupplierFulfillmentService';
import { OrderWaybillJobService } from '@/services/waybill/OrderWaybillJobService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import type { DispatchBatch, DispatchCommand } from './AdminLegacyDispatchInput';
import { changed, lockDispatchParcel, resolveDispatchChannel, verifyPendingParcel, type Parcel } from './AdminLegacyDispatchScope';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

function authorize(live: AdminAuthorityLiveActor, grant: string, command: DispatchCommand) {
  const required = ['order.manage'];
  if (command.waybill) {
    required.push('waybill.manage');
    if (command.supplier) required.push('supplier_directory.view');
  }
  if (live.divisionId || (live.level !== 0 && (!live.keys.has(grant) || required.some(key => !hasAdminPermission(live.keys, key)))))
    throw new AuthException('无权执行此订单发货操作', ApiErrorCode.ERR_AUTH);
}

type Result = { order_id: number; remaining_order_id: number | null; split: boolean };
const type = 'admin_order_dispatch', page = '平台订单发货';
const cents = (value: string) => BigInt(value.replace('.', ''));
const amounts = ['freightPrice', 'totalPrice', 'totalPostage', 'payPrice', 'payPostage', 'deductionPrice', 'couponPrice',
  'promotionsPrice', 'firstOrderPrice', 'changePrice', 'gainIntegral', 'useIntegral', 'backIntegral', 'oneBrokerage',
  'twoBrokerage', 'divisionBrokerage', 'divisionAgentBrokerage', 'divisionStaffBrokerage'] as const;

export async function verifyDispatch(tx: DbClient, before: Parcel, root: number, result: Result, quantity: number, input?: SupplierDeliveryInput) {
  const ids = result.remaining_order_id ? [result.order_id, result.remaining_order_id] : [result.order_id];
  const rows = await tx.select().from(order).where(inArray(order.id, ids)).orderBy(order.id).for('share', { noWait: true });
  const sent = rows.find(r => r.id === result.order_id);
  if (rows.length !== ids.length || !sent || rows.some(r => r.supplierId !== before.supplierId || r.uid !== before.uid
    || r.isDel || r.isSystemDel || r.storeId || r.merId || r.paid !== 1 || r.totalNum < 1 || r.productType !== before.productType
    || r.pid !== (result.split ? root : before.pid)) || (!result.split && sent.id !== before.id)) throw changed();
  if (input) {
    if (sent.totalNum !== quantity || sent.status !== 1 || sent.deliveryType !== input.deliveryType || sent.deliveryId !== input.deliveryId
      || sent.deliveryUid !== input.deliveryUid || sent.deliveryName !== input.deliveryName
      || sent.deliveryCode !== input.deliveryCode || sent.fictitiousContent !== input.fictitiousContent
      || (input.deliveryType === 'send' && !sent.verifyCode)
      || rows.some(row => row !== sent && (row.status !== 0 || row.deliveryType || row.deliveryId))
      || rows.reduce((n, row) => n + row.totalNum, 0) !== before.totalNum
      || rows.reduce((n, row) => n + row.payIntegral, 0) !== before.payIntegral
      || amounts.some(key => rows.reduce((n, row) => n + cents(row[key]), 0n) !== cents(before[key]))) throw changed();
  }
  const changeType = sent.deliveryType === 'express' ? 'delivery_goods' :
    sent.deliveryType === 'send' ? 'delivery' : 'delivery_fictitious';
  const events = await tx.select({ id: history.id }).from(history).where(and(eq(history.oid, sent.id),
    eq(history.changeType, changeType))).limit(2);
  const [notice] = await tx.select({ id: outbox.id }).from(outbox).where(and(
    eq(outbox.eventKey, orderDeliveryNoticeEventKey(sent.id)), eq(outbox.aggregateId, sent.id),
    eq(outbox.aggregateType, 'order'), eq(outbox.eventType, ORDER_DELIVERY_NOTICE_EVENT),
    sql`${outbox.payload} @> ${JSON.stringify({ orderId: sent.id, orderNo: sent.orderId, userId: sent.uid,
      deliveryType: sent.deliveryType, deliveryName: sent.deliveryName, deliveryId: sent.deliveryId })}::jsonb`));
  if (events.length !== 1 || !notice) throw changed();
  return [root, sent.id, sent.orderId, sent.uid, sent.supplierId, sent.deliveryType, sent.deliveryId, sent.deliveryName,
    sent.deliveryCode, sent.deliveryUid, sent.fictitiousContent, result.remaining_order_id, events[0].id, notice.id];
}

export function dispatchOrder(container: Container, env: Env, actor: AdminAuthorityActor, id: number, command: DispatchCommand) {
  const grant = (command.supplier ? 'supplier_' : '') + 'order_' + (command.split ? 'split_' : '') + 'dispatch.manage';
  const path = '/order/dispatch/' + command.request;
  const sign = (value: unknown) => createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify([type, actor.id, actor.authVersion, actor.expiresAt, grant, id, command, value])).digest('hex');
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live, grant, command);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}),hashtext(${path}))`);
    const { row, rootId } = await lockDispatchParcel(tx, env, id, command);
    const prior = await tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
      .limit(2).for('share', { noWait: true });
    const recheck = async () => {
      authorize(await loadAdminAuthorityLiveActor(tx, actor, grant), grant, command);
      await assertAdminLegacyProductReadDeadline(tx, actor);
    };
    if (command.waybill) {
      const queued = await queueWaybill(tx, env, actor, row, rootId, command, path, prior, sign);
      await recheck();
      return queued;
    }
    const quantity = command.split ? command.carts.reduce((n, line) => n + line.cartNum, 0) : row.totalNum;
    const receipt = async (result: Result, input?: SupplierDeliveryInput) => {
      const evidence = await verifyDispatch(tx, row, rootId, result, quantity, input);
      return ['v1', result.order_id, result.remaining_order_id ?? 0, sign(evidence)].join(':');
    };
    let result: Result;
    if (prior.length) {
      const entry = prior[0], parts = /^v1:([1-9]\d{0,9}):(0|[1-9]\d{0,9}):[0-9a-f]{64}$/u.exec(entry.action);
      if (!parts || prior.length !== 1 || entry.adminId !== actor.id || entry.merchantId || entry.storeId ||
        entry.page !== page || entry.method !== 'PUT' || Number(parts[1]) > 2147483647 || Number(parts[2]) > 2147483647)
        throw changed();
      result = { order_id: Number(parts[1]), remaining_order_id: Number(parts[2]) || null, split: parts[2] !== '0' };
      if (entry.action !== await receipt(result)) throw changed();
    } else {
      await verifyPendingParcel(tx, row, rootId, command);
      const input = await resolveDispatchChannel(tx, row, command);
      // The shared service opens a SAVEPOINT under this same authority and settlement transaction.
      const fulfillment = new SupplierFulfillmentService(createContainerFromDb(tx), env);
      const options = { expectedStoreId: 0, expectedRootStoreId: 0 };
      const saved = command.split
        ? await fulfillment.splitDelivery(row.supplierId, id, input, command.carts, options)
        : await fulfillment.deliver(row.supplierId, id, input, options);
      result = { order_id: saved.order_id, remaining_order_id: saved.remaining_order_id, split: saved.split };
      if (saved.idempotent || saved.split !== (quantity < row.totalNum) || saved.split !== (saved.remaining_order_id !== null)) throw changed();
      const action = await receipt(result, input);
      await recordLegacyMutation(tx, { type, path, adminId: actor.id, page, method: 'PUT', action });
      if (action !== await receipt(result, input)) throw changed();
      const current = await lockDispatchParcel(tx, env, id, command);
      if (current.rootId !== rootId || current.row.supplierId !== row.supplierId || current.row.uid !== row.uid
        || current.row.orderId !== row.orderId) throw changed();
      if (result.split && row.pid === 0 && (current.row.pid !== -1 || current.row.status !== row.status
        || current.row.totalNum !== row.totalNum || current.row.payIntegral !== row.payIntegral
        || amounts.some(key => current.row[key] !== row[key]))) throw changed();
    }
    await recheck();
    return { ...result, queued: false, idempotent: !!prior.length, request_key: command.request };
  });
}

async function queueWaybill(tx: DbClient, env: Env, actor: AdminAuthorityActor, row: Parcel, rootId: number,
  command: DispatchCommand, path: string, prior: (typeof systemLog.$inferSelect)[], sign: (data: unknown) => string,
  method: 'PUT' | 'POST' = 'PUT') {
  if (!command.waybill || row.productType !== 0) throw new ValidateException('电子面单仅支持实物快递');
  const { code, ...options } = command.waybill;
  const lookup = async () => {
    const jobs = await tx.select().from(orderWaybillJob).where(eq(orderWaybillJob.requestKey, command.request))
      .limit(2).for('share', { noWait: true });
    const job = jobs[0];
    if (jobs.length !== 1 || job.actorType !== 'admin' || job.actorId !== actor.id || job.rootOrderId !== rootId
      || job.orderId !== row.id || job.orderNo !== row.orderId || job.supplierId !== row.supplierId || job.storeId
      || job.fulfillmentMode !== (command.split ? 'split' : 'whole')) throw changed();
    const action = 'waybill:' + job.id + ':' + sign([job.requestHash, job.id, job.orderNo, job.rootOrderId, job.supplierId,
      row.uid, job.cartSelection, job.carrierId, job.carrierCode, job.templateId, job.senderName, job.senderPhone,
      job.senderAddress, job.cloudPrinterId, job.carrierConfig]);
    return { action, id: job.id, status: job.status };
  };
  if (!prior.length) {
    await verifyPendingParcel(tx, row, rootId, command);
    if (row.type === 3) {
      const [pink] = await tx.select({ status: storePink.status }).from(storePink).where(eq(storePink.id, row.pinkId))
        .for('share', { noWait: true });
      if (pink?.status !== 2) throw new ValidateException('拼团尚未成功，不能发货');
    }
    if (code) {
      const matches = await tx.select({ id: expressCompany.id }).from(expressCompany).where(and(
        eq(expressCompany.code, code), eq(expressCompany.status, 1), eq(expressCompany.isShow, 1)))
        .limit(2).for('share', { noWait: true });
      if (matches.length !== 1 || (options.carrier_id !== undefined && options.carrier_id !== matches[0].id))
        throw new ValidateException('电子面单承运商不一致');
      options.carrier_id = matches[0].id;
    }
    const service = new OrderWaybillJobService(createContainerFromDb(tx), env);
    const created = await service.admitAdminDispatch(tx, actor.id, { id: row.id, rootId, supplierId: row.supplierId }, {
      ...options, request_key: command.request, fulfillment_mode: command.split ? 'split' : 'whole',
      cart_ids: command.carts.map(c => ({ cart_id: c.cartId, cart_num: c.cartNum })),
    });
    const first = await lookup();
    if (created.duplicate || first.id !== created.job.id || first.status !== 'PENDING') throw changed();
    await recordLegacyMutation(tx, { adminId: actor.id, path, method, page, type, action: first.action });
    const saved = await lookup();
    const current = await lockDispatchParcel(tx, env, row.id, command);
    if (saved.action !== first.action || saved.status !== 'PENDING' || current.rootId !== rootId ||
      current.row.orderId !== row.orderId || current.row.uid !== row.uid || current.row.supplierId !== row.supplierId)
      throw changed();
    await verifyPendingParcel(tx, current.row, rootId, command);
    return { queued: true, duplicate: false, job_id: saved.id, status: saved.status };
  }
  const entry = prior[0];
  if (prior.length !== 1 || entry.adminId !== actor.id || entry.method !== method || entry.page !== page
    || entry.storeId || entry.merchantId || !entry.action.startsWith('waybill:')) throw changed();
  const saved = await lookup();
  if (entry.action !== saved.action) throw changed();
  return { queued: true, duplicate: true, job_id: saved.id, status: saved.status };
}

/** Admit all jobs in a single authority transaction. Fulfilment runs only after commit. */
export function dispatchBatch(container: Container, env: Env, actor: AdminAuthorityActor, batch: DispatchBatch) {
  const grant = 'order_batch_dispatch.manage';
  const path = '/order/dispatch/' + batch.request;
  const sign = (value: unknown) => createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify([type, actor.id, actor.authVersion, actor.expiresAt, grant, batch, value])).digest('hex');
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    const authorizeBatch = (current: AdminAuthorityLiveActor) => {
      authorize(current, grant, batch.items[0].command);
      if (current.level !== 0 && !current.keys.has('order_dispatch.manage'))
        throw new AuthException('无权执行自营订单发货', ApiErrorCode.ERR_AUTH);
    };
    authorizeBatch(live);
    const logs = (key: string) => tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, key)))
      .limit(2).for('share', { noWait: true });
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}),hashtext(${path}))`);
    const prior = await logs(path);
    const duplicate = prior.length > 0;
    const action = 'batch:' + sign(batch.request);
    if (duplicate && (prior.length !== 1 || prior[0].adminId !== actor.id || prior[0].method !== 'POST'
      || prior[0].merchantId || prior[0].storeId || prior[0].page !== page || prior[0].action !== action)) throw changed();
    const visit = async ({ id, command }: DispatchBatch['items'][number], replay: boolean) => {
      const { row, rootId } = await lockDispatchParcel(tx, env, id, command);
      const itemPath = '/order/dispatch/' + command.request;
      const entries = await logs(itemPath);
      if (entries.length !== Number(replay)) throw changed();
      const job = await queueWaybill(tx, env, actor, row, rootId, command, itemPath, entries,
        value => sign([id, command.request, value]), 'POST');
      if (!duplicate && replay) {
        if (job.status !== 'PENDING') throw changed();
        await verifyPendingParcel(tx, row, rootId, command);
      }
      return { order_id: id, job_id: job.job_id, status: job.status };
    };
    const jobs = [];
    for (const item of batch.items) jobs.push(await visit(item, duplicate));
    if (!duplicate) {
      await recordLegacyMutation(tx, { adminId: actor.id, path, method: 'POST', page, type, action });
      // A later item or the batch receipt must not invalidate an earlier admission.
      for (const item of batch.items) await visit(item, true);
    }
    authorizeBatch(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { request_key: batch.request, duplicate, queued: true, count: jobs.length, jobs };
  });
}
