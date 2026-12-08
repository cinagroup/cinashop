import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { Container } from '@/lib/di';
import {
  readSupplierOwnedUserLabelMetadata, SUPPLIER_OWNED_USER_LABEL_METADATA_PATH,
  type OwnedUserLabelCategory,
} from '@/services/supplier/SupplierOwnedUserLabelMetadata';
import type { SupplierProductLabelActor } from '@/services/supplier/SupplierProductLabelService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

type C = Context<AppHonoEnv>;
export function assertOwnedUserLabelMetadataRequest(request: Request): void {
  const url = new URL(request.url);
  const size = request.headers.get('content-length');
  if (request.method !== 'GET' || url.pathname !== SUPPLIER_OWNED_USER_LABEL_METADATA_PATH
    || request.url.includes('?') || request.url.includes('#') || request.body !== null
    || request.headers.has('transfer-encoding') || (size !== null && size !== '0')) {
    throw new ValidateException('供应商用户标签元数据只接受精确无参数 GET 读取');
  }
}

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  assertOwnedUserLabelMetadataRequest(c.req.raw);
  await next();
};

/** Internal fixed dependencies; the request cannot select identity or a read
 * port. The explicit seam is also usable with a synthetic trusted test port. */
export function supplierOwnedUserLabelMetadataHandler(
  read: (container: Container, supplierId: number, actor: SupplierProductLabelActor) => Promise<OwnedUserLabelCategory[]> = readSupplierOwnedUserLabelMetadata,
  actorFor: (c: C) => Promise<SupplierProductLabelActor> = categoryActor,
) {
  return async (c: C): Promise<Response> => {
    assertOwnedUserLabelMetadataRequest(c.req.raw);
    const supplierId = c.get('supplierId'), adminId = c.get('supplierAdminId');
    if (typeof supplierId !== 'number' || !Number.isSafeInteger(supplierId) || supplierId <= 0 || supplierId > 2_147_483_647
      || typeof adminId !== 'number' || !Number.isSafeInteger(adminId) || adminId <= 0 || adminId > 2_147_483_647
      || c.get('supplierInfo')?.id !== supplierId || c.get('supplierAdminInfo')?.id !== adminId) {
      throw new AuthException('供应商身份无效', ApiErrorCode.ERR_AUTH);
    }
    const actor = await actorFor(c);
    if (!actor || actor.id !== adminId) throw new AuthException('供应商会话无效', ApiErrorCode.ERR_AUTH);
    return jsonOk(c, await read(c.get('container'), supplierId, actor));
  };
}
export const catalog = supplierOwnedUserLabelMetadataHandler();
