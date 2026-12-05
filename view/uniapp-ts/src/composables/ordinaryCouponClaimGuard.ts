const writers = new Set<number>();
export const productCouponClaimKey = (uid:number) => `cinashop-product-coupon-claim-v1-${uid}`;
export const centerCouponClaimKey = (uid:number) => `cinashop-center-coupon-claim-v1-${uid}`;
export function ordinaryCouponJournalPresent(key:string) {
  const raw = uni.getStorageSync(key);
  return raw !== undefined && raw !== null && raw !== '';
}
/** Both ordinary-coupon surfaces share one explicit write lock per member.
 * Never infer a lost response is permission to send another grant. */
export async function exclusiveCouponGrant(uid:number, action:()=>Promise<void>) {
  // #ifdef H5
  if (typeof window !== 'undefined') {
    if (!window.navigator?.locks?.request) throw Error('当前浏览器暂不能领取，请到我的优惠券查看原领取结果');
    await window.navigator.locks.request(`cinashop-product-coupons-${uid}`, { mode:'exclusive', ifAvailable:true }, async lock => {
      if (!lock) throw Error('另一页面正在领取，请稍后核对原领取结果');
      await action();
    }); return;
  }
  // #endif
  if (writers.has(uid)) throw Error('另一页面正在领取，请稍后核对原领取结果');
  writers.add(uid); try { await action(); } finally { writers.delete(uid); }
}
