import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { deliveryService, storeOrder as order, storeOrderRefund, storeOrderWriteoff as record,
  systemLog, systemStore, systemSupplier, user } from '@/models/schema';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { calculateWriteoffLinePrice } from '@/services/order/StoreOrderWriteoffService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import type { Verification } from './AdminLegacyOrderVerificationInput';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { writeoff, writeoffLines } from './AdminLegacyWriteoffLines';
import { hasAdminPermission } from './AdminPermissionService';
import { excludeDelegatedOrders } from './AdminSelfOperatedOrderScope';

const missing = () => new NotFoundException('无可核销的对应订单');
const conflict = () => new HttpApiException('核销码、可用次数或操作回执已变化', 409, 409);
const invalid = () => new ValidateException('核销商品标识重复、不存在或次数有误');
const type = 'admin_order_verification', page = '订单核销';

function authorize(live: AdminAuthorityLiveActor, grant: string, cards: boolean) {
  if (live.divisionId || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'order.manage')
    || (cards && !live.keys.has('card_writeoff.manage')))))
    throw new AuthException('无权核销此订单', ApiErrorCode.ERR_AUTH);
}

async function lockedSubject(db: DbClient, env: Env, input: Verification) {
  const [ref] = await db.select({ id: order.id, parent: order.pid, supplier: order.supplierId }).from(order)
    .where(eq(order.orderId, input.number));
  if (!ref || ref.parent < 0 || ref.parent === ref.id || (input.supplier ? ref.supplier < 1 : ref.supplier !== 0)
    || (input.supplierId !== undefined && input.supplierId !== ref.supplier)) throw missing();
  if (ref.parent) await lockOrderSettlement(db, ref.parent);
  await lockOrderSettlement(db, ref.id);
  const get = async (id: number) => {
    const [row] = await db.select({ id: order.id, uid: order.uid, number: order.orderId, parent: order.pid,
      supplier: order.supplierId, store: order.storeId, kind: order.productType, status: order.status,
      total: order.totalNum, allocation: order.supplierAllocationStatus, shipping: order.shippingType,
      rider: order.deliveryUid, channel: order.deliveryType, code: order.verifyCode, amount: order.payPrice })
      .from(order).where(and(eq(order.id, id), eq(order.paid, 1), eq(order.isDel, 0), eq(order.isSystemDel, 0),
        eq(order.merId, 0), eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
        inArray(order.refundStatus, [0, 3]), inArray(order.supplierAllocationStatus, [0, 2]),
        inArray(order.productType, [0, 4]), eq(order.refundPrice, '0.00')))
      .for('update', { noWait: true });
    if (!row || row.uid < 1 || row.total < 1 || row.store < 0) throw missing();
    return row;
  };
  const parent = ref.parent ? await get(ref.parent) : null;
  const row = await get(ref.id);
  if (row.number !== input.number || row.supplier !== ref.supplier || row.parent !== ref.parent ||
    (parent && (parent.parent !== -1 || parent.uid !== row.uid || parent.store !== row.store ||
      (parent.supplier !== row.supplier && !(parent.supplier === 0 && parent.allocation === 2))))) throw missing();
  const ids = parent ? [parent.id, row.id] : [row.id];
  await excludeDelegatedOrders(db, ids, env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, missing);
  const [child] = await db.select({ id: order.id }).from(order).where(eq(order.pid, row.id)).limit(1);
  if (child) throw missing();
  const [refund] = await db.select({ id: storeOrderRefund.id }).from(storeOrderRefund).where(and(
    inArray(storeOrderRefund.storeOrderId, ids), inArray(storeOrderRefund.refundType, [0, 1, 2, 4, 5]),
    eq(storeOrderRefund.isCancel, 0), eq(storeOrderRefund.isDel, 0))).limit(1);
  if (refund) throw conflict();
  if (row.supplier) {
    const [merchant] = await db.select({ id: systemSupplier.id }).from(systemSupplier).where(and(
      eq(systemSupplier.id, row.supplier), eq(systemSupplier.isShow, 1), eq(systemSupplier.isDel, 0)))
      .for('share', { noWait: true });
    if (!merchant) throw missing();
  }
  if (row.store) {
    const [store] = await db.select({ id: systemStore.id }).from(systemStore).where(and(eq(systemStore.id, row.store),
      eq(systemStore.isStore, 1), eq(systemStore.isDel, 0), eq(systemStore.isShow, 1))).for('share', { noWait: true });
    if (!store) throw missing();
  }
  if (row.shipping === 2) {
    if (!row.store || row.channel || row.rider) throw missing();
  } else {
    if (![1, 3].includes(row.shipping) || row.channel !== 'send' || row.rider <= 0) throw missing();
    const matches = await db.select({ id: deliveryService.id }).from(deliveryService)
      .innerJoin(user, eq(deliveryService.uid, user.uid)).where(and(eq(deliveryService.uid, row.rider),
        eq(deliveryService.type, row.supplier ? 2 : row.store ? 1 : 0),
        eq(deliveryService.relationId, row.supplier || row.store), eq(deliveryService.status, 1),
        eq(deliveryService.isDel, 0), eq(user.status, 1), eq(user.isDel, 0), sql`${user.deleteTime} IS NULL`))
      .limit(2).for('share', { noWait: true });
    if (matches.length !== 1) throw missing();
  }
  const items = await writeoffLines(db, row, true, missing, conflict);
  return { row, items, cards: items.some(line => line.kind === 4) };
}

