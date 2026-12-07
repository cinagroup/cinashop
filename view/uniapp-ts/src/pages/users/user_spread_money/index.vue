<template>
  <ThemePage>
    <view class="distribution-ledger-entry-page">
      <view class="distribution-ledger-entry-heading">{{ heading }}</view>
      <view v-if="status === 'invalid'" class="distribution-ledger-entry-error" role="alert">分销流水入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="distribution-ledger-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="distribution-ledger-entry-state">登录后查看本人的分销流水</view>
        <template v-else>
          <view class="distribution-ledger-entry-state">打开本人的{{ heading }}。此入口仅供查看，不发起提现、转账、退款或支付，不变更账户资金。</view>
        </template>
        <view v-if="error" class="distribution-ledger-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'distribution-ledger-entry-' + action.id" :disabled="navigating"
          :data-distribution-ledger-lease="action.lease" @tap="invokeLegacyDistributionLedgerAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyDistributionLedgerAction, useLegacyDistributionLedgerEntry } from '@/composables/useLegacyDistributionLedgerEntry';
const { status, mode, navigating, error, actions, heading } = useLegacyDistributionLedgerEntry();
</script>
<style scoped>
.distribution-ledger-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.distribution-ledger-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.distribution-ledger-entry-state,.distribution-ledger-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.distribution-ledger-entry-error{color:#a72823}.distribution-ledger-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.distribution-ledger-entry-page button::after{border:0}.distribution-ledger-entry-page button[disabled]{opacity:.6}
</style>
