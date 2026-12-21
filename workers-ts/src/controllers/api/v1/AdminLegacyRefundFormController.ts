import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { legacyRefundForm, submitLegacyRefund, type RefundFormDomain } from '@/services/admin/AdminLegacyRefundForm';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { authorizeAdminRefundActorReadTx } from '@/services/admin/AdminRefundDecisionService';
import { ADMIN_REFUND_CREATION_QUOTE_VERSION, ADMIN_REFUND_CREATION_VERSION } from '@/services/admin/AdminRefundCreationProtocol';
import { adminRefundId, adminRefundReview } from '@/services/admin/AdminRefundReadService';
import { reviewRefundApplication } from '@/services/order/OrderRefusalReview';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { ADMIN_REFUND_OPERATION_PROTOCOL } from './AdminRefundOperationController';

function principal(c: Context<AppHonoEnv>, submitting = false) {
  c.header('Referrer-Policy', 'no-referrer');
  const id = c.get('adminId');
  if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
  if (c.req.header('X-Refund-Operation-Scope') !== 'v1:admin:' + id)
    throw new HttpApiException('退款表单身份已变化或缺失', 412, 412);
  if (new URL(c.req.url).search || (!submitting && c.req.raw.headers.has('idempotency-key'))
    || ['x-admin-id', 'x-original-method', 'x-http-method-override', 'x-method-override', 'x-http-method',
    'x-supplier-id', 'x-store-id', 'x-tenant-id', 'x-merchant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('退款表单不接受附加参数、身份、方法覆盖或资金操作键');
  return { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

function form(domain: RefundFormDomain) {
  return async (c: Context<AppHonoEnv>) => {
    const result = await legacyRefundForm(c.get('container'), c.env, principal(c), Number(c.req.param('id')), domain);
    return jsonOk(c, result, '已核对剩余可退商品，尚未创建申请');
  };
}

function reviewForm(domain: RefundFormDomain) {
  const grant = domain === 'platform' ? 'refund_review_form.view' : 'supplier_refund_review_form.view';
  return async (c: Context<AppHonoEnv>) => {
    const actor = principal(c), id = adminRefundId(c.req.param('id'));
    const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
      await authorizeAdminRefundActorReadTx(db, actor);
      const live = await loadAdminAuthorityReadActor(db, actor, grant);
      if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'order.view')))
        throw new AuthException('无权核对售后申请', ApiErrorCode.ERR_AUTH);
      const { tag, orderNo, quantity, review, action, decision, needsReceipt } = await reviewRefundApplication(db, id, c.env, domain, actor);
      adminRefundReview(review);
      await assertAdminLegacyProductReadDeadline(db, actor);
      c.header('ETag', tag);
      return {
        action: '/adminapi/refund/operations/execute/' + id, method: 'POST',
        headers: { 'X-Refund-Operation-Scope': 'v1:admin:' + actor.id },
        requires_idempotency_key: true, requires_confirmation: true, requires_receipt: needsReceipt,
        refund_id: id, order_no: orderNo, refund_num: quantity, full_refund_only: true,
        defaults: { version: ADMIN_REFUND_OPERATION_PROTOCOL, action, review, decision },
        fields: [
          { field: 'order_id', type: 'input', title: '售后申请单号', value: review.orderId, disabled: true },
          { field: 'refund_price', type: 'input', title: '申请金额', value: review.refundPrice, disabled: true },
          ...(needsReceipt ? [{ field: 'decision.received', type: 'checkbox', title: '已实际验收退货', required: true, value: false }] : []),
        ],
      };
    }).catch(adminAuthorityWriteError);
    return jsonOk(c, result, '仅供核对，尚未审批或退款');
  };
}

export const platform = form('platform');
export const supplier = form('supplier');
export const platformReview = reviewForm('platform');
export const supplierReview = reviewForm('supplier');

function submit(domain: RefundFormDomain, scope: 'remaining' | 'items' = 'remaining') {
  return async (c: Context<AppHonoEnv>) => {
    const actor = principal(c, true);
    const id = Number(c.req.param('id'));
    const body = await legacyWriteBody(c.req.raw, scope === 'items' ? 16384 : 4096);
    if (scope === 'items' && body.version === ADMIN_REFUND_CREATION_QUOTE_VERSION) {
      if (c.req.raw.headers.has('idempotency-key') || c.req.raw.headers.has('if-match')) throw new ValidateException('报价不接受执行版本');
      const result = await legacyRefundForm(c.get('container'), c.env, actor, id, domain, body);
      return jsonOk(c, result, '仅核对选中商品和件数，尚未创建申请');
    }
    const key = normalizeOutRequestKey(c.req.header('Idempotency-Key'));
    const result = await submitLegacyRefund(c.get('container'), c.env, actor, id, domain,
      key, c.req.header('If-Match') ?? '', body, scope);
    return jsonOk(c, { version: ADMIN_REFUND_CREATION_VERSION, creation: result.creation,
      operation: result.operation ? { receipt: result.operation.receipt, replayed: result.operation.replayed,
        execution: result.operation.execution ?? null } : null }, '请按原操作号核对退款申请和执行回执');
  };
}

export const selected = submit('platform', 'items');
export const platformSubmit = submit('platform');
export const supplierSubmit = submit('supplier');
