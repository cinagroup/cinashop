import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { deliveryService, expressCompany, storeOrder as order, storeOrderCartInfo as cart,
  storeOrderRefund, systemSupplier, user } from '@/models/schema';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import type { DispatchCommand } from './AdminLegacyDispatchInput';
import { validateMerchantTracking } from './AdminLegacyOrderTrackingService';
import { excludeDelegatedOrders } from './AdminSelfOperatedOrderScope';

export const changed = () => new HttpApiException('发货状态、归属或操作回执已变化，请重新核对', 409, 409);
const missing = () => new NotFoundException('没有可操作的本商家履约单');
export type Parcel = typeof order.$inferSelect;

export async function lockDispatchParcel(tx: DbClient, env: Env, id: number, command: DispatchCommand) {
  const [ref] = await tx.select({ pid: order.pid, owner: order.supplierId }).from(order).where(eq(order.id, id));
  if (!ref || (command.supplier ? ref.owner <= 0 : ref.owner !== 0)
    || (command.supplierId !== undefined && command.supplierId !== ref.owner)) throw missing();
  const rootId = ref.pid > 0 ? ref.pid : id;
  await lockOrderSettlement(tx, rootId);
  const get = async (pk: number) => {
    const [row] = await tx.select().from(order).where(and(eq(order.id, pk), eq(order.isDel, 0), eq(order.isSystemDel, 0),
      eq(order.storeId, 0), eq(order.merId, 0), eq(order.staffId, 0), eq(order.clerkId, 0),
      eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
      inArray(order.supplierAllocationStatus, [0, 2]))).for('update', { noWait: true });
    if (!row || row.uid < 1 || row.paid !== 1 || row.totalNum < 1) throw missing();
    return row;
  };
  const root = await get(rootId);
  const row = id === rootId ? root : await get(id);
  if (row.pid !== ref.pid || row.supplierId !== ref.owner || row.uid !== root.uid ||
    (row.pid > 0 && (row.pid === id || root.pid !== -1 || (root.supplierId !== ref.owner &&
      !(root.supplierId === 0 && root.supplierAllocationStatus === 2))))) throw missing();
  await excludeDelegatedOrders(tx, [...new Set([rootId, id])], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, missing);
  if (command.supplier) {
    const [merchant] = await tx.select({ id: systemSupplier.id }).from(systemSupplier).where(and(
      eq(systemSupplier.id, ref.owner), eq(systemSupplier.isShow, 1), eq(systemSupplier.isDel, 0),
      sql`btrim(${systemSupplier.supplierName})<>''`)).for('share', { noWait: true });
    if (!merchant) throw missing();
  }
  return { rootId, row };
}

