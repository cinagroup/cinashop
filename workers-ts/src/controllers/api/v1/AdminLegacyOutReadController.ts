import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { adminLegacyOutRead } from '@/services/admin/AdminLegacyOutRead';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function read(operation: Parameters<typeof adminLegacyOutRead>[3]) {
  return async (c: C) => {
    const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    return jsonOk(c, await adminLegacyOutRead(c.get('container'), actor, new URL(c.req.url).searchParams,
      operation, Number(c.req.param('id'))));
  };
}

export const accountList = read('accounts');
export const accountInfo = read('account');
export const interfaceList = read('interfaces');
export const interfaceInfo = read('interface');
