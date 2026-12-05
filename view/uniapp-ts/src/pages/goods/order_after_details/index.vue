<template>
  <ThemePage>
    <view class="refund-notice-page">
      <view class="refund-notice-heading">退款详情</view>
      <view v-if="status === 'invalid'" class="refund-notice-error" role="alert">退款链接无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="refund-notice-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="refund-notice-state">登录后查看自己的退款记录</view>
        <view v-else-if="loading" class="refund-notice-state" role="status">正在核对当前账号的退款记录…</view>
        <view v-else-if="resolved" class="refund-notice-state" role="status">已确认当前账号的退款记录</view>
        <view v-if="error" class="refund-notice-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'refund-notice-' + action.id" :disabled="navigating"
          :data-refund-notice-lease="action.lease" @tap="invokeRefundNoticeAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeRefundNoticeAction, useRefundNoticeReference } from '@/composables/useRefundNoticeReference';
const { status, mode, loading, error, resolved, navigating, actions } = useRefundNoticeReference();
</script>
<style scoped>
.refund-notice-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.refund-notice-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.refund-notice-state,.refund-notice-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.refund-notice-error{color:#a72823}.refund-notice-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.refund-notice-page button::after{border:0}.refund-notice-page button[disabled]{opacity:.6}
</style>
