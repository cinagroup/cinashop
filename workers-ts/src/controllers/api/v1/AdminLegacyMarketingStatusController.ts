import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { AdminDiscountPackageService } from '@/services/activity/AdminDiscountPackageService';
import { AdminActivityBackgroundService } from '@/services/admin/AdminActivityBackgroundService';
import { AdminActivityFrameService } from '@/services/admin/AdminActivityFrameService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function statusGate(kind: 'activity_frame' | 'activity_background' | 'discounts') {
  return privateConfirmedAdminGet('X-Confirm-Marketing-Status', (c, url) => {
    const id = c.req.param('id'), status = c.req.param('status');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647
      || (status !== '0' && status !== '1') || url.search
      || url.pathname !== `/adminapi/marketing/${kind}/set_status/${id}/${status}`)
      throw new ValidateException('活动状态路径或参数无效');
    return `${kind}:${id}:${status}`;
  });
}

export const privateFrame = statusGate('activity_frame');
export const privateBackground = statusGate('activity_background');
export const privateDiscounts = statusGate('discounts');

function decorativeStatus(Service: typeof AdminActivityFrameService) {
  return async (c: C) => {
    const actor = c.get('adminInfo');
    if (!actor) throw new ValidateException('管理员身份不存在');
    const result = await new Service(c.get('container')).mutate('status', c.req.param('id'), {
      request_id: c.req.header('X-Admin-Operation-Id'),
      revision: c.req.header('X-Admin-Revision'),
      status: Number(c.req.param('status')),
    }, { id: actor.id });
    return jsonOk(c, result, '操作成功');
  };
}

export const frame = decorativeStatus(AdminActivityFrameService);
export const background = decorativeStatus(AdminActivityBackgroundService);

export async function discounts(c: C) {
  if (c.req.header('X-Admin-Operation-Id') !== undefined || c.req.header('X-Admin-Revision') !== undefined)
    throw new ValidateException('套餐不支持操作标识或版本');
  const result = await new AdminDiscountPackageService(c.get('container'))
    .setStatus(Number(c.req.param('id')), Number(c.req.param('status')));
  return jsonOk(c, result, '操作成功');
}
