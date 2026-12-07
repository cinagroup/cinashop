<template>
  <ThemePage>
    <view class="sign-records-entry-page">
      <view class="sign-records-entry-heading">签到记录</view>
      <view v-if="status === 'invalid'" class="sign-records-entry-error" role="alert">签到记录入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="sign-records-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="sign-records-entry-state">登录后查看本人的签到记录</view>
        <template v-else>
          <view class="sign-records-entry-state">打开本人的签到记录。此入口仅供查看，不执行签到、不发放积分或经验，不变更提醒或支付。</view>
        </template>
        <view v-if="error" class="sign-records-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'sign-records-entry-' + action.id" :disabled="navigating"
          :data-sign-records-lease="action.lease" @tap="invokeLegacySignRecordsAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacySignRecordsAction, useLegacySignRecordsEntry } from '@/composables/useLegacySignRecordsEntry';
const { status, mode, navigating, error, actions } = useLegacySignRecordsEntry();
</script>
<style scoped>
.sign-records-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.sign-records-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.sign-records-entry-state,.sign-records-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.sign-records-entry-error{color:#a72823}.sign-records-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.sign-records-entry-page button::after{border:0}.sign-records-entry-page button[disabled]{opacity:.6}
</style>
