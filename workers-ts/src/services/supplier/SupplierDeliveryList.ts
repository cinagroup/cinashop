import type { Container } from '@/lib/di';
import { supplierDeliveryRows } from '@/services/order/SupplierDeliveryDirectory';
import { supplierReadSnapshot } from './SupplierReadSupport';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

// Contact fields are for fulfillment managers, not all order readers.
export const DELIVERY_PERMISSIONS = ['supplier.order.view', 'supplier.order.manage'] as const;

export function readSupplierDeliveryList(container: Container, actor: SupplierVideoActor, page: number, limit: number) {
  return supplierReadSnapshot(container, async db => {
    await assertSupplierVideoAuthority(db, actor, DELIVERY_PERMISSIONS);
    const result = await supplierDeliveryRows(db, actor.supplierId, page, limit);
    await assertSupplierVideoAuthority(db, actor, DELIVERY_PERMISSIONS);
    return result;
  });
}
