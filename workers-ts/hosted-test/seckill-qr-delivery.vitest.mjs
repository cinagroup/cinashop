import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../', import.meta.url)),
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['hosted-test/seckill-qr-*-pg16.spec.ts', 'hosted-test/seckill-default-attributes-pg16.spec.ts', 'hosted-test/seckill-default-composition-pg16.spec.ts', 'hosted-test/lottery-ledger-pg16.spec.ts', 'hosted-test/combination-list-pg16.spec.ts', 'hosted-test/bargain-list-pg16.spec.ts', 'hosted-test/integral-storefront-pg16.spec.ts', 'hosted-test/presale-catalog-coupon-pg16.spec.ts', 'hosted-test/coupon-center-pg16.spec.ts', 'hosted-test/ordinary-catalogue-pg16.spec.ts', 'hosted-test/address-book-pg16.spec.ts', 'hosted-test/coupon-discovery-pg16.spec.ts', 'hosted-test/checkout-pickup-discovery-pg16.spec.ts', 'hosted-test/search-discovery-pg16.spec.ts', 'hosted-test/invite-dashboard-pg16.spec.ts', 'hosted-test/member-spending-pg16.spec.ts', 'hosted-test/buyer-wallet-pg16.spec.ts', 'hosted-test/wallet-recommendations-pg16.spec.ts', 'hosted-test/wallet-recommendation-badges-pg16.spec.ts', 'hosted-test/wallet-recommendation-label-icons-pg16.spec.ts', 'hosted-test/wallet-recommendation-activity-frame-pg16.spec.ts', 'hosted-test/wallet-recommendation-label-colors-pg16.spec.ts', 'hosted-test/product-community-overview-pg16.spec.ts', 'hosted-test/admin-form-definition-compatibility-pg16.spec.ts', 'hosted-test/admin-cms-read-compatibility-pg16.spec.ts', 'hosted-test/refund-notice-reference-pg16.spec.ts', 'hosted-test/admin-decorative-read-compatibility-pg16.spec.ts', 'hosted-test/order-notice-reference-pg16.spec.ts', 'hosted-test/admin-shipping-read-compatibility-pg16.spec.ts', 'hosted-test/admin-integral-category-read-compatibility-pg16.spec.ts', 'hosted-test/admin-discount-package-read-compatibility-pg16.spec.ts', 'hosted-test/admin-seckill-time-read-compatibility-pg16.spec.ts', 'hosted-test/admin-seckill-activity-read-compatibility-pg16.spec.ts', 'hosted-test/admin-wechat-reply-read-compatibility-pg16.spec.ts', 'hosted-test/admin-speechcraft-read-compatibility-pg16.spec.ts', 'hosted-test/admin-wechat-category-read-compatibility-pg16.spec.ts', 'hosted-test/admin-combination-bargain-read-compatibility-pg16.spec.ts', 'hosted-test/admin-integral-coupon-definition-read-compatibility-pg16.spec.ts', 'hosted-test/admin-paid-membership-definition-compatibility-pg16.spec.ts', 'hosted-test/admin-geographic-definition-compatibility-pg16.spec.ts', 'hosted-test/admin-refund-reason-definition-compatibility-pg16.spec.ts', 'hosted-test/admin-pickup-feature-gate-compatibility-pg16.spec.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 15000,
  },
});
