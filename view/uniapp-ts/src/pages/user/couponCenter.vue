<template>
  <ThemePage>
    <view class="coupon-center">
      <view class="banner"><view class="title">领券中心</view><view class="subtitle">天天来领券，优惠看得见</view></view>
      <view class="panel">
        <view class="toolbar">
          <button :class="{active:s.state.sort==='default'}" :disabled="s.busy" @tap="s.changeSort('default')">默认排序</button>
          <button :class="{active:s.state.sort.startsWith('latest-')}" :disabled="s.busy" @tap="s.changeSort('latest')">最新 {{s.state.sort==='latest-asc'?'↑':s.state.sort==='latest-desc'?'↓':''}}</button>
          <button :class="{active:s.state.sort.startsWith('value-')}" :disabled="s.busy" @tap="s.changeSort('value')">价值 {{s.state.sort==='value-asc'?'↑':s.state.sort==='value-desc'?'↓':''}}</button>
        </view>
        <scroll-view scroll-x class="filters">
          <button v-for="filter in CENTER_FILTERS" :key="filter.id" :class="{active:s.state.filter===filter.id}" :disabled="s.busy" :aria-pressed="s.state.filter===filter.id" @tap="s.select(filter.id)">{{filter.name}}</button>
        </scroll-view>
        <view class="utilities"><button :disabled="s.busy" @tap="s.refresh">刷新列表</button><button v-if="s.loggedIn" :disabled="s.busy" @tap="s.wallet">我的优惠券 ›</button><button v-else :disabled="s.busy" @tap="s.login">登录后领取 ›</button></view>
        <view v-if="s.state.actionError" class="notice error" role="alert">{{s.state.actionError}}</view>
        <view v-if="s.state.notice" class="notice" role="status">{{s.state.notice}}</view>
        <view v-if="s.state.pending" class="recovery"><view>待核对：{{s.state.pending.title}}</view><button :disabled="s.busy||s.state.loading" @tap="s.check">查看原领取结果</button></view>
        <view v-for="row in s.state.rows" :key="row.id" class="coupon-card" :data-center-issue="row.id">
          <view class="card-main">
            <view v-if="row.sample?.image" class="sample"><image :src="row.sample.image" :alt="row.sample.title" mode="aspectFill"/></view>
            <view v-else class="sample placeholder">暂无商品</view>
            <view class="description">
              <view class="name">{{row.title}}</view>
              <view class="metadata">{{validityText(row)}}</view>
              <view class="metadata">{{scopeNames[row.scopeType]}}<text v-if="row.isMember"> · 会员专享</text></view>
              <button v-if="row.hasRule" class="rule-toggle" :aria-expanded="s.state.expanded.includes(row.id)" @tap="s.toggleRule(row.id)">查看用券规则 {{s.state.expanded.includes(row.id)?'⌃':'⌄'}}</button>
            </view>
            <view class="benefit">
              <view class="money">{{benefitText(row)}}</view>
              <view class="minimum">{{row.minimum==='0.00'?'无门槛券':'满'+row.minimum+'元可用'}}</view>
              <button v-if="s.received(row)" disabled class="claim claimed">已领取</button>
              <button v-else-if="!s.loggedIn" :disabled="s.busy" class="claim" @tap="s.login">登录领取</button>
              <button v-else class="claim" :disabled="!s.canClaim(row)" @tap="s.claim(row.id)">{{s.state.writing===row.id?'领取中…':row.claimable?'立即领取':'暂不可领'}}</button>
            </view>
          </view>
          <view v-if="s.loggedIn&&!s.received(row)&&!row.claimable&&row.claimReason" class="claim-reason">{{row.claimReason}}<button v-if="row.isMember" class="rule-toggle" :disabled="s.busy" @tap="s.membership">会员权益 ›</button></view>
          <view v-if="row.hasRule&&s.state.expanded.includes(row.id)" class="rule"><rich-text :nodes="row.ruleNodes"/></view>
        </view>
        <view v-if="s.state.loading" class="state" role="status">正在读取优惠券…</view>
        <view v-if="s.state.error" class="state error" role="alert">{{s.state.error}}<button :disabled="s.busy||s.state.loading" @tap="s.retry">重试加载</button></view>
        <view v-else-if="s.state.loaded&&!s.state.rows.length" class="state">暂无优惠券</view>
        <button v-if="s.hasMore&&!s.state.error" class="more" :disabled="s.busy||s.state.loading" @tap="s.load(true)">加载更多优惠券</button>
        <view v-else-if="s.state.loaded&&s.state.rows.length&&!s.state.loading&&!s.state.error" class="state">已加载全部 {{s.state.total}} 张优惠券</view>
      </view>
    </view>
    <DiySuspendedNavigation />
  </ThemePage>
