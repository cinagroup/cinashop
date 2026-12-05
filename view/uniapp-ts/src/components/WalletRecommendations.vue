<template>
  <view class="wallet-recommendations">
    <view class="wallet-recommend-heading">
      <text class="wallet-recommend-title">为你推荐</text>
      <text class="wallet-recommend-note">商城公开热门商品 · 展示价格以商品详情为准</text>
    </view>
    <view v-if="loading && !loaded" class="wallet-recommend-state" role="status">正在读取推荐商品…</view>
    <view v-if="error" class="wallet-recommend-state wallet-recommend-error" role="alert">
      <text>{{ error }}</text><text v-if="loaded && !changed">已显示上次读取的商品</text>
      <button v-for="action in actions" :key="action.key" class="wallet-recommend-retry" :disabled="loading || navigating" :data-recommend-lease="action.key" @tap="invoke(action.key,action.retry,$event)">重试推荐</button>
    </view>
    <view v-if="loaded && !items.length" class="wallet-recommend-state">暂无推荐商品</view>
    <view v-if="items.length" class="wallet-recommend-grid">
      <view v-for="item in items" :key="item.key" class="wallet-recommend-card">
        <view class="wallet-recommend-picture">
          <image v-if="item.image" :key="item.imageKey" class="wallet-recommend-image" :src="item.image" mode="aspectFill" :aria-label="item.title" :data-recommend-lease="item.key"
            @load="invoke(item.key,item.imageLoad,$event)" @error="invoke(item.key,item.imageError,$event)" />
          <view v-else class="wallet-recommend-placeholder" aria-label="图片暂不可用">图片暂不可用</view>
          <image v-if="item.frame" :key="item.frame.imageKey" class="wallet-recommend-frame" :src="item.frame.image" mode="scaleToFill" aria-hidden="true"
            :data-recommend-lease="item.frame.lease" @error="invoke(item.frame.lease,item.frame.imageError,$event)" />
        </view>
        <view class="wallet-recommend-copy">
          <text v-if="item.brand" class="wallet-recommend-brand" :aria-label="'品牌：'+item.brand.name">{{ item.brand.name }}</text>
          <text class="wallet-recommend-product">{{ item.title }}</text>
          <view v-if="item.labels.length" class="wallet-recommend-labels" aria-label="商品标签">
            <template v-for="badge in item.labels" :key="badge.id">
              <image v-if="badge.image" :key="badge.imageKey" class="wallet-recommend-label-icon" :src="badge.image" mode="aspectFit" role="img" :aria-label="badge.name"
                :data-recommend-lease="badge.lease" @error="invoke(badge.lease,badge.imageError,$event)" />
              <text v-else class="wallet-recommend-label" :style="badge.textStyle ?? undefined">{{ badge.name }}</text>
            </template>
          </view>
          <text class="wallet-recommend-price">¥{{ item.price }}</text>
          <button v-if="item.canOpen" class="wallet-recommend-open" :disabled="navigating" :data-recommend-lease="item.key" @tap="invoke(item.key,item.open,$event)">{{ item.label }}</button>
          <text v-else class="wallet-recommend-unavailable">{{ item.label }}</text>
        </view>
      </view>
    </view>
    <view v-if="mediaExpired" class="wallet-recommend-state">部分推荐图片已过期，可重新读取推荐。</view>
    <view v-if="loaded && !error" class="wallet-recommend-controls">
      <view v-if="loading" class="wallet-recommend-state" role="status">正在加载更多推荐…</view>
      <template v-for="action in actions" :key="action.key">
        <button v-if="hasMore" class="wallet-recommend-more" :disabled="loading || navigating" :data-recommend-lease="action.key" @tap="invoke(action.key,action.more,$event)">加载更多推荐</button>
        <button class="wallet-recommend-refresh" :disabled="loading || navigating" :data-recommend-lease="action.key" @tap="invoke(action.key,action.refresh,$event)">重新读取推荐</button>
      </template>
      <text v-if="capped" class="wallet-recommend-state">推荐已达到本次读取上限</text>
      <text v-else-if="!hasMore && items.length" class="wallet-recommend-state">没有更多推荐了</text>
    </view>
  </view>
