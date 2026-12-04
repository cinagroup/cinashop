<template>
  <ThemePage>
  <view class="home">
    <view v-if="showOpenAdv" class="open-adv-mask" @tap="closeOpenAdv">
      <view class="open-adv-card" @tap.stop>
        <video
          v-if="openAdv.type === 'video'"
          class="open-adv-media"
          :src="openAdv.video_link"
          autoplay
          muted
          object-fit="cover"
          @ended="closeOpenAdv"
        />
        <image
          v-else
          class="open-adv-media"
          :src="openAdvImage"
          mode="aspectFill"
          @tap="followOpenAdv"
        />
        <view class="open-adv-close" @tap="closeOpenAdv">跳过</view>
      </view>
    </view>

    <HomeCouponDiscovery v-else-if="homeCouponPresentation" :presentation="homeCouponPresentation" @close="homeCouponDiscovery.close" @browse="homeCouponDiscovery.browse" />

    <view class="home-content" :inert="homePopupActive || undefined" :aria-hidden="homePopupActive || undefined"
      @touchstart.capture="markHomeInteraction" @mousedown.capture="markHomeInteraction" @click.capture="markHomeInteraction" @keydown.capture="markHomeInteraction">
    <view v-if="(diyLoading || diyPhase === 'idle') && !diyPage" class="diy-state">正在加载首页…</view>
    <view v-else-if="diyError" class="diy-state diy-error">
      <text>{{ diyError }}</text>
      <button size="mini" @tap="loadDiy(true)">重新加载首页</button>
    </view>
    <view v-else-if="diyPage" class="diy-home" :style="diyStyle">
      <view v-if="diyLoading" class="diy-notice">正在核对页面配置…</view>
      <view v-else-if="diyOffline" class="diy-notice diy-offline">当前显示离线缓存 <button size="mini" @tap="loadDiy(true)">重新核实</button></view>
      <DiyHomeRenderer v-if="isDiyEnabled(diyPage.is_show)" :components="diyPage.value" :page-active="diyPageActive" :page-refreshing="diyPageRefreshing" :scroll-top="diyScrollTop" :load-more-signal="diyLoadMoreSignal" @closed="diyHost.close" />
      <view v-else class="diy-state">首页暂未开放</view>
    </view>

    <view v-else class="fallback-home">
    <view v-if="diyOffline" class="diy-notice diy-offline">当前显示离线缓存 <button size="mini" @tap="loadDiy(true)">重新核实</button></view>
    <!-- Logo -->
    <view class="logo-wrap">
      <image src="/static/logo.png" class="logo-img" mode="aspectFit" />
    </view>

    <!-- 搜索栏 -->
    <view class="search-bar" @tap="goSearch">
      <text class="search-placeholder">🔍 搜索商品</text>
    </view>

    <!-- 轮播图 Banner -->
    <swiper class="banner-swiper" indicator-dots autoplay circular :interval="4000">
      <swiper-item v-for="(banner, i) in banners" :key="i" @tap="goBanner(banner)">
        <image class="banner-img" :src="banner.image" mode="aspectFill" />
      </swiper-item>
    </swiper>

    <!-- PHP 菜单支持纯文字样式；图片仍由后台 DIY 配置提供。 -->
    <view class="quick-grid">
      <view class="quick-item" @tap="goActivity">
        <text class="quick-text">营销活动</text>
      </view>
      <view class="quick-item" @tap="goSign">
        <text class="quick-text">每日签到</text>
      </view>
      <view class="quick-item" @tap="goCouponCenter">
        <text class="quick-text">领券中心</text>
      </view>
      <view class="quick-item" @tap="goIntegral">
        <text class="quick-text">积分商城</text>
      </view>
      <view class="quick-item" @tap="goArticles">
        <text class="quick-text">品牌资讯</text>
      </view>
    </view>

    <!-- 分类入口 -->
    <scroll-view scroll-x class="cate-scroll" v-if="categories.length">
      <view class="cate-item" v-for="cate in categories" :key="cate.id" @tap="goCate(cate)">
        <image v-if="cate.pic" :src="cate.pic" class="cate-icon" mode="aspectFill" />
        <text class="cate-text">{{ cate.cate_name }}</text>
      </view>
    </scroll-view>

    <!-- 推荐商品 -->
    <view class="section-title">
      <image class="section-decoration" src="/static/php-assets/images/recommend_zs.png" mode="aspectFit" aria-hidden="true" />
      <text>为你推荐</text>
      <image class="section-decoration" src="/static/php-assets/images/recommend_zs.png" mode="aspectFit" aria-hidden="true" />
    </view>
    <view class="goods-grid">
      <view
        class="goods-card"
        v-for="item in goods"
        :key="item.id"
        @tap="goDetail(item.id)"
      >
        <image class="goods-image" :src="item.image || placeholder" mode="aspectFill" />
        <view class="goods-info">
          <view class="goods-name">{{ item.store_name }}</view>
          <view class="goods-bottom">
            <text class="price">¥{{ item.price }}</text>
            <text class="sales">已售 {{ item.sales }}{{ item.unit_name }}</text>
          </view>
        </view>
      </view>
    </view>

    <view v-if="!goods.length && !loading" class="empty fallback-empty">
      <image class="fallback-empty-image" src="/static/php-assets/images/empty-box.gif" mode="aspectFit" aria-hidden="true" />
      <text class="fallback-empty-text">暂无商品</text>
    </view>
    </view>

    <DiySuspendedNavigation v-if="diyCommunityVisible && !diyLoading && !diyError" />
    </view>
  </view>
  <DiyGlobalFooter :active="footerVisible" :blocked="diyPhase==='closed'" :modal="homePopupActive" @height="footerHeight=$event" />
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import DiyGlobalFooter from '@/components/diy/DiyGlobalFooter.vue';
import { useDiyFooterHost } from '@/composables/useDiyFooterHost';
const { visible: footerVisible, height: footerHeight } = useDiyFooterHost();
import { computed, onBeforeUnmount, ref, onMounted, watch } from "vue";
import { onShow, onHide, onUnload, onPageScroll, onReachBottom, onPullDownRefresh, onShareAppMessage, onShareTimeline } from "@dcloudio/uni-app";
import { apiGoodsList, apiCategory } from "@/api/product";
import type { GoodsItem, CategoryNode } from "@/types/product";
import { apiOpenAdv, type OpenAdvConfig } from "@/api/legacyContent";
import DiyHomeRenderer from "@/components/diy/DiyHomeRenderer.vue";
import DiySuspendedNavigation from "@/components/diy/DiySuspendedNavigation.vue";
import { diyPageStyle, isDiyEnabled, openDiyLink } from "@/utils/diy";
import { useDiyPageHost } from "@/composables/useDiyPageHost";
import { useAuthStore } from "@/stores/auth";
import HomeCouponDiscovery from '@/components/HomeCouponDiscovery.vue';
import { useHomeCouponDiscovery } from '@/composables/useHomeCouponDiscovery';
import { apiShareConfig, type ShareConfig } from "@/api/public";

