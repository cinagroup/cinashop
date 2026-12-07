<template>
  <ThemePage>
    <view class="news-list-entry-page">
      <view class="news-list-entry-heading">品牌资讯</view>
      <view v-if="status === 'invalid'" class="news-list-entry-error" role="alert">品牌资讯入口无效</view>
      <template v-else-if="status === 'valid'">
        <view v-if="mode === 'blocked'" class="news-list-entry-state" role="status">当前身份待核对，请重新进入</view>
        <view v-else class="news-list-entry-state">打开现有公开品牌资讯列表，无需登录。此入口不读取资讯或修改数据。</view>
        <view v-if="error" class="news-list-entry-error" role="alert">{{ error }}</view>
        <button v-for="action in actions" :key="action.lease" :class="'news-list-entry-' + action.id" :disabled="navigating"
          :data-news-list-lease="action.lease" @tap="invokeLegacyNewsListAction(action.lease,action.run,$event)">{{ action.label }}</button>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { invokeLegacyNewsListAction, useLegacyNewsListEntry } from '@/composables/useLegacyNewsListEntry';
const { status, mode, navigating, error, actions } = useLegacyNewsListEntry();
</script>
<style scoped>
.news-list-entry-page{box-sizing:border-box;min-height:100vh;padding:40rpx 28rpx;background:#f6f6f6;color:#282828}
.news-list-entry-heading{font-size:36rpx;font-weight:600;margin-bottom:30rpx}
.news-list-entry-state,.news-list-entry-error{background:#fff;padding:30rpx;border-radius:16rpx;font-size:28rpx;line-height:1.6;margin:18rpx 0}
.news-list-entry-error{color:#a72823}.news-list-entry-page button{margin:28rpx auto 0;background:var(--view-theme,#b4382a);color:#fff;border-radius:18rpx;padding:14rpx 32rpx;font-size:28rpx;line-height:1.5}
.news-list-entry-page button::after{border:0}.news-list-entry-page button[disabled]{opacity:.6}
</style>