</template>
<script setup lang="ts">
import type { WalletRecommendationActions, WalletRecommendationItem } from '@/composables/useWalletRecommendations';
defineProps<{ items: WalletRecommendationItem[]; actions: WalletRecommendationActions[]; loaded: boolean; loading: boolean;
  error: string; changed: boolean; navigating: boolean; hasMore: boolean; capped: boolean; mediaExpired: boolean }>();
// Vue captures each item/action in its keyed loop; native hosts also carry
// that exact lease in their dataset. Reject a recycled event slot if its
// payload identifies an older page/card/control.
function invoke(lease: string, action: () => void, event: unknown) {
  const provided = (event as { currentTarget?: { dataset?: { recommendLease?: unknown } } } | null)?.currentTarget?.dataset?.recommendLease;
  if (provided === undefined || provided === lease) action();
}
</script>
<style scoped>
.wallet-recommendations{padding:28rpx 0;margin-top:8rpx;box-sizing:border-box}
.wallet-recommend-heading{display:flex;flex-direction:column;gap:8rpx;margin:0 6rpx 22rpx}
.wallet-recommend-title{font-size:34rpx;font-weight:600;color:#292929}.wallet-recommend-note{font-size:23rpx;color:#777;line-height:1.5}
.wallet-recommend-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16rpx}.wallet-recommend-card{min-width:0;border-radius:20rpx;background:#fff;overflow:hidden;display:flex;flex-direction:column}
.wallet-recommend-picture{position:relative;width:100%;height:300rpx;max-height:240px;background:#eee;overflow:hidden}
.wallet-recommend-image,.wallet-recommend-placeholder,.wallet-recommend-frame{display:block;width:100%;height:100%}
.wallet-recommend-frame{position:absolute;inset:0;pointer-events:none}
.wallet-recommend-placeholder{display:flex;align-items:center;justify-content:center;color:#888;font-size:23rpx}
.wallet-recommend-copy{display:flex;flex-direction:column;gap:12rpx;padding:18rpx;flex:1;overflow-wrap:anywhere}
.wallet-recommend-product{font-size:27rpx;color:#333;line-height:1.4;min-height:70rpx;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.wallet-recommend-brand{align-self:flex-start;max-width:100%;font-size:23rpx;font-weight:600;color:#6f4b32;background:#faf0e4;border-radius:8rpx;padding:4rpx 10rpx;box-sizing:border-box;overflow-wrap:anywhere;line-height:1.5}
.wallet-recommend-labels{display:flex;flex-wrap:wrap;gap:7rpx;min-width:0}
.wallet-recommend-label-icon{display:block;width:108rpx;height:42rpx;max-width:100%;box-sizing:border-box;object-fit:contain;flex:0 0 auto}
.wallet-recommend-label{max-width:100%;border:1rpx solid #e6d8d0;border-radius:8rpx;padding:3rpx 8rpx;font-size:22rpx;line-height:1.4;color:#79594a;box-sizing:border-box;overflow-wrap:anywhere}
.wallet-recommend-price{color:var(--view-theme,#b4382a);font-size:30rpx;font-weight:600;font-variant-numeric:tabular-nums}
.wallet-recommend-open,.wallet-recommend-more,.wallet-recommend-refresh,.wallet-recommend-retry{margin:0;border-radius:24rpx;font-size:24rpx;line-height:1.5;min-height:60rpx;padding:12rpx 16rpx;background:#fff;color:var(--view-theme,#b4382a)}
.wallet-recommend-open{border:1rpx solid #efd9d2;width:100%;text-align:center;margin-top:auto}.wallet-recommend-unavailable{font-size:22rpx;color:#777;line-height:1.5;margin-top:auto}
.wallet-recommend-state{display:block;text-align:center;color:#777;font-size:24rpx;line-height:1.6;padding:20rpx 8rpx}.wallet-recommend-error{display:flex;flex-direction:column;align-items:center;gap:10rpx}
.wallet-recommend-controls{display:flex;flex-direction:column;align-items:center;gap:12rpx;margin-top:20rpx}.wallet-recommend-more,.wallet-recommend-refresh{width:90%}.wallet-recommend-retry{min-width:180rpx}
.wallet-recommendations button::after{border:0}.wallet-recommendations button[disabled]{opacity:.5}
</style>
