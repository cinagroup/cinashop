<template>
  <ThemePage>
    <view class="wallet-bill-entry-page">
      <view class="wallet-bill-entry-heading">余额明细</view>
      <view v-if="status === 'invalid'" class="wallet-bill-entry-error" role="alert">余额明细入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="wallet-bill-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="wallet-bill-entry-state">登录后查看本人的余额明细</view>
        <template v-else>
          <view class="wallet-bill-entry-state">打开本人的余额明细。充值/入账包含全部历史钱包入账，不是单笔实付充值或退款详情。</view>
        </template>
        <view v-if="error" class="wallet-bill-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'wallet-bill-entry-' + action.id" :disabled="navigating"
          :data-wallet-bill-lease="action.lease" @tap="invokeLegacyWalletBillAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyWalletBillAction, useLegacyWalletBillEntry } from '@/composables/useLegacyWalletBillEntry';
const { status, mode, navigating, error, actions } = useLegacyWalletBillEntry();
</script>
<style scoped>
.wallet-bill-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.wallet-bill-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.wallet-bill-entry-state,.wallet-bill-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.wallet-bill-entry-error{color:#a72823}.wallet-bill-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.wallet-bill-entry-page button::after{border:0}.wallet-bill-entry-page button[disabled]{opacity:.6}
</style>
