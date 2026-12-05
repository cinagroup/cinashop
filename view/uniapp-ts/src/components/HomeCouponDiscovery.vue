<template>
  <view class="coupon-discovery-mask" @tap="emit('close')">
    <view class="coupon-discovery-dialog" role="dialog" aria-modal="true" :aria-label="heading" tabindex="0" @keydown.esc.stop.prevent="emit('close')" @tap.stop>
      <view class="coupon-discovery-heading">
        <text class="coupon-discovery-kicker">优惠发现</text>
        <text class="coupon-discovery-title">{{ heading }}</text>
        <text class="coupon-discovery-count">发现 {{ presentation.count }} 张优惠券</text>
        <text class="coupon-discovery-note">前往领券中心查看领取条件，是否可领取以领券中心为准。</text>
      </view>
      <scroll-view scroll-y class="coupon-discovery-list">
        <view v-for="card in presentation.cards" :key="card.id" class="coupon-discovery-card">
          <view class="coupon-discovery-benefit">
            <text>{{ card.benefit }}</text><text>{{ card.threshold }}</text>
          </view>
          <view class="coupon-discovery-copy">
            <text class="coupon-discovery-name">{{ card.title }}</text>
            <text class="coupon-discovery-validity">{{ card.validity }}</text>
          </view>
        </view>
        <text v-if="presentation.count > presentation.cards.length" class="coupon-discovery-more">其余优惠券请到领券中心查看。</text>
      </scroll-view>
      <view class="coupon-discovery-actions">
        <button class="coupon-discovery-browse" @tap="emit('browse')">前往领券中心</button>
        <button class="coupon-discovery-dismiss" @tap="emit('close')">稍后查看</button>
      </view>
    </view>
  </view>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import type { HomeCouponPresentation } from '@/composables/useHomeCouponDiscovery';
const props = defineProps<{ presentation: HomeCouponPresentation }>();
const emit = defineEmits<{ close: []; browse: [] }>();
const heading = computed(() => props.presentation.kind === 'daily' ? '今日新增优惠券' : '新人优惠券');
</script>
<style scoped>
.coupon-discovery-mask { position: fixed; inset: 0; z-index: 9998; background: rgba(0,0,0,.58); display: flex; align-items: center; justify-content: center; padding: 32rpx; box-sizing: border-box; }
.coupon-discovery-dialog { width: 620rpx; max-width: 100%; max-height: 88vh; border-radius: 24rpx; padding: 30rpx; box-sizing: border-box; background: #fff8f5; display: flex; flex-direction: column; overflow: hidden; }
.coupon-discovery-heading { display: flex; flex-direction: column; align-items: center; gap: 8rpx; text-align: center; }
.coupon-discovery-kicker { font-size: 22rpx; letter-spacing: 3rpx; color: #9c4d3e; }
.coupon-discovery-title { font-size: 38rpx; font-weight: 700; color: #2a221f; }
.coupon-discovery-count { font-size: 28rpx; font-weight: 600; color: #9c3a2d; }
.coupon-discovery-note, .coupon-discovery-more { font-size: 23rpx; color: #6d615e; line-height: 1.5; }
.coupon-discovery-list { max-height: 46vh; margin-top: 20rpx; min-height: 0; }
.coupon-discovery-card { background: white; display: flex; align-items: center; border-radius: 14rpx; margin-bottom: 12rpx; overflow: hidden; border: 1px solid #f3e0da; min-height: 112rpx; }
.coupon-discovery-benefit { width: 42%; min-width: 0; color: #a63a2e; padding: 16rpx 8rpx; box-sizing: border-box; display: flex; flex-direction: column; gap: 6rpx; text-align: center; border-right: 1px dashed #e8bdb0; overflow-wrap: anywhere; }
.coupon-discovery-benefit text:first-child { font-weight: 700; font-size: 34rpx; line-height: 1.2; }
.coupon-discovery-benefit text:last-child { font-size: 21rpx; }
.coupon-discovery-copy { flex: 1; min-width: 0; padding: 14rpx; display: flex; flex-direction: column; gap: 8rpx; overflow-wrap: anywhere; }
.coupon-discovery-name { font-size: 27rpx; font-weight: 600; color: #2a221f; }
.coupon-discovery-validity { font-size: 23rpx; color: #6d615e; line-height: 1.4; }
.coupon-discovery-actions { display: flex; flex-direction: column; gap: 12rpx; margin-top: 18rpx; }
.coupon-discovery-actions button { width: 100%; border-radius: 32rpx; margin: 0; font-size: 28rpx; min-height: 74rpx; }
.coupon-discovery-browse { background: #a63a2e; color: white; }
.coupon-discovery-dismiss { color: #5f5753; background: transparent; }
.coupon-discovery-actions button::after { border: 0; }
</style>
