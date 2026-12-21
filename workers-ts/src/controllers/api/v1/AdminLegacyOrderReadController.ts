import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyOrderReadService } from '@/services/admin/AdminLegacyOrderReadService';
import { receiptPreview } from './AdminLegacyOrderReceiptController';
import { deletionPreview } from './AdminLegacyOrderDeletionController';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacyOrderReadService(c.get('container'), {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

export async function expressList(c: C) {
  return jsonOk(c, await service(c).expressList(new URL(c.req.url).searchParams));
}

async function response(c: C, action: 'info' | 'split' | 'splitCart') {
  return jsonOk(c, await service(c)[action](c.req.param('id'), new URL(c.req.url).searchParams));
}

export function info(c: C) {
  if (c.req.query('action') === 'take') return receiptPreview(c, 'platform');
  if (c.req.query('action') === 'delete') return deletionPreview(c, 'platform');
  return response(c, 'info');
}
export function split(c: C) { return response(c, 'split'); }
export function splitCart(c: C) { return response(c, 'splitCart'); }
