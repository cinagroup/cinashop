<template>
  <ThemePage>
    <view class="settings-page">
      <view class="settings-heading">账户设置</view>
      <view v-if="routeStatus === 'invalid'" class="settings-notice error" role="alert">账户设置链接无效</view>
      <template v-else-if="routeStatus === 'valid'">
        <view v-if="mode === 'blocked'" class="settings-notice" role="status">登录状态待核对，请重新进入设置</view>
        <view v-else-if="mode === 'guest'" class="settings-guest">
          <text class="settings-notice">登录后管理您的账户</text>
          <button v-for="action in actions" :key="action.lease" class="settings-login" :disabled="navigating"
            :data-settings-lease="action.lease" @tap="invokeAccountSettingsAction(action.lease,action.open,$event)">{{ action.label }}</button>
        </view>
        <view v-else class="settings-list">
          <button v-for="action in actions" :key="action.lease" class="settings-destination" :disabled="navigating"
            :aria-label="action.label" :data-settings-lease="action.lease" @tap="invokeAccountSettingsAction(action.lease,action.open,$event)">
            <text>{{ action.label }}</text><text class="settings-arrow" aria-hidden="true">›</text>
          </button>
        </view>
        <view v-if="error" class="settings-notice error" role="alert">{{ error }}</view>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeAccountSettingsAction, useAccountSettings } from '@/composables/useAccountSettings';
const { actions, mode, routeStatus, navigating, error } = useAccountSettings();
</script>
<style scoped>
.settings-page{padding:32rpx 28rpx calc(48rpx + env(safe-area-inset-bottom));min-height:100vh;box-sizing:border-box;background:#f5f5f5;color:#262626}
.settings-heading{font-size:36rpx;font-weight:600;margin:8rpx 0 30rpx}
.settings-list,.settings-guest{background:#fff;border-radius:20rpx;overflow:hidden}
.settings-destination{display:flex;align-items:center;justify-content:space-between;gap:20rpx;width:100%;margin:0;padding:24rpx 28rpx;font-size:30rpx;line-height:1.5;text-align:left;background:#fff;color:#333;border-radius:0;border-bottom:1rpx solid #eee}
.settings-destination:last-child{border-bottom:0}.settings-arrow{font-size:38rpx;color:#888}
.settings-guest{padding:36rpx 24rpx;text-align:center}.settings-notice{display:block;font-size:28rpx;line-height:1.6;color:#666;margin:20rpx 0}.settings-notice.error{color:#a72823}
.settings-login{margin:24rpx auto 0;padding:12rpx 40rpx;font-size:28rpx;line-height:1.5;color:#fff;background:var(--view-theme,#b4382a);border-radius:20rpx}
.settings-destination::after,.settings-login::after{border:0}.settings-page button[disabled]{opacity:.6}
</style>
