<template>
  <ThemePage>
  <view class="confirm-page">
    <view v-if="loading" class="section">正在加载结算要求…</view>
    <view v-if="error" class="section error">
      <text>{{ error }}</text><button size="mini" :disabled="submitting" @tap="load">重新加载结算</button>
      <button v-if="couponBuyRequested && couponBuyProductId" size="mini" :disabled="locked" @tap="reviewCouponBuy">返回原商品核对</button>
    </view>
    <view v-if="pending" class="section pending">
      <view class="heading">{{ pending.orderId ? '订单已创建' : '有一笔订单结果待确认' }}</view>
      <text>{{ pending.orderId ? '请查看订单详情，再选择支付方式。' : '提交内容已锁定。刷新或返回本页后仍会复用同一订单标识和内容，不会自动付款。' }}</text>
      <view class="muted">订单标识：{{ pending.key }}</view>
      <view class="muted">已锁定 {{ pending.payload.cartIds.length }} 项商品，{{ pending.payload.shippingType === 2 ? '门店自提' : '快递配送' }}</view>
      <view v-if="!pending.orderId" class="pending-review">
        <text class="muted">可先核对本人订单；查看列表不会重试建单或解除当前锁定。</text>
        <button size="mini" :disabled="!canSubmit || reviewingOrders" @tap="reviewOrders">查看本人订单</button>
      </view>
    </view>
    <template v-if="!pending && !loading && !error">
      <view class="section">
        <view class="heading">配送方式</view>
        <view v-if="items.some(item => item.productInfo?.productType === 4)" class="muted">次卡商品仅支持门店自提，支付后到店按次数核销。</view>
        <view class="choices">
          <button v-if="allowedShippingTypes.includes(1)" size="mini" :class="{ active: shippingType === 1 }" :disabled="locked" @tap="setShipping(1)">{{ requiresAddress ? '快递配送' : '无需物流配送' }}</button>
          <button v-if="allowedShippingTypes.includes(2)" size="mini" :class="{ active: shippingType === 2 }" :disabled="locked" @tap="setShipping(2)">门店自提</button>
          <button v-if="activity.type === 2" size="mini" :disabled="locked" @tap="refreshQuote(true)">刷新配送方式及报价</button>
        </view>
        <view v-if="shippingLoading">正在读取活动配送规则…</view>
        <template v-if="shippingType === 1 && requiresAddress">
          <button v-for="address in addresses" :key="address.id" class="address" :class="{ active: addressId === address.id }" :disabled="locked" @tap="addressId = address.id">
            <view>{{ address.real_name }} {{ address.phone }}</view>
            <view class="muted">{{ address.province }}{{ address.city }}{{ address.district }}{{ address.detail }}</view>
          </button>
          <button size="mini" :disabled="locked" @tap="addAddress">新增或管理地址</button>
        </template>
        <template v-else-if="shippingType === 2">
          <view v-if="activity.type === 0 && stores.length" class="pickup-discovery">
            <text class="muted">仅在您主动查找时临时使用位置，按距离排序不会更改已选门店或订单报价。</text>
            <view class="choices">
              <button size="mini" :disabled="!pickupDiscovery.available.value || pickupDiscovery.busy.value" :loading="pickupDiscovery.busy.value" @tap="pickupDiscovery.findNearby">查找附近自提门店</button>
              <button v-if="pickupDiscovery.nearest.value && pickupDiscovery.nearest.value !== storeId" size="mini" :disabled="locked" @tap="pickupDiscovery.selectNearest">选择最近门店</button>
            </view>
            <view v-if="pickupDiscovery.notice.value" class="muted" role="status">{{ pickupDiscovery.notice.value }}</view>
          </view>
          <button v-for="store in displayPickupStores" :key="store.id" class="address" :class="{ active: storeId === store.id }" :disabled="locked" @tap="selectPickupStore(store.id)">
            <view>{{ store.name }}</view><view class="muted">{{ store.address }}{{ store.detailed_address }}</view>
            <view v-if="store.phone" class="muted">门店电话：{{ store.phone }}</view>
            <view v-if="store.day_time || store.valid_time" class="muted">营业时间：{{ store.day_time }} {{ store.valid_time }}</view>
            <view v-if="pickupDiscovery.rangeFor(store.id) !== null" class="pickup-distance">距离 {{ pickupDiscovery.rangeFor(store.id) }}</view>
          </button>
          <view v-if="activity.type === 0 && storeId" class="pickup-map">
            <button size="mini" :disabled="locked || !pickupDiscovery.selectedDestination.value" @tap="pickupDiscovery.openSelectedMap">查看已选门店地图</button>
            <text v-if="!pickupDiscovery.selectedDestination.value" class="muted">门店暂无有效地图位置，可查看地址和电话。</text>
            <text v-else class="muted">地图仅使用所选门店的位置和地址。</text>
          </view>
          <input v-model="contact.realName" :disabled="locked" maxlength="32" placeholder="自提联系人" />
          <input v-model="contact.userPhone" :disabled="locked" maxlength="18" placeholder="自提手机号" />
        </template>
        <view v-if="deliveryError" class="error">{{ deliveryError }}<button size="mini" @tap="load">重试配送信息</button></view>
      </view>
      <view class="section">
        <view class="heading">结算商品</view>
        <view v-for="item in displayItems" :key="item.id" class="cart-line">
          <image class="cart-image" :src="item.productInfo?.image" mode="aspectFill" />
          <view class="cart-info">
            <view>{{ item.productInfo?.storeName }}</view><view class="muted">{{ item.productInfo?.suk }} × {{ item.cartNum }}</view>
            <view class="price">{{ ready ? `¥${item.sumPrice}` : '待报价' }}</view>
            <view v-if="ready && promotionSummary(item.id)" class="muted">{{ promotionSummary(item.id) }}</view>
          </view>
        </view>
        <view v-if="ready && quote.result && (quote.result.gifts.products.length || quote.result.gifts.coupons.length || quote.result.gifts.integral)" class="gift-panel">
          <view class="heading">满送活动赠礼</view>
          <view class="muted">以下奖励按本次报价展示，支付成功后生效。</view>
          <view v-for="gift in quote.result.gifts.products" :key="gift.id" class="gift-line">赠品：{{ gift.name }} · {{ gift.suk || gift.unique }} × {{ gift.quantity }}</view>
          <view v-for="(coupon, index) in quote.result.gifts.coupons" :key="`${coupon.id}-${index}`" class="gift-line">赠券：{{ coupon.title }}（满 ¥{{ coupon.minPrice }} 可用）</view>
          <view v-if="quote.result.gifts.integral" class="gift-line">赠送积分：{{ quote.result.gifts.integral }}</view>
        </view>
        <view v-if="integralEligible" class="integral-option">
          <text>使用积分抵扣（额度由系统计算）</text>
          <switch :checked="useIntegral" :disabled="locked" @change="integralChange" />
        </view>
      </view>
      <view v-if="couponScope" class="section">
        <view class="heading">当前订单优惠券</view>
        <view v-if="couponBuyRequested" class="pending-review">
          <view v-if="couponBuyError" class="error">{{ couponBuyError }}</view>
          <view v-else-if="couponBuyPending" class="muted">正在核对原商品、优惠券和最新报价，完成前不能提交。</view>
          <view class="choices">
            <button size="mini" :disabled="!canDeclineCouponBuy" @tap="declineCouponBuy">不用原优惠券，重新报价</button>
            <button v-if="couponBuyProductId" size="mini" :disabled="locked" @tap="reviewCouponBuy">返回原商品核对</button>
          </view>
        </view>
        <view class="choices">
          <button size="mini" :disabled="locked || coupons.loading" @tap="selectCoupon(0)">不使用优惠券</button>
          <button size="mini" :disabled="locked || coupons.loading" @tap="loadCoupons(false)">刷新优惠券</button>
        </view>
        <view v-if="coupons.loading" class="muted">正在查找适用优惠券…</view>
        <view v-if="coupons.error" class="error">{{ coupons.error }}<button size="mini" :disabled="locked || coupons.loading" @tap="loadCoupons(coupons.nextCursor !== null)">重试加载优惠券</button></view>
        <button v-for="coupon in coupons.list" :key="coupon.id" class="coupon-card" :class="{ active: couponId === coupon.id }" :disabled="locked || coupons.loading" @tap="selectCoupon(coupon.id)">
          <view class="coupon-head"><text class="price">{{ coupon.benefit }}</text><text>{{ coupon.title }}</text><text v-if="couponId === coupon.id">✓</text></view>
          <view class="muted">满 {{ coupon.minimum }} 可用 · {{ coupon.scope }}</view>
          <view class="muted">{{ coupon.validity }}</view>
          <view>适用商品 ¥{{ coupon.eligibleSubtotal }} · 预计抵扣 ¥{{ coupon.estimatedDiscount }}</view>
        </button>
        <view v-if="!coupons.loading && !coupons.error && !coupons.list.length" class="muted">{{ coupons.nextCursor !== null ? '本页暂无适用优惠券，可继续查找。' : '当前订单暂无适用优惠券，可能受首单优惠或适用范围限制。' }}</view>
        <button v-if="coupons.nextCursor !== null" size="mini" :disabled="locked || coupons.loading" @tap="loadCoupons(true)">继续查找可用优惠券</button>
        <view v-if="couponId && ready && quote.result?.prices.couponDiscount === '0.00'" class="muted">所选券本次未产生抵扣，可取消或重选。</view>
      </view>
      <CheckoutInvoicePicker v-if="!pending && !loading && !error" :state="invoiceState" :disabled="locked || submitting" @select="invoiceFlow.select" @refresh="invoiceFlow.load" @next="invoiceFlow.next" @back="invoiceFlow.back" @manage="manageInvoices" />
    <SystemFormFields :key="formRevision" v-model="customForm" :title="formName" :disabled="formLocked" @pending="uploads = $event" />
      <view v-if="formValidation || uploads" class="section error">{{ uploads ? '图片上传中，完成前不能提交。' : formValidation }}</view>
      <view class="section">
        <view class="heading">费用明细</view>
        <view v-if="quote.loading">正在获取最新报价，完成前不能提交…</view>
        <view v-if="quote.error" class="error">{{ quote.error }}<button size="mini" :disabled="locked" @tap="refreshQuote(true)">重新获取报价</button></view>
        <template v-if="ready && quote.result">
          <view class="price-row"><text>{{ activity.type === 7 ? '新人专享价' : '商品金额' }}</text><text>¥{{ activity.type === 7 ? quote.result.prices.goodsPayable : quote.result.prices.subtotal }}</text></view>
          <view class="price-row"><text>会员优惠</text><text>-¥{{ quote.result.prices.memberDiscount }}</text></view>
          <view v-if="quote.result.prices.promotionDiscount !== '0.00'" class="price-row"><text>活动优惠</text><text>-¥{{ quote.result.prices.promotionDiscount }}</text></view>
          <view class="price-row"><text>商品小计</text><text>¥{{ quote.result.prices.goodsPayable }}</text></view>
          <view class="price-row"><text>首单优惠</text><text>-¥{{ quote.result.prices.firstOrderDiscount }}</text></view>
          <view class="price-row"><text>优惠券</text><text>-¥{{ quote.result.prices.couponDiscount }}</text></view>
          <view class="price-row"><text>积分抵扣（{{ quote.result.prices.usedIntegral }}积分）</text><text>-¥{{ quote.result.prices.integralDiscount }}</text></view>
          <view v-if="activity.type === 4" class="price-row"><text>兑换所需积分</text><text>{{ quote.result.prices.requiredIntegral }} 积分</text></view>
          <view class="price-row"><text>运费</text><text>¥{{ quote.result.prices.postage }}</text></view>
          <view class="price-row"><text>运费优惠</text><text>-¥{{ quote.result.prices.postageDiscount }}</text></view>
          <view class="price-row price"><text>应付金额</text><text>¥{{ quote.result.prices.payable }}</text></view>
        </template>
      </view>
      <view class="section"><textarea v-model="mark" :disabled="locked" :maxlength="200" placeholder="订单备注（选填）" /><view class="muted">提交仅创建订单。请在订单详情确认金额后选择支付方式。</view></view>
    </template>
    <view v-if="submissionError" class="section error">{{ submissionError }}</view>
    <view class="submit-bar">
      <text class="price">{{ pending ? '确认原订单结果' : ready ? `${activity.type === 4 ? quote.result?.prices.requiredIntegral + '积分 + ' : '合计 '}¥${quote.result?.prices.payable}` : '待报价' }}</text>
      <button class="submit-btn" :disabled="!canSubmit" :loading="submitting" @tap="submit">{{ pending?.orderId ? '查看订单' : pending ? '重试确认订单' : '提交订单' }}</button>
    </view>
  </view>
  <DiySuspendedNavigation />
  </ThemePage>
