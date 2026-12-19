import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { ValidateException } from '@/utils/errors';

const invalid = () => new ValidateException('请核对订单、核销码和商品次数');
function positive(value: unknown) {
  if (!['number', 'string'].includes(typeof value) || !/^[1-9]\d{0,9}$/u.test(String(value))
    || Number(value) > 2147483647) throw invalid();
  return Number(value);
}

function field(row: Record<string, unknown>, ...keys: string[]) {
  const found = keys.filter(key => Object.hasOwn(row, key));
  if (found.length > 1) throw invalid();
  return found.length ? row[found[0]] : undefined;
}

const lines = ['items', 'cart_ids', 'cartIds'];
const codes = ['code', 'verify_code', 'verifyCode'];
const ids = ['order_cart_id', 'orderCartId', 'id'];
const legacy = ['cart_id', 'cartId'];
const counts = ['quantity', 'cart_num', 'cartNum'];
function selection(value: unknown) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || !value.length || value.length > 200) throw invalid();
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
      Object.keys(item).some(key => ![...ids, ...legacy, ...counts].includes(key))) throw invalid();
    const row = item as Record<string, unknown>;
    const pk = field(row, ...ids), key = field(row, ...legacy);
    if ((pk === undefined) === (key === undefined)) throw invalid();
    const quantity = positive(field(row, ...counts));
    if (pk !== undefined) return { id: positive(pk), cartId: null, quantity };
    const cartId = typeof key === 'number' ? String(positive(key)) : key;
    if (typeof cartId !== 'string' || !cartId || cartId.length > 50 || /[<>\s\p{Cc}\p{Cf}]/u.test(cartId)) throw invalid();
    return { id: null, cartId, quantity };
  });
}

export function verificationInput(body: Record<string, unknown>, headers: Headers, number: string, supplier: boolean) {
  const allowed = [...lines, ...codes, 'request_key', ...(supplier ? ['supplier_id'] : [])];
  if (Object.keys(body).some(key => !allowed.includes(key))) throw invalid();
  const request = normalizeOutRequestKey(headers.get('Idempotency-Key') ?? body.request_key);
  if (body.request_key !== undefined && normalizeOutRequestKey(body.request_key) !== request) throw invalid();
  const header = headers.get('X-Writeoff-Code'), submitted = field(body, ...codes);
  if (header !== null && submitted !== undefined) throw invalid();
  const code = header ?? submitted;
  if (typeof code !== 'string' || !/^\d{12}$/u.test(code)) throw invalid();
  const supplierId = body.supplier_id === undefined ? undefined : positive(body.supplier_id);
  return { number, supplier, supplierId, request, code, items: selection(field(body, ...lines)) };
}

export type Verification = ReturnType<typeof verificationInput>;
