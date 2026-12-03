<template>
  <ThemePage>
  <view class="activity-page">
    <button @tap="goPresale">预售专区 · 查看全款预售</button>
    <button @tap="goNewcomer">新人礼 · 查看专享福利</button>
    <!-- Tab 切换 -->
    <view class="tabs">
      <view
        v-for="t in tabs"
        :key="t.key"
        class="tab"
        :class="{ active: active === t.key }"
        @tap="switchTab(t.key)"
      >
        {{ t.name }}
      </view>
    </view>

    <!-- 秒杀 -->
    <view v-if="active === 'seckill'" class="body">
      <view class="time-slots">
        <button
          v-for="s in slots"
          :key="s.id"
          class="slot"
          :class="{ active: selectedTime === s.id }"
          :disabled="!s.start_time || !s.end_time"
          @tap="loadSeckill(s.id)"
        >
          <text class="slot-time">{{ s.start_time || '—' }} - {{ s.end_time || '—' }}</text>
          <text class="slot-status">{{ s.state }}</text>
        </button>
      </view>
      <button size="mini" :disabled="seckillLoading" @tap="loadSeckill()">刷新秒杀时段</button>
      <view class="notice">时段时间为北京时间，购买资格以结算校验为准。</view>
      <view v-if="seckillLoading" class="notice">正在加载秒杀商品…</view>
      <view v-if="seckillError" class="error">{{ seckillError }}<button v-if="selectedTime" size="mini" :disabled="seckillLoading" @tap="loadSeckill(selectedTime, seckillPage)">重试列表</button></view>
      <view v-if="seckillList.length" class="goods-list">
        <view v-for="g in seckillList" :key="g.id" class="goods-item" @tap="goSeckill(g.id)">
          <view v-if="g.image" class="seckill-cover">
            <image :src="g.image" mode="aspectFill" class="seckill-image" />
            <image v-if="g.activity_image" :src="g.activity_image" mode="aspectFit" class="seckill-frame" />
          </view>
          <view class="goods-info">
            <view class="goods-name"><text v-if="g.brand_name" class="seckill-brand">{{ g.brand_name }}</text>{{ g.title }}</view>
            <view v-if="g.store_label?.length" class="seckill-labels">
              <view v-for="label in g.store_label" :key="label.id" class="seckill-label">
                <image v-if="label.icon" :src="label.icon" mode="aspectFit" class="seckill-label-icon" />
                <text>{{ label.label_name }}</text>
              </view>
            </view>
            <view class="goods-price">
              <text class="price">¥{{ g.price }}</text>
              <text class="ot-price">¥{{ g.ot_price }}</text>
            </view>
            <text v-if="slots.find(slot => slot.id === selectedTime)?.status === 1 && typeof g.percent === 'number' && g.percent >= 0 && g.percent <= 100" class="seckill-progress">已抢{{ g.percent }}%</text>
          </view>
        </view>
      </view>
      <view v-else-if="!seckillLoading && !seckillError" class="empty">{{ slots.length ? '当前时段暂无秒杀商品' : '暂无秒杀时段' }}</view>
      <view v-if="selectedTime" class="pagination">
        <button size="mini" :disabled="seckillLoading || seckillPage <= 1" @tap="loadSeckill(selectedTime, seckillPage - 1)">上一页</button>
        <text>第 {{ seckillPage }} 页</text>
        <button size="mini" :disabled="seckillLoading || !!seckillError || seckillList.length < 20" @tap="loadSeckill(selectedTime, seckillPage + 1)">下一页</button>
      </view>
    </view>

    <!-- 砍价 -->
    <view v-if="active === 'bargain'" class="body">
      <button size="mini" :disabled="bargainLoading" @tap="loadBargain(bargainPage)">刷新砍价列表</button>
      <view v-if="bargainLoading" class="notice">正在加载砍价商品…</view>
      <view v-if="bargainError" class="error">{{ bargainError }}<button size="mini" :disabled="bargainLoading" @tap="loadBargain(bargainPage)">重试砍价列表</button></view>
      <view v-if="bargainList.length" class="goods-list">
        <view v-for="g in bargainList" :key="g.id" class="goods-item" @tap="goBargain(g.id)">
          <image v-if="g.image" :src="g.image" mode="aspectFill" class="combination-cover" />
          <view class="goods-info">
            <view class="goods-name"><text v-if="g.brand_name" class="seckill-brand">{{ g.brand_name }}</text>{{ g.title }}</view>
            <text v-if="g.people !== undefined" class="combination-info">{{ g.people }}人正在参与</text>
            <view class="goods-price">
              <text class="price">可砍至 ¥{{ g.minimum }}</text>
              <text v-if="g.ot_price !== undefined" class="ot-price">¥{{ g.ot_price }}</text>
            </view>
            <text class="combination-info">起价 ¥{{ g.price }}</text>
          </view>
          <view class="go-btn" @tap.stop="goBargain(g.id)">去砍价</view>
        </view>
      </view>
      <view v-else-if="!bargainLoading && !bargainError" class="empty">当前页暂无砍价商品</view>
      <view class="pagination">
        <button size="mini" :disabled="bargainLoading || bargainPage <= 1" @tap="loadBargain(bargainPage - 1)">上一页</button>
        <text>第 {{ bargainPage }} 页</text>
        <button size="mini" :disabled="bargainLoading || !!bargainError || bargainList.length < 20 || bargainPage >= 10000" @tap="loadBargain(bargainPage + 1)">下一页</button>
      </view>
      <view class="my-link" @tap="goMyBargain">我的砍价 ›</view>
    </view>

    <!-- 拼团 -->
    <view v-if="active === 'combination'" class="body">
      <button size="mini" :disabled="combinationLoading" @tap="loadCombination(combinationPage)">刷新拼团列表</button>
      <view v-if="combinationLoading" class="notice">正在加载拼团商品…</view>
      <view v-if="combinationError" class="error">{{ combinationError }}<button size="mini" :disabled="combinationLoading" @tap="loadCombination(combinationPage)">重试拼团列表</button></view>
      <view v-if="combinationList.length" class="goods-list">
        <view v-for="g in combinationList" :key="g.id" class="goods-item" @tap="goCombination(g.id)">
          <image v-if="g.image" :src="g.image" mode="aspectFill" class="combination-cover" />
          <view class="goods-info">
            <view class="goods-name"><text v-if="g.brand_name" class="seckill-brand">{{ g.brand_name }}</text>{{ g.title }}</view>
            <view class="goods-price">
              <text class="price">¥{{ g.price }}</text>
              <text class="ot-price">¥{{ g.product_price ?? g.ot_price }}</text>
            </view>
            <text class="combination-info">{{ g.people }}人团<template v-if="g.pink_count !== undefined"> · 已拼{{ g.pink_count }}份</template></text>
          </view>
          <view class="go-btn">去拼团</view>
        </view>
      </view>
      <view v-else-if="!combinationLoading && !combinationError" class="empty">当前页暂无拼团活动</view>
      <view class="pagination">
        <button size="mini" :disabled="combinationLoading || combinationPage <= 1" @tap="loadCombination(combinationPage - 1)">上一页</button>
        <text>第 {{ combinationPage }} 页</text>
        <button size="mini" :disabled="combinationLoading || !!combinationError || combinationList.length < 20" @tap="loadCombination(combinationPage + 1)">下一页</button>
      </view>
    </view>
    <view v-if="active === 'lottery'" class="body">
      <view class="lottery-entry" @tap="goLottery">
        <text class="lottery-kicker">LUCKY DRAW</text>
        <text class="lottery-title">幸运抽奖</text>
        <text class="lottery-copy">积分、余额、支付、评价与邀请都能参与</text>
        <view class="lottery-button">立即参与 ›</view>
      </view>
    </view>
    <DiySuspendedNavigation />
  </view>
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { ref } from "vue";
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { apiSeckillCatalogIndex, apiSeckillCatalogPage } from '@/api/seckill';
import type { SeckillSlot, SeckillItem } from '../../../../common/seckillPurchase';
import { apiCombinationCatalogPage } from '@/api/combination';
import type { CombinationItem } from '../../../../common/combinationPurchase';
import { apiBargainCatalogPage } from '@/api/bargain';
import type { BargainItem } from '../../../../common/bargainPurchase';

