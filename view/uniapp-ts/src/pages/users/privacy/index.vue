<template>
  <ThemePage>
    <view class="legal-content-entry-page">
      <view class="legal-content-entry-heading">协议详情</view>
      <view v-if="status === 'invalid'" class="legal-content-entry-error" role="alert">协议详情入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="legal-content-entry-state" role="status">登录状态待核对，请重新进入</view>
        <template v-else>
          <view class="legal-content-entry-state">打开所选公开协议，访客也可查看。此入口仅供阅读，不代表同意协议或注销账户。</view>
        </template>
        <view v-if="error" class="legal-content-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'legal-content-entry-' + action.id" :disabled="navigating"
          :data-legal-content-lease="action.lease" @tap="invokeLegacyLegalContentAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyLegalContentAction, useLegacyLegalContentEntry } from '@/composables/useLegacyLegalContentEntry';
const { status, mode, navigating, error, actions } = useLegacyLegalContentEntry();
</script>
<style scoped>
.legal-content-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.legal-content-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.legal-content-entry-state,.legal-content-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.legal-content-entry-error{color:#a72823}.legal-content-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.legal-content-entry-page button::after{border:0}.legal-content-entry-page button[disabled]{opacity:.6}
</style>
