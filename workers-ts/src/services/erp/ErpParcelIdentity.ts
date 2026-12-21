import type { DbClient } from '@/lib/di';
import { readPurchaseOriginEvidence } from '@/services/order/PurchaseOriginEvidence';
import { readPurchasePhysicalOriginEvidence } from '@/services/order/PurchasePhysicalOriginEvidence';
import type { ErpCartRow } from './ErpOrderScope';
import { erpConflict } from './ErpConnectionPolicy';
import { erpObject, erpUniqueJson } from './ErpInput';
import { BadRequestException } from '@/utils/errors';

const conflict = () => erpConflict('ERP 整单商品快照与订单明细不一致');

// Some PHP snapshots carry numeric cart/attribute IDs. Never coerce arrays,
// floating point values or containers into the corresponding identifier.
function identifier(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && value && value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value)) return value;
  throw conflict();
}

// A whole shipment, cancellation or warehouse review must agree with the
// frozen cart row. The more general order planner can select partial lines.
function erpParcelIdentity(line: ErpCartRow) {
  try {
    const saved = erpObject(erpUniqueJson(line.cartInfo ?? ''));
    if (identifier(saved.id) !== line.cartId || saved.cart_num !== line.cartNum || line.cartNum < 1 ||
        ('cartNum' in saved && saved.cartNum !== line.cartNum)) throw conflict();
    const checkout = saved.financial_version === 'checkout-line-finance-v1';
    const product = erpObject(checkout ? saved.product : saved.productInfo);
    const attr = erpObject(checkout ? saved.sku : product.attrInfo);
    if (checkout && (saved.id !== line.cartId || product.activityId !== 0 || saved.activitySku !== null ||
        'productInfo' in saved || 'refund_order_generation' in saved || 'promotion_gift' in saved ||
        !line.skuUnique || attr.unique !== line.skuUnique || typeof attr.id !== 'number' ||
        !Number.isSafeInteger(attr.id) || attr.id < 1)) throw conflict();
    const code = identifier(attr.code);
    if (typeof attr.code !== 'string' || code === '0' || [...code].length > 50 ||
        product.id !== line.productId || line.productId < 1) throw conflict();
    const unique = identifier(line.skuUnique || saved.product_attr_unique);
    if (unique.length > 128 || ('product_attr_unique' in saved && identifier(saved.product_attr_unique) !== unique))
      throw conflict();

    const aliases = [attr];
    if ('sku' in saved) aliases.push(erpObject(saved.sku));
    if ('attrInfo' in saved) aliases.push(erpObject(saved.attrInfo));
    for (const key of ['product','product_info']) {
      if (!(key in saved)) continue;
      const other = erpObject(saved[key]);
      if ('id' in other && identifier(other.id) !== String(line.productId)) throw conflict();
      if ('attrInfo' in other) aliases.push(erpObject(other.attrInfo));
    }
    for (const source of aliases) {
      if (('unique' in source && identifier(source.unique) !== unique) ||
          ('code' in source && source.code !== code) ||
          ('product_id' in source && identifier(source.product_id) !== String(line.productId)) ||
          ('productId' in source && identifier(source.productId) !== String(line.productId))) throw conflict();
    }
    return { code, unique, checkout: checkout ? { skuId: attr.id, points: saved.use_integral } : null };
  } catch (error) {
    if (error instanceof BadRequestException) throw conflict();
    throw error;
  }
}

// New checkout snapshots carry a SKU code from UPDATE ... RETURNING. Bind
// every line to both protected origin records, including during replay.
// Historical PHP lines have no such records. Never mix the two formats.
export async function erpParcelIdentities(tx: DbClient, lines: ErpCartRow[]) {
  const identities = lines.map(erpParcelIdentity);
  if (!identities.some(row => row.checkout)) return identities;
  const { oid: orderId, uid: buyerId } = lines[0];
  const charged = await readPurchaseOriginEvidence(tx, { orderId, buyerId });
  if (!charged || charged.orderType !== 0 || charged.lines.length !== lines.length) throw conflict();
  const physical = await readPurchasePhysicalOriginEvidence(tx, charged);
  if (!physical || physical.lines.length !== lines.length) throw conflict();
  for (const [i, line] of lines.entries()) {
    const original = physical.lines[i], checkout = identities[i].checkout;
    if (!checkout || line.oid !== orderId || line.uid !== buyerId || original.kind !== 'charged' ||
        original.rowId !== line.id || original.cartId !== line.cartId || original.quantity !== line.cartNum ||
        original.productId !== line.productId || original.skuId !== checkout.skuId ||
        original.skuUnique !== line.skuUnique || String(original.usedPoints) !== checkout.points) throw conflict();
  }
  return identities;
}