const tabs = [
  { key: "seckill", name: "限时秒杀" },
  { key: "bargain", name: "砍价" },
  { key: "combination", name: "拼团" },
  { key: "lottery", name: "抽奖" },
];
const active = ref("seckill");
const slots = ref<SeckillSlot[]>([]);
const seckillList = ref<SeckillItem[]>([]);
const selectedTime = ref(0), seckillPage = ref(1), seckillLoading = ref(false), seckillError = ref('');
let visible = false, seckillRevision = 0;
const bargainList = ref<BargainItem[]>([]);
const bargainPage = ref(1), bargainLoading = ref(false), bargainError = ref('');
let bargainRevision = 0;
const combinationList = ref<CombinationItem[]>([]);
const combinationPage = ref(1), combinationLoading = ref(false), combinationError = ref('');
let combinationRevision = 0;

async function loadSeckill(time?: number, page = 1) {
  if (!visible || active.value !== 'seckill') return;
  const current = ++seckillRevision;
  seckillLoading.value = true; seckillError.value = ''; seckillList.value = []; seckillPage.value = page;
  if (!time) { slots.value = []; selectedTime.value = 0; }
  else selectedTime.value = time;
  try {
    if (!time) {
      const idx = await apiSeckillCatalogIndex();
      if (current !== seckillRevision || !visible) return;
      slots.value = idx.seckillTime;
      const act = idx.seckillTime[idx.seckillTimeIndex] ?? idx.seckillTime.find(slot => slot.start_time && slot.end_time);
      if (!act) return;
      time = act.id; selectedTime.value = time;
    }
    const list = await apiSeckillCatalogPage(time, page);
    if (current === seckillRevision && visible) seckillList.value = list;
  } catch (e) { if (current === seckillRevision && visible) seckillError.value = e instanceof Error ? e.message : '秒杀列表加载失败'; }
  finally { if (current === seckillRevision && visible) seckillLoading.value = false; }
}