const diyCommunityVisible = ref(false);
const diyScrollTop=ref(0),diyLoadMoreSignal=ref(0);
onPageScroll(event=>{if(diyCommunityVisible.value){diyScrollTop.value=event.scrollTop;if(event.scrollTop>0)markHomeInteraction();}});
onReachBottom(()=>{if(diyCommunityVisible.value)diyLoadMoreSignal.value++;});
let diyCommunityDisposed = false;
onShow(() => { if (!diyCommunityDisposed) { homeInteracted.value = false; diyCommunityVisible.value = true; void load(); void loadOpenAdv(); } });
onHide(() => { diyCommunityVisible.value = false; goodsGeneration++; loading.value = false; invalidateOpenAdv(); });
onUnload(() => { diyCommunityDisposed = true; diyCommunityVisible.value = false; goodsGeneration++; invalidateOpenAdv(); homeCouponDiscovery.dispose(); diyHost.dispose(); });

const goods = ref<GoodsItem[]>([]);
const categories = ref<CategoryNode[]>([]);
const loading = ref(true);
const diyHost = useDiyPageHost(() => 0, () => diyCommunityVisible.value);
const { page: diyPage, loading: diyLoading, error: diyError, phase: diyPhase, offline: diyOffline, available: diyPageActive, refreshing: diyPageRefreshing } = diyHost;
const loadDiy = (force = false) => diyHost.reload(force);
const diyStyle = computed(() => diyPageStyle(diyPage.value, diyHost.appearanceAvailable.value));
const auth = useAuthStore();
const goodsOwner = () => `${auth.uid}:${auth.token}:${auth.sessionVersion}`;
let goodsGeneration = 0;
const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Crect fill='%23eee' width='100%25' height='100%25'/%3E%3C/svg%3E";
const showOpenAdv = ref(false), openAdvSettled = ref(false), homeInteracted = ref(false);
let openAdvRequested = false, openAdvGeneration = 0;
const homeCouponDiscovery = useHomeCouponDiscovery({
  active: () => diyCommunityVisible.value && !diyCommunityDisposed,
  // Neither the opening ad nor a closed/unverified DIY home is available
  // for a second automatic modal. User-driven DIY interactions take priority.
  ready: () => openAdvSettled.value && !showOpenAdv.value && !homeInteracted.value && !diyOffline.value
    && (diyPhase.value === 'empty' || diyPageActive.value),
});
const { presentation: homeCouponPresentation } = homeCouponDiscovery;
const homePopupActive = computed(() => showOpenAdv.value || !!homeCouponPresentation.value);
function markHomeInteraction() { if (!homePopupActive.value) homeInteracted.value = true; }
const openAdv = ref<OpenAdvConfig>({
  status: 0,
  time: 3,
  interval_time: 24,
  type: "pic",
  value: [],
  video_link: "",
});
let openAdvTimer: ReturnType<typeof setTimeout> | null = null;
const openAdvItem = computed(() => openAdv.value.value.find((item) => item.status === 1 && item.img));
const openAdvImage = computed(() => openAdvItem.value?.img ?? "");
const shareConfig = ref<ShareConfig>({ img: "", title: "CinaShop", synopsis: "" });

