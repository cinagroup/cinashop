import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { ValidateException } from '@/utils/errors';

const invalid = () => new ValidateException('请逐单确认订单编号和删除版本');
const revision = /^[a-f0-9]{64}$/u;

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

export async function orderDeletionInput(request: Request, id?: string) {
  const key = request.headers.get('idempotency-key');
  if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)) throw invalid();
  return { key, method: request.method, orders: await targets(request, id) };
}
