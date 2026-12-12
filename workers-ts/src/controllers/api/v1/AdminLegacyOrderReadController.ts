import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyOrderReadService } from '@/services/admin/AdminLegacyOrderReadService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

async function response(c: C, action: 'info' | 'split' | 'splitCart') {
  const service = new AdminLegacyOrderReadService(c.get('container'), {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  });
  return jsonOk(c, await service[action](c.req.param('id'), new URL(c.req.url).searchParams));
}

export function info(c: C) { return response(c, 'info'); }
export function split(c: C) { return response(c, 'split'); }
export function splitCart(c: C) { return response(c, 'splitCart'); }
