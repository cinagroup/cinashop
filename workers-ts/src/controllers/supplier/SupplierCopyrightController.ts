import type { Context, MiddlewareHandler } from 'hono';
import { readCopyrightDisplay } from '@/services/system/CopyrightDisplay';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { assertSupplierVideoAuthority } from '@/services/supplier/SupplierVideoAuthority';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

export async function read(c: Context<AppHonoEnv>) {
  const request = c.req.raw, url = new URL(request.url);
  if (url.pathname !== '/supplierapi/copyright' || url.search || !['GET', 'HEAD'].includes(request.method)
    || request.body !== null || !['0', null].includes(request.headers.get('content-length'))
    || ['transfer-encoding', 'x-store-id', 'x-merchant-id', 'x-supplier-id'].some(key => request.headers.has(key)))
    throw new ValidateException('版权展示不接受请求参数');
  const supplierId = c.get('supplierId'), actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId'))
    throw new AuthException('供应商身份已变化', ApiErrorCode.ERR_BANNED);
  const viewer = { ...actor, supplierId };
  const data = await supplierReadSnapshot(c.get('container'), async db => {
    await assertSupplierVideoAuthority(db, viewer, 'supplier.config.view');
    const result = await readCopyrightDisplay(db);
    await assertSupplierVideoAuthority(db, viewer, 'supplier.config.view');
    return result;
  });
  // Recheck outside the repeatable-read snapshot to catch a concurrent revocation.
  await assertSupplierVideoAuthority(c.get('container').db, viewer, 'supplier.config.view');
  return jsonOk(c, data);
}
