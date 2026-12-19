import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { deleteOrders, previewOrderDeletion, type DeletionDomain } from '@/services/admin/AdminLegacyOrderDeletion';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
const invalid = () => new ValidateException('请逐单确认订单编号和删除版本');
const revision = /^[a-f0-9]{64}$/u;

function context(c: C) {
  const id = c.get('adminId'), headers = c.req.raw.headers;
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-revision', 'x-admin-operation-id']
    .some(name => headers.has(name))) throw invalid();
  return [c.get('container'), { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 }, c.env] as const;
}

export async function deletionPreview(c: C, domain: DeletionDomain) {
  const id = Number(c.req.param('id'));
  if (new URL(c.req.url).search !== '?action=delete' || !Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw invalid();
  return jsonOk(c, await previewOrderDeletion(...context(c), domain, id));
}

async function targets(request: Request, id?: string) {
  const headers = request.headers;
  if (request.method === 'DELETE') {
    const match = /^"([a-f0-9]{64})"$/u.exec(headers.get('if-match') ?? '');
    if (!id || !match || request.body !== null || (headers.get('content-length') ?? '0') !== '0'
      || headers.has('transfer-encoding') || headers.has('content-encoding')) throw invalid();
    return [{ id: Number(id), version: match[1] }];
  }
  if (headers.has('if-match')) throw invalid();
  const body = await legacyWriteBody(request, 4096);
  if (Object.keys(body).length !== 1 || !Array.isArray(body.orders) || !body.orders.length || body.orders.length > 20) throw invalid();
  const seen = new Set<number>();
  return body.orders.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('id' in item) || !('version' in item) || Object.keys(item).length !== 2
      || typeof item.id !== 'number' || !Number.isSafeInteger(item.id) || item.id <= 0 || item.id > 2147483647
      || seen.has(item.id) || typeof item.version !== 'string' || !revision.test(item.version)) throw invalid();
    seen.add(item.id);
    return { id: item.id, version: item.version };
  }).sort((a, b) => a.id - b.id);
}

async function submit(c: C, domain: DeletionDomain) {
  const key = c.req.raw.headers.get('idempotency-key');
  if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)) throw invalid();
  const result = await deleteOrders(...context(c), domain, {
    key, method: c.req.method, orders: await targets(c.req.raw, c.req.param('id')),
  });
  return jsonOk(c, result, '订单已从平台删除');
}

export const remove = (c: C) => submit(c, 'platform');
export const batch = (c: C) => submit(c, 'platform');
export const removeSupplier = (c: C) => submit(c, 'supplier');
export const supplierBatch = (c: C) => submit(c, 'supplier');
