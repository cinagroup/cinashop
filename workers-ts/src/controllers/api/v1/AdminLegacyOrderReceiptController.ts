import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { confirmReceipt, previewReceipt, type ReceiptDomain } from '@/services/admin/AdminLegacyOrderReceipt';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const invalid = () => new ValidateException('请核对订单编号和收货确认版本');

function context(c: C, domain: ReceiptDomain) {
  const actor = c.get('adminId'), id = c.req.param('id'), request = c.req.raw, headers = request.headers;
  if (!actor || actor !== c.get('socketAuthId') || actor !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647 || request.body !== null
    || (headers.get('content-length') ?? '0') !== '0' || /#/u.test(request.url)
    || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-revision', 'x-admin-operation-id',
      'transfer-encoding', 'content-encoding'].some(name => headers.has(name))) throw invalid();
  return [c.get('container'), { id: actor, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 },
    c.env, domain, Number(id)] as const;
}

export async function receiptPreview(c: C, domain: ReceiptDomain) {
  if (new URL(c.req.url).search !== '?action=take') throw invalid();
  return jsonOk(c, await previewReceipt(...context(c, domain)));
}

async function submit(c: C, domain: ReceiptDomain) {
  const headers = c.req.raw.headers, key = headers.get('idempotency-key');
  const version = /^"([a-f0-9]{64})"$/u.exec(headers.get('if-match') ?? '')?.[1];
  if (!version || !key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)
    || c.req.url.includes('?')) throw invalid();
  return jsonOk(c, await confirmReceipt(...context(c, domain), key, version), '已确认收货');
}

export const take = (c: C) => submit(c, 'platform');
export const takeSupplier = (c: C) => submit(c, 'supplier');
