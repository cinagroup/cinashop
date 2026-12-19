import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { normalizeSupplierSplitCartInput, type SupplierDeliveryInput } from '@/services/supplier/SupplierFulfillmentService';
import { ValidateException } from '@/utils/errors';

const invalid = () => new ValidateException('请核对发货类型、商品明细和配送信息');
function positive(value: unknown) {
  if ((typeof value !== 'string' && typeof value !== 'number') ||
    !/^[1-9]\d{0,9}$/u.test(String(value)) || Number(value) > 2147483647) throw invalid();
  return Number(value);
}
function text(value: unknown, length: number) {
  if (typeof value !== 'string' || !value || value.trim() !== value || [...value].length > length
    || /[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) throw invalid();
  return value;
}

export function dispatchInput(body: Record<string, unknown>, header: string | null, supplier: boolean, split: boolean) {
  const request = normalizeOutRequestKey(header ?? body.request_key);
  if (body.request_key !== undefined && normalizeOutRequestKey(body.request_key) !== request) throw invalid();
  const allowed = ['request_key', 'type', 'delivery_type'];
  if (supplier) allowed.push('supplier_id');
  const supplierId = supplier && body.supplier_id !== undefined ? positive(body.supplier_id) : undefined;
  const carts = split ? normalizeSupplierSplitCartInput(body) : [];
  if (split) {
    allowed.push('cart_ids');
    for (const row of body.cart_ids as Record<string, unknown>[]) {
      if (Object.keys(row).length !== 2 || !Object.hasOwn(row, 'cart_id') || !Object.hasOwn(row, 'cart_num')) throw invalid();
      positive(row.cart_num);
      if (typeof row.cart_id === 'number') positive(row.cart_id);
      else text(row.cart_id, 50);
    }
    carts.sort((a, b) => a.cartId < b.cartId ? -1 : a.cartId > b.cartId ? 1 : 0);
  }
  const mode = body.delivery_type;
  const type = body.type === undefined ? (mode === 'send' ? 2 : mode === 'fictitious' ? 3 : 1) : positive(body.type);
  const input: SupplierDeliveryInput = { deliveryType: 'express', deliveryCode: '', deliveryName: '',
    deliveryId: '', fictitiousContent: '', deliveryUid: 0 };
  const electronic = type === 1 && positive(body.express_record_type === undefined ? 1 : body.express_record_type) === 2;
  if (electronic && (mode === undefined || mode === 'express')) {
    allowed.push('express_record_type', 'carrier_id', 'delivery_code', 'express_temp_id', 'to_name', 'to_tel', 'to_addr', 'to_add');
    if (body.to_addr !== undefined && body.to_add !== undefined) throw invalid();
  } else if (type === 1 && (mode === undefined || mode === 'express')) {
    allowed.push('delivery_name', 'delivery_code', 'delivery_id', 'express_record_type');
    if (body.express_record_type !== undefined && positive(body.express_record_type) !== 1) throw invalid();
    input.deliveryName = text(body.delivery_name, 64);
    if (body.delivery_code !== undefined && body.delivery_code !== '') input.deliveryCode = text(body.delivery_code, 50);
    input.deliveryId = text(body.delivery_id, 64);
  } else if (type === 2 && (mode === 'send' || mode === undefined || mode === '1' || mode === 1)) {
    // Supplier rider identities have no matching delivery write-off principal.
    if (supplier) throw new ValidateException('供应商配送员核销尚不可用');
    allowed.push('sh_delivery_uid', 'delivery_uid');
    if (body.sh_delivery_uid !== undefined && body.delivery_uid !== undefined) throw invalid();
    input.deliveryType = 'send';
    input.deliveryUid = positive(body.sh_delivery_uid ?? body.delivery_uid);
  } else if (type === 3 && (mode === 'fictitious' || mode === undefined) && !split) {
    allowed.push('fictitious_content');
    input.deliveryType = 'fictitious';
    input.fictitiousContent = text(body.fictitious_content, 500);
  } else throw invalid();
  if (Object.keys(body).some(key => !allowed.includes(key))) throw invalid();
  const optional = (value: unknown, max: number) => value === undefined ? undefined : text(value, max);
  const waybill = electronic ? {
    carrier_id: body.carrier_id === undefined ? undefined : positive(body.carrier_id),
    code: optional(body.delivery_code, 50), template_id: optional(body.express_temp_id, 255),
    sender_name: optional(body.to_name, 128), sender_phone: optional(body.to_tel, 32),
    sender_address: optional(body.to_addr === undefined ? body.to_add : body.to_addr, 255),
  } : undefined;
  return { request, supplier, supplierId, split, input, carts, waybill };
}
export type DispatchCommand = ReturnType<typeof dispatchInput>;

export function batchDispatchInput(body: Record<string, unknown>, header: string | null) {
  const request = normalizeOutRequestKey(header ?? body.request_key);
  if (body.request_key !== undefined && normalizeOutRequestKey(body.request_key) !== request) throw invalid();
  const { orders, request_key: _, ...options } = body;
  if (Object.keys(options).some(key => !['carrier_id', 'delivery_code', 'express_temp_id'].includes(key))
    || !Array.isArray(orders) || !orders.length || orders.length > 10) throw invalid();
  const keys = new Set([request]), ids = new Set<number>();
  const items = orders.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
      Object.keys(item).some(key => !['id', 'request_key'].includes(key))) throw invalid();
    const id = positive(item.id);
    const command = dispatchInput({ ...options, type: 1, express_record_type: 2, request_key: item.request_key }, null, false, false);
    if (keys.has(command.request) || ids.has(id)) throw invalid();
    keys.add(command.request);
    ids.add(id);
    return { id, command };
  });
  return { request, items: items.sort((a, b) => a.id - b.id) };
}
export type DispatchBatch = ReturnType<typeof batchDispatchInput>;
