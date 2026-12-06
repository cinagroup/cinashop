<template>
  <ThemePage>
    <view class="growth-records-entry-page">
      <view class="growth-records-entry-heading">成长值记录</view>
      <view v-if="status === 'invalid'" class="growth-records-entry-error" role="alert">成长值记录入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="growth-records-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="growth-records-entry-state">登录后查看本人的成长值记录</view>
        <template v-else>
          <view class="growth-records-entry-state">打开本人的成长值流水。此入口不修改等级或成长值，不涉及会员激活和奖励领取。</view>
        </template>
        <view v-if="error" class="growth-records-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'growth-records-entry-' + action.id" :disabled="navigating"
          :data-growth-records-lease="action.lease" @tap="invokeLegacyGrowthRecordsAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyGrowthRecordsAction, useLegacyGrowthRecordsEntry } from '@/composables/useLegacyGrowthRecordsEntry';
const { status, mode, navigating, error, actions } = useLegacyGrowthRecordsEntry();
</script>
<style scoped>
.growth-records-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.growth-records-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.growth-records-entry-state,.growth-records-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.growth-records-entry-error{color:#a72823}.growth-records-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.growth-records-entry-page button::after{border:0}.growth-records-entry-page button[disabled]{opacity:.6}
</style>
