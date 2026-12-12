import { describe, expect, it } from 'vitest';
import type { storeCouponIssue } from '../src/models/schema';
import { couponClaimUseWindow } from '../src/services/activity/CouponClaimAdmission';
import { claimableOrdinaryEstimatedCoupon } from '../src/services/activity/PublicCouponEstimateService';

type Issue = typeof storeCouponIssue.$inferSelect;
const now = Date.UTC(2026, 11, 11);
const start = new Date(now + 1_000);
const end = new Date(now + 2_000);
const invalid = new Date(NaN);
function issue(changes: Partial<Issue>): Issue {
  return {
    id: 1, cid: 0, category: 1, couponType: 0, couponTitle: '合成手领券', type: 1,
    couponPrice: '1.00', useMinPrice: '0.00', productId: '0', category_id: '0', brandId: '0',
    legacyProductIds: null, legacyCategoryId: 0, legacyBrandId: 0, totalCount: 2, remainCount: 2,
    receiveLimit: 1, receiveType: 1, startTime: null, endTime: null, day: 0, isPermanent: 0,
    isGiveSubscribe: 0, isFullGive: 0, fullReduction: '0.00', isDel: 0, title: '合成发行券', integral: 0,
    useStartTime: start, useEndTime: end, rule: '', status: 1, appType: 0, sort: 0, addTime: 0, ...changes,
  };
}
describe('Manual coupon window and public offer admission agree', () => {
  it.each([
    ['negative days', { day: -1 }], ['fractional days', { day: -0.5 }],
    ['positive noninteger days', { day: 0.5 }], ['nonfinite days', { day: NaN }],
    ['invalid start date', { useStartTime: invalid }], ['invalid end date', { useEndTime: invalid }],
    ['inverted fixed dates', { useStartTime: end, useEndTime: start }],
    ['missing fixed expiry', { useEndTime: null }], ['expired', { useEndTime: new Date(now - 1) }],
    ['unrepresentable relative expiry', { day: 100_000_000 }],
  ] as const)('rejects %s before ownership or discount selection', (_, changes) => {
    const row = issue(changes);
    expect(claimableOrdinaryEstimatedCoupon(row, 0, 0, now)).toBe(false);
    const window = couponClaimUseWindow(row, now);
    expect(window.reason).not.toBe('');
    expect(window.endTime).toBeNull();
  });
  it.each([0, 1])('retains exact boundaries for ordinary category %i', category => {
    const atEnd = issue({ category, useStartTime: null, useEndTime: new Date(now) });
    expect(claimableOrdinaryEstimatedCoupon(atEnd, 0, 0, now)).toBe(true);
    expect(couponClaimUseWindow(atEnd, now)).toEqual({ reason: '', startTime: new Date(now), endTime: new Date(now) });
    expect(claimableOrdinaryEstimatedCoupon(atEnd, 0, 0, now + 1)).toBe(false);
    expect(couponClaimUseWindow(issue({ category, day: 2, useStartTime: invalid, useEndTime: invalid }), now))
      .toEqual({ reason: '', startTime: new Date(now), endTime: new Date(now + 2 * 86_400_000) });
  });
});
