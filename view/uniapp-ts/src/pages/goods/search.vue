<template>
  <ThemePage>
    <view class="search-page">
      <view v-for="action in controls" :key="action.key" class="search-bar">
        <view class="search-box">
          <text class="search-icon">🔍</text>
          <input :value="keyword" :maxlength="-1" class="search-input" confirm-type="search"
            placeholder="搜索商品" @input="action.input" @confirm="action.search" />
          <text v-if="keyword" class="search-input-clear" role="button" aria-label="清空搜索文字" @tap="action.resetInput">×</text>
        </view>
        <text class="search-btn" @tap="action.search">搜索</text>
      </view>
      <view v-if="suggestionLoading || suggestionError || suggestionEntries.length" class="section suggestion-panel">
        <view class="section-title">商品名称联想</view>
        <view v-if="suggestionLoading" class="empty" role="status">正在读取联想…</view>
        <view v-else-if="suggestionError" class="empty error" role="status">{{ suggestionError }}</view>
        <template v-else>
          <view v-for="entry in suggestionEntries" :key="entry.key" class="suggestion-row" role="button" @tap="entry.tap">
            <text class="suggestion-name">{{ entry.row.title }}</text><text aria-hidden="true">›</text>
          </view>
        </template>
      </view>
      <view class="section">
        <view class="section-title">
          热门搜索
          <text v-for="action in controls" :key="action.key" class="refresh" @tap="action.refresh">刷新</text>
        </view>
        <view v-if="hotLoading" class="empty" role="status">热词加载中…</view>
        <view v-else-if="hotError" class="empty error" role="alert">{{ hotError }}，请点击刷新重试</view>
        <view v-else-if="hotEntries.length" class="tags">
          <view v-for="entry in hotEntries" :key="entry.key" class="tag hotword" :style="entry.style" @tap="entry.tap">
            <image v-if="entry.icon" :key="entry.key" class="hotword-icon" :src="entry.icon" mode="aspectFill" @error="entry.error" />
            <text class="word">{{ entry.row.name }}</text>
          </view>
        </view>
        <view v-else class="empty">暂无热词</view>
      </view>
      <view v-if="history.length || historyError" class="section">
        <view class="section-title">
          搜索历史（本机）
          <text v-for="action in controls" :key="action.key" class="clear" @tap="action.clear">清空</text>
        </view>
        <view v-if="historyError" class="empty error" role="alert">{{ historyError }}</view>
        <view v-else class="tags">
          <view v-for="entry in historyEntries" :key="entry.key" class="tag gray" @tap="entry.tap">{{ entry.word }}</view>
        </view>
      </view>
      <view v-if="searched" class="section">
        <view class="section-title">搜索结果</view>
        <view v-if="searchLoading" class="empty" role="status">搜索中…</view>
        <view v-else-if="searchError" class="empty error" role="alert">{{ searchError }}，请重新搜索</view>
        <view v-else-if="resultEntries.length" class="goods-list">
          <view v-for="entry in resultEntries" :key="entry.key" class="goods-item" @tap="entry.tap">
            <view class="goods-name">{{ entry.row.store_name }}</view>
            <view class="goods-price">¥{{ entry.row.price }}</view>
          </view>
        </view>
        <view v-else class="empty">未找到相关商品</view>
      </view>
      <view v-for="panel in rankEntries" :key="panel.key" class="section rank-preview" :data-rank-type="panel.type">
        <view class="section-title rank-preview-heading" role="button" @tap="panel.open">
          <text>{{ panel.label }}</text><text class="rank-preview-more">查看完整榜单 ›</text>
        </view>
        <view v-if="panel.loading" class="empty" role="status">榜单加载中…</view>
        <view v-else-if="panel.error" class="empty error" role="alert">
          <text>{{ panel.error }}</text><button size="mini" class="rank-preview-retry" @tap="panel.retry">重试</button>
        </view>
        <view v-else-if="!panel.cards.length" class="empty">暂无排行商品</view>
        <template v-else>
          <view class="rank-preview-top">
            <view v-for="entry in panel.cards.slice(0, 3)" :key="entry.key" class="rank-preview-card rank-preview-featured" role="button" @tap="entry.tap">
              <view class="rank-preview-media">
                <image v-if="entry.image" :src="entry.image" :key="entry.key" class="rank-preview-image" mode="aspectFill" @error="entry.imageError" />
                <text v-else class="rank-preview-placeholder" aria-hidden="true">商品图片</text>
                <text class="rank-preview-position">{{ entry.position }}</text>
              </view>
              <text class="rank-preview-name">{{ entry.row.title }}</text>
              <text v-if="entry.row.description" class="rank-preview-description">{{ entry.row.description }}</text>
              <text class="rank-preview-price">¥{{ entry.row.price }}</text>
              <text class="rank-preview-hint">{{ entry.hint }}</text>
            </view>
          </view>
          <view v-for="entry in panel.cards.slice(3)" :key="entry.key" class="rank-preview-card rank-preview-compact" role="button" @tap="entry.tap">
            <text class="rank-preview-number">{{ entry.position }}</text>
            <image v-if="entry.image" :src="entry.image" :key="entry.key" class="rank-preview-thumbnail" mode="aspectFill" @error="entry.imageError" />
            <view class="rank-preview-copy">
              <text class="rank-preview-name">{{ entry.row.title }}</text>
              <text v-if="entry.row.description" class="rank-preview-description">{{ entry.row.description }}</text>
              <text class="rank-preview-hint">{{ entry.hint }}</text>
            </view>
            <text class="rank-preview-price">¥{{ entry.row.price }}</text>
          </view>
        </template>
      </view>
    </view>
    <DiySuspendedNavigation />
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { useGoodsSearch } from '@/composables/useGoodsSearch';
const { keyword, history, hotLoading, hotError, searchLoading, searchError, historyError, searched, controls, hotEntries, historyEntries, resultEntries, discovery } = useGoodsSearch();
const { suggestionLoading, suggestionError, suggestionEntries, rankEntries } = discovery;
</script>