</template>
<script setup lang="ts">
import { reactive } from 'vue';
import ThemePage from '@/components/ThemePage.vue';
import { CENTER_FILTERS, benefitText, validityText } from '@/api/couponCenter';
import { useCouponCenter } from '@/composables/useCouponCenter';
const s=reactive(useCouponCenter()),scopeNames=['通用券','品类券','商品券','品牌券'];
</script>
<style scoped>
.coupon-center{min-height:100vh;max-width:960px;margin:auto;background:#f5f5f5;color:#333;padding-bottom:calc(40rpx + env(safe-area-inset-bottom));font-size:26rpx}.banner{background:linear-gradient(100deg,var(--view-theme,#e93323),var(--view-gradient,#ff7931));padding:48rpx 36rpx 72rpx;color:#fff}.title{font-size:42rpx;font-weight:700}.subtitle{font-size:24rpx;margin-top:14rpx}.panel{position:relative;margin-top:-32rpx;border-radius:32rpx 32rpx 0 0;padding:24rpx 20rpx;background:#f5f5f5}.toolbar,.utilities{display:flex;justify-content:space-between;gap:12rpx}.toolbar button,.utilities button,.filters button,.rule-toggle,.more{margin:0;padding:10rpx 14rpx;background:transparent;color:#666;font-size:24rpx;line-height:1.7}.toolbar .active{color:var(--view-theme,#e93323);font-weight:600}.filters{white-space:nowrap;margin:12rpx 0}.filters button{display:inline-block;margin-right:12rpx;background:white;border-radius:28rpx}.filters .active{color:var(--view-theme,#e93323);border:1px solid currentColor}.utilities button{color:var(--view-theme,#e93323)}button::after{border:0}.coupon-card{background:white;margin:18rpx 0;border-radius:20rpx;overflow:hidden}.card-main{display:flex;align-items:center;gap:16rpx;padding:20rpx}.sample{width:124rpx;height:124rpx;flex-shrink:0;border-radius:14rpx;overflow:hidden}.sample image{width:100%;height:100%}.placeholder{display:flex;align-items:center;justify-content:center;background:#f5f5f5;color:#999;font-size:20rpx}.description{flex:1;min-width:0;overflow-wrap:anywhere}.name{font-size:27rpx;font-weight:600;line-height:1.4}.metadata{font-size:21rpx;color:#777;margin:8rpx 0}.rule-toggle{display:inline-block;padding:0;margin:0;color:#777;font-size:21rpx}.benefit{flex:0 0 154rpx;max-width:40%;text-align:center;overflow-wrap:anywhere}.money{color:var(--view-theme,#e93323);font-size:34rpx;font-weight:700}.minimum{color:#666;font-size:20rpx;margin:6rpx 0 12rpx}.claim{margin:0;padding:8rpx 12rpx;background:var(--view-theme,#e93323);color:#fff;font-size:22rpx;border-radius:30rpx;line-height:1.5}.claim:disabled,.claimed{background:#ccc;color:white}.rule,.claim-reason{padding:14rpx 20rpx;border-top:1px solid #f3f3f3;line-height:1.6;color:#666;overflow-wrap:anywhere}.rule{font-size:23rpx}.claim-reason .rule-toggle{margin-left:14rpx}.notice,.recovery,.state{padding:20rpx;text-align:center;color:#888;line-height:1.6;overflow-wrap:anywhere}.recovery{background:white;border-radius:14rpx}.recovery button,.state button{background:white;font-size:24rpx;max-width:350rpx;margin:12rpx auto 0;color:var(--view-theme,#e93323)}.notice{color:#98601c}.error{color:#b13c31}.more{display:block;width:100%;padding:20rpx}.coupon-center button:disabled{opacity:.65}
</style>
