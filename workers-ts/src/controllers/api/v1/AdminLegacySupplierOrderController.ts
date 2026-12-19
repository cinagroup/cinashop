import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacySupplierOrderService } from '@/services/admin/AdminLegacySupplierOrderService';
import { receiptPreview } from './AdminLegacyOrderReceiptController';
import { deletionPreview } from './AdminLegacyOrderDeletionController';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacySupplierOrderService(c.get('container'), {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

export async function list(c: C) {
  return jsonOk(c, await service(c).list(new URL(c.req.url).searchParams));
}
export async function info(c: C) {
  if (c.req.query('action') === 'take') return receiptPreview(c, 'supplier');
  if (c.req.query('action') === 'delete') return deletionPreview(c, 'supplier');
  return jsonOk(c, await service(c).info(c.req.param('id'), new URL(c.req.url).searchParams));
}
export async function status(c: C) {
  return jsonOk(c, await service(c).status(c.req.param('id'), new URL(c.req.url).searchParams));
}
export async function split(c: C) {
  return jsonOk(c, await service(c).split(c.req.param('id'), new URL(c.req.url).searchParams));
}
export async function expressList(c: C) {
  return jsonOk(c, await service(c).expressList(new URL(c.req.url).searchParams));
}
export async function splitCart(c: C) {
  return jsonOk(c, await service(c).splitCart(c.req.param('id'), new URL(c.req.url).searchParams));
}
