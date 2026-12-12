import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminInvoiceService } from '@/services/admin/AdminInvoiceService';
import { AdminLegacySupplierRefundReadService } from '@/services/admin/AdminLegacySupplierRefundReadService';
import { supplierFinanceQuery } from '@/services/admin/AdminSupplierFinanceScope';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function query(c: C, detail = false) {
  return supplierFinanceQuery({
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  }, new URL(c.req.url).searchParams, detail);
}

export async function invoiceList(c: C) {
  const { params, scope } = query(c);
  return jsonOk(c, await new AdminInvoiceService(c.get('container')).supplierList(params, scope));
}
export async function invoiceChart(c: C) {
  const { params, scope } = query(c);
  return jsonOk(c, await new AdminInvoiceService(c.get('container')).chart(params, scope));
}
export async function invoiceOrder(c: C) {
  const { scope } = query(c, true);
  return jsonOk(c, await new AdminInvoiceService(c.get('container')).orderInfo(c.req.param('id'), scope));
}
export async function refundList(c: C) {
  const { params, scope } = query(c);
  return jsonOk(c, await new AdminLegacySupplierRefundReadService(c.get('container'), scope).list(params));
}
export async function refundDetail(c: C) {
  const { scope } = query(c, true);
  return jsonOk(c, await new AdminLegacySupplierRefundReadService(c.get('container'), scope).detail(c.req.param('id')));
}