async function loadBargain(page = 1) {
  if (!visible || active.value !== 'bargain') return;
  const current = ++bargainRevision;
  bargainList.value = []; bargainError.value = ''; bargainLoading.value = true; bargainPage.value = page;
  try {
    const rows = await apiBargainCatalogPage(page);
    if (current === bargainRevision && visible) bargainList.value = rows;
  } catch (e) { if (current === bargainRevision && visible) bargainError.value = e instanceof Error ? e.message : '砍价列表加载失败'; }
  finally { if (current === bargainRevision && visible) bargainLoading.value = false; }
}

async function loadCombination(page = 1) {
  if (!visible || active.value !== 'combination') return;
  const current = ++combinationRevision;
  combinationList.value = []; combinationError.value = ''; combinationLoading.value = true; combinationPage.value = page;
  try {
    const rows = await apiCombinationCatalogPage(page);
    if (current === combinationRevision && visible) combinationList.value = rows;
  } catch (e) { if (current === combinationRevision && visible) combinationError.value = e instanceof Error ? e.message : '拼团列表加载失败'; }
  finally { if (current === combinationRevision && visible) combinationLoading.value = false; }
}

function switchTab(key: string) {
  if (!tabs.some(tab => tab.key === key)) return;
  seckillRevision++; seckillList.value = []; seckillLoading.value = false;
  combinationRevision++; combinationList.value = []; combinationLoading.value = false;
  bargainRevision++; bargainList.value = []; bargainLoading.value = false;
  active.value = key;
  if (key === "seckill") loadSeckill();
  if (key === "bargain") loadBargain();
  if (key === "combination") loadCombination();
}

function goSeckill(id: number) {
  if (!visible || active.value !== 'seckill' || seckillLoading.value || !seckillList.value.some(item => item.id === id)) return;
  uni.navigateTo({ url: `/pages/activity/seckillDetail?id=${id}` });
}

function goBargain(id: number) {
  if (!visible || active.value !== 'bargain' || bargainLoading.value || !bargainList.value.some(item => item.id === id)) return;
  uni.navigateTo({ url: `/pages/activity/bargainDetail?id=${id}` });
}

function goCombination(id: number) {
  if (!visible || active.value !== 'combination' || combinationLoading.value || !combinationList.value.some(item => item.id === id)) return;
  uni.navigateTo({ url: `/pages/activity/detail?id=${id}` });
}

function goMyBargain() {
  if (!visible || active.value !== 'bargain') return;
  uni.navigateTo({ url: `/pages/activity/bargainDetail?mine=1` });
}

function goLottery() {
  uni.navigateTo({ url: "/pages/activity/lottery" });
}

function goPresale() {
  if (!visible) return;
  uni.navigateTo({ url: '/pages/activity/presale', fail: () => {
    if (visible) uni.showToast({ title: '预售专区打开失败，请重试', icon: 'none' });
  } });
}

function goNewcomer() {
  if (!visible) return;
  uni.navigateTo({ url: '/pages/activity/new_customer/index', fail: () => {
    if (visible) uni.showToast({ title: '新人礼打开失败，请重试', icon: 'none' });
  } });
}

onLoad(query => { if (tabs.some(tab => tab.key === query?.type)) active.value = query!.type!; });
onShow(() => { visible = true; if (active.value === 'seckill') void loadSeckill(); if (active.value === 'combination') void loadCombination(); if (active.value === 'bargain') void loadBargain(); });
function suspendSeckill() {
  visible = false; seckillRevision++; seckillList.value = []; seckillLoading.value = false;
  combinationRevision++; combinationList.value = []; combinationLoading.value = false;
  bargainRevision++; bargainList.value = []; bargainLoading.value = false;
}
onHide(suspendSeckill); onUnload(suspendSeckill);
</script>

<style scoped>
.activity-page {
  padding: 20rpx;
}

.tabs {
  display: flex;
  background: #fff;
  border-radius: 16rpx;
  padding: 8rpx;
  margin-bottom: 20rpx;
}

