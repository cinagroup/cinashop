<template>
  <ThemePage>
    <view class="promoter-orders-entry-page">
      <view class="promoter-orders-entry-heading">分销订单</view>
      <view v-if="status === 'invalid'" class="promoter-orders-entry-error" role="alert">分销订单入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="promoter-orders-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="promoter-orders-entry-state">登录后查看本人的分销订单</view>
        <template v-else>
          <view class="promoter-orders-entry-state">打开本人的分销订单报告。此入口仅供查看，不发起订单、退款或支付，不更改交易。</view>
        </template>
        <view v-if="error" class="promoter-orders-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'promoter-orders-entry-' + action.id" :disabled="navigating"
          :data-promoter-orders-lease="action.lease" @tap="invokeLegacyPromoterOrdersAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyPromoterOrdersAction, useLegacyPromoterOrdersEntry } from '@/composables/useLegacyPromoterOrdersEntry';
const { status, mode, navigating, error, actions } = useLegacyPromoterOrdersEntry();
</script>
<style scoped>
.promoter-orders-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.promoter-orders-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.promoter-orders-entry-state,.promoter-orders-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.promoter-orders-entry-error{color:#a72823}.promoter-orders-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.promoter-orders-entry-page button::after{border:0}.promoter-orders-entry-page button[disabled]{opacity:.6}
</style>
