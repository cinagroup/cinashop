<template>
  <ThemePage>
    <view class="commission-rank-entry-page">
      <view class="commission-rank-entry-heading">佣金排行</view>
      <view v-if="status === 'invalid'" class="commission-rank-entry-error" role="alert">佣金排行入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="commission-rank-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="commission-rank-entry-state">登录后查看佣金排行</view>
        <template v-else>
          <view class="commission-rank-entry-state">打开现有佣金排行。此入口仅供查看，不发起提现、转账、退款或支付。</view>
        </template>
        <view v-if="error" class="commission-rank-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'commission-rank-entry-' + action.id" :disabled="navigating"
          :data-commission-rank-lease="action.lease" @tap="invokeLegacyCommissionRankAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyCommissionRankAction, useLegacyCommissionRankEntry } from '@/composables/useLegacyCommissionRankEntry';
const { status, mode, navigating, error, actions } = useLegacyCommissionRankEntry();
</script>
<style scoped>
.commission-rank-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.commission-rank-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.commission-rank-entry-state,.commission-rank-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.commission-rank-entry-error{color:#a72823}.commission-rank-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.commission-rank-entry-page button::after{border:0}.commission-rank-entry-page button[disabled]{opacity:.6}
</style>
