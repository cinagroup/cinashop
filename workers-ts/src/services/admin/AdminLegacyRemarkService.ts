import { and, eq, gt, gte, inArray, sql, type SQLWrapper } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderRefund as refund,
  storeOrderStatus as audit, systemSupplier } from '@/models/schema';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierCartGiftFlag, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyOrderParentMatches } from './AdminLegacyOrderReadSupport';
import { parseAdminOrderPrimaryId } from './AdminMobileOrderReadService';
import { parseAdminRefundRemark } from './AdminMobileRefundService';
import { parseAdminLegacyOrderRemarkValue } from './AdminOrderRemarkInput';
import { adminRefundId } from './AdminRefundReadService';
import { checkSelfOperatedSnapshot, excludeDelegatedOrders, selfOperatedOrderScope } from './AdminSelfOperatedOrderScope';
import { visibleSupplierFinanceOrder } from './AdminSupplierFinanceScope';

export type RemarkTarget = 'refund' | 'supplierRefund' | 'supplierOrder';
const missing = () => new NotFoundException('备注对象不存在或不在可操作范围内');
const conflict = () => new HttpApiException('备注对象或审计记录已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('请仅提交有效的非空备注');
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

// Compare every other persisted field after deferred constraints run. Do not
// transfer long order, virtual-delivery or refund evidence to the Worker.
const digest = (value: SQLWrapper) => sql<string>`pg_catalog.encode(pg_catalog.sha256(
  pg_catalog.convert_to((${value})::text,'UTF8')),'hex')`;
const unchangedFields = (table: SQLWrapper) => digest(sql`pg_catalog.to_jsonb(${table})-'remark'`);

function input(kind: RemarkTarget, rawId: string, body: Record<string, unknown>) {
  const value = body.remark;
  const expected = Object.hasOwn(body, 'expected_remark') ? body.expected_remark : '';
  if (Object.keys(body).some(key => !['remark', 'expected_remark'].includes(key)) ||
    typeof expected !== 'string' || [...expected].length > (kind === 'supplierOrder' ? 512 : 255) ||
    /[\u0000\ud800-\udfff]/u.test(expected) || typeof value !== 'string' || !value.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value)) throw invalid();
  return kind === 'supplierOrder'
    ? { expected, id: parseAdminOrderPrimaryId(rawId), remark: parseAdminLegacyOrderRemarkValue(value) }
    : { expected, id: adminRefundId(rawId), remark: parseAdminRefundRemark(value) };
}

async function lockedRefund(tx: DbClient, id: number, platform: boolean) {
  const [row] = await tx.select({ id: refund.id, oid: refund.storeOrderId, uid: refund.uid,
    supplierId: refund.supplierId, remark: refund.remark, fingerprint: unchangedFields(refund) })
    .from(refund).where(and(eq(refund.id, id), eq(refund.isCancel, 0), eq(refund.isDel, 0), eq(refund.storeId, 0),
      platform ? eq(refund.supplierId, 0) : gt(refund.supplierId, 0))).for('update', { noWait: true });
  if (!row) throw missing();
  return row;
}

async function verifyItems(tx: DbClient, target: { id: number; uid: number; supplierId: number; total: number }) {
  const items = await boundedOrderCartRows(tx, [target], 65536, 200);
  const seen = new Set<string>();
  if (!items.length || items.reduce((sum, line) => sum + line.cartNum, 0) !== target.total) throw missing();
  for (const line of items) {
    if (line.oversized || line.uid !== target.uid || line.cartNum <= 0 || line.productId <= 0 ||
      line.refundNum < 0 || line.refundNum > line.cartNum ||
      !line.cartId || line.cartId !== line.cartId.trim() || seen.has(line.cartId) ||
      line.relationId !== target.supplierId || !(target.supplierId ? [0, 2] : [0]).includes(line.type)) throw missing();
    seen.add(line.cartId);
    supplierCartGiftFlag(line.isGift);
    const snapshot = parseSupplierSnapshot(line.cartInfo, 65536);
    if (!snapshot) throw missing();
    if (!target.supplierId) {
      if (line.productType !== 0 || line.splitStatus !== 0) throw missing();
      checkSelfOperatedSnapshot(snapshot);
    }
    const product = supplierSnapshotObject(snapshot.product), info = supplierSnapshotObject(snapshot.productInfo);
    const legacy = supplierSnapshotObject(snapshot.product_info);
    if ((snapshot.product !== undefined && !product) || (snapshot.productInfo !== undefined && !info) ||
      (snapshot.product_info !== undefined && !legacy)) throw missing();
    for (const [value, expected] of [[snapshot.uid, line.uid], [snapshot.oid, target.id], [snapshot.product_id, line.productId],
      [snapshot.productId, line.productId], [product?.id, line.productId], [info?.id, line.productId], [legacy?.id, line.productId]]) {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missing();
    }
    for (const source of [snapshot, product, info, legacy]) {
      if (!source) continue;
      for (const key of ['store_id', 'storeId', 'relation_id', 'relationId', 'supplier_id', 'supplierId']) {
        const expected = key.startsWith('store') ? 0 : target.supplierId;
        if (Object.hasOwn(source, key) && source[key] !== expected && source[key] !== String(expected)) throw missing();
      }
    }
  }
  const hashes = sql`string_agg(${digest(sql`pg_catalog.to_jsonb(c)`)},'' ORDER BY c.id)`;
  const [row] = await tx.execute(sql`SELECT ${digest(hashes)} AS fingerprint FROM ${cart} c WHERE c.oid=${target.id}`);
  if (typeof row?.fingerprint !== 'string') throw conflict();
  return row.fingerprint;
}