<style scoped>
.search-page {
  padding: 20rpx;
}

.search-bar {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 30rpx;
}

.search-box {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: center;
  background: #fff;
  border-radius: 36rpx;
  padding: 16rpx 24rpx;
}

.search-icon {
  font-size: 28rpx;
  margin-right: 12rpx;
}

.search-input {
  min-width: 0;
  flex: 1;
  font-size: 26rpx;
}

.search-btn {
  color: var(--view-theme, #e93323);
  font-size: 28rpx;
}

.section {
  background: #fff;
  border-radius: 16rpx;
  padding: 24rpx;
  margin-bottom: 20rpx;
}

.section-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #333;
  margin-bottom: 20rpx;
  display: flex;
  justify-content: space-between;
}

.clear {
  font-size: 22rpx;
  color: #999;
  font-weight: 400;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
}

.tag {
  max-width: 100%;
  box-sizing: border-box;
  overflow-wrap: anywhere;
  word-break: break-word;
  background: #f7f7f7;
  color: #555;
  font-size: 24rpx;
  padding: 12rpx 24rpx;
  border-radius: 28rpx;
}

.tag.gray {
  background: #f0f0f0;
  color: #999;
}

.empty {
  text-align: center;
  color: #999;
  font-size: 24rpx;
  padding: 40rpx 0;
}

.goods-list {
  display: flex;
  flex-direction: column;
}

.goods-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20rpx 0;
  border-bottom: 1rpx solid #f7f7f7;
}

.goods-name {
  min-width: 0;
  overflow-wrap: anywhere;
  padding-right: 16rpx;
  font-size: 26rpx;
  color: #333;
  flex: 1;
}

.goods-price {
  font-size: 28rpx;
  color: var(--view-priceColor, #e93323);
  font-weight: 600;
}
.hotword { display: flex; align-items: center; }
.word { min-width: 0; }
.hotword-icon { width: 24rpx; height: 24rpx; flex-shrink: 0; border-radius: 4rpx; margin-right: 8rpx; }
.refresh { font-size: 22rpx; font-weight: 400; color: var(--view-theme, #e93323); }
.error { color: #b42318; overflow-wrap: anywhere; }
.goods-price { flex-shrink: 0; }
.search-input-clear { font-size: 34rpx; line-height: 1; color: #777; padding: 4rpx 0 4rpx 12rpx; }
.suggestion-row { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; min-height: 76rpx; padding: 10rpx 0; box-sizing: border-box; border-bottom: 1rpx solid #f3f3f3; color: #777; }
.suggestion-name { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 26rpx; color: #333; }
.rank-preview-heading { gap: 12rpx; align-items: center; }
.rank-preview-more, .rank-preview-hint { color: #766650; font-size: 22rpx; font-weight: 400; }
.rank-preview-more { flex-shrink: 0; color: var(--view-theme, #e93323); }
.rank-preview-retry { display: inline-block; margin-left: 12rpx; }
.rank-preview-top { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 14rpx; margin-bottom: 14rpx; }
.rank-preview-card { min-width: 0; overflow-wrap: anywhere; }
.rank-preview-featured { display: flex; flex-direction: column; gap: 6rpx; }
.rank-preview-media { position: relative; display: flex; width: 100%; height: 184rpx; border-radius: 12rpx; background: #f7f6f4; overflow: hidden; align-items: center; justify-content: center; }
.rank-preview-image { width: 100%; height: 100%; }
.rank-preview-placeholder { color: #999; font-size: 22rpx; }
.rank-preview-position { position: absolute; left: 0; top: 0; border-radius: 0 0 10rpx 0; padding: 8rpx 14rpx; color: #fff; background: #9b642a; font-size: 23rpx; font-weight: 600; }
.rank-preview-name { font-size: 25rpx; font-weight: 600; color: #333; line-height: 1.4; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.rank-preview-description { color: #777; font-size: 22rpx; line-height: 1.4; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.rank-preview-price { color: var(--view-priceColor, #e93323); font-size: 25rpx; font-weight: 600; flex-shrink: 0; }
.rank-preview-compact { display: flex; align-items: center; gap: 12rpx; padding: 14rpx 0; border-top: 1rpx solid #f3f3f3; }
.rank-preview-number { width: 38rpx; flex-shrink: 0; font-size: 24rpx; color: #999; text-align: center; }
.rank-preview-thumbnail { width: 76rpx; height: 76rpx; flex-shrink: 0; border-radius: 8rpx; background: #f5f5f5; }
.rank-preview-copy { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4rpx; }
</style>
