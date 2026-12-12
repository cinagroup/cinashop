import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyUserReadService } from '@/services/admin/AdminLegacyUserReadService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

async function response(c: C, action: 'sourceHeader' | 'detail' | 'one' | 'labels' | 'visits') {
  const service = new AdminLegacyUserReadService(c.get('container'), {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  });
  if (action === 'sourceHeader') return jsonOk(c, await service.sourceHeader(new URL(c.req.url).searchParams));
  return jsonOk(c, await service[action](c.req.param(action === 'labels' ? 'uid' : 'id'), new URL(c.req.url).searchParams));
}

export function sourceHeader(c: C) { return response(c, 'sourceHeader'); }
export function detail(c: C) { return response(c, 'detail'); }
export function one(c: C) { return response(c, 'one'); }
export function labels(c: C) { return response(c, 'labels'); }
export function visits(c: C) { return response(c, 'visits'); }
