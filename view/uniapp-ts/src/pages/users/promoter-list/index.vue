<template>
  <ThemePage>
    <view class="promoter-people-entry-page">
      <view class="promoter-people-entry-heading">我的推广</view>
      <view v-if="status === 'invalid'" class="promoter-people-entry-error" role="alert">我的推广入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="promoter-people-entry-state" role="status">登录状态待核对，请重新进入</view>
        <view v-else-if="mode === 'guest'" class="promoter-people-entry-state">登录后查看本人的推广人员</view>
        <template v-else>
          <view class="promoter-people-entry-state">打开本人的推广人员报告。此入口仅供查看，不绑定推广关系，不更改人员、权限或账户。</view>
        </template>
        <view v-if="error" class="promoter-people-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'promoter-people-entry-' + action.id" :disabled="navigating"
          :data-promoter-people-lease="action.lease" @tap="invokeLegacyPromoterPeopleAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyPromoterPeopleAction, useLegacyPromoterPeopleEntry } from '@/composables/useLegacyPromoterPeopleEntry';
const { status, mode, navigating, error, actions } = useLegacyPromoterPeopleEntry();
</script>
<style scoped>
.promoter-people-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.promoter-people-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.promoter-people-entry-state,.promoter-people-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.promoter-people-entry-error{color:#a72823}.promoter-people-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.promoter-people-entry-page button::after{border:0}.promoter-people-entry-page button[disabled]{opacity:.6}
</style>
