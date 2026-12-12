import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminSeckillTimeService, type SeckillTimeOperation } from '@/services/admin/AdminSeckillTimeService';
import { readBoundedJsonObject } from '@/utils/request-body';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { legacyActivityWrite } from './AdminLegacyActivityWrite';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const service = (c: C) => new AdminSeckillTimeService(c.get('container'), c.env.APP_KEY);
function noQuery(c: C) { if (new URL(c.req.url).searchParams.size) throw new ValidateException('此操作不接受查询参数'); }
export async function list(c: C) {
  c.header('Cache-Control', 'private, no-store');
  return jsonOk(c, await service(c).list(new URL(c.req.url).searchParams));
}
export async function detail(c: C) {
  c.header('Cache-Control', 'private, no-store'); noQuery(c);
  return jsonOk(c, await service(c).detail(c.req.param('id')));
}
async function write(c: C, operation: SeckillTimeOperation) {
  c.header('Cache-Control', 'private, no-store'); noQuery(c);
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  return jsonOk(c, await service(c).mutate(operation, c.req.param('id'), await readBoundedJsonObject(c.req.raw, 8192), { id: admin.id }), '操作成功');
}
export const create = (c: C) => write(c, 'create');
export const update = (c: C) => write(c, 'update');
export const status = (c: C) => write(c, 'status');
export const remove = (c: C) => write(c, 'delete');
export const legacySave = (c: C) => legacyActivityWrite(c, service(c), 'save');
export const legacyStatus = (c: C) => legacyActivityWrite(c, service(c), 'status');
export const legacyRemove = (c: C) => legacyActivityWrite(c, service(c), 'delete');
