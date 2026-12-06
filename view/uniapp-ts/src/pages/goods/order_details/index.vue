<template>
  <ThemePage>
    <view class="order-notice-page">
      <view class="order-notice-heading">订单通知</view>
      <view v-if="status === 'invalid'" class="order-notice-error" role="alert">订单通知链接无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="order-notice-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="order-notice-state">登录后查看自己的订单通知</view>
        <view v-else-if="loading" class="order-notice-state" role="status">正在核对当前账号的订单通知…</view>
        <view v-else-if="resolvedKind === 'order'" class="order-notice-state" role="status">已确认当前账号的商品订单</view>
        <view v-else-if="resolvedKind === 'membership'" class="order-notice-state" role="status">这是当前账号的会员通知。可查看全部消费记录，本页不提供单笔会员订单详情。</view>
        <view v-if="error" class="order-notice-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'order-notice-' + action.id" :disabled="navigating"
          :data-order-notice-lease="action.lease" @tap="invokeOrderNoticeAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeOrderNoticeAction, useOrderNoticeReference } from '@/composables/useOrderNoticeReference';
const { status, mode, loading, error, resolvedKind, navigating, actions } = useOrderNoticeReference();
</script>
<style scoped>
.order-notice-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.order-notice-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.order-notice-state,.order-notice-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.order-notice-error{color:#a72823}.order-notice-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.order-notice-page button::after{border:0}.order-notice-page button[disabled]{opacity:.6}
</style>
