<template>
  <ThemePage>
    <view class="wallet-overview">
      <view class="wallet-heading"><view class="wallet-title">我的账户</view><view class="wallet-subtitle">余额与钱包流水</view></view>
      <view v-if="!loggedIn" class="wallet-card wallet-guest">
        <view>登录后查看我的账户余额</view>
        <button v-for="action in controls" :key="action.key" class="wallet-primary wallet-login" :disabled="navigating" @tap="action.login">去登录</button>
      </view>
      <template v-else>
        <view class="wallet-card wallet-balance-card">
          <view class="wallet-balance-label">当前余额（元）</view>
          <view v-if="summary" class="wallet-balance-amount">{{ walletMoney(summary.now_money) }}</view><view v-else class="wallet-unavailable">—</view>
          <view class="wallet-totals">
            <view><view class="wallet-total-label">历史累计入账</view><view v-if="summary" class="wallet-credit-total">{{ walletMoney(summary.credited_total) }}</view><view v-else>—</view></view>
            <view><view class="wallet-total-label">累计钱包支出</view><view v-if="summary" class="wallet-debit-total">{{ walletMoney(summary.debited_total) }}</view><view v-else>—</view></view>
          </view>
          <view class="wallet-summary-note">历史累计入账按既有六类已记账入账统计，包含赠送或转入，不仅是实付充值。累计钱包支出为已记账的余额扣减，不是外部资金消费或退款净额。</view>
          <template v-if="summary?.recharge_enabled && summary.balance_enabled"><button v-for="action in controls" :key="action.key" class="wallet-primary wallet-recharge" :disabled="navigating" @tap="action.recharge">充值 ›</button></template>
          <view v-else-if="summary" class="wallet-recharge-unavailable">{{ summary.balance_enabled ? '当前充值未开放' : '当前余额功能未开放，仍可查看历史记录' }}</view>
          <view v-if="loading" class="wallet-state" role="status">正在读取账户余额…</view>
          <view v-if="error" class="wallet-state" role="alert">{{ error }}<button v-for="action in controls" :key="action.key" class="wallet-secondary wallet-retry" :disabled="loading || navigating" @tap="action.retry">重试读取</button></view>
          <template v-if="loaded"><button v-for="action in controls" :key="action.key" class="wallet-secondary wallet-refresh" :disabled="navigating" @tap="action.refresh">重新读取账户</button></template>
        </view>
        <view class="wallet-card">
          <view class="wallet-section-title">钱包记录</view>
          <view v-for="action in controls" :key="action.key">
            <button class="wallet-history-link wallet-debit" :disabled="navigating" @tap="action.debit"><text>消费记录（钱包支出）</text><text>›</text></button>
            <button class="wallet-history-link wallet-credit" :disabled="navigating" @tap="action.credit"><text>充值/入账记录</text><text>›</text></button>
            <button class="wallet-history-link wallet-all" :disabled="navigating" @tap="action.all"><text>全部余额明细</text><text>›</text></button>
          </view>
        </view>
        <view class="wallet-card">
          <view class="wallet-section-title">商城活动</view>
          <view v-for="action in controls" :key="action.key" class="wallet-activities">
            <button v-for="activity in action.activities" :key="activity.type" class="wallet-activity" :disabled="navigating" @tap="activity.open">{{ activity.label }} ›</button>
          </view>
        </view>
      </template>
      <WalletRecommendations :items="recommendations.items.value" :actions="recommendations.actions.value"
        :loaded="recommendations.loaded.value" :loading="recommendations.loading.value" :error="recommendations.error.value"
        :changed="recommendations.changed.value" :navigating="recommendations.navigating.value" :has-more="recommendations.hasMore.value"
        :capped="recommendations.capped.value" :media-expired="recommendations.mediaExpired.value" />
    </view>
    <DiySuspendedNavigation />
  </ThemePage>
</template>
<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { walletMoney } from '@/api/walletRead';
import { useWalletRead } from '@/composables/useWalletRead';
import WalletRecommendations from '@/components/WalletRecommendations.vue';
import { useWalletRecommendations } from '@/composables/useWalletRecommendations';
const { summary, loading, loaded, error, loggedIn, navigating, controls } = useWalletRead('overview');
const recommendations = useWalletRecommendations();
</script>
<style scoped>
.wallet-overview{box-sizing:border-box;max-width:760px;min-height:100vh;margin:auto;padding:28rpx 24rpx 60rpx;background:#f4f5f7;color:#282828;font-size:28rpx;overflow-wrap:anywhere}
.wallet-heading{padding:14rpx 6rpx 24rpx}.wallet-title{font-size:40rpx;font-weight:600;line-height:1.4}.wallet-subtitle{color:#777;font-size:24rpx;margin-top:8rpx}
.wallet-card{border-radius:24rpx;background:#fff;padding:28rpx 30rpx;margin-bottom:20rpx}.wallet-guest{text-align:center;padding:50rpx 30rpx}.wallet-balance-card{background:linear-gradient(135deg,var(--view-theme,#b4382a),var(--view-gradient,#de783e));color:white}.wallet-balance-label{font-size:28rpx;font-weight:500}.wallet-balance-amount,.wallet-unavailable{font-size:52rpx;line-height:1.4;font-weight:600;font-variant-numeric:tabular-nums;margin:12rpx 0 28rpx;overflow-wrap:anywhere}
.wallet-totals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22rpx}.wallet-total-label{font-size:25rpx;opacity:.9;margin-bottom:10rpx}.wallet-credit-total,.wallet-debit-total{font-size:32rpx;font-weight:600;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.wallet-summary-note{font-size:23rpx;line-height:1.65;margin-top:26rpx;opacity:.95}.wallet-primary,.wallet-secondary{font-size:27rpx;line-height:72rpx;border-radius:40rpx;margin:24rpx auto 0;padding:0 24rpx}.wallet-primary{background:white;color:#9f3e28}.wallet-login{background:var(--view-theme,#b4382a);color:white}.wallet-secondary{color:white;background:rgba(0,0,0,.12);max-width:75%;line-height:60rpx;font-size:24rpx}.wallet-overview button::after{border:0}.wallet-overview button[disabled]{opacity:.6}.wallet-recharge-unavailable,.wallet-state{margin-top:22rpx;font-size:25rpx;text-align:center;line-height:1.6}
.wallet-section-title{font-size:32rpx;font-weight:600;margin-bottom:14rpx}.wallet-history-link{display:flex;align-items:center;justify-content:space-between;gap:12rpx;text-align:left;background:transparent;color:#333;font-size:28rpx;line-height:76rpx;padding:0 6rpx;border-radius:0;border-bottom:1rpx solid #eee;margin:0;width:100%}.wallet-activities{display:flex;gap:12rpx;flex-wrap:wrap}.wallet-activity{flex:1 0 140rpx;margin:0;border-radius:18rpx;background:#faf2e8;color:#92613b;padding:0 12rpx;line-height:70rpx;font-size:25rpx}
</style>
