import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyUserAssignmentService } from '@/services/admin/AdminLegacyUserAssignmentService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

async function set(c: C, action: 'group' | 'addLabels' | 'labels') {
  const service = new AdminLegacyUserAssignmentService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  await service.assign(action, c.req.param('uid'), await legacyWriteBody(c.req.raw, 16384));
  return jsonOk(c, null, '设置成功');
}

export function group(c: C) { return set(c, 'group'); }
export function addLabels(c: C) { return set(c, 'addLabels'); }
export function labels(c: C) { return set(c, 'labels'); }
