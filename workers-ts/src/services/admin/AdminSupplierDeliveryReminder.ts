import { and, asc, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderStatus as history, systemLog } from '@/models/schema';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { activeDeliveryReminder, deliveryReminderText, deliveryReminderType, pendingSupplierDispatch } from '@/services/supplier/SupplierDeliveryReminder';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { hasAdminPermission } from './AdminPermissionService';
import { excludeDelegatedOrders } from './AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion, supplierParcelScope } from './AdminSupplierTrackingScope';

const grant = 'supplier_delivery_reminder.manage';
const missing = () => new NotFoundException('没有可提醒发货的本店订单');
const conflict = () => new HttpApiException('发货状态或提醒记录已变化，请重新核对', 409, 409);

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'order.manage'))))
    throw new AuthException('无权提醒供应商发货', ApiErrorCode.ERR_AUTH);
}

async function parcel(tx: DbClient, env: Env, supplierId: number, id: number) {
  const filter = and(supplierParcelScope(id, supplierId), pendingSupplierDispatch(supplierId),
    eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0));
  const [reference] = await tx.select({ pid: order.pid }).from(order).where(filter);
  if (!reference) throw missing();
  const root = reference.pid || id;
  await lockOrderSettlement(tx, root);
  if (root !== id) {
    const [parent] = await tx.select({ id: order.id }).from(order).where(eq(order.id, root)).for('update', { noWait: true });
    if (!parent) throw conflict();
    await lockOrderSettlement(tx, id);
  }
  const [row] = await tx.select({ id: order.id, pid: order.pid, supplierId: order.supplierId, uid: order.uid,
    total: order.totalNum, flag: order.isRemind, fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${order})-'is_remind')::text, 'UTF8')), 'hex')` })
    .from(order).where(filter).for('update', { noWait: true });
  if (!row || row.pid !== reference.pid || row.total < 1 || ![0, 1].includes(row.flag)) throw conflict();
  await excludeDelegatedOrders(tx, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, missing);
  const lines = await tx.select({ id: cart.id, type: cart.type, refunded: cart.refundNum, version: sql<string>`xmin::text` }).from(cart)
    .where(eq(cart.oid, id)).orderBy(asc(cart.id)).limit(201).for('share', { noWait: true });
  if (!lines.length || lines.length > 200 || lines.some(line => line.type !== 2 || line.refunded !== 0)) throw missing();
  const owner = await activeSupplierParcelVersion(tx, row, true);
  return { flag: row.flag, binding: JSON.stringify([row.fixed, lines, owner]) };
}

export function remindSupplier(container: Container, env: Env, actor: AdminAuthorityActor,
  supplierId: number, id: number, path: string) {
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const before = await parcel(tx, env, supplierId, id);
    const type = deliveryReminderType(supplierId);
    const read = async () => {
      const rows = await tx.select().from(history).where(and(eq(history.oid, id), eq(history.changeType, type)))
        .limit(2).for('share', { noWait: true });
      if (!rows.length) return null;
      if (rows.length !== 1 || rows[0].changeMessage !== deliveryReminderText || rows[0].changeTime <= 0) throw conflict();
      return rows[0];
    };
    // Both old PUTs identify one persistent supplier inbox item. Neither an
    // alias nor another administrator can send a duplicate for this parcel.
    const prior = await read();
    if ((prior ? 1 : 0) !== before.flag) throw conflict();
    const now = Math.floor(Date.now() / 1000);
    let notification = prior;
    let auditId: number | undefined;
    if (!prior) {
      const updated = await tx.update(order).set({ isRemind: 1 }).where(and(eq(order.id, id),
        eq(order.supplierId, supplierId), eq(order.isRemind, 0))).returning({ id: order.id });
      if (updated.length !== 1) throw conflict();
      [notification] = await tx.insert(history).values({ oid: id, changeType: type,
        changeMessage: deliveryReminderText, changeTime: now }).returning();
      if (!notification?.id) throw conflict();
      const audit = await tx.insert(systemLog).values({ type: 'supplier_delivery_reminder', method: 'PUT', path,
        page: '平台提醒供应商发货', merchantId: supplierId, adminId: actor.id, action: 'notice:' + notification.id, addTime: now })
        .returning({ id: systemLog.id });
      if (audit.length !== 1) throw conflict();
      auditId = audit[0].id;
    }
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const current = await read();
    const after = await parcel(tx, env, supplierId, id);
    const [visible] = await tx.select({ id: order.id }).from(order).where(and(eq(order.id, id), activeDeliveryReminder(supplierId)));
    if (!visible || !current || current.id !== notification?.id || current.changeTime !== (prior?.changeTime ?? now)
      || after.flag !== 1 || after.binding !== before.binding) throw conflict();
    if (!prior) {
      const [audit] = await tx.select({ id: systemLog.id }).from(systemLog).where(and(
        eq(systemLog.id, auditId!), eq(systemLog.type, 'supplier_delivery_reminder'), eq(systemLog.method, 'PUT'),
        eq(systemLog.path, path), eq(systemLog.merchantId, supplierId), eq(systemLog.adminId, actor.id),
        eq(systemLog.action, 'notice:' + current.id), eq(systemLog.addTime, now)));
      if (!audit) throw conflict();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    return { id, supplier_id: supplierId, notification_id: current.id, reminded_at: current.changeTime,
      channel: 'supplier_inbox', replayed: !!prior };
  });
}
