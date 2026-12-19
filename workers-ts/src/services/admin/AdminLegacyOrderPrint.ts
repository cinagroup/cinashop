import { eq } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { orderPrintJob } from '@/models/schema';
import { lockManualPrintRequest, manualPrintIntent } from '@/services/printing/ReceiptPrintJobService';
import { platformPrintPrefix, platformReceipt } from '@/services/printing/PlatformReceipt';
import { ApiErrorCode, AuthException, HttpApiException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'order_receipt.manage';
const conflict = () => new HttpApiException('打印请求或订单信息已变化，请核对任务记录', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![grant, 'order.manage', 'print.manage']
    .every(key => hasAdminPermission(live.keys, key)))) throw new AuthException('无权打印自营订单', ApiErrorCode.ERR_AUTH);
}
type Target = { orderId: number; printerId: number; key: string };

export function enqueueLegacyOrderPrint(container: Container, actor: AdminAuthorityActor, target: Target, assignmentConfigured: boolean) {
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const { orderId, printerId, key } = target;
    const prior = await lockManualPrintRequest(tx, key);
    const select = () => platformReceipt(tx, orderId, printerId, assignmentConfigured, 'confirm');
    const before = await select();
    const intent = manualPrintIntent(before.order, before.printer, { actorId: actor.id, actorType: 'admin', supplierId: 0 },
      key, Math.floor(Date.now() / 1000));
    intent.eventKey = platformPrintPrefix + key + ':' + before.version;
    const duplicate = prior.length !== 0;
    if (prior.length > 1) throw conflict();
    let jobId = prior[0]?.id;
    if (!duplicate) {
      const [created] = await tx.insert(orderPrintJob).values(intent).returning({ id: orderPrintJob.id });
      if (!created || created.id < 1) throw conflict();
      jobId = created.id;
      await recordLegacyMutation(tx, { adminId: actor.id, path: '/adminapi/order/print/:id', page: '自营订单打印',
        method: 'GET', type: 'order_print', action: JSON.stringify({ id: created.id, order_id: orderId, printer_id: printerId }) });
      if ((await select()).version !== before.version) throw conflict();
    }
    const jobs = await tx.select().from(orderPrintJob).where(eq(orderPrintJob.requestKey, key)).limit(2);
    const job = jobs[0];
    if (jobs.length !== 1 || !job || job.id < 1 || job.id !== jobId || job.eventKey !== intent.eventKey || job.orderId !== orderId
      || job.orderNo !== intent.orderNo || job.printerId !== printerId || job.provider !== intent.provider
      || job.actorType !== 'admin' || job.actorId !== actor.id || job.supplierId !== 0 || job.trigger !== 'manual'
      || (!duplicate && (job.status !== 'PENDING' || job.attemptCount || job.dispatchCount))) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    // The scheduled dispatcher sees the durable intent only after this transaction commits.
    return { duplicate, job_id: job.id, order_id: orderId, printer_id: printerId, status: job.status };
  });
}
