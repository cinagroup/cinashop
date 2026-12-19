import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { DbClient } from '@/lib/di';
import { issuedWaybillLabel, labelReference } from '@/services/waybill/IssuedWaybillLabel';
import { supplierWaybillReadGrants } from '@/services/supplier/SupplierPermissionService';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { assertSupplierVideoAuthority } from '@/services/supplier/SupplierVideoAuthority';
import { checkedWaybillCatalog, readSheetDefaults, requestedCarrier, requireInteractiveCatalogRequest,
  templateSource } from '@/services/waybill/LegacyWaybillRead';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

type C = Context<AppHonoEnv>;
export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

export function orderReadInput(c: C, path: 'delivery/list' | 'express/temp' | 'expr/temp' | 'sheet_info') {
  const request = c.req.raw, url = new URL(request.url);
  if (url.pathname !== '/supplierapi/order/' + path || url.search.length > 256 || request.body !== null
    || (request.headers.get('content-length') ?? '0') !== '0'
    || ['transfer-encoding', 'x-supplier-id', 'x-store-id', 'x-merchant-id'].some(name => request.headers.has(name)))
    throw new ValidateException('供应商订单查询参数无效');
  return url.searchParams;
}

async function reader(c: C) {
  const supplierId = c.get('supplierId'), login = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || login.id !== c.get('supplierAdminId'))
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  const actor = { ...login, supplierId };
  const scope = { type: 'supplier', supplierId } as const;
  return <T>(read: (db: DbClient, scope: { type: 'supplier'; supplierId: number }) => Promise<T>) =>
    supplierReadSnapshot(c.get('container'), async db => {
      await assertSupplierVideoAuthority(db, actor, supplierWaybillReadGrants);
      const result = await read(db, scope);
      await assertSupplierVideoAuthority(db, actor, supplierWaybillReadGrants);
      return result;
    });
}

export async function issuedLabel(c: C) {
  const reference = labelReference(c.req.raw, '/supplierapi/order/order_dump/', c.req.param('order_id'));
  const read = await reader(c);
  return jsonOk(c, await read((db, scope) => issuedWaybillLabel(db, scope, reference,
    c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined)));
}

export async function sheetInfo(c: C) {
  if (orderReadInput(c, 'sheet_info').size) throw new ValidateException('读取发件设置不接受附加参数');
  const read = await reader(c);
  return jsonOk(c, await read(readSheetDefaults));
}

export const templates = (c: C) => catalog(c, 'express/temp');
export const exprTemplates = (c: C) => catalog(c, 'expr/temp');

async function catalog(c: C, path: 'express/temp' | 'expr/temp') {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  const code = requestedCarrier(orderReadInput(c, path));
  requireInteractiveCatalogRequest(c.req.raw);
  const read = await reader(c);
  return jsonOk(c, await checkedWaybillCatalog(c.env, () => read((db, scope) => templateSource(db, scope, code))));
}
