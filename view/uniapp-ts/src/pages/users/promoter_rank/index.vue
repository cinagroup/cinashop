<template>
  <ThemePage>
    <view class="promoter-rank-entry-page">
      <view class="promoter-rank-entry-heading">推广人排行</view>
      <view v-if="status === 'invalid'" class="promoter-rank-entry-error" role="alert">推广人排行入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="promoter-rank-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="promoter-rank-entry-state">登录后查看推广人排行</view>
        <template v-else>
          <view class="promoter-rank-entry-state">打开现有推广人排行。此入口仅供查看，不修改推广关系，不授予权限或佣金。</view>
        </template>
        <view v-if="error" class="promoter-rank-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'promoter-rank-entry-' + action.id" :disabled="navigating"
          :data-promoter-rank-lease="action.lease" @tap="invokeLegacyPromoterRankAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyPromoterRankAction, useLegacyPromoterRankEntry } from '@/composables/useLegacyPromoterRankEntry';
const { status, mode, navigating, error, actions } = useLegacyPromoterRankEntry();
</script>
<style scoped>
.promoter-rank-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.promoter-rank-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.promoter-rank-entry-state,.promoter-rank-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.promoter-rank-entry-error{color:#a72823}.promoter-rank-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.promoter-rank-entry-page button::after{border:0}.promoter-rank-entry-page button[disabled]{opacity:.6}
</style>
