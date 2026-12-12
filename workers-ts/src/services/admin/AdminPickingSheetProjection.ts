import type { GetColumnData } from 'drizzle-orm';
import { storeOrder as order } from '@/models/schema';
import { normalizeSupplierPickingSheetIds, projectPickingSheetCartSnapshot } from '@/services/supplier/SupplierPickingSheetReadService';
import { type readSupplierCarts, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { ValidateException } from '@/utils/errors';

const inconsistent = () => new ValidateException('配货单的订单或商品记录异常，请核对');

export function pickingSheetIds(params: URLSearchParams) {
  const raw = params.get('ids');
  if (params.size !== 1 || !raw || !/^[1-9]\d{0,9}(?:, *[1-9]\d{0,9}){0,9}$/.test(raw)) {
    throw new ValidateException('请选择一至十个配货单订单');
  }
  return normalizeSupplierPickingSheetIds(raw);
}

export const pickingSheetHeader = { id: order.id, uid: order.uid, supplierId: order.supplierId, totalNum: order.totalNum,
    order_id: order.orderId, pay_time: order.payTime, pay_type: order.payType, freight_price: order.payPostage,
    coupon_price: order.couponPrice, deduction_price: order.deductionPrice, use_integral: order.useIntegral, pay_price: order.payPrice,
  };
type Header = { [K in keyof typeof pickingSheetHeader]: GetColumnData<typeof pickingSheetHeader[K]> };
type Cart = Awaited<ReturnType<typeof readSupplierCarts>>[number];
function project(cart: Cart, index: number, supplierId: number) {
  const row = cart.snapshot;
  const product = supplierSnapshotObject(row?.product), info = supplierSnapshotObject(row?.productInfo);
  if (!row || cart.cartNum <= 0 || cart.productId <= 0 || cart.refundNum < 0 || cart.refundNum > cart.cartNum) throw inconsistent();
  for (const [value, expected] of [[row.uid, cart.uid], [row.oid, cart.oid], [row.product_id, cart.productId],
    [row.productId, cart.productId], [product?.id, cart.productId], [info?.id, cart.productId],
    [row.supplier_id, supplierId], [row.supplierId, supplierId]]) {
    if (value !== undefined && value !== expected && value !== String(expected)) throw inconsistent();
  }
  const name = product?.storeName ?? info?.store_name;
  const sku = supplierSnapshotObject(row.sku)?.suk ?? supplierSnapshotObject(info?.attrInfo)?.suk ?? cart.skuUnique;
  if (typeof name !== 'string' || !name.trim() || name.length > 256 || typeof sku !== 'string' || sku.length > 255) throw inconsistent();
  return projectPickingSheetCartSnapshot(cart, index, row);
}

/** Order and item selections must already be authorized for exactly one owner.
 * The shared renderer never decides who can read a particular row. */
export function projectAdminPickingSheets(ids: number[], orders: Header[], carts: Cart[], supplierId: number, name: string) {
  const list = ids.map(id => {
    const row = orders.find(item => item.id === id)!;
    const lines = carts.filter(cart => cart.oid === id);
    if (!lines.length || lines.reduce((sum, cart) => sum + cart.cartNum, 0) !== row.totalNum ||
      !row.order_id.trim() || row.order_id.length > 64 || row.pay_time < 0 || row.pay_type.length > 32 ||
      ![row.freight_price, row.coupon_price, row.deduction_price, row.use_integral, row.pay_price]
        .every(value => /^[0-9]+[.][0-9]{2}$/.test(value))) throw inconsistent();
    const projected = lines.map((cart, index) => project(cart, index + 1, supplierId));
    const vip = projected.reduce((sum, line) => sum + line.vipDiscount, 0n);
    // Retain the picking-sheet decoder's string slots without reading any
    // address, phone, recipient or free-text notes from the database.
    return { id, order_id: row.order_id, real_name: '', user_phone: '', user_address: '', mark: '', supplier_remark: '',
      pay_time: row.pay_time, pay_type: row.pay_type, freight_price: row.freight_price, coupon_price: row.coupon_price,
      vip_true_price: String(vip / 100n) + '.' + String(vip % 100n).padStart(2, '0'),
      deduction_price: row.deduction_price, use_integral: row.use_integral, pay_price: row.pay_price,
      items: projected.map(line => line.item) };
  });
  return { supplier: { name, phone: '', address: '' }, list };
}
