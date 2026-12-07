<template>
  <ThemePage>
    <view class="refund-list-entry-page">
      <view class="refund-list-entry-heading">退款记录</view>
      <view v-if="status === 'invalid'" class="refund-list-entry-error" role="alert">退款记录入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="refund-list-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="refund-list-entry-state">登录后查看本人的退款记录</view>
        <template v-else>
          <view class="refund-list-entry-state">打开本人的退款记录。此入口仅供查看，不发起退款、取消、退货或支付。</view>
        </template>
        <view v-if="error" class="refund-list-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'refund-list-entry-' + action.id" :disabled="navigating"
          :data-refund-list-lease="action.lease" @tap="invokeLegacyRefundListAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyRefundListAction, useLegacyRefundListEntry } from '@/composables/useLegacyRefundListEntry';
const { status, mode, navigating, error, actions } = useLegacyRefundListEntry();
</script>
<style scoped>
.refund-list-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.refund-list-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.refund-list-entry-state,.refund-list-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.refund-list-entry-error{color:#a72823}.refund-list-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.refund-list-entry-page button::after{border:0}.refund-list-entry-page button[disabled]{opacity:.6}
</style>
