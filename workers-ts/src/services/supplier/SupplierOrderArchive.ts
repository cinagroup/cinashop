import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder, systemLog } from '@/models/schema';
import { supplierCancellationEvidence } from '@/services/admin/AdminLegacyOrderDeletion';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import type { orderDeletionInput } from '@/services/order/OrderDeletionInput';
import { HttpApiException, NotFoundException, ServiceUnavailableException } from '@/utils/errors';
import { supplierOrderArchiveGrants } from './SupplierPermissionService';
import { withSupplierRefundTx } from './SupplierRefundTransaction';
import type { SupplierVideoActor } from './SupplierVideoAuthority';
import { archivePath, archiveType } from './SupplierOrderArchiveVisibility';

const unavailable = () => new ServiceUnavailableException('暂时无法核对本店订单删除凭据');
const missing = () => new NotFoundException('没有可从本店列表删除的已取消订单');
const conflict = () => new HttpApiException('订单或删除请求已变化，请重新核对', 409, 409);
const page = '从本店列表删除已取消订单';
type Command = Awaited<ReturnType<typeof orderDeletionInput>>;

export class SupplierOrderArchive {
  constructor(private readonly container: Container, private readonly env: Env, private readonly actor: SupplierVideoActor) {}

  private sign(data: unknown) {
    if (!this.env.APP_KEY) throw unavailable();
    const { supplierId, id, authVersion, expiresAt } = this.actor;
    return createHmac('sha256', this.env.APP_KEY).update(JSON.stringify([
      'supplier.order.archive.v1', supplierId, id, authVersion, expiresAt, data,
    ])).digest('hex');
  }

  private async evidence(db: DbClient, write: boolean) {
    const [catalog] = await db.execute(sql`SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.system_log'::regclass
      AND oid='system_log'::regclass AND relkind='r' AND relpersistence='p' AND NOT relrowsecurity AND NOT relforcerowsecurity`);
    if (!catalog) throw unavailable();
    const load = await supplierCancellationEvidence(db, this.env, this.actor.supplierId, write);
    return async (id: number) => {
      try {
        const state = await load(id);
        return { path: archivePath + id + '/' + state.evidence.fixed.created,
          cancelled_at: state.evidence.timeline[1].time, version: this.sign(state) };
      } catch (error) {
        if (error instanceof NotFoundException) throw missing();
        throw error;
      }
    };
  }

  preview(id: number) {
    const { supplierId } = this.actor;
    return withSupplierRefundTx(this.container, this.actor, supplierOrderArchiveGrants, false, async db => {
      const load = await this.evidence(db, false);
      const { path, cancelled_at, version } = await load(id);
      const previous = await db.select({ id: systemLog.id }).from(systemLog).where(and(eq(systemLog.type, archiveType),
        eq(systemLog.merchantId, supplierId), eq(systemLog.path, path))).limit(1);
      if (previous.length) throw missing();
      return { id, supplier_id: supplierId, method: 'DELETE', action: archivePath + id, cancelled_at, version };
    }, conflict);
  }

  archive(command: Command) {
    const { id: adminId, supplierId: merchantId } = this.actor;
    return withSupplierRefundTx(this.container, this.actor, supplierOrderArchiveGrants, true, async db => {
      const load = await this.evidence(db, true);
      const ids = command.orders.map(item => item.id);
      // Settlement locks are global to the order number space. Reject the
      // whole batch before taking even one if any ID is outside this shop.
      // The locked evidence query below repeats the scope and state checks.
      const candidates = await db.select({ id: storeOrder.id }).from(storeOrder).where(and(
        inArray(storeOrder.id, ids), eq(storeOrder.supplierId, merchantId), eq(storeOrder.status, -2),
        eq(storeOrder.paid, 0), eq(storeOrder.isDel, 1), eq(storeOrder.isSystemDel, 0)));
      if (candidates.length !== ids.length) throw missing();
      for (const id of ids) await lockOrderSettlement(db, id);
      const paths: string[] = [];
      for (const item of command.orders) {
        const before = await load(item.id);
        if (!timingSafeEqual(Buffer.from(before.version), Buffer.from(item.version))) throw conflict();
        paths.push(before.path);
      }
      // The authority barrier serializes same-key commands even with disjoint
      // order sets. Bind every individual marker to the complete sorted batch.
      const prefix = command.key + ':';
      const receipts = () => db.select().from(systemLog).where(and(eq(systemLog.type, archiveType),
        eq(systemLog.merchantId, merchantId), or(inArray(systemLog.path, paths),
          and(eq(systemLog.adminId, adminId), like(systemLog.action, prefix + '%'))))).limit(ids.length + 1);
      const previous = await receipts();
      const replayed = previous.some(row => row.adminId === adminId && row.action.startsWith(prefix));
      if (!replayed && previous.length) throw missing();
      const addTime = replayed ? previous[0].addTime : Math.floor(Date.now() / 1000);
      const expected = paths.map(path => ({ adminId, merchantId, path, page, method: command.method,
        type: archiveType, action: prefix + this.sign({ command, path, addTime }), addTime, storeId: 0, adminName: '', ip: '' }));
      if (!replayed) {
        await db.insert(systemLog).values(expected);
        await db.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
        for (const item of command.orders) {
          if ((await load(item.id)).version !== item.version) throw conflict();
        }
      }
      const actual = await receipts();
      if (actual.length !== expected.length || expected.some(event => !actual.some(row =>
        (Object.keys(event) as (keyof typeof event)[]).every(key => row[key] === event[key])))) throw conflict();
      return { ids, count: ids.length, request_id: command.key, replayed };
    }, conflict);
  }
}
