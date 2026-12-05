<template>
  <ThemePage>
    <view class="balance-history">
      <view class="bill-heading"><view class="bill-title">余额明细</view><view class="bill-note">仅显示本人钱包流水，消费/支出为余额扣减，充值/入账包含全部历史钱包入账，并非仅实付充值。不含独立外部资金消费记录。</view></view>
      <view v-if="!loggedIn" class="bill-card bill-guest">
        <view>登录后查看我的余额明细</view>
        <button v-for="action in controls" :key="action.key" class="bill-button bill-login" :disabled="navigating" @tap="action.login">去登录</button>
      </view>
      <template v-else>
        <view v-for="action in controls" :key="action.key"><button class="bill-back" :disabled="navigating" @tap="action.back">‹ 我的账户</button></view>
        <view v-if="routeError" class="bill-card bill-state bill-error" role="alert">{{ routeError }}</view>
        <template v-else>
          <view class="bill-card">
            <view v-for="action in controls" :key="action.key" class="bill-tabs" role="tablist" aria-label="钱包流水方向">
              <button v-for="tab in action.tabs" :key="tab.type" class="bill-tab" :class="{selected:selected===tab.type}" role="tab" :aria-selected="selected===tab.type" :disabled="navigating" @tap="tab.choose">{{ tab.label }}</button>
            </view>
            <view v-if="count !== null" class="bill-count">共 {{ count }} 条记录</view>
            <view v-for="group in groups" :key="group.month" class="bill-month-group">
              <view class="bill-month">{{ group.label }}</view>
              <view v-for="row in group.entries" :key="row.id" class="bill-row">
                <view class="bill-copy"><view class="bill-row-title">{{ row.title || '未记录标题' }}</view><view class="bill-time">{{ row.add_time || '未记录时间' }}</view><view v-if="!row.posted" class="bill-unposted">未记账</view></view>
                <view class="bill-amount" :class="{income:row.pm===1,unposted:!row.posted}">{{ walletMovement(row) }}</view>
              </view>
            </view>
            <view v-if="loading" class="bill-state" role="status">正在读取余额明细…</view>
            <view v-if="error" class="bill-state bill-error" role="alert"><view>{{ error }}</view><view v-if="loaded">已显示上次读取的记录。</view>
              <button v-for="action in controls" :key="action.key" class="bill-button bill-retry" :disabled="loading || navigating" @tap="action.retry">重试读取</button>
            </view>
            <view v-if="loaded && !loading && !error && !rows.length" class="bill-state bill-empty">暂无余额明细</view>
            <template v-if="hasMore && !error"><button v-for="action in controls" :key="action.key" class="bill-button bill-more" :disabled="loading || navigating" @tap="action.more">{{ loading?'读取中…':'加载更多' }}</button></template>
            <view v-if="loaded && rows.length && !hasMore && !loading && !error" class="bill-state">{{ capped?'已显示前 '+pageCap+' 条记录，请以总数为准':'没有更多了' }}</view>
            <template v-if="loaded || error"><button v-for="action in controls" :key="action.key" class="bill-button bill-refresh" :disabled="loading || navigating" @tap="action.refresh">重新读取</button></template>
          </view>
        </template>
      </template>
    </view>
    <DiySuspendedNavigation />
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { walletMovement } from '@/api/walletRead';
import { useWalletRead } from '@/composables/useWalletRead';
const { rows, groups, count, selected, routeError, loading, loaded, error, loggedIn, hasMore, capped, navigating, controls, pageCap } = useWalletRead('history');
</script>
<style scoped>
.balance-history{box-sizing:border-box;max-width:760px;min-height:100vh;margin:auto;padding:28rpx 24rpx 60rpx;background:#f5f6f8;color:#282828;font-size:28rpx;overflow-wrap:anywhere}
.bill-heading{padding:12rpx 6rpx 22rpx}.bill-title{font-size:40rpx;font-weight:600;line-height:1.4}.bill-note{font-size:24rpx;line-height:1.65;color:#777;margin-top:10rpx}.bill-card{background:white;border-radius:24rpx;padding:26rpx 28rpx;margin-bottom:20rpx}.bill-guest{text-align:center;padding:50rpx 26rpx}
.bill-tabs{display:flex;gap:10rpx;flex-wrap:wrap;padding-bottom:18rpx;border-bottom:1rpx solid #eee}.bill-tab{flex:1 0 auto;background:#f5f5f5;color:#555;font-size:25rpx;line-height:62rpx;padding:0 12rpx;margin:0;border-radius:34rpx}.bill-tab.selected{background:var(--view-theme,#b4382a);color:white}.bill-count{font-size:24rpx;color:#666;margin:18rpx 0 4rpx}.bill-month-group{margin-top:24rpx}.bill-month{font-size:28rpx;color:#555;font-weight:500;padding:10rpx 0 14rpx;border-bottom:2rpx solid #eee}.bill-row{display:flex;align-items:center;justify-content:space-between;gap:18rpx;padding:22rpx 0;border-bottom:1rpx solid #eee}.bill-copy{min-width:0;flex:1}.bill-row-title{font-weight:500}.bill-time{font-size:24rpx;color:#777;margin-top:8rpx}.bill-unposted{font-size:22rpx;color:#986424;margin-top:8rpx}.bill-amount{font-size:32rpx;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums;color:#333}.bill-amount.income{color:var(--view-theme,#b4382a)}.bill-amount.unposted{color:#777}
.bill-state{text-align:center;font-size:26rpx;line-height:1.6;color:#777;padding:26rpx 0}.bill-error{color:#a9362a}.bill-empty{padding:50rpx 0}.bill-button{font-size:26rpx;line-height:64rpx;max-width:80%;margin:18rpx auto 0;padding:0 24rpx;background:#f5f5f5;color:#555;border-radius:36rpx}.bill-login{background:var(--view-theme,#b4382a);color:white}.bill-back{margin:0 0 18rpx;padding:0 6rpx;background:transparent;color:#94643b;text-align:left;font-size:26rpx;line-height:52rpx}.balance-history button::after{border:0}.balance-history button[disabled]{opacity:.55}
</style>
