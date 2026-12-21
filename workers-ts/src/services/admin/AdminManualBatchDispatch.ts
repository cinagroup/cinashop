import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { expressCompany, storeOrderCartInfo as cart, systemLog } from '@/models/schema';
import { SupplierFulfillmentService } from '@/services/supplier/SupplierFulfillmentService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor,
  type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import type { SupplierVideoActor } from '@/services/supplier/SupplierVideoAuthority';
import { withSupplierManualDispatch } from '@/services/supplier/SupplierManualDispatchAuthority';
import { verifyDispatch } from './AdminLegacyDispatch';
import { dispatchInput } from './AdminLegacyDispatchInput';
import { changed, lockDispatchParcel, resolveDispatchChannel, verifyPendingParcel } from './AdminLegacyDispatchScope';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

interface Item { id: number; code: string; number: string }
export type QueueParcel = Item | { id: number; rider: number } | { id: number; content: string };
interface Confirmation { tag: string; key: string }

export function manualDispatch(container: Container, env: Env, actor: AdminAuthorityActor,
  supplierId: number, items: Item[], confirmation?: Confirmation) {
  const prefix = supplierId ? 'supplier_' : '', grant = prefix + 'manual_dispatch.manage';
  function authorize(live: AdminAuthorityLiveActor) {
    if (live.divisionId || (live.level !== 0 && (!live.keys.has(grant) ||
      !live.keys.has(prefix + 'order_dispatch.manage') || !hasAdminPermission(live.keys, 'order.manage'))))
      throw new AuthException('无权手动批量发货', ApiErrorCode.ERR_AUTH);
  }
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const result = await executeBatch(tx, env, actor, grant, supplierId, items, confirmation);
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  });
}

export function supplierManualDispatch(container: Container, env: Env, actor: SupplierVideoActor,
  items: Item[], confirmation?: Confirmation) {
  return withSupplierManualDispatch(container, actor, tx =>
    executeBatch(tx, env, actor, 'supplier.manual_dispatch.manage', actor.supplierId, items, confirmation));
}

// Only invoked within the queue recovery authority transaction. Keep its
// confirmations and receipts separate from standalone hand dispatch.
export function executeQueueParcels(tx: DbClient, env: Env, actor: AdminAuthorityActor, items: QueueParcel[],
  confirmation: Confirmation | undefined, retry: { id:number; revision:string; replay:boolean }) {
  const confirmed = confirmation && { tag: confirmation.tag, key: confirmation.key };
  return executeBatch(tx, env, actor, 'queue_retry.manage', 0, items, confirmed, retry);
}

