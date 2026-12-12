import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyWorkDirectoryService, type WorkDirectory } from '@/services/admin/AdminLegacyWorkDirectoryService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
async function read(c: C, kind: WorkDirectory) {
  const service = new AdminLegacyWorkDirectoryService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env);
  return jsonOk(c, await service.read(kind, new URL(c.req.url)));
}

export const departments = (c: C) => read(c, 'departments');
export const members = (c: C) => read(c, 'members');
export const channels = (c: C) => read(c, 'channels');
export const templates = (c: C) => read(c, 'templates');
