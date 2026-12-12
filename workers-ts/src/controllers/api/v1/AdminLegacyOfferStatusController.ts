import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type Container } from '@/lib/di';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx } from '@/services/admin/AdminAuthorityWriteService';
import { AdminCouponIssueService } from '@/services/admin/AdminCouponIssueService';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { promotionTarget } from './AdminLegacyPromotionController';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
type Command = { request_id: string; revision: string; status: number };
function statusGate(kind: 'coupon' | 'promotions') {
  const path = kind === 'coupon' ? '/adminapi/marketing/coupon/status/' : '/adminapi/marketing/promotions/set_status/';
  return privateConfirmedAdminGet('X-Confirm-Marketing-Status', (c, url) => {
    const id = c.req.param('id'), status = c.req.param('status');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647
      || (status !== '0' && status !== '1') || url.pathname !== path + id + '/' + status
      || c.req.url.includes('?') || c.req.url.includes('#')) throw new ValidateException('状态路径或参数无效');
    return kind + ':' + id + ':' + status;
  });
}
export const privateCoupon = statusGate('coupon');
export const privatePromotion = statusGate('promotions');

function command(c: C): Command {
  const request_id = c.req.header('X-Admin-Operation-Id'), revision = c.req.header('X-Admin-Revision');
  if (!request_id || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(request_id)
    || !revision || !/^[a-f0-9]{64}$/u.test(revision)) throw new ValidateException('状态变更需要请求标识和当前版本');
  return { request_id, revision, status: Number(c.req.param('status')) };
}

async function apply(c: C, permission: string, mutate: (container: Container, actor: { id: number }) => Promise<{ id: number }>) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  // Keep the existing domain receipt and lock order. The domain transaction
  // runs as a savepoint inside the live, concrete-permission check.
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor, permission, async tx => {
    const saved = await mutate(createContainerFromDb(tx), { id: actor.id });
    await loadAdminAuthorityLiveActor(tx, actor, permission);
    return saved;
  });
  return jsonOk(c, result, '操作成功');
}

export function coupon(c: C) {
  const body = command(c);
  return apply(c, 'coupon.manage', (container, actor) =>
    new AdminCouponIssueService(container, c.env.APP_KEY).mutate('status', c.req.param('id'), body, actor));
}

export async function promotion(c: C) {
  const body = command(c);
  const { id, Service, permission } = await promotionTarget(c, 'manage');
  try {
    return await apply(c, permission, (container, actor) => new Service(container).mutate('status', id, body, actor));
  } catch (error) {
    if (error instanceof NotFoundException) throw new NotFoundException('促销活动不存在');
    throw error;
  }
}
