<template>
  <ThemePage>
    <view class="product-community">
      <view class="heading">商品晒单</view>
      <view class="notice">仅显示与当前商品关联的公开内容</view>
      <view v-if="routeInvalid" class="error" role="alert">商品晒单链接无效</view>
      <template v-for="item in header ? [header] : []" :key="item.lease">
        <view class="product-community-header">
          <image v-if="item.image" :key="item.imageKey" class="product-community-header-image" :src="item.image" mode="aspectFill"
            :aria-label="item.title" :data-community-lease="item.lease" @error="invoke(item.lease,item.imageError,$event)" />
          <view v-else class="product-community-header-placeholder">商品图片暂不可用</view>
          <text class="product-community-title">{{ item.title }}</text>
        </view>
      </template>
      <view v-if="loaded && !header" class="notice product-community-header-unavailable">商品公开资料暂不可用</view>
      <view v-if="loading && !loaded" role="status" class="notice">正在读取商品晒单…</view>
      <view v-if="error" class="error" role="alert">
        <text>{{ error }}</text>
        <text v-if="loaded && !changed">已显示上次读取的晒单</text>
        <button v-for="action in actions" :key="action.lease" class="product-community-retry" :disabled="loading || navigating"
          :data-community-lease="action.lease" @tap="invoke(action.lease,action.retry,$event)">重试晒单</button>
      </view>
      <view v-for="post in list" :key="post.lease" class="post">
        <image v-if="post.image" :key="post.imageKey" class="product-community-post-image" :src="post.image" mode="aspectFill"
          :aria-label="post.title || '晒单图片'" :data-community-lease="post.lease" @error="invoke(post.lease,post.imageError,$event)" />
        <view v-else class="product-community-post-placeholder">图片暂不可用</view>
        <view class="post-copy">
          <text class="product-community-post-title">{{ post.title || '商品晒单' }}</text>
          <button class="product-community-open" :disabled="navigating" :data-community-lease="post.lease" @tap="invoke(post.lease,post.open,$event)">{{ post.contentType === 2 ? '查看视频 ›' : '查看图文 ›' }}</button>
        </view>
      </view>
      <view v-if="loaded && !list.length" class="notice">当前商品暂无晒单</view>
      <view v-if="loaded && !error" class="pagination">
        <text>已显示 {{ list.length }} / {{ count }} 条</text>
        <text v-if="loading" role="status">正在加载更多晒单…</text>
        <template v-for="action in actions" :key="action.lease">
          <button v-if="hasMore" class="product-community-more" :disabled="loading || navigating" :data-community-lease="action.lease"
            @tap="invoke(action.lease,action.more,$event)">加载更多晒单</button>
          <button class="product-community-refresh" :disabled="loading || navigating" :data-community-lease="action.lease"
            @tap="invoke(action.lease,action.refresh,$event)">重新读取晒单</button>
        </template>
        <text v-if="capped">晒单已达到本次读取上限</text>
        <text v-else-if="!hasMore && list.length">没有更多晒单了</text>
      </view>
    </view>
    <DiySuspendedNavigation/>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { useProductCommunityOverview } from '@/composables/useProductCommunityOverview';
const { header, list, count, loading, loaded, changed, error, routeInvalid, navigating, hasMore, capped, actions } = useProductCommunityOverview();
function invoke(lease: string, action: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { communityLease?: unknown } } } | null)?.currentTarget?.dataset?.communityLease;
  if (provided === undefined || provided === lease) action();
}
</script>
<style scoped>
.product-community{padding:24rpx 24rpx calc(60rpx + env(safe-area-inset-bottom))}.heading{font-size:34rpx;font-weight:600}.notice{font-size:25rpx;color:#777;padding:20rpx 0}
.product-community-header{display:flex;align-items:center;gap:20rpx;background:#fff;border-radius:16rpx;padding:20rpx;margin:8rpx 0}
.product-community-header-image,.product-community-header-placeholder,.product-community-post-image,.product-community-post-placeholder{display:block;width:180rpx;height:180rpx;flex-shrink:0;background:#eee;border-radius:12rpx}
.product-community-header-placeholder,.product-community-post-placeholder{display:flex;align-items:center;justify-content:center;font-size:23rpx;text-align:center;color:#777}
.product-community-title{font-size:30rpx;font-weight:600;overflow-wrap:anywhere;min-width:0;flex:1}
.error{color:#a72823;padding:20rpx;background:#fff0ed;display:flex;flex-direction:column;gap:12rpx}
.post{background:#fff;border-radius:16rpx;padding:20rpx;margin:18rpx 0;display:flex;gap:20rpx}
.post-copy{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;overflow-wrap:anywhere}
.product-community-post-title{font-size:28rpx;color:#333}.pagination{display:flex;flex-direction:column;align-items:center;gap:16rpx;font-size:24rpx;padding:16rpx}
.product-community-open,.product-community-retry,.product-community-more,.product-community-refresh{margin:0;padding:12rpx 20rpx;background:#fff;color:var(--view-theme,#b4382a);border:1rpx solid #efd9d2;border-radius:18rpx;font-size:24rpx;line-height:1.5}
</style>
