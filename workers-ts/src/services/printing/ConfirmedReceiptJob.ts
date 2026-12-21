import { eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { orderPrintJob } from '@/models/schema';
import { HttpApiException } from '@/utils/errors';
import { confirmedReceipt, managedPrintPrefix, platformPrintPrefix, supplierPrintPrefix } from './PlatformReceipt';
import { lockManualPrintRequest, manualPrintIntent, type PrintJobActor } from './ReceiptPrintJobService';

const conflict = () => new HttpApiException('打印请求或订单信息已变化，请核对任务记录', 409, 409);
export type ReceiptTarget = { orderId: number; printerId: number; key: string };

/** Called inside a live actor transaction. Audit and print intent commit together. */
export async function saveConfirmedReceipt(tx: DbClient, actor: PrintJobActor, target: ReceiptTarget,
  assignmentConfigured: boolean, record: (action: string) => Promise<void>, orderSupplier = actor.supplierId) {
  if (actor.actorType === 'admin' ? actor.supplierId !== 0 : actor.supplierId <= 0) throw conflict();
  const managed = actor.actorType === 'admin' && orderSupplier !== 0;
  if (!Number.isSafeInteger(orderSupplier) || orderSupplier < 0 || orderSupplier > 2147483647
    || (!managed && orderSupplier !== actor.supplierId)) throw conflict();
  const { orderId, printerId, key } = target;
  const prior = await lockManualPrintRequest(tx, key);
  const select = () => confirmedReceipt(tx, orderId, printerId, assignmentConfigured, 'confirm', orderSupplier, actor.supplierId);
  const before = await select();
  const intent = manualPrintIntent(before.order, before.printer, actor,
    key, Math.floor(Date.now() / 1000));
  const prefix = managed ? managedPrintPrefix : actor.actorType === 'admin' ? platformPrintPrefix : supplierPrintPrefix;
  intent.eventKey = prefix + key + ':' + before.version;
  const duplicate = prior.length !== 0;
  if (prior.length > 1) throw conflict();
  let jobId = prior[0]?.id;
  if (!duplicate) {
    const [created] = await tx.insert(orderPrintJob).values(intent).returning({ id: orderPrintJob.id });
    if (!created || created.id < 1) throw conflict();
    jobId = created.id;
    await record(JSON.stringify({ id: created.id, order_id: orderId, printer_id: printerId,
      ...(managed ? { supplier_id: orderSupplier } : {}) }));
    if ((await select()).version !== before.version) throw conflict();
  }
  const jobs = await tx.select().from(orderPrintJob).where(eq(orderPrintJob.requestKey, key)).limit(2);
  const job = jobs[0];
  if (jobs.length !== 1 || !job || job.id < 1 || job.id !== jobId || job.eventKey !== intent.eventKey || job.orderId !== orderId
    || job.orderNo !== intent.orderNo || job.printerId !== printerId || job.provider !== intent.provider
    || job.actorType !== actor.actorType || job.actorId !== actor.actorId || job.supplierId !== actor.supplierId || job.trigger !== 'manual'
    || (!duplicate && (job.status !== 'PENDING' || job.attemptCount || job.dispatchCount))) throw conflict();
  // The scheduled dispatcher sees the durable intent only after this transaction commits.
  return { duplicate, job_id: job.id, order_id: orderId, printer_id: printerId, status: job.status };
}
