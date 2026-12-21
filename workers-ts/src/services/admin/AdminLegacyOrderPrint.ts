import type { Container } from '@/lib/di';
import { saveConfirmedReceipt, type ReceiptTarget } from '@/services/printing/ConfirmedReceiptJob';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const self = { grant: 'order_receipt.manage', path: '/adminapi/order/print/:id', type: 'order_print', page: '自营订单打印' };
const supplier = { grant: 'supplier_order_receipt.manage', path: '/adminapi/supplier/order/print/:id',
  type: 'managed_order_print', page: '代管供应商订单打印' };

function authorize(live: AdminAuthorityLiveActor, grant: string) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![grant, 'order.manage', 'print.manage',
    ...(grant === supplier.grant ? ['supplier_picking_sheet.view'] : [])]
    .every(key => hasAdminPermission(live.keys, key)))) throw new AuthException('无权打印该订单', ApiErrorCode.ERR_AUTH);
}

export function enqueueLegacyOrderPrint(container: Container, actor: AdminAuthorityActor, target: ReceiptTarget & { orderSupplier: number }, assignmentConfigured: boolean) {
  const { grant, path, type, page } = target.orderSupplier > 0 ? supplier : self;
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live, grant);
    const result = await saveConfirmedReceipt(tx, { actorId: actor.id, actorType: 'admin', supplierId: 0 }, target,
      assignmentConfigured, action => recordLegacyMutation(tx, { adminId: actor.id, path, page, method: 'GET', type, action }),
      target.orderSupplier);
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant), grant);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  });
}
