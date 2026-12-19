import type { Container } from '@/lib/di';
import { saveConfirmedReceipt, type ReceiptTarget } from '@/services/printing/ConfirmedReceiptJob';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'order_receipt.manage';
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![grant, 'order.manage', 'print.manage']
    .every(key => hasAdminPermission(live.keys, key)))) throw new AuthException('无权打印自营订单', ApiErrorCode.ERR_AUTH);
}

export function enqueueLegacyOrderPrint(container: Container, actor: AdminAuthorityActor, target: ReceiptTarget, assignmentConfigured: boolean) {
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const result = await saveConfirmedReceipt(tx, { actorId: actor.id, actorType: 'admin', supplierId: 0 }, target,
      assignmentConfigured, action => recordLegacyMutation(tx, { adminId: actor.id, path: '/adminapi/order/print/:id',
        page: '自营订单打印', method: 'GET', type: 'order_print', action }));
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  });
}
