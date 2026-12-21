import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { confirmOfflinePayment, previewOfflinePayment } from '@/services/admin/AdminLegacyOfflinePayment';
import { OrderOutboxService } from '@/services/order/OrderOutboxService';
import { supplierPaymentId, supplierPaymentOperationId } from '@/services/supplier/SupplierOfflinePaymentInput';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { emitOperationalEvent } from '@/utils/observability';

type C = Context<AppHonoEnv>;
const invalid = () => new ValidateException('请核对原订单、收款金额和确认凭据');
async function payment(c: C, managed: boolean) {
  const id = c.get('adminId'), request = c.req.raw, headers = request.headers;
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (/[?#]/u.test(request.url) || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-revision',
    'x-admin-operation-id', 'if-match'].some(name => headers.has(name))) throw invalid();
  const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const container = c.get('container'), body = await legacyWriteBody(request, 1024);
  if (typeof body.supplier_id !== 'number' || (!managed && body.supplier_id !== 0)) throw invalid();
  const target = { id: supplierPaymentId(c.req.param('id')), supplier_id: managed ? supplierPaymentId(body.supplier_id) : 0 };
  if (body.action === 'preview' && Object.keys(body).length === 2 && !headers.has('idempotency-key') && !headers.has('x-admin-confirmed'))
    return jsonOk(c, await previewOfflinePayment(container, c.env, actor, target));
  const { action, request_id, order_no, amount, expires_at, revision, cash_received } = body;
  if (action !== 'confirm' || Object.keys(body).length !== 8 || headers.get('x-admin-confirmed') !== 'order-offline'
    || typeof order_no !== 'string' || !/^[A-Za-z0-9]{1,32}$/u.test(order_no) || order_no === '0'
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)
    || typeof expires_at !== 'number' || !Number.isSafeInteger(expires_at) || expires_at <= 0
    || typeof amount !== 'string' || !/^(0|[1-9]\d{0,9})\.\d{2}$/u.test(amount)
    || typeof cash_received !== 'boolean' || cash_received !== (amount !== '0.00')
    || typeof request_id !== 'string' || headers.get('idempotency-key') !== supplierPaymentOperationId(request_id)) throw invalid();
  const result = await confirmOfflinePayment(container, c.env, actor,
    { ...target, request_id, order_no, amount, expires_at, revision, cash_received });
  if (result.outboxId !== null) {
    try { await new OrderOutboxService(container, c.env).dispatchPending(1, result.outboxId); }
    catch { emitOperationalEvent('error', { event: 'admin_offline_payment_dispatch_failed', component: 'queue',
      outcome: 'retry', operation: 'admin_offline_payment', errorCode: 'dispatch_pending' }); }
  }
  return jsonOk(c, result.receipt, '已确认订单线下收款');
}
export const confirm = (c: C) => payment(c, false);
export const confirmSupplier = (c: C) => payment(c, true);
