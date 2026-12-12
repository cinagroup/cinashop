import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type ActivityWriter = {
  mutate(operation: 'create' | 'update' | 'status' | 'delete', id: unknown,
    body: Record<string, unknown>, actor: { id: number }): Promise<{ id: number }>;
};
type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Translate the path only. Both route families use the same versioned
 * commands, product identities, transaction locks and replay journal. */
export async function legacyActivityWrite(c: C, service: ActivityWriter,
  action: 'save' | 'status' | 'delete', saveLimit = 8192) {
  const actor = c.get('adminInfo');
  if (!actor) throw new ValidateException('管理员身份不存在');
  const id = c.req.param('id');
  const operation = action === 'save' ? id === '0' ? 'create' : 'update' : action;
  const body = await legacyWriteBody(c.req.raw, action === 'save' ? saveLimit : 1024);
  if (action === 'status') {
    const status = c.req.param('status');
    if (Object.hasOwn(body, 'status') || (status !== '0' && status !== '1'))
      throw new ValidateException('活动状态仅由操作路径指定');
    body.status = Number(status);
  }
  return jsonOk(c, await service.mutate(operation, id, body, { id: actor.id }), '操作成功');
}