type Subject = Awaited<ReturnType<typeof lockedSubject>>;
function selection(input: Verification, state: Subject) {
  if (!input.items) return state.items.filter(line => line.remaining > 0)
    .map(line => ({ orderCartId: line.id, quantity: line.remaining }));
  const chosen = new Set<number>();
  return input.items.map(item => {
    const matches = state.items.filter(line => item.id !== null ? line.id === item.id : line.cartId === item.cartId);
    if (matches.length !== 1 || chosen.has(matches[0].id) || item.quantity > matches[0].remaining) throw invalid();
    chosen.add(matches[0].id);
    return { orderCartId: matches[0].id, quantity: item.quantity };
  });
}

export function verifyOrder(container: Container, env: Env, actor: AdminAuthorityActor, input: Verification) {
  const grant = input.supplier ? 'supplier_order_writeoff.manage' : 'order_writeoff.manage';
  const path = '/order/verify/' + input.request;
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live, grant, false);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}),hashtext(${path}))`);
    const state = await lockedSubject(tx, env, input);
    const { row, items, cards } = state;
    authorize(live, grant, cards);
    const logs = await tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
      .limit(2).for('share', { noWait: true });
    const evidence = async (completed: boolean, expected?: Map<number, number>) => {
      const records = await tx.select().from(record).where(and(eq(record.oid, row.id), eq(record.writeoffCode, input.code)))
        .orderBy(record.id).limit(201).for('share', { noWait: true });
      if (!records.length || records.length > items.length || (expected && records.length !== expected.size)
        || new Set(records.map(saved => saved.orderCartId)).size !== records.length) throw conflict();
      for (const saved of records) {
        const line = items.find(item => item.id === saved.orderCartId);
        if (!line || saved.adminId !== actor.id || saved.isAdmin !== 1 || saved.staffId || saved.uid !== row.uid
          || saved.productType !== line.kind || saved.productId !== line.product || saved.relationId !== line.store
          || saved.type !== line.owner || saved.writeoffNum <= 0 || (expected && expected.get(line.id) !== saved.writeoffNum)
          || saved.writeoffPrice !== calculateWriteoffLinePrice(line.raw, saved.writeoffNum)) throw conflict();
      }
      const { code: _code, status: _status, ...scope } = row;
      const digest = createHmac('sha256', env.APP_KEY).update(JSON.stringify([
        type, actor.id, actor.authVersion, actor.expiresAt, grant, input, scope, completed, records,
      ])).digest('hex');
      return { action: 'v1:' + Number(completed) + ':' + digest, ids: records.map(saved => saved.id) };
    };
    let completed: boolean, receipt: Awaited<ReturnType<typeof evidence>>;
    if (logs.length) {
      const log = logs[0];
      if (logs.length !== 1 || log.adminId !== actor.id || log.page !== page || log.method !== 'PUT'
        || log.storeId || log.merchantId) throw conflict();
      completed = log.action.startsWith('v1:1:');
      receipt = await evidence(completed);
      if (log.action !== receipt.action || (completed ? row.status !== 2 : ![2, 5].includes(row.status))) throw conflict();
    } else {
      if (input.code !== row.code || ![row.shipping === 2 ? 0 : 1, 5].includes(row.status)) throw conflict();
      const selected = selection(input, state);
      if (!selected.length) throw invalid();
      const quantities = new Map(selected.map(line => [line.orderCartId, line.quantity]));
      completed = items.every(line => line.remaining === (quantities.get(line.id) ?? 0));
      const result = await writeoff(tx).execute({ kind: 'admin', adminId: actor.id },
        { code: input.code, items: input.items ? selected : undefined });
      if (result.order_id !== row.number || result.completed !== completed) throw conflict();
      receipt = await evidence(completed, quantities);
      await recordLegacyMutation(tx, { type, path, page, method: 'PUT', adminId: actor.id, action: receipt.action });
      const after = await lockedSubject(tx, env, input);
      if (Object.entries(row).some(([key, value]) => !['code', 'status'].includes(key) && after.row[key as keyof typeof row] !== value)
        || after.row.status !== (completed ? 2 : 5) || (completed ? after.row.code !== '' :
          !/^\d{12}$/u.test(after.row.code) || after.row.code === row.code) || after.items.length !== items.length
        || after.items.some((line, i) => line.id !== items[i].id || line.cartId !== items[i].cartId ||
          line.product !== items[i].product || line.owner !== items[i].owner || line.kind !== items[i].kind ||
          line.store !== items[i].store || line.count !== items[i].count || line.raw !== items[i].raw ||
          line.limit !== items[i].limit || line.remaining !== items[i].remaining - (quantities.get(line.id) ?? 0))
        || receipt.action !== (await evidence(completed, quantities)).action) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant), grant, cards);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { order_id: row.number, completed, status: completed ? 2 : 5, record_ids: receipt.ids, replayed: !!logs.length };
  });
}
