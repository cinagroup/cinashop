<template>
  <ThemePage>
    <view class="agreement-index-entry-page">
      <view class="agreement-index-entry-heading">用户协议</view>
      <view v-if="status === 'invalid'" class="agreement-index-entry-error" role="alert">用户协议入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="agreement-index-entry-state" role="status">登录状态待核对，请重新进入</view>
        <template v-else>
          <view class="agreement-index-entry-state">打开公开用户协议列表，访客也可查看。此入口仅供阅读，不代表同意协议或注销账户。</view>
        </template>
        <view v-if="error" class="agreement-index-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'agreement-index-entry-' + action.id" :disabled="navigating"
          :data-agreement-index-lease="action.lease" @tap="invokeLegacyAgreementIndexAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyAgreementIndexAction, useLegacyAgreementIndexEntry } from '@/composables/useLegacyAgreementIndexEntry';
const { status, mode, navigating, error, actions } = useLegacyAgreementIndexEntry();
</script>
<style scoped>
.agreement-index-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.agreement-index-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.agreement-index-entry-state,.agreement-index-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.agreement-index-entry-error{color:#a72823}.agreement-index-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.agreement-index-entry-page button::after{border:0}.agreement-index-entry-page button[disabled]{opacity:.6}
</style>
