import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { integralConfirmation, integralConflict, returnDiscountPoints, reviewIntegralRefund } from '@/services/order/OrderIntegralRefund';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const domains = {
  platform: { grant: 'order_integral_refund.manage', path: '/order/refund_integral/', page: '补退自营订单抵扣积分' },
  supplier: { grant: 'supplier_order_integral_refund.manage', path: '/supplier/order/refund_integral/', page: '代管供应商补退抵扣积分' },
} as const;
export type IntegralDomain = keyof typeof domains;
const type = 'order_integral_refund';
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && (!live.keys.has('refund.manage') || !hasAdminPermission(live.keys, 'order.view')
    || !hasAdminPermission(live.keys, 'integral_log.view')))) throw new AuthException('无权核对和补退抵扣积分', ApiErrorCode.ERR_AUTH);
}

export function integralForm(container: Container, actor: AdminAuthorityActor, env: Env, id: number, domain: IntegralDomain) {
  const { grant, path, page } = domains[domain];
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const { source: { o, used, back, remaining }, revision } = await reviewIntegralRefund(db, env, id, domain, actor);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: page, action: '/adminapi' + path + id, method: 'PUT', order_id: id, order_no: o.no,
      ...(domain === 'supplier' ? { supplier_id: o.supplierId } : {}), use_integral: used, back_integral: back,
      request_id: crypto.randomUUID(), operation_scope: 'v1:admin:' + actor.id, rules: [
        { field: 'revision', type: 'hidden', value: revision },
        { field: 'integral', type: 'inputNumber', value: remaining, title: '确认补退抵扣积分',
          props: { min: remaining, max: remaining, precision: 0 } },
      ] };
  });
}

export function confirmIntegralRefund(container: Container, actor: AdminAuthorityActor, env: Env, id: number,
  domain: IntegralDomain, request: string | undefined, body: Record<string, unknown>) {
  const { grant, page } = domains[domain];
  const { integral, revision } = integralConfirmation(body);
  const key = normalizeOutRequestKey(request);
  const path = '/order/refund_integral/request/' + key;
  const action = (bill: number) => {
    const digest = createHmac('sha256', env.APP_KEY).update(JSON.stringify([type, domain, actor.id, id, key, integral, revision, bill])).digest('hex');
    return ['v1', id, integral, bill, digest].join(':');
  };
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${actor.id + ':' + key}))`);
    const receipts = () => tx.select().from(systemLog).where(and(eq(systemLog.adminId, actor.id),
      eq(systemLog.path, path), eq(systemLog.type, type))).limit(2);
    const prior = await receipts();
    if (prior.length) {
      const [receipt] = prior;
      const bill = Number(receipt.action.split(':')[3]);
      if (prior.length !== 1 || !Number.isSafeInteger(bill) || bill < 1 || bill > 2147483647 || receipt.action !== action(bill)
        || receipt.method !== 'PUT' || receipt.page !== page || receipt.storeId || receipt.merchantId) throw integralConflict();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { order_id: id, integral, bill_id: bill, replayed: true };
    }
    const current = await reviewIntegralRefund(tx, env, id, domain, actor, true);
    if (current.revision !== revision || current.source.remaining !== integral) throw integralConflict();
    const result = await returnDiscountPoints(tx, env, domain, current.source);
    await recordLegacyMutation(tx, { adminId: actor.id, type, path, page, method: 'PUT', action: action(result.billId) });
    await result.verify();
    if ((await receipts()).length !== 1) throw integralConflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { order_id: id, integral, bill_id: result.billId, replayed: false };
  });
}
