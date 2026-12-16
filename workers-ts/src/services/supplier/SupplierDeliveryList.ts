import { and, count, desc, eq, gt } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { deliveryService as delivery } from '@/models/schema';
import { ValidateException } from '@/utils/errors';
import { supplierReadSnapshot } from './SupplierReadSupport';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

// Contact fields are for fulfillment managers, not all order readers.
export const DELIVERY_PERMISSIONS = ['supplier.order.view', 'supplier.order.manage'] as const;

export function readSupplierDeliveryList(container: Container, actor: SupplierVideoActor, page: number, limit: number) {
  const offset = (page - 1) * limit;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || offset > 10000) {
    throw new ValidateException('配送员列表分页超出范围');
  }
  return supplierReadSnapshot(container, async db => {
    await assertSupplierVideoAuthority(db, actor, DELIVERY_PERMISSIONS);
    const scope = and(eq(delivery.type, 2), eq(delivery.relationId, actor.supplierId),
      eq(delivery.status, 1), eq(delivery.isDel, 0), gt(delivery.id, 0), gt(delivery.uid, 0));
    const [total] = await db.select({ count: count() }).from(delivery).where(scope);
    const list = await db.select({ id: delivery.id, uid: delivery.uid, wx_name: delivery.nickname, phone: delivery.phone })
      .from(delivery).where(scope).orderBy(desc(delivery.id)).limit(limit).offset(offset);
    await assertSupplierVideoAuthority(db, actor, DELIVERY_PERMISSIONS);
    return { list, count: total.count };
  });
}