const banners = [
  { image: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=750&h=300&fit=crop", link: "/pages/activity/index" },
  { image: "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=750&h=300&fit=crop", link: "/pages/user/sign" },
  { image: "https://images.unsplash.com/photo-1607083206869-4c7672e72a8a?w=750&h=300&fit=crop", link: "/pages/user/integral" },
];

async function load() {
  if (!diyCommunityVisible.value || diyCommunityDisposed) return;
  const generation = ++goodsGeneration, owner = goodsOwner();
  const current = () => diyCommunityVisible.value && !diyCommunityDisposed && generation === goodsGeneration && owner === goodsOwner();
  loading.value = true;
  try {
    const [g, c] = await Promise.all([
      apiGoodsList({ page: 1, limit: 8 }),
      apiCategory(),
    ]);
    if (!current()) return;
    goods.value = g.list;
    categories.value = c.slice(0, 8);
  } catch (e) {
    if (current()) console.error("首页加载失败", e);
  } finally {
    if (current()) loading.value = false;
  }
}

watch(goodsOwner, () => { goodsGeneration++; goods.value = []; loading.value = false; if (diyCommunityVisible.value) void load(); }, { flush: "sync" });

async function loadOpenAdv() {
  if (!diyCommunityVisible.value || diyCommunityDisposed || openAdvRequested) return;
  openAdvRequested = true;
  const generation = ++openAdvGeneration;
  const current = () => diyCommunityVisible.value && !diyCommunityDisposed && generation === openAdvGeneration;
  try {
    const config = await apiOpenAdv();
    if (!current() || homeInteracted.value) return;
    if (config.status !== 1) return;
    if (config.type === "pic" && !config.value.some((item) => item.status === 1 && item.img)) return;
    if (config.type === "video" && !config.video_link) return;
    const lastShown = Number(uni.getStorageSync("cinashop_open_adv_last") || 0);
    const intervalMs = Math.max(0, config.interval_time) * 60 * 60 * 1_000;
    if (lastShown > 0 && intervalMs > 0 && Date.now() - lastShown < intervalMs) return;
    openAdv.value = config;
    showOpenAdv.value = true;
    openAdvTimer = setTimeout(closeOpenAdv, Math.max(1, config.time) * 1_000);
    try { uni.setStorageSync("cinashop_open_adv_last", Date.now()); } catch { /* Optional preference. */ }
  } catch {
    // 开屏内容失败不能阻断首页。
  } finally {
    if (current()) openAdvSettled.value = true;
  }
}
function invalidateOpenAdv() {
  if (!openAdvSettled.value) { openAdvGeneration++; openAdvRequested = false; }
  closeOpenAdv();
}

async function loadShareConfig() {
  try {
    shareConfig.value = await apiShareConfig();
  } catch {
    // 分享默认值失败不影响首页交易流程。
  }
}

onShareAppMessage(() => ({
  title: shareConfig.value.title || "CinaShop",
  path: "/pages/index/index",
  imageUrl: shareConfig.value.img || undefined,
}));

onShareTimeline(() => ({
  title: shareConfig.value.title || "CinaShop",
  imageUrl: shareConfig.value.img || undefined,
}));

function closeOpenAdv() {
  showOpenAdv.value = false;
  if (openAdvTimer) clearTimeout(openAdvTimer);
  openAdvTimer = null;
}

function followOpenAdv() {
  const link = openAdvItem.value?.link ?? "";
  homeInteracted.value = true;
  closeOpenAdv();
  openDiyLink(link);
}

function onSearch(e: { detail: { value: string } }) {
  uni.navigateTo({ url: `/pages/goods/list?keyword=${e.detail.value}` });
}

function goSearch() {
  uni.navigateTo({ url: "/pages/goods/search" });
}

function goActivity() {
  uni.navigateTo({ url: "/pages/activity/index" });
}

function goSign() {
  uni.navigateTo({ url: "/pages/user/sign" });
}

function goCouponCenter() {
  uni.navigateTo({ url: "/pages/user/couponCenter" });
}

function goIntegral() {
  uni.navigateTo({ url: "/pages/user/integral" });
}

function goArticles() {
  uni.navigateTo({ url: "/pages/article/list" });
}

function goBanner(banner: { link: string }) {
  openDiyLink(banner.link);
}

function goCate(cate: CategoryNode) {
  // cate 是 tabbar 页, navigateTo 会静默失败 → switchTab + storage 定位
  uni.setStorageSync("cate_selected", cate.id);
  uni.switchTab({ url: "/pages/goods/cate" });
}

function goDetail(id: number) {
  uni.navigateTo({ url: `/pages/goods/detail?id=${id}` });
}

onPullDownRefresh(() => { markHomeInteraction(); void diyHost.refresh(load); });

onMounted(() => { void loadShareConfig(); });

onBeforeUnmount(invalidateOpenAdv);
</script>

<style scoped>
.home {
  min-height: 100vh;
}

.fallback-home {
  padding: 20rpx;
}

.diy-home {
  width: 100%;
  min-height: calc(100vh - var(--window-top, 0px) - var(--window-bottom, 0px));
  padding: 1rpx 0 40rpx;
  box-sizing: border-box;
}

.diy-state {
  padding: 160rpx 24rpx;
  color: #999;
  text-align: center;
}
.diy-error { display: flex; flex-direction: column; align-items: center; gap: 24rpx; }
.diy-notice { padding: 16rpx 24rpx; font-size: 24rpx; color: #666; background: #fff7e8; }
.diy-notice button { display: inline-block; margin-left: 12rpx; }

.open-adv-mask {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
  background: rgba(0, 0, 0, 0.72);
  box-sizing: border-box;
}

.open-adv-card {
  position: relative;
  width: 640rpx;
  max-width: 88vw;
  max-height: 78vh;
  overflow: hidden;
  border-radius: 24rpx;
  background: #111;
}

.open-adv-media {
  display: block;
  width: 100%;
  height: 760rpx;
  max-height: 72vh;
}

.open-adv-close {
  position: absolute;
  top: 20rpx;
  right: 20rpx;
  padding: 10rpx 22rpx;
  border-radius: 28rpx;
  color: #fff;
  font-size: 24rpx;
  background: rgba(0, 0, 0, 0.58);
}

.logo-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 20rpx;
}

.logo-img {
  width: 240rpx;
  height: 100rpx;
}

.search-bar {
  background: #fff;
  border-radius: 40rpx;
  padding: 20rpx 30rpx;
  margin-bottom: 20rpx;
}

.search-placeholder {
  font-size: 28rpx;
  color: #999;
}

.activity-entry {
  display: none;
}

.banner-swiper {
  width: 100%;
  height: 300rpx;
  border-radius: 16rpx;
  overflow: hidden;
  margin-bottom: 20rpx;
}

.banner-img {
  width: 100%;
  height: 300rpx;
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  row-gap: 24rpx;
  background: #fff;
  border-radius: 16rpx;
  padding: 20rpx 0;
  margin-bottom: 20rpx;
}

.quick-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  /* Keep the text-only entries as comfortable touch targets. */
  min-height: 88rpx;
  padding: 10rpx 0;
}