</template>

<script setup lang="ts">
import CheckoutInvoicePicker from '@/components/CheckoutInvoicePicker.vue';
import ThemePage from '@/components/ThemePage.vue';
import SystemFormFields from "@/components/SystemFormFields.vue";
import { ref } from 'vue';
import { onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { useCheckout } from "@/composables/useCheckout";
import { useAuthStore } from '@/stores/auth';
import { cartPromotionSummary } from '../../../../common/cartPrice';
// Route parameters are validated by useCheckout.onLoad, not DOM attributes.
defineOptions({ inheritAttrs: false });
const { invoiceState, invoiceFlow, loading, error, load, locked, formLocked, items, displayItems, addresses, stores, addressId, storeId, shippingType, setShipping, selectPickupStore, pickupDiscovery, contact, mark,
  allowedShippingTypes, requiresAddress, shippingLoading,
  customForm, formName, formRevision, formValidation, uploads, activity, integralEligible, useIntegral, quote, ready, deliveryError, refreshQuote,
  coupons, couponId, couponScope, selectCoupon, loadCoupons, couponBuyRequested, couponBuyPending, couponBuyError, canDeclineCouponBuy, declineCouponBuy, reviewCouponBuy, couponBuyProductId,
  pending, submissionError, submitting, canSubmit, submit } = useCheckout();
const { displayStores: displayPickupStores } = pickupDiscovery;
const auth = useAuthStore();
const reviewingOrders = ref(false);
let reviewGeneration = 0;
function promotionSummary(id: number): string {
  const item = quote.value.result?.items.find(row => row.id === id);
  return item ? cartPromotionSummary(item) : '';
}
function manageInvoices() { if (!locked.value) uni.navigateTo({ url: '/pages/user/invoice' }); }
function addAddress() { if (!locked.value) uni.navigateTo({ url: "/pages/user/address" }); }
function integralChange(event: Event) { if (!locked.value) useIntegral.value = (event as unknown as { detail: { value: boolean } }).detail.value === true; }
function reviewOrders() {
  const intent = pending.value;
  if (!intent || intent.orderId || !canSubmit.value || reviewingOrders.value) return;
  const owner = { uid: auth.uid, sessionVersion: auth.sessionVersion };
  const attempt = ++reviewGeneration;
  reviewingOrders.value = true;
  const fail = () => {
    if (attempt !== reviewGeneration || !reviewingOrders.value) return;
    reviewingOrders.value = false;
    if (canSubmit.value && pending.value === intent && auth.uid === owner.uid && auth.sessionVersion === owner.sessionVersion) {
      submissionError.value = '订单列表暂无法打开；原下单记录已保留，请稍后重试。';
    }
  };
  try { uni.navigateTo({ url: '/pages/order/list', fail }); }
  catch { fail(); }
}
function resetOrderReview() { reviewGeneration++; reviewingOrders.value = false; }
onShow(resetOrderReview);
onHide(resetOrderReview);
onUnload(resetOrderReview);
</script>

<style scoped>
.confirm-page { padding: 20rpx 20rpx 180rpx; font-size: 28rpx; overflow-wrap: anywhere; }
.section { background: #fff; border-radius: 12rpx; padding: 24rpx; margin-bottom: 20rpx; }
.heading { font-size: 30rpx; font-weight: 600; margin-bottom: 18rpx; }
.muted { color: #777; font-size: 24rpx; margin-top: 10rpx; line-height: 1.6; }
.error { color: #b72a1d; line-height: 1.7; }
.pending { border: 2rpx solid #f0b384; }
.choices { display: flex; flex-wrap: wrap; gap: 14rpx; margin: 14rpx 0; }
.choices button { margin: 0; }
button { font-size: 26rpx; white-space: normal; }
.active { color: var(--view-theme, #e93323); background: var(--view-minorColorT, rgba(233, 51, 35, 0.1)); border: 2rpx solid var(--view-theme, #e93323); }
.address, .coupon-card { width: 100%; text-align: left; padding: 18rpx; line-height: 1.6; margin-bottom: 16rpx; }
.pickup-discovery { margin: 14rpx 0 20rpx; padding: 16rpx; border: 1px solid #e9e4dc; border-radius: 10rpx; }
.pickup-distance { color: #8c4929; font-size: 24rpx; margin-top: 8rpx; }
.pickup-map { display: flex; flex-wrap: wrap; align-items: center; gap: 12rpx; }
.pickup-map button { margin: 0; }
.coupon-head { display: flex; flex-wrap: wrap; gap: 16rpx; align-items: baseline; }
input { border: 1rpx solid #ddd; border-radius: 8rpx; padding: 18rpx; margin-top: 18rpx; }
textarea { box-sizing: border-box; width: 100%; min-height: 100rpx; font-size: 28rpx; }
.cart-line { display: flex; gap: 20rpx; padding: 18rpx 0; }
.cart-image { width: 120rpx; height: 120rpx; border-radius: 8rpx; flex-shrink: 0; }
.cart-info { flex: 1; min-width: 0; }
.gift-panel { margin: 20rpx 0; padding: 20rpx; border: 2rpx solid #e7dac1; border-radius: 12rpx; background: #fffaf0; }
.gift-panel .heading { margin-bottom: 0; }
.gift-line { margin-top: 14rpx; line-height: 1.6; }
.price { color: var(--view-priceColor, #e93323); font-weight: 600; }
.price-row, .integral-option { display: flex; justify-content: space-between; align-items: center; gap: 16rpx; padding: 10rpx 0; }
.price-row > text:last-child { flex-shrink: 0; }
.submit-bar { position: fixed; left: 0; right: 0; bottom: 0; background: #fff; box-shadow: 0 -2rpx 10rpx #0001; padding: 20rpx 24rpx calc(20rpx + env(safe-area-inset-bottom)); display: flex; align-items: center; justify-content: space-between; gap: 16rpx; z-index: 5; }
.submit-btn { background: var(--view-theme, #e93323); color: white; margin: 0; border-radius: 40rpx; font-size: 28rpx; }
.submit-btn[disabled] { background: #eee; color: #999; }
</style>
