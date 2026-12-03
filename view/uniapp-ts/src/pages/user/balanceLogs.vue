<template>
  <ThemePage>
  <view class="balance-logs">
    <!-- 余额总览 -->
    <view class="balance-card">
      <view class="balance-label">当前余额</view>
      <view class="balance-num">{{ state.summary ? '¥' + state.summary.now_money : '—' }}</view>
      <view v-if="state.summary">累计充值 ¥{{ state.summary.recharge.toFixed(2) }}</view>
      <view v-if="state.summary">累计消费 ¥{{ state.summary.orderStatusSum.toFixed(2) }}</view>
      <button v-if="state.summaryError" @tap="reader.summary()">{{ state.summaryError }}，重试</button>
    </view>

    <!-- 余额明细 -->
    <view class="filter-bar">
      <view
        v-for="f in filters"
        :key="f.value"
        class="filter-item"
        :class="{ active: state.direction === f.value }"
        @tap="reader.select(f.value)"
      >
        {{ f.name }}
      </view>
    </view>

    <view v-if="state.rows.length" class="log-list">
      <view v-for="l in state.rows" :key="l.id" class="log-item">
        <view class="log-left">
          <view class="log-title">{{ l.title }}</view>
          <view class="log-mark">{{ l.mark || "" }}</view>
          <view class="log-time">{{ l.add_time }}</view>
        </view>
        <view class="log-right" :class="{ income: l.pm === 1 }">
          {{ l.pm === 1 ? "+" : "-" }}¥{{ l.number }}
        </view>
      </view>
    </view>
    <view v-else-if="!state.loading && !state.historyError" class="empty">暂无余额明细</view>

    <view v-if="state.more" class="load-more" @tap="reader.next()">{{ state.loading ? '加载中' : state.historyError ? '加载失败，重试' : '加载更多' }}</view>
  </view>
  <DiySuspendedNavigation />
  </ThemePage>
</template>

<script setup lang="ts">
import { reactive, watch } from 'vue';
import { onShow, onHide, onUnload } from '@dcloudio/uni-app';
import ThemePage from '@/components/ThemePage.vue';
import { useAuthStore } from '@/stores/auth';
import { http } from '@/utils/request';
import { memberBalanceReader, memberBalanceState, type MemberBalance, type MemberMoneyPage } from '../../../../common/memberBalance';

const filters = [{ value: 0, name: '全部' }, { value: 2, name: '收入' }, { value: 1, name: '支出' }] as const;
const auth = useAuthStore();
const state = reactive(memberBalanceState());
const reader = memberBalanceReader(state, {
  summary: () => http.get<MemberBalance>('/user/balance'),
  history: (direction, page) => http.get<MemberMoneyPage>('/v2/user/money_list/' + direction, { page, limit: 20 }),
});
let shown = false;
function loadAccount() {
  if (shown && auth.token) void reader.refresh();
  else reader.clear();
}
watch(() => auth.sessionVersion, loadAccount);
onShow(() => { shown = true; loadAccount(); });
onHide(() => { shown = false; reader.clear(); });
onUnload(() => { shown = false; reader.clear(); });
</script>

<style scoped>
.balance-logs {
  padding: 20rpx;
}

.balance-card {
  background: linear-gradient(135deg, var(--view-theme, #e93323), var(--view-gradient, #FF7931));
  border-radius: 16rpx;
  padding: 30rpx;
  color: #fff;
  margin-bottom: 20rpx;
}

.balance-label {
  font-size: 24rpx;
  opacity: 0.9;
}

.balance-num {
  font-size: 48rpx;
  font-weight: 700;
  margin-top: 8rpx;
}

.filter-bar {
  display: flex;
  gap: 20rpx;
  margin-bottom: 20rpx;
}

.filter-item {
  flex: 1;
  text-align: center;
  padding: 14rpx 0;
  background: #fff;
  border-radius: 12rpx;
  font-size: 26rpx;
  color: #666;
}

.filter-item.active {
  background: var(--view-theme, #e93323);
  color: #fff;
  font-weight: 600;
}

.log-list {
  background: #fff;
  border-radius: 16rpx;
  padding: 0 24rpx;
}

.log-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20rpx 0;
  border-bottom: 1rpx solid #f7f7f7;
}

.log-title {
  font-size: 26rpx;
  color: #333;
}

.log-mark {
  font-size: 22rpx;
  color: #999;
  margin-top: 4rpx;
}

.log-time {
  font-size: 20rpx;
  color: #ccc;
  margin-top: 4rpx;
}

.log-right {
  font-size: 28rpx;
  color: #999;
  font-weight: 600;
}

.log-right.income {
  color: #e93323;
}

.empty {
  text-align: center;
  color: #999;
  font-size: 26rpx;
  padding: 100rpx 0;
}

.load-more {
  text-align: center;
  color: #999;
  font-size: 26rpx;
  padding: 24rpx;
}
</style>
