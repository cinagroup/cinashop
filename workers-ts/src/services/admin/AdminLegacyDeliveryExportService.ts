import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { queueAuxiliary as line, queueList as job, storeOrder as order } from '@/models/schema';
import { NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { exportPage, readFinancialExport, textCell } from './AdminFinancialExportManifest';
import { deliveryExportTarget } from './AdminLegacyDeliveryExportInput';
import { assertPlatformExporter, verifiedOrderExportScope } from './AdminLegacyOrderExportService';
import { validateMerchantTracking } from './AdminLegacyOrderTrackingService';

const maximum = 1000;
const missing = () => new NotFoundException('批量快递任务不可导出');
type Target = NonNullable<ReturnType<typeof deliveryExportTarget>>;

async function deliveryRows(tx: DbClient, target: Target) {
  // id alone is not a key. Filtering by type, status or source before
  // checking uniqueness could link the same details to two different jobs.
  const jobs = await tx.select({ type: job.type, source: job.source, status: job.status, deleted: job.isDel,
    total: job.totalNum, remaining: job.surplusNum, finish: job.finishTime, start: job.addTime })
    .from(job).where(eq(job.id, target.id)).limit(2);
  const header = jobs[0];
  if (jobs.length !== 1 || header.type !== target.queueType || header.source !== 'admin' || header.deleted !== 0
    || ![2, 3].includes(header.status) || header.total < 1 || header.total > maximum
    || header.finish <= 0 || header.start < 0 || header.finish < header.start) throw missing();
  const rows = await tx.select({ id: line.id, oid: line.relationId, status: line.status, type: line.type, time: line.addTime })
    .from(line).where(eq(line.bindingId, target.id)).limit(maximum + 1);
  const ids = rows.map(row => row.oid);
  if (rows.length !== header.total || new Set(ids).size !== rows.length
    || rows.some(row => row.id < 1 || row.oid < 1 || row.type !== target.cacheType
      || ![1, 2].includes(row.status) || row.time < 0 || row.time > header.finish)
    || rows.filter(row => row.status === 2).length !== header.remaining) throw missing();
  return rows;
}

async function checkCarriers(tx: DbClient, successes: number[]) {
  if (!successes.length) return;
  const rows = await tx.select({ orderId: order.orderId, expressName: order.deliveryName,
    expressCode: order.deliveryCode, expressNo: order.deliveryId }).from(order).where(and(
    inArray(order.id, successes), eq(order.paid, 1), inArray(order.status, [1, 2, 3]), eq(order.deliveryType, 'express'),
    sql`NOT EXISTS (SELECT 1 FROM unnest(ARRAY[${order.deliveryName},${order.deliveryCode},${order.deliveryId}]) t(v)
      WHERE v <> '' AND v IN (${order.userPhone},${order.verifyCode},${order.tradeNo},${order.realName},${order.userAddress}))`,
  ));
  if (rows.length !== successes.length) throw missing();
  for (const row of rows) validateMerchantTracking(row, missing);
}

// As in the supplier file, carrier fields describe the current package.
// Failed rows must not expose a later shipment as part of this batch.
export async function deliveryExport(container: Container, actor: AdminAuthorityActor, url: URL, configured: boolean) {
  const target = deliveryExportTarget(url.pathname);
  const { filters, snapshot, page, limit } = exportPage(url.searchParams);
  if (!target || filters.size || page !== 1 || limit !== maximum)
    throw new ValidateException('批量快递发货记录仅支持按任务整批导出');
  return readFinancialExport(container, actor, 'order_delivery', async (live, tx) => {
    assertPlatformExporter(live);
    const rows = await deliveryRows(tx, target);
    const scope = await verifiedOrderExportScope(tx, actor, rows.map(row => row.oid), configured, missing, true);
    await checkCarriers(tx, rows.filter(row => row.status === 1).map(row => row.oid));
    const success = sql`${line.status}=1`;
    return {
      domain: 'order_delivery', filename: '批量任务发货记录', filters: target, page, limit, offset: 0, snapshot,
      header: ['订单ID', '物流公司', '物流单号', '处理状态', '异常原因'],
      keys: ['order_id', 'delivery_name', 'delivery_id', 'status_cn', 'error'],
      countFrom: sql`FROM ${line} WHERE ${line.bindingId}=${target.id}`,
      select: sql`SELECT ${line.id} AS row_id, ${line.addTime} AS sort_key, FALSE AS invalid_money,
        concat_ws('/',${job}.xmin::text,${line}.xmin::text,${order}.xmin::text) AS version,
        ARRAY[${textCell(order.orderId)}, CASE WHEN ${success} THEN ${textCell(order.deliveryName)} ELSE '' END,
          CASE WHEN ${success} THEN ${textCell(order.deliveryId)} ELSE '' END,
          CASE WHEN ${success} THEN '成功' ELSE '失败' END, CASE WHEN ${success} THEN '无' ELSE '队列异常' END] AS cells
        FROM ${line} INNER JOIN ${job} ON ${job.id}=${line.bindingId} INNER JOIN ${order} ON ${order.id}=${line.relationId}
        WHERE ${job.id}=${target.id} AND ${job.type}=${target.queueType} AND ${line.type}=${target.cacheType}
          AND ${job.source}='admin' AND ${scope}`,
    };
  });
}
