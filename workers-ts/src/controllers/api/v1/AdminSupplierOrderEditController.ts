import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminOrderEditService } from '@/services/admin/AdminOrderEditService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function target(c: C) {
  if (new URL(c.req.url).search || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('供应商归属由订单确定');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const service = new AdminOrderEditService(c.get('container'), c.env.APP_KEY, {
    assignmentConfigured: c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
      || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined,
  });
  return { service, actor, id: c.req.param('id') };
}
export async function form(c: C) {
  const { service, actor, id } = target(c);
  return jsonOk(c, await service.form(id, actor));
}
export async function update(c: C) {
  const { service, actor, id } = target(c);
  await service.save(id, await legacyWriteBody(c.req.raw, 4096), actor);
  return jsonOk(c, null, '修改成功');
}
