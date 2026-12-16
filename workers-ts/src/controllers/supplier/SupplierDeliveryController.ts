import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { DELIVERY_PERMISSIONS, readSupplierDeliveryList } from '@/services/supplier/SupplierDeliveryList';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { metadataActor } from './SupplierMetadataRead';

export { privateResponse } from './SupplierMetadataRead';

export async function list(c: Context<AppHonoEnv>) {
  const actor = await metadataActor(c, '/order/delivery/list', DELIVERY_PERMISSIONS);
  const params = new URL(c.req.url).searchParams;
  for (const [key, value] of params) {
    if (!['page', 'limit'].includes(key) || params.getAll(key).length !== 1 || !/^[1-9]\d{0,4}$/.test(value)) {
      throw new ValidateException('配送员列表分页参数无效');
    }
  }
  const page = Number(params.get('page') ?? 1), limit = Number(params.get('limit') ?? 10);
  return jsonOk(c, await readSupplierDeliveryList(c.get('container'), actor, page, limit));
}
