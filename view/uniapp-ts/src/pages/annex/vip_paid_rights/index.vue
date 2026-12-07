<template>
  <ThemePage>
    <view class="paid-membership-rights-entry-page">
      <view class="paid-membership-rights-entry-heading">会员权益</view>
      <view v-if="status === 'invalid'" class="paid-membership-rights-entry-error" role="alert">会员权益入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="paid-membership-rights-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="paid-membership-rights-entry-state">登录后查看会员权益说明</view>
        <template v-else>
          <view class="paid-membership-rights-entry-state">打开现有会员权益说明。此入口仅供查看，不授予权益，不涉及开通、激活或支付。</view>
        </template>
        <view v-if="error" class="paid-membership-rights-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'paid-membership-rights-entry-' + action.id" :disabled="navigating"
          :data-paid-membership-rights-lease="action.lease" @tap="invokeLegacyPaidMembershipRightsAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyPaidMembershipRightsAction, useLegacyPaidMembershipRightsEntry } from '@/composables/useLegacyPaidMembershipRightsEntry';
const { status, mode, navigating, error, actions } = useLegacyPaidMembershipRightsEntry();
</script>
<style scoped>
.paid-membership-rights-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.paid-membership-rights-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.paid-membership-rights-entry-state,.paid-membership-rights-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.paid-membership-rights-entry-error{color:#a72823}.paid-membership-rights-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.paid-membership-rights-entry-page button::after{border:0}.paid-membership-rights-entry-page button[disabled]{opacity:.6}
</style>
