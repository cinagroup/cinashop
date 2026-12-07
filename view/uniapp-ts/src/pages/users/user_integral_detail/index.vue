<template>
  <ThemePage>
    <view class="points-ledger-entry-page">
      <view class="points-ledger-entry-heading">积分明细</view>
      <view v-if="status === 'invalid'" class="points-ledger-entry-error" role="alert">积分明细入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="points-ledger-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="points-ledger-entry-state">登录后查看本人的积分明细</view>
        <template v-else>
          <view class="points-ledger-entry-state">打开本人的积分明细。此入口仅供查看，不发放积分，不涉及兑换、签到或支付。</view>
        </template>
        <view v-if="error" class="points-ledger-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'points-ledger-entry-' + action.id" :disabled="navigating"
          :data-points-ledger-lease="action.lease" @tap="invokeLegacyPointsLedgerAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyPointsLedgerAction, useLegacyPointsLedgerEntry } from '@/composables/useLegacyPointsLedgerEntry';
const { status, mode, navigating, error, actions } = useLegacyPointsLedgerEntry();
</script>
<style scoped>
.points-ledger-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.points-ledger-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.points-ledger-entry-state,.points-ledger-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.points-ledger-entry-error{color:#a72823}.points-ledger-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.points-ledger-entry-page button::after{border:0}.points-ledger-entry-page button[disabled]{opacity:.6}
</style>