.tab {
  flex: 1;
  text-align: center;
  padding: 18rpx 0;
  font-size: 28rpx;
  color: #666;
  border-radius: 12rpx;
}

.tab.active {
  background: var(--view-theme, #e93323);
  color: #fff;
  font-weight: 600;
}

.time-slots {
  display: flex;
  gap: 12rpx;
  margin-bottom: 20rpx;
  overflow-x: auto;
}

.slot {
  flex-shrink: 0;
  background: #fff;
  border-radius: 12rpx;
  padding: 14rpx 24rpx;
  text-align: center;
  border: 2rpx solid transparent;
}

.slot.active {
  border-color: var(--view-theme, #e93323);
}

.slot-time {
  display: block;
  font-size: 24rpx;
  font-weight: 600;
}

.slot-status {
  display: block;
  font-size: 20rpx;
  color: #999;
  margin-top: 4rpx;
}

.slot.active .slot-status {
  color: var(--view-theme, #e93323);
}

.goods-list {
  background: #fff;
  border-radius: 16rpx;
  padding: 0 24rpx;
}

.goods-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 24rpx 0;
  border-bottom: 1rpx solid #f7f7f7;
}

/* The legacy list's admitted cover, frame and visible labels are display-only. */
.combination-cover { flex: 0 0 160rpx; width: 160rpx; height: 160rpx; margin-right: 18rpx; border-radius: 12rpx; }
.combination-info { font-size: 22rpx; color: #666; }
.seckill-cover { position: relative; flex: 0 0 160rpx; height: 160rpx; margin-right: 18rpx; overflow: hidden; border-radius: 12rpx; }
.seckill-image, .seckill-frame { position: absolute; inset: 0; width: 100%; height: 100%; }
.seckill-frame { pointer-events: none; }
.seckill-brand { margin-right: 8rpx; color: var(--view-theme, #e93323); font-weight: 600; }
.seckill-labels { display: flex; flex-wrap: wrap; gap: 6rpx; margin: 0 0 8rpx; }
.seckill-label { display: flex; align-items: center; gap: 4rpx; padding: 2rpx 8rpx; border: 1rpx solid #e7e7e7; border-radius: 6rpx; font-size: 20rpx; color: #666; }
.seckill-label-icon { width: 22rpx; height: 22rpx; }
.seckill-progress { font-size: 22rpx; color: var(--view-theme, #e93323); }
.goods-info {
  flex: 1;
  min-width: 0;
}

.goods-name {
  font-size: 28rpx;
  color: #333;
  margin-bottom: 10rpx;
}

.goods-price {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
}

.price {
  font-size: 32rpx;
  color: var(--view-priceColor, #e93323);
  font-weight: 700;
}

.ot-price {
  font-size: 22rpx;
  color: #999;
  text-decoration: line-through;
}

.go-btn {
  background: var(--view-theme, #e93323);
  color: #fff;
  font-size: 24rpx;
  padding: 12rpx 28rpx;
  border-radius: 32rpx;
  flex-shrink: 0;
}

.empty {
  text-align: center;
  color: #999;
  font-size: 24rpx;
  padding: 80rpx 0;
}

.my-link {
  text-align: center;
  color: var(--view-theme, #e93323);
  font-size: 26rpx;
  margin-top: 20rpx;
  padding: 20rpx;
}
.minimum-price { font-size: 22rpx; color: #777; }
.notice { margin: 18rpx 0; font-size: 24rpx; color: #666; line-height: 1.6; }
.error { color: #a72823; margin: 20rpx 0; }
.pagination { display: flex; align-items: center; justify-content: center; gap: 16rpx; padding: 20rpx 0; font-size: 24rpx; }

.lottery-entry {
  min-height: 300rpx;
  padding: 44rpx 36rpx;
  border-radius: 24rpx;
  color: #fff;
  background: linear-gradient(135deg, #6d2214, #ed5130 68%, #ffad56);
  box-shadow: 0 16rpx 40rpx rgba(170, 58, 32, 0.22);
  box-sizing: border-box;
}

.lottery-kicker, .lottery-title, .lottery-copy {
  display: block;
}

.lottery-kicker { font-size: 20rpx; letter-spacing: 4rpx; opacity: 0.72; }
.lottery-title { margin-top: 20rpx; font-size: 46rpx; font-weight: 800; }
.lottery-copy { margin-top: 12rpx; font-size: 24rpx; opacity: 0.86; }
.lottery-button { display: inline-block; margin-top: 34rpx; padding: 14rpx 24rpx; border: 1rpx solid rgba(255,255,255,.45); border-radius: 999rpx; background: rgba(255,255,255,.14); font-size: 24rpx; }
</style>
