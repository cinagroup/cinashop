import { deliveryPagination } from '@/services/order/SupplierDeliveryDirectory';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readSupplierDeliveryList } from '@/services/supplier/SupplierDeliveryList';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';
import { orderReadInput } from './SupplierWaybillReadController';

export async function list(c: Context<AppHonoEnv>) {
  const params = orderReadInput(c, 'delivery/list');
  const supplierId = c.get('supplierId'), login = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || login.id !== c.get('supplierAdminId'))
    throw new ValidateException('供应商身份无效');
  const actor = { ...login, supplierId };
  const { page, limit } = deliveryPagination(params);
  return jsonOk(c, await readSupplierDeliveryList(c.get('container'), actor, page, limit));
}