export async function verifyPendingParcel(tx: DbClient, row: Parcel, rootId: number, command: DispatchCommand) {
  // Never let the shared worker retarget a payment parent to whichever child is still pending.
  if (row.pid < 0 || row.status !== 0 || ![0, 3].includes(row.refundStatus) || row.deliveryId || row.deliveryType
    || row.deliveryUid || row.deliveryName || row.deliveryCode || row.fictitiousContent || row.kuaidiLabel || row.expressDump
    || (command.input.deliveryType === 'send' ? ![1, 3].includes(row.shippingType) : row.shippingType !== 1)) throw changed();
  const [child] = await tx.select({ id: order.id }).from(order).where(eq(order.pid, row.id)).limit(1);
  const [refund] = await tx.select({ id: storeOrderRefund.id }).from(storeOrderRefund).where(and(
    inArray(storeOrderRefund.storeOrderId, [rootId, row.id]), eq(storeOrderRefund.isCancel, 0),
    eq(storeOrderRefund.isDel, 0), inArray(storeOrderRefund.refundType, [0, 1, 2, 4, 5]))).limit(1);
  if (child || refund) throw changed();
  const locked = await tx.select({ id: cart.id, staff: cart.staffId, rider: cart.deliveryId }).from(cart)
    .where(eq(cart.oid, row.id)).orderBy(cart.id).limit(201).for('update', { noWait: true });
  if (!locked.length || locked.length > 200 || locked.some(line => line.staff || line.rider)) throw missing();
  const lines = await boundedOrderCartRows(tx, [row], 65536, 200);
  const selected = new Map(command.carts.map(c => [c.cartId, c.cartNum]));
  const seen = new Set<string>();
  if (lines.length !== locked.length || lines.reduce((n, c) => n + c.cartNum, 0) !== row.totalNum) throw missing();
  for (const line of lines) {
    if (line.oversized || line.uid !== row.uid || line.type !== (command.supplier ? 2 : 0) ||
      line.relationId !== row.supplierId || line.productType !== row.productType || line.productId < 1 ||
      !line.cartId.trim() || line.cartId.trim() !== line.cartId || seen.has(line.cartId) || line.cartNum < 1 ||
      line.refundNum || line.splitStatus || (command.split && line.splitSurplusNum !== line.cartNum)) throw missing();
    if ((selected.get(line.cartId) ?? 0) > line.cartNum) throw new ValidateException('发货件数超过商品可发数量');
    selected.delete(line.cartId);
    seen.add(line.cartId);
    const snapshot = parseSupplierSnapshot(line.cartInfo, 65536);
    if (!snapshot) throw missing();
    const match = (value: unknown, expected: number) => {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missing();
    };
    match(snapshot.uid, row.uid);
    match(snapshot.product_id, line.productId);
    match(snapshot.productId, line.productId);
    if (snapshot.oid !== rootId && snapshot.oid !== String(rootId)) match(snapshot.oid, row.id);
    for (const key of ['', 'productInfo', 'product', 'product_info']) {
      if (key && !Object.hasOwn(snapshot, key)) continue;
      const product = key ? supplierSnapshotObject(snapshot[key]) : snapshot;
      if (!product) throw missing();
      if (key) match(product.id, line.productId);
      for (const name of ['supplier_id', 'supplierId', 'relation_id', 'relationId']) match(product[name], row.supplierId);
      for (const name of ['store_id', 'storeId', 'mer_id', 'merId', 'staff_id', 'staffId']) match(product[name], 0);
      for (const name of ['product_type', 'productType']) match(product[name], row.productType);
    }
  }
  if (selected.size) throw new ValidateException('待发货商品已变化');
}

export async function resolveDispatchChannel(tx: DbClient, row: Parcel, command: DispatchCommand) {
  const input = { ...command.input };
  if (input.deliveryType === 'express') {
    const candidates = await tx.select({ name: expressCompany.name, code: expressCompany.code }).from(expressCompany)
      .where(and(eq(expressCompany.status, 1), eq(expressCompany.isShow, 1), input.deliveryCode
        ? eq(expressCompany.code, input.deliveryCode) : eq(expressCompany.name, input.deliveryName)))
      .limit(2).for('share', { noWait: true });
    if (candidates.length !== 1 || candidates[0].name !== input.deliveryName || !candidates[0].code)
      throw new ValidateException('快递公司已停用或名称与编码不唯一');
    input.deliveryCode = candidates[0].code;
    validateMerchantTracking({ orderId: row.orderId, expressName: input.deliveryName, expressCode: input.deliveryCode,
      expressNo: input.deliveryId }, () => new ValidateException('快递公司或单号格式错误'));
  } else if (input.deliveryType === 'send') {
    await tx.execute(sql`LOCK TABLE public.delivery_service IN SHARE MODE NOWAIT`);
    const riders = await tx.select({ name: deliveryService.nickname, phone: deliveryService.phone })
      .from(deliveryService).innerJoin(user, eq(user.uid, deliveryService.uid))
      .where(and(eq(deliveryService.uid, input.deliveryUid), eq(deliveryService.type, 0),
        eq(deliveryService.relationId, 0), eq(deliveryService.status, 1), eq(deliveryService.isDel, 0),
        eq(user.isDel, 0), eq(user.status, 1), sql`${user.deleteTime} IS NULL`)).limit(2).for('share', { noWait: true });
    if (riders.length !== 1 || !riders[0].name.trim() || riders[0].name.length > 64 || !/^1[3-9]\d{9}$/u.test(riders[0].phone))
      throw new ValidateException('平台配送员不存在、重复或资料无效');
    input.deliveryName = riders[0].name;
    input.deliveryId = riders[0].phone;
  }
  return input;
}
