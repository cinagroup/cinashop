<template>
  <ThemePage>
    <view class="agent-explanation-entry-page">
      <view class="agent-explanation-entry-heading">分销说明</view>
      <view v-if="status === 'invalid'" class="agent-explanation-entry-error" role="alert">分销说明入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="agent-explanation-entry-state" role="status">登录状态待核对，请重新进入</view>
        <template v-else>
          <view class="agent-explanation-entry-state">打开公开分销说明阅读页，访客也可查看。此入口不申请成为分销员，不涉及付款或提现。</view>
        </template>
        <view v-if="error" class="agent-explanation-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'agent-explanation-entry-' + action.id" :disabled="navigating"
          :data-agent-explanation-lease="action.lease" @tap="invokeLegacyAgentExplanationAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyAgentExplanationAction, useLegacyAgentExplanationEntry } from '@/composables/useLegacyAgentExplanationEntry';
const { status, mode, navigating, error, actions } = useLegacyAgentExplanationEntry();
</script>
<style scoped>
.agent-explanation-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.agent-explanation-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.agent-explanation-entry-state,.agent-explanation-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.agent-explanation-entry-error{color:#a72823}.agent-explanation-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.agent-explanation-entry-page button::after{border:0}.agent-explanation-entry-page button[disabled]{opacity:.6}
</style>
