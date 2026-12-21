import { and, count, desc, eq, gt } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { deliveryService as delivery } from '@/models/schema';
import { ValidateException } from '@/utils/errors';

export function deliveryPagination(params: URLSearchParams) {
  for (const [key, value] of params) {
    if (!['page', 'limit'].includes(key) || params.getAll(key).length !== 1 || !/^[1-9]\d{0,4}$/.test(value)) {
      throw new ValidateException('配送员列表分页参数无效');
    }
  }
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 10);
  return { page, limit };
}

// Call only after the surrounding read transaction has verified the actor and supplier.
export async function supplierDeliveryRows(db: DbClient, supplierId: number, page: number, limit: number) {
  if (!Number.isSafeInteger(supplierId) || supplierId < 1 || supplierId > 2147483647)
    throw new ValidateException('请选择供应商');
  const offset = (page - 1) * limit;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || offset > 10000) {
    throw new ValidateException('配送员列表分页超出范围');
  }
  const scope = and(eq(delivery.type, 2), eq(delivery.relationId, supplierId),
    eq(delivery.status, 1), eq(delivery.isDel, 0), gt(delivery.id, 0), gt(delivery.uid, 0));
  const [total] = await db.select({ count: count() }).from(delivery).where(scope);
  const list = await db.select({ id: delivery.id, uid: delivery.uid, wx_name: delivery.nickname, phone: delivery.phone })
    .from(delivery).where(scope).orderBy(desc(delivery.id)).limit(limit).offset(offset);
  return { list, count: total.count };
}
