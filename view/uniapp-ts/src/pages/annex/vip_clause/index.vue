<template>
  <ThemePage>
    <view class="member-clause-entry-page">
      <view class="member-clause-entry-heading">会员协议</view>
      <view v-if="status === 'invalid'" class="member-clause-entry-error" role="alert">会员协议入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="member-clause-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="member-clause-entry-state">登录后查看会员协议</view>
        <template v-else>
          <view class="member-clause-entry-state">打开会员协议阅读页。此入口仅供查看，不提交同意、开通会员或支付。</view>
        </template>
        <view v-if="error" class="member-clause-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'member-clause-entry-' + action.id" :disabled="navigating"
          :data-member-clause-lease="action.lease" @tap="invokeLegacyMemberClauseAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyMemberClauseAction, useLegacyMemberClauseEntry } from '@/composables/useLegacyMemberClauseEntry';
const { status, mode, navigating, error, actions } = useLegacyMemberClauseEntry();
</script>
<style scoped>
.member-clause-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.member-clause-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.member-clause-entry-state,.member-clause-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.member-clause-entry-error{color:#a72823}.member-clause-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.member-clause-entry-page button::after{border:0}.member-clause-entry-page button[disabled]{opacity:.6}
</style>
