export function mixedSupplierPickingPromotion() {
  const allocation = { promotionId: 101, rootId: 101, type: 1,
    savingsCents: 50, discountQuantity: 1, labelIds: [], name: '限时五折' };
  return {
    cart_num: 2, product: { storeName: '混合折扣商品' }, sku: { suk: '标准', price: '0.67' },
    sum_price: '0.67', vip_truePrice: '0.07',
    coupon_price: '0.05', integral_price: '0.00', first_order_price: '0.00', sum_true_price: '1.30',
    promotion_quote_version: 'order-promotion-quote-v1', promotion_line_price: '1.35',
    promotion_line_savings: '0.50', promotion_line_member_savings: '0.15',
    promotion_discount_quantity: 1, promotion_allocations: [allocation],
    promotion_segments: [
      { quantity: 1, rawGrossCents: 100, totalPriceCents: 50, unitPriceCents: 50,
        membershipSavingsCents: 0, promotionIds: [101], promotionAllocations: [allocation], couponEligibleGrossCents: 0 },
      { quantity: 1, rawGrossCents: 100, totalPriceCents: 85, unitPriceCents: 85,
        membershipSavingsCents: 15, promotionIds: [], promotionAllocations: [], couponEligibleGrossCents: 85 },
    ],
  };
}