async function executeBatch(tx: DbClient, env: Env, actor: AdminAuthorityActor, grant: string, supplierId: number,
  items: QueueParcel[], confirmation?: Confirmation, retry?: { id:number; revision:string; replay:boolean }) {
  const own = grant === 'supplier.manual_dispatch.manage';
  const page = retry ? '重试平台手动发货' : own ? '供应商手动批量发货' : '平台订单手动批量发货';
  const type = retry ? 'queue_dispatch' : own ? 'supplier_manual_dispatch' : 'admin_order_dispatch';
  const merchantId = own ? supplierId : 0;
  const sign = (purpose: string, value: unknown) => createHmac('sha256', env.APP_KEY)
    .update(JSON.stringify([type, purpose, grant, actor.id, actor.authVersion, actor.expiresAt, supplierId, items, value,
      ...(retry ? [retry.id, purpose === 'preview' ? retry.revision : 'committed'] : [])]))
    .digest('hex');
  const path = confirmation ? (own ? '/supplier/' + supplierId + '/dispatch/' : '/order/dispatch/') + confirmation.key : '';
  const logs = () => tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
    .limit(2).for('share', { noWait: true });
  if (confirmation) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${path}))`);
  const previous = confirmation ? await logs() : [];
  const replay = previous.length !== 0;
  if (retry && retry.replay !== replay) throw changed();
  const cartVersion = async (id: number) => sign('cart', await tx.select({
    id: cart.id, version: sql<string>`xmin::text`, tuple: sql<string>`ctid::text`,
  }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201));

  // Preview takes the same locks as submission, with no persistent changes.
  // A replay checks the signed dispatch evidence without requiring an active carrier.
  async function buildCommand(item: QueueParcel) {
    const key = confirmation?.key ?? crypto.randomUUID();
    if ('rider' in item || 'content' in item) {
      if (!retry || supplierId) throw changed();
      return dispatchInput('rider' in item ? { type: 2, sh_delivery_uid: item.rider }
        : { type: 3, fictitious_content: item.content }, key, false, false);
    }
    const [carrier] = replay ? [] : await tx.select({ name: expressCompany.name }).from(expressCompany)
      .where(and(eq(expressCompany.code, item.code), eq(expressCompany.isShow, 1), eq(expressCompany.status, 1)))
      .limit(1).for('share', { noWait: true });
    if (!replay && !carrier) throw new ValidateException('未找到启用的快递公司');
    return dispatchInput({ delivery_code: item.code, delivery_id: item.number,
      delivery_name: carrier?.name ?? item.code, ...(supplierId ? { supplier_id: supplierId } : {}) },
      key, !!supplierId, false);
  }
  async function prepare(item: QueueParcel) {
    const command = await buildCommand(item);
    const { rootId, row } = await lockDispatchParcel(tx, env, item.id, command);
    if (row.pid < 0 || ('content' in item ? ![2,3].includes(row.productType) : row.productType !== 0)) throw changed();
    if ('rider' in item && (replay ? row.deliveryUid !== item.rider : !!row.verifyCode)) throw changed();
    if (!replay) await verifyPendingParcel(tx, row, rootId, command);
    const input = replay ? { ...command.input, deliveryName: row.deliveryName,
        ...('rider' in item ? { deliveryId: row.deliveryId } : {}) }
      : await resolveDispatchChannel(tx, row, command);
    return { command, rootId, row, input, carts: await cartVersion(item.id) };
  }
  const parcels: Awaited<ReturnType<typeof prepare>>[] = [];
  for (const item of items) parcels.push(await prepare(item));
  const orders = parcels.map(({ row, input }) => ({ id: row.id, order_id: row.orderId, total_num: row.totalNum,
    ...(input.deliveryType === 'send' ? { delivery_uid: input.deliveryUid, delivery_name: input.deliveryName }
      : input.deliveryType === 'fictitious' ? { delivery_type: 'fictitious' }
      : { delivery_name: input.deliveryName, delivery_code: input.deliveryCode, delivery_id: input.deliveryId }) }));
  if (!replay) {
    const tag = '"' + sign('preview', parcels.map(({ rootId, row, input, carts }) =>
      [rootId, row, input, carts])) + '"';
    if (!confirmation) {
      return { tag, preview: { supplier_id: supplierId, orders, count: items.length,
        confirmation: 'dispatch:' + items.length + ':' + tag.slice(1, -1) } };
    }
    if (confirmation.tag !== tag) throw changed();
    const fulfillment = new SupplierFulfillmentService(createContainerFromDb(tx), env);
    for (const { row, input } of parcels) {
      const result = await fulfillment.deliver(supplierId, row.id, input, { expectedStoreId: 0, expectedRootStoreId: 0 });
      if (result.order_id !== row.id || result.idempotent || result.split || result.remaining_order_id !== null) throw changed();
    }
  }
  if (!confirmation) throw changed();
  const verify = async () => {
    const evidence = [];
    for (const { command, rootId, row, input, carts } of parcels) {
      const current = await lockDispatchParcel(tx, env, row.id, command);
      const expected = { ...row, ...input, status: 1 };
      if (input.deliveryType === 'send') {
        if (!/^\d{12}$/u.test(current.row.verifyCode)) throw changed();
        expected.verifyCode = current.row.verifyCode;
        evidence.push(['rider-code', expected.verifyCode]);
      }
      if (current.rootId !== rootId || JSON.stringify(current.row) !== JSON.stringify(expected)
        || await cartVersion(row.id) !== carts) throw changed();
      const result = { order_id: row.id, remaining_order_id: null, split: false };
      evidence.push(await verifyDispatch(tx, row, rootId, result, row.totalNum, input));
    }
    return 'manual:' + sign('receipt', [confirmation, evidence]);
  };
  const action = await verify();
  if (!replay) {
    const event = { type, path, adminId: actor.id, page, method: 'GET', action };
    if (own) {
      const [saved] = await tx.insert(systemLog).values({ ...event, merchantId, storeId: 0,
        addTime: Math.floor(Date.now() / 1000) }).returning({ id: systemLog.id });
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      if (!saved || saved.id < 1 || (await logs())[0]?.id !== saved.id) throw changed();
    } else await recordLegacyMutation(tx, event);
    if (action !== await verify()) throw changed();
  }
  const entries = replay ? previous : await logs();
  if (entries.length !== 1 || entries[0].adminId !== actor.id || entries[0].method !== 'GET' ||
    entries[0].page !== page || entries[0].merchantId !== merchantId || entries[0].storeId || entries[0].action !== action) throw changed();
  return { supplier_id: supplierId, request_key: confirmation.key, count: items.length,
    order_ids: items.map(item => item.id), idempotent: replay };
}