async function lockedTarget(tx: DbClient, actor: AdminAuthorityActor, kind: RemarkTarget, id: number,
  assignmentConfigured: boolean) {
  const claim = kind === 'supplierOrder' ? null : await lockedRefund(tx, id, kind === 'refund');
  const oid = claim?.oid ?? id;
  const scope = kind === 'refund' ? selfOperatedOrderScope([oid])
    : kind === 'supplierRefund' ? visibleSupplierFinanceOrder({ actor, supplierId: claim!.supplierId })
    : and(gt(order.supplierId, 0), eq(order.isDel, 0), eq(order.isSystemDel, 0), gte(order.pid, 0), legacyOrderParentMatches);
  const [target] = await tx.select({ id: order.id, uid: order.uid, pid: order.pid, supplierId: order.supplierId,
    total: order.totalNum, remark: order.remark, fingerprint: unchangedFields(order) }).from(order)
    .where(and(eq(order.id, oid), gt(order.uid, 0), eq(order.storeId, 0), inArray(order.supplierAllocationStatus, [0, 2]),
      kind !== 'refund' ? sql`NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${order.id})` : undefined,
      claim ? and(eq(order.paid, 1), eq(order.uid, claim.uid), eq(order.supplierId, claim.supplierId)) : undefined, scope))
    .for('update', { noWait: true });
  if (!target) throw missing();
  let parentFingerprint: string | null = null;
  if (target.supplierId) {
    const [owner] = await tx.select({ id: systemSupplier.id }).from(systemSupplier)
      .where(and(eq(systemSupplier.id, target.supplierId), eq(systemSupplier.isDel, 0))).for('share', { noWait: true });
    if (!owner) throw missing();
    if (target.pid > 0) {
      const [root] = await tx.select({ fingerprint: digest(sql`pg_catalog.to_jsonb(${order})`) }).from(order).where(and(eq(order.id, target.pid),
        eq(order.pid, -1), eq(order.uid, target.uid), eq(order.storeId, 0),
        eq(order.isDel, 0), eq(order.isSystemDel, 0), inArray(order.supplierAllocationStatus, [0, 2]),
        sql`(${order.supplierId}=${target.supplierId} OR (${order.supplierId}=0 AND ${order.supplierAllocationStatus}=2))`))
        .for('share', { noWait: true });
      if (!root) throw missing();
      parentFingerprint = root.fingerprint;
    }
  } else await excludeDelegatedOrders(tx, [oid], assignmentConfigured, missing);
  return { target, claim, parentFingerprint, items: await verifyItems(tx, target) };
}

export function saveLegacyRemark(container: Container, actor: AdminAuthorityActor, kind: RemarkTarget,
  rawId: string, body: Record<string, unknown>, assignmentConfigured: boolean) {
  const { id, remark, expected } = input(kind, rawId, body);
  const permission = kind === 'supplierOrder' ? 'order.manage' : 'refund.manage';
  return withAdminAuthorityWriteTx(container, actor, permission, async tx => {
    // The current order may have no rows in a concurrent insertion. Use
    // the existing Admin cart barrier before establishing full ownership.
    await tx.execute(sql`LOCK TABLE ONLY public.store_order_cart_info IN SHARE MODE NOWAIT`);
    const read = () => lockedTarget(tx, actor, kind, id, assignmentConfigured);
    const before = await read();
    const subject = before.claim ?? before.target;
    if (subject.remark !== remark) {
      // A plain legacy request can fill an empty note but cannot overwrite a
      // later edit. A replacement must match the exact value the actor saw.
      if (subject.remark !== expected) throw conflict();
      const changed = before.claim
        ? await tx.update(refund).set({ remark }).where(and(eq(refund.id, id), eq(refund.remark, expected))).returning({ id: refund.id })
        : await tx.update(order).set({ remark }).where(and(eq(order.id, id), eq(order.remark, expected))).returning({ id: order.id });
      if (changed.length !== 1 || changed[0].id !== id) throw conflict();
      const values = { oid: before.target.id, changeTime: Math.floor(Date.now() / 1000),
        changeType: before.claim ? 'admin_refund_remark' : 'admin_order_remark',
        changeMessage: before.claim ? '管理员 ' + actor.id + ' 更新售后备注' : '管理员 ' + actor.id + ' 更新订单备注' };
      const [saved] = await tx.insert(audit).values(values).returning();
      if (!saved || saved.oid !== values.oid || saved.changeType !== values.changeType ||
        saved.changeMessage !== values.changeMessage || saved.changeTime !== values.changeTime) throw conflict();
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const updated = before.claim ? { ...before, claim: { ...before.claim, remark } }
        : { ...before, target: { ...before.target, remark } };
      const [final] = await tx.select().from(audit).where(eq(audit.id, saved.id));
      if (!same(saved, final) || !same(updated, await read())) throw conflict();
    }
    await loadAdminAuthorityLiveActor(tx, actor, permission);
  });
}
