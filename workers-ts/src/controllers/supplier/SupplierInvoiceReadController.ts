import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { supplierInvoiceFilters, supplierInvoiceId } from '@/services/supplier/SupplierInvoiceReadInput';
import { SupplierInvoiceReadService } from '@/services/supplier/SupplierInvoiceReadService';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

type C = Context<AppHonoEnv>;
export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

export async function invoiceActor(c: C) {
  const supplierId = c.get('supplierId'), actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId')) {
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  }
  return { ...actor, supplierId };
}

async function service(c: C) {
  return new SupplierInvoiceReadService(c.get('container'), await invoiceActor(c));
}

export async function chart(c: C) {
  const input = supplierInvoiceFilters(c.req.raw, 'chart');
  return jsonOk(c, await (await service(c)).chart(input));
}
export async function list(c: C) {
  const input = supplierInvoiceFilters(c.req.raw, 'list');
  return jsonOk(c, await (await service(c)).list(input));
}
export async function orderInfo(c: C) {
  const id = supplierInvoiceId(c.req.raw, c.req.param('id'));
  const process = new URL(c.req.url).search === '?action=process';
  return jsonOk(c, await (await service(c)).orderInfo(id, process ? c.env.APP_KEY || '' : undefined));
}