.quick-text {
  font-size: 24rpx;
  line-height: 36rpx;
  color: #333;
}

.fallback-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 82rpx 0 160rpx;
  border-radius: 24rpx;
  background: #fff;
}

.fallback-empty-image {
  width: 440rpx;
  max-width: 100%;
  height: 360rpx;
}

.fallback-empty-text {
  padding-top: 16rpx;
  color: #999;
  font-size: 26rpx;
  line-height: 36rpx;
}

.act-icon {
  font-size: 36rpx;
  margin-right: 16rpx;
}

.act-text {
  flex: 1;
  font-size: 28rpx;
  font-weight: 600;
}

.act-arrow {
  font-size: 32rpx;
}

.cate-scroll {
  white-space: nowrap;
  margin-bottom: 20rpx;
}

.cate-item {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  margin-right: 30rpx;
  width: 100rpx;
}

.cate-icon {
  width: 80rpx;
  height: 80rpx;
  border-radius: 50%;
  background: #f8f8f8;
}

.cate-text {
  font-size: 24rpx;
  margin-top: 8rpx;
  color: #555;
}

.section-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  font-size: 32rpx;
  font-weight: 500;
  line-height: 44rpx;
  margin: 40rpx 0 24rpx;
  color: #333;
}

.section-decoration {
  width: 42rpx;
  height: 36rpx;
  flex-shrink: 0;
}
</style>
