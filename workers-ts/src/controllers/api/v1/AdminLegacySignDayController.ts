import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacySignDayService } from '@/services/admin/AdminLegacySignDayService';
import type { SignDayOperation } from '@/services/admin/AdminSignDayConfigInput';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function service(c: C) {
  return new AdminLegacySignDayService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}
async function read(c: C, kind: 'header' | 'list' | 'create' | 'edit') {
  return jsonOk(c, await service(c).read(kind, new URL(c.req.url).searchParams, c.req.param('id')));
}
async function write(c: C, operation: SignDayOperation) {
  const result = await service(c).write(operation, c.req.param('id'), c.req.param('status'), await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, result, '操作成功');
}
export const list = (c: C) => read(c, 'list');
export const header = (c: C) => read(c, 'header');
export const createForm = (c: C) => read(c, 'create');
export const editForm = (c: C) => read(c, 'edit');
export const create = (c: C) => write(c, 'create');
export const update = (c: C) => write(c, 'update');
export const remove = (c: C) => write(c, 'delete');
export const status = (c: C) => write(c, 'status');
