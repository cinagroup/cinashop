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
export function erpParcelIdentity(line: ErpCartRow) {
  try {
    const saved = erpObject(erpUniqueJson(line.cartInfo ?? ''));
    if (identifier(saved.id) !== line.cartId || saved.cart_num !== line.cartNum || line.cartNum < 1 ||
        ('cartNum' in saved && saved.cartNum !== line.cartNum)) throw conflict();
    const product = erpObject(saved.productInfo);
    const attr = erpObject(product.attrInfo);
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
    return { code, unique };
  } catch (error) {
    if (error instanceof BadRequestException) throw conflict();
    throw error;
  }
}
