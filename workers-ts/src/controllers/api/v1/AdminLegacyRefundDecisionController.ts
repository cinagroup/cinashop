import { timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { executeAdminRefundOperation } from '@/services/admin/AdminRefundOperationService';
import { adminRefundId } from '@/services/admin/AdminRefundReadService';
import { reviewRefundApplication } from '@/services/order/OrderRefusalReview';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { ADMIN_REFUND_OPERATION_PROTOCOL } from './AdminRefundOperationController';

function exact(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)))
    throw new ValidateException('售后审批内容不完整或包含额外字段');
  return value as Record<string, unknown>;
}

function submit(domain: 'platform' | 'supplier') {
  const prefix = domain === 'platform' ? '' : 'supplier_';
  return async (c: Context<AppHonoEnv>) => {
    c.header('Referrer-Policy', 'no-referrer');
    const id = c.get('adminId');
    if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
    const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const refundId = adminRefundId(c.req.param('id'));
    if (['x-http-method-override', 'x-method-override', 'x-http-method', 'x-original-method',
      'x-tenant-id', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-admin-id'].some(name => c.req.raw.headers.has(name)))
      throw new ValidateException('售后审批不接受身份或方法覆盖');
    const tag = c.req.header('If-Match');
    if (c.req.header('X-Refund-Operation-Scope') !== 'v1:admin:' + id || !tag || !/^"[a-f0-9]{64}"$/u.test(tag))
      throw new HttpApiException('请核对审批身份和表单版本', 412, 412);
    const key = normalizeOutRequestKey(c.req.header('Idempotency-Key'));
    const body = exact(await legacyWriteBody(c.req.raw, 4096), ['version', 'action', 'review', 'decision', 'confirmed']);
    const { action } = body;
    if (body.version !== ADMIN_REFUND_OPERATION_PROTOCOL || body.confirmed !== true || (action !== 'refund' && action !== 'return'))
      throw new ValidateException('请明确确认售后审批操作');
    const review = exact(body.review, ['uid', 'storeOrderId', 'storeId', 'supplierId', 'orderId', 'refundPrice']);
    const decision = exact(body.decision, ['applyType', 'refundType', 'received']);
    if (review.storeId !== 0 || (domain === 'platform' ? review.supplierId !== 0 : !(typeof review.supplierId === 'number' && review.supplierId > 0)))
      throw new ValidateException('售后审批范围不一致');

    // Use the same owner, request hash and abandonment fence as the operations API.
    // Only a new decision consumes the reviewed version. A lost response must
    // remain recoverable after the decision changes the application.
    const result = await executeAdminRefundOperation(c.get('container'), c.env, actor, refundId, key, action, { review, decision }, {
      async authorize(tx) {
        const live = await loadAdminAuthorityLiveActor(tx, actor, prefix + 'refund_review_submit.manage');
        if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(prefix + 'refund_review_form.view')
          || !hasAdminPermission(live.keys, 'order.view')))) throw new AuthException('无权审批售后申请', ApiErrorCode.ERR_AUTH);
      },
      async review(tx) {
        const fresh = await reviewRefundApplication(tx, refundId, c.env, domain, actor, true);
        if (!timingSafeEqual(new TextEncoder().encode(tag), new TextEncoder().encode(fresh.tag))
          || fresh.action !== action || fresh.needsReceipt !== decision.received
          || Object.entries(fresh.review).some(([field, value]) => review[field] !== value))
          throw new HttpApiException('售后审批表单已变化，请重新核对', 412, 412);
      },
    }).catch(adminAuthorityWriteError);
    return jsonOk(c, { version: ADMIN_REFUND_OPERATION_PROTOCOL, receipt: result.receipt,
      replayed: result.replayed, execution: result.execution ?? null }, '请按原操作回执核对处理状态');
  };
}

export const platform = submit('platform');
export const supplier = submit('supplier');
