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
  for (const [key, value] of params) {
    if (!['page', 'limit'].includes(key) || params.getAll(key).length !== 1 || !/^[1-9]\d{0,4}$/.test(value)) {
      throw new ValidateException('配送员列表分页参数无效');
    }
  }
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 10);
  return jsonOk(c, await readSupplierDeliveryList(c.get('container'), actor, page, limit));
}
