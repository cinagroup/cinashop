import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { manualManifest, manualReceipt } from '@/controllers/api/v1/AdminManualBatchDispatchController';
import { supplierManualDispatch } from '@/services/admin/AdminManualBatchDispatch';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { categoryActor } from './SupplierProductCategoryController';

export { privateResponse } from '@/controllers/api/v1/AdminManualBatchDispatchController';

export async function submit(c: Context<AppHonoEnv>) {
  const supplierId = c.get('supplierId'), { id, authVersion, expiresAt } = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || id !== c.get('supplierAdminId'))
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  const { items, confirmation } = manualManifest(c, false, 'v1:supplier:' + supplierId + ':' + id);
  return manualReceipt(c, await supplierManualDispatch(c.get('container'), c.env, { id, authVersion, expiresAt, supplierId },
    items, confirmation));
}
