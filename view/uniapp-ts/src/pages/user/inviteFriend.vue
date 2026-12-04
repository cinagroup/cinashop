<template>
  <ThemePage>
    <view class="invite-page">
      <view class="invite-heading">
        <view class="invite-title">邀请好友</view>
        <view class="invite-subtitle">查看本人的直接邀请成果</view>
      </view>
      <view>
        <view v-if="!loggedIn" class="invite-card invite-guest">
          <view>登录后查看我的邀请成果</view>
          <button v-for="action in controls" :key="action.key" class="invite-primary invite-login" :disabled="navigating" @tap="action.login">去登录</button>
        </view>
        <template v-else>
          <view class="invite-card invite-income">
            <view class="invite-income-label">累计已入账推广收入（元）</view>
            <view v-if="price !== null" class="invite-amount">¥{{ price }}</view>
            <view v-else class="invite-amount-unavailable">—</view>
            <view class="invite-income-note">历史累计入账统计，不代表可提现余额，也不保证未来收益。</view>
          </view>
          <view class="invite-card invite-results">
            <view v-for="action in controls" :key="action.key" class="invite-tabs" role="tablist" aria-label="邀请成果">
              <button class="invite-tab" :class="{selected:tab===0}" role="tab" :aria-selected="tab===0" :disabled="navigating" @tap="action.invited">已邀请好友</button>
              <button class="invite-tab" :class="{selected:tab===1}" role="tab" :aria-selected="tab===1" :disabled="navigating" @tap="action.paid">已下单好友</button>
            </view>
            <view v-if="count !== null" class="invite-count">共 {{ count }} 位（只统计本人直接邀请）</view>
            <view v-if="tab===1" class="invite-note">此处仅统计已有支付记录的直接邀请好友。</view>
            <view v-for="entry in items" :key="entry.key" class="invite-result">
              <image v-if="entry.image" :key="entry.key" class="invite-avatar" :src="entry.image" mode="aspectFill" @error="entry.imageError"/>
              <view v-else class="invite-avatar invite-avatar-placeholder" aria-hidden="true">友</view>
              <view class="invite-person">
                <view class="invite-name">{{ entry.row.nickname || '用户' }}</view>
                <view class="invite-time">邀请时间：{{ entry.row.spread_time || '未记录' }}</view>
              </view>
            </view>
            <view v-if="loading" class="invite-state" role="status">正在读取邀请成果…</view>
            <view v-if="error" class="invite-state invite-error" role="alert">
              <view>{{ error }}</view>
              <view v-if="loaded">已显示上次读取的结果。</view>
              <button v-for="action in controls" :key="action.key" class="invite-secondary invite-retry" :disabled="loading || navigating" @tap="action.retry">重试读取</button>
            </view>
            <view v-if="loaded && !loading && !error && !items.length" class="invite-state invite-empty">{{ tab===0?'暂无直接邀请好友':'暂无已下单好友' }}</view>
            <template v-if="hasMore && !error"><button v-for="action in controls" :key="action.key" class="invite-secondary invite-more" :disabled="loading || navigating" @tap="action.more">{{ loading?'读取中…':'查看更多' }}</button></template>
            <view v-if="loaded && items.length && !hasMore && !loading && !error" class="invite-state">{{ capped ? '已显示前 '+pageCap+' 位好友，请以总数为准' : '没有更多了' }}</view>
            <view v-if="mediaExpired" class="invite-state">部分头像预览已过期，可重新读取。</view>
            <template v-if="loaded || error"><button v-for="action in controls" :key="action.key" class="invite-secondary invite-refresh" :disabled="loading || navigating" @tap="action.refresh">重新读取</button></template>
          </view>
          <view class="invite-card invite-rules">
            <view class="invite-section-heading">活动规则</view>
            <view v-if="rule" class="invite-rule-text">{{ rule }}</view>
            <view v-else-if="rule !== null" class="invite-note">商家尚未配置活动规则</view>
            <view v-else class="invite-note">规则尚未读取</view>
          </view>
          <view class="invite-action">
            <button v-for="action in controls" :key="action.key" class="invite-primary invite-poster" :disabled="navigating" @tap="action.invite">立即邀请</button>
            <view class="invite-note">打开已有推广海报页面，不会自动生成邀请记录或发放奖励。</view>
          </view>
        </template>
      </view>
    </view>
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { useInviteFriend } from '@/composables/useInviteFriend';
const { tab, price, rule, count, items, loading, loaded, error, loggedIn, hasMore, capped, mediaExpired, navigating, controls, pageCap } = useInviteFriend();
</script>

<style scoped>
.invite-page{box-sizing:border-box;min-height:100vh;max-width:760px;margin:0 auto;padding:28rpx 24rpx 60rpx;background:#f5f6f8;color:#242424;font-size:28rpx;overflow-wrap:anywhere}
.invite-heading{padding:16rpx 8rpx 24rpx}.invite-title{font-size:40rpx;font-weight:600;line-height:1.35}.invite-subtitle{font-size:24rpx;color:#737373;margin-top:8rpx}
.invite-card{padding:28rpx 30rpx;margin-bottom:20rpx;border-radius:20rpx;background:white}.invite-guest{text-align:center;padding:45rpx 30rpx}.invite-income{background:var(--view-theme,#b4382a);color:white}
.invite-income-label{font-weight:500;font-size:28rpx}.invite-amount,.invite-amount-unavailable{font-size:56rpx;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.3;margin:14rpx 0 18rpx}.invite-income-note{font-size:24rpx;line-height:1.55}
.invite-tabs{display:flex;gap:8rpx;border-bottom:2rpx solid #efefef}.invite-tab{width:50%;margin:0;padding:14rpx 6rpx;line-height:1.5;background:transparent;font-size:30rpx;color:#666;border-radius:0;border-bottom:4rpx solid transparent}.invite-tab.selected{color:var(--view-theme,#b4382a);font-weight:600;border-bottom-color:var(--view-theme,#b4382a)}.invite-tab::after,.invite-secondary::after,.invite-primary::after{border:0}
.invite-count{font-size:25rpx;color:#555;margin:22rpx 0 8rpx}.invite-note{font-size:23rpx;color:#777;line-height:1.6;margin-top:8rpx}.invite-result{display:flex;align-items:center;padding:20rpx 0;gap:20rpx;border-bottom:1rpx solid #eee}.invite-avatar{width:78rpx;height:78rpx;border-radius:50%;flex:none}.invite-avatar-placeholder{display:flex;align-items:center;justify-content:center;background:#f1f1f1;color:#777}.invite-person{flex:1;min-width:0}.invite-name{font-weight:500;line-height:1.5;overflow-wrap:anywhere}.invite-time{font-size:24rpx;color:#777;margin-top:4rpx}
.invite-state{text-align:center;color:#777;padding:24rpx 0;line-height:1.6;font-size:26rpx}.invite-error{color:#a9362a}.invite-empty{padding:60rpx 0}.invite-secondary{margin:10rpx auto;max-width:80%;border-radius:40rpx;padding:0 24rpx;background:#f6f6f6;color:#555;line-height:64rpx;font-size:25rpx}.invite-section-heading{font-size:30rpx;font-weight:600;margin-bottom:18rpx}.invite-rule-text{font-size:27rpx;white-space:pre-wrap;line-height:1.7;overflow-wrap:anywhere}.invite-action{text-align:center;margin:26rpx 0}.invite-primary{background:var(--view-theme,#b4382a);color:white;line-height:84rpx;font-size:30rpx;font-weight:500;border-radius:44rpx;margin:20rpx auto 12rpx}.invite-page button[disabled]{opacity:.55}
</style>
