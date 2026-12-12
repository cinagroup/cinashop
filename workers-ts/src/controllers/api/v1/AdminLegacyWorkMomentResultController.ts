import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { readMomentResults } from '@/services/admin/AdminLegacyWorkMomentResultService';
import { jsonOk } from '@/utils/json';

export async function list(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const actor = {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  };
  return jsonOk(c, await readMomentResults(c.get('container'), actor, new URL(c.req.url), c.env));
}
