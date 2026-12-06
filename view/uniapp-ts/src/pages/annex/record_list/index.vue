<template>
  <ThemePage>
    <view class="spending-records-entry-page">
      <view class="spending-records-entry-heading">消费记录</view>
      <view v-if="status === 'invalid'" class="spending-records-entry-error" role="alert">消费记录入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="spending-records-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="spending-records-entry-state">登录后查看本人的消费记录</view>
        <template v-else>
          <view class="spending-records-entry-state">打开本人的消费记录。此入口仅供查看，不发起支付或更改账户资金。</view>
        </template>
        <view v-if="error" class="spending-records-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'spending-records-entry-' + action.id" :disabled="navigating"
          :data-spending-records-lease="action.lease" @tap="invokeLegacySpendingRecordsAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacySpendingRecordsAction, useLegacySpendingRecordsEntry } from '@/composables/useLegacySpendingRecordsEntry';
const { status, mode, navigating, error, actions } = useLegacySpendingRecordsEntry();
</script>
<style scoped>
.spending-records-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.spending-records-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.spending-records-entry-state,.spending-records-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.spending-records-entry-error{color:#a72823}.spending-records-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.spending-records-entry-page button::after{border:0}.spending-records-entry-page button[disabled]{opacity:.6}
</style>
