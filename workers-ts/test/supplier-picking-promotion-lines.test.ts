import { describe, expect, it } from 'vitest';
import { projectPickingSheetCartSnapshot } from '../src/services/supplier/SupplierPickingSheetReadService';
import { mixedSupplierPickingPromotion } from './helpers/supplierPickingPromotion';

function cart(snapshot: Record<string, unknown>, cartNum = 2) {
  return { cartNum, skuUnique: 'standard', settlePrice: '99.00', cartInfo: JSON.stringify(snapshot) };
}

describe('supplier picking sheet exact promotion line projection', () => {
  it('prints the verified mixed line subtotal and member saving while retaining the historical display unit', () => {
    const projected = projectPickingSheetCartSnapshot(cart(mixedSupplierPickingPromotion()), 1);
    expect(projected.item).toMatchObject({ product_name: '混合折扣商品', unit_price: '0.67',
      quantity: 2, subtotal: '1.35' });
    expect(projected.item.promotion_segments).toEqual([
      { quantity: 1, subtotal_cents: 50 },
      { quantity: 1, subtotal_cents: 85 },
    ]);
    expect(projected.vipDiscount).toBe(15n); // The rounded display unit gives only 0.14 when multiplied.
  });

  it('retains legacy per-unit totals and rejects inconsistent new evidence', () => {
    const legacy = projectPickingSheetCartSnapshot(cart({ sum_price: '1.10', vip_truePrice: '0.05' }), 2);
    expect(legacy.item).toMatchObject({ unit_price: '1.10', quantity: 2, subtotal: '2.20' });
    expect(legacy.item).not.toHaveProperty('promotion_segments');
    expect(legacy.vipDiscount).toBe(10n);
    const mixedLine = mixedSupplierPickingPromotion();
    expect(() => projectPickingSheetCartSnapshot(cart({ ...mixedLine, promotion_line_member_savings: '0.14' }), 1))
      .toThrow('快照');
    expect(() => projectPickingSheetCartSnapshot(cart({ ...mixedLine, promotion_quote_version: 'unknown' }), 1))
      .toThrow('快照');
    expect(() => projectPickingSheetCartSnapshot(cart(mixedLine, 1), 1)).toThrow('快照');
  });
});
