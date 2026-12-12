import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyUserAssignmentService } from '@/services/admin/AdminLegacyUserAssignmentService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacyUserAssignmentService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

export async function groupForm(c: C) {
  return jsonOk(c, await service(c).form('group', await legacyWriteBody(c.req.raw, 16384)));
}

export async function labelForm(c: C) {
  return jsonOk(c, await service(c).form('addLabels', await legacyWriteBody(c.req.raw, 16384)));
}

async function set(c: C, action: 'group' | 'addLabels' | 'labels') {
  await service(c).assign(action, c.req.param('uid'), await legacyWriteBody(c.req.raw, 16384));
  return jsonOk(c, null, '设置成功');
}

export function group(c: C) { return set(c, 'group'); }
export function addLabels(c: C) { return set(c, 'addLabels'); }
export function labels(c: C) { return set(c, 'labels'); }
