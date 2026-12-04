<template>
  <ThemePage>
    <view class="spending-page">
      <view class="spending-header">
        <view class="spending-title">消费记录</view>
        <view class="spending-note">仅显示本人已记录的商城购物和购买会员外部资金消费，不包括余额账单、退款、充值或净消费合计。</view>
      </view>
      <view v-if="!loggedIn" class="spending-card spending-guest">
        <view>登录后查看我的消费记录</view>
        <button v-for="action in controls" :key="action.key" class="spending-button spending-login" :disabled="navigating" @tap="action.login">去登录</button>
      </view>
      <template v-else>
        <view class="spending-card spending-filters">
          <view v-for="action in controls" :key="action.key" class="spending-controls">
            <view class="spending-periods" role="tablist" aria-label="消费时间">
              <button v-for="preset in action.presets" :key="preset.value" class="spending-period" :class="{selected:period===preset.value}" role="tab" :aria-selected="period===preset.value" :disabled="navigating" @tap="preset.choose">{{ preset.label }}</button>
              <button class="spending-period spending-custom" :class="{selected:period==='custom'}" :aria-expanded="customOpen" :disabled="navigating" @tap="action.custom">自定义⌄</button>
            </view>
            <view v-if="customOpen" class="spending-custom-range">
              <view class="spending-date-pickers">
                <picker class="spending-start-picker" mode="date" :value="startDay" start="1970-01-02" end="2038-01-18" @change="action.start"><view>开始日期 <text>{{ startDay }}</text></view></picker>
                <picker class="spending-stop-picker" mode="date" :value="stopDay" start="1970-01-02" end="2038-01-18" @change="action.stop"><view>结束日期 <text>{{ stopDay }}</text></view></picker>
              </view>
              <button class="spending-button spending-apply" :disabled="navigating" @tap="action.apply">查询所选日期</button>
            </view>
          </view>
          <view v-if="appliedDates.start" class="spending-window">{{ appliedDates.start }} 至 {{ appliedDates.stop }}（上海时间，含首末日）</view>
          <view v-else class="spending-window">全部时间（上海时间）</view>
          <view v-if="filterError" class="spending-error spending-filter-error" role="alert">{{ filterError }}</view>
        </view>
        <view class="spending-card spending-results">
          <view v-if="count !== null" class="spending-count">共 {{ count }} 条记录</view>
          <view v-for="row in rows" :key="row.id" class="spending-row">
            <view class="spending-icon" :class="{membership:row.type===7}" aria-hidden="true">{{ row.type===1?'购':'员' }}</view>
            <view class="spending-copy"><view class="spending-row-title">{{ row.title }}</view><view class="spending-date">{{ row.add_time || '未记录时间' }}</view></view>
            <view class="spending-amount">{{ memberSpendingAmount(row.price) }}</view>
          </view>
          <view v-if="loading" class="spending-state" role="status">正在读取消费记录…</view>
          <view v-if="error" class="spending-state spending-error" role="alert">
            <view>{{ error }}</view><view v-if="loaded">已显示上次读取的记录。</view>
            <button v-for="action in controls" :key="action.key" class="spending-button spending-retry" :disabled="loading || navigating" @tap="action.retry">重试读取</button>
          </view>
          <view v-if="loaded && !loading && !error && !rows.length" class="spending-state spending-empty">当前日期范围暂无消费记录</view>
          <template v-if="hasMore && !error"><button v-for="action in controls" :key="action.key" class="spending-button spending-more" :disabled="loading || navigating" @tap="action.more">{{ loading?'读取中…':'加载更多' }}</button></template>
          <view v-if="loaded && rows.length && !hasMore && !loading && !error" class="spending-state">{{ capped ? '已显示前 '+pageCap+' 条记录，请以总数为准' : '没有更多了' }}</view>
          <template v-if="loaded || error"><button v-for="action in controls" :key="action.key" class="spending-button spending-refresh" :disabled="loading || navigating" @tap="action.refresh">重新读取</button></template>
        </view>
      </template>
    </view>
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { memberSpendingAmount } from '@/api/memberSpending';
import { useMemberSpending } from '@/composables/useMemberSpending';
const { rows, count, loading, loaded, error, loggedIn, hasMore, capped, navigating, period, appliedDates, customOpen,
  startDay, stopDay, filterError, controls, pageCap } = useMemberSpending('history');
</script>
<style scoped>
.spending-page{box-sizing:border-box;max-width:760px;min-height:100vh;margin:0 auto;padding:28rpx 24rpx 60rpx;background:#f4f5f7;color:#282828;font-size:28rpx;overflow-wrap:anywhere}
.spending-header{padding:12rpx 6rpx 24rpx}.spending-title{font-size:40rpx;line-height:1.4;font-weight:600}.spending-note{color:#777;font-size:24rpx;line-height:1.6;margin-top:12rpx}
.spending-card{padding:24rpx 28rpx;margin-bottom:20rpx;background:#fff;border-radius:24rpx}.spending-guest{text-align:center;padding:50rpx 26rpx}
.spending-periods{display:flex;gap:8rpx;flex-wrap:wrap}.spending-period{flex:1 0 auto;margin:0;padding:0 16rpx;border-radius:24rpx;background:#f4f4f4;color:#555;font-size:25rpx;line-height:60rpx}.spending-period.selected{color:#fff;background:var(--view-theme,#b4382a)}.spending-period::after,.spending-button::after{border:0}
.spending-custom-range{margin-top:20rpx}.spending-date-pickers{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16rpx}.spending-date-pickers picker{flex:1 0 220rpx;padding:16rpx;background:#f5f5f5;border-radius:12rpx;font-size:23rpx;color:#555}.spending-date-pickers text{font-weight:500;color:#333;display:block;margin-top:4rpx}.spending-window{margin-top:20rpx;color:#666;font-size:24rpx}
.spending-count{margin:6rpx 0 14rpx;color:#666;font-size:24rpx}.spending-row{display:flex;align-items:center;gap:18rpx;padding:24rpx 0;border-bottom:1rpx solid #eee}.spending-icon{display:flex;align-items:center;justify-content:center;flex:none;width:68rpx;height:68rpx;border-radius:50%;background:#fdf0e4;color:#a35c2b;font-weight:500}.spending-icon.membership{background:#ede9f8;color:#695697}.spending-copy{min-width:0;flex:1}.spending-row-title{font-weight:500}.spending-date{color:#888;font-size:24rpx;margin-top:8rpx}.spending-amount{font-size:32rpx;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;color:#333}
.spending-state{color:#777;text-align:center;font-size:26rpx;line-height:1.6;padding:26rpx 0}.spending-error{color:#a9362a}.spending-filter-error{font-size:25rpx;margin-top:12rpx}.spending-empty{padding:60rpx 0}.spending-button{font-size:26rpx;line-height:64rpx;max-width:80%;margin:16rpx auto 0;padding:0 24rpx;background:#f5f5f5;color:#555;border-radius:36rpx}.spending-login,.spending-apply{background:var(--view-theme,#b4382a);color:#fff}.spending-page button[disabled]{opacity:.55}
</style>
