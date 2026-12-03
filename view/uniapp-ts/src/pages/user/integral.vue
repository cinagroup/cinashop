<template>
  <ThemePage>
  <view class="integral-page">
    <!-- 我的积分 -->
    <view class="points-card">
      <view class="points-label">我的积分</view>
      <view class="points-num">{{ points }}</view>
      <view class="points-action" @tap="goSign">✍️ 去签到</view>
    </view>
    <view class="mall-nav">
      <button size="mini" :disabled="locked" @tap="goPoints">我的积分</button>
      <button size="mini" :disabled="locked" @tap="goLogs">积分明细</button>
      <button size="mini" :disabled="locked" @tap="goExchangeOrders">兑换记录</button>
      <button size="mini" :disabled="locked" @tap="goLottery">积分抽奖</button>
    </view>
    <view v-if="homeError" class="list-error" role="alert">{{ homeError }}</view>
    <view v-if="recommended.length" class="recommended">
      <view class="section-title">热门推荐</view>
      <scroll-view scroll-x class="recommended-scroll">
        <view class="recommended-row">
          <view v-for="g in recommended" :key="g.id" class="recommended-card" @tap="openDetail(g.id)">
            <image class="recommended-image" :src="g.image || placeholder" mode="aspectFill" />
            <view class="goods-name">{{ g.title }}</view>
            <text class="sales">已有{{ g.sales }}人兑换</text>
            <view class="recommended-price">{{ g.integral }}积分<text v-if="g.price > 0"> +¥{{ g.price }}</text></view>
          </view>
        </view>
      </scroll-view>
    </view>
    <view class="section-title">积分商品</view>
    <view v-if="categoryError" class="list-error" role="alert">{{ categoryError }}</view>
    <scroll-view scroll-x class="range-scroll">
      <view class="range-row">
        <button size="mini" :disabled="locked" :class="{ chosen: !selectedRange }" @tap="selectRange('')">全部</button>
        <button v-for="(range,index) in ranges" :key="range.value+'-'+index" size="mini" :disabled="locked"
          :class="{ chosen: selectedRange === range.value }" @tap="selectRange(range.value)">
          {{ range.label || range.value }}<text v-if="range.label !== range.value"> {{ range.value }}</text> 积分
        </button>
      </view>
    </scroll-view>

    <view v-if="listLoading" class="empty" role="status">正在读取积分商城…</view>
    <view v-if="listError" class="list-error" role="alert">{{ listError }}</view>
    <button size="mini" :disabled="listLoading || locked" @tap="load">刷新积分商城</button>
    <!-- 积分商品 -->
    <view v-if="list.length" class="goods-grid">
      <view v-for="g in list" :key="g.id" class="goods-card">
        <image
          class="goods-image"
          :src="integralImage(g.image) || placeholder"
          mode="aspectFill"
          @tap="openDetail(g.id)"
        />
        <view class="goods-info">
          <view class="goods-name"><text v-if="g.brand_name" class="brand">{{ g.brand_name }}</text>{{ g.title }}</view>
          <text class="sales">已有{{ g.sales }}人兑换</text>
          <view class="goods-bottom">
            <view class="integral-price">
              <text class="int-val">{{ g.integral }}</text>
              <text class="int-unit">积分</text>
              <text v-if="Number(g.price) > 0" class="cash-price">+¥{{ g.price }}</text>
            </view>
            <button class="exchange-btn" size="mini" :disabled="locked" @tap="exchange(g)">选择兑换规格</button>
          </view>
          <view class="goods-stock" v-if="Number(g.stock) <= 0">已兑完</view>
        </view>
      </view>
    </view>
    <view v-else-if="!listLoading && !listError" class="empty">暂无积分商品</view>
    <button v-if="hasMore && !listLoading && !listError && list.length" size="mini" :disabled="locked" @tap="loadMore">加载更多</button>
    <button v-if="listError" size="mini" :disabled="listLoading || locked" @tap="retryList">重试本页</button>

    <view v-if="skuVisible" class="mask" @tap="closeSku()">
      <view class="sku-sheet" @tap.stop>
        <view class="sku-title">{{ pendingDetail?.storeInfo.storeName }}</view>
        <view v-if="detailLoading" class="sheet-notice" role="status">正在读取规格…</view>
        <view v-if="purchaseError" class="list-error" role="alert">{{ purchaseError }}</view>
        <button v-if="!prepared" size="mini" :disabled="detailLoading || locked" @tap="reloadDetail">重新读取商品</button>
        <view class="sheet-scroll">
          <IntegralSkuSelection v-if="pendingDetail" :detail="pendingDetail" :selected="selected" :quantity="quantity"
            :disabled="locked || detailLoading || needsRefresh" @choose="choose" @quantity="setQuantity" @step="stepQuantity" />
          <view v-if="pendingDetail" class="sheet-notice">{{ integralLimitText(pendingDetail.storeInfo.onceNum, 'once') }}；{{ integralLimitText(pendingDetail.storeInfo.num, 'total') }}。库存、限购及最终积分与现金在结算时复核。</view>
          <view v-if="pendingDetail?.storeInfo.systemFormId" class="sheet-notice">订单确认页需要填写商品补充信息。</view>
        </view>
        <view class="sku-actions">
          <button :disabled="locked" @tap="closeSku()">取消</button>
          <button class="confirm-button" :disabled="!canBuy" :loading="submitting || navigating" @tap="confirmExchange">{{ prepared ? '继续结算' : '去结算' }}</button>
        </view>
      </view>
    </view>
  </view>
  <DiySuspendedNavigation />
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { ref, watch } from "vue";
import { onShow, onHide, onUnload, onReachBottom } from '@dcloudio/uni-app';
import { apiIntegralList, apiIntegralHome, apiIntegralCategories } from "@/api/activity";
import IntegralSkuSelection from '@/components/IntegralSkuSelection.vue';
import { useIntegralPurchase } from '@/composables/useIntegralPurchase';
import { useAuthStore } from '@/stores/auth';
import { integralImage, integralDetailUrl, integralLimitText } from '../../../../common/integralPurchase';
import { exchangeOrderListPath } from '../../../../common/orderListRoute';
import { parseIntegralCatalogue, parseIntegralHome, parseIntegralRanges, type IntegralCatalogueRow, type IntegralRange } from '../../../../common/integralCatalogue';
const auth = useAuthStore(), purchase = useIntegralPurchase('dialog');
const { active: skuVisible, detail: pendingDetail, selected, quantity, locked, loading: detailLoading,
  buying: submitting, navigating, error: purchaseError, prepared, needsRefresh, canBuy, choose, setQuantity, stepQuantity,
  load: reloadDetail, close: closeSku, purchase: confirmExchange } = purchase;
const PAGE_SIZE=20, HOT_LIMIT=10;
const list = ref<IntegralCatalogueRow[]>([]), recommended = ref<IntegralCatalogueRow[]>([]);
const ranges = ref<IntegralRange[]>([]), selectedRange = ref('');
const page = ref(0), hasMore = ref(true);
const points = ref('未登录'), listLoading = ref(false), listError = ref('');
const homeError = ref(''), categoryError = ref('');
let visible = false, generation = 0, listRevision = 0, disposed = false;
const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Crect fill='%23eee' width='100%25' height='100%25'/%3E%3C/svg%3E";
const currentContext = (value:number) => visible && !disposed && value===generation;
function clearCatalogue() {
  listRevision++; list.value=[]; page.value=0; hasMore.value=true; listLoading.value=false; listError.value='';
}
async function readPage(next:number, replace=false) {
  if (!visible || disposed || locked.value || !replace && (listLoading.value || !hasMore.value)) return;
  if(replace)clearCatalogue();
  const context=generation, revision=++listRevision, range=selectedRange.value;
  const current=()=>currentContext(context)&&revision===listRevision&&range===selectedRange.value;
  listLoading.value=true;listError.value='';
  try {
    const rows=parseIntegralCatalogue(await apiIntegralList({ page:next, limit:PAGE_SIZE, ...(range?{range}:{}) }), PAGE_SIZE);
    if(!current())return;
    const seen=new Set(list.value.map(row=>row.id));
    if(rows.some(row=>seen.has(row.id)))throw Error('积分目录已变化，请刷新列表');
    list.value=[...list.value,...rows];page.value=next;hasMore.value=rows.length===PAGE_SIZE;
  }catch(e){if(current())listError.value=e instanceof Error ? e.message : '积分商城读取失败';}
  finally{if(current())listLoading.value=false;}
}
function selectRange(value:string) {
  if(!visible||disposed||locked.value||value===selectedRange.value||value!==''&&!ranges.value.some(row=>row.value===value))return;
  selectedRange.value=value;void readPage(1,true);
}
function loadMore(){if(!listError.value)void readPage(page.value+1);}
function retryList(){void readPage(page.value+1);}
async function load() {
  if (!visible || disposed || locked.value) return;
  const current = ++generation; selectedRange.value=''; clearCatalogue();
  recommended.value=[];ranges.value=[];homeError.value='';categoryError.value='';
  points.value = auth.isLoggedIn ? '读取中' : '未登录';
  const catalog = readPage(1,true);
  const categories = (async()=>{
    try { const rows=parseIntegralRanges(await apiIntegralCategories()); if(currentContext(current))ranges.value=rows; }
    catch(e){if(currentContext(current))categoryError.value=e instanceof Error?e.message:'积分范围读取失败';}
  })();
  const home = auth.isLoggedIn ? (async()=>{
    try {
      const data=parseIntegralHome(await apiIntegralHome({ page:1, limit:HOT_LIMIT }), HOT_LIMIT);
      if(currentContext(current)){points.value=String(data.integral);recommended.value=data.list;}
    } catch(e) { if(currentContext(current)){points.value='暂不可读';homeError.value=e instanceof Error?e.message:'积分推荐读取失败';} }
  })() : Promise.resolve();
  await Promise.all([catalog,categories,home]);
}
function owns(id: number) { return visible&&!disposed&&[...list.value,...recommended.value].some(row=>row.id===id); }
async function exchange(item: IntegralCatalogueRow) { if (!locked.value && owns(item.id)) await purchase.open(item.id); }
function openDetail(id: number) { if (!locked.value && owns(id)) uni.navigateTo({ url: integralDetailUrl(id) }); }

function goSign() { if(visible&&!locked.value)uni.navigateTo({ url: "/pages/user/sign" }); }
function goLogs() { if(visible&&!locked.value)uni.navigateTo({ url: "/pages/user/integralLogs" }); }
function goPoints() { if(visible&&!locked.value)uni.navigateTo({ url: "/pages/user/points" }); }
function goExchangeOrders() { if (visible && !locked.value) uni.navigateTo({ url: exchangeOrderListPath }); }
function goLottery() { if(visible&&!locked.value)uni.navigateTo({ url: "/pages/activity/lottery?factor=1" }); }

watch(() => [auth.sessionVersion, auth.token, auth.uid], () => {
  const current=++generation; clearCatalogue(); recommended.value=[];ranges.value=[];selectedRange.value='';
  points.value=auth.isLoggedIn?'待读取':'未登录';homeError.value='';categoryError.value='';
  // Immediately clear the previous actor, then refresh only if the live page
  // still owns the new session. Old requests cannot repopulate either view.
  void Promise.resolve().then(()=>{if(currentContext(current)&&!locked.value)void load();});
}, { flush: 'sync' });
onShow(() => { if (!disposed) { visible = true; purchase.show(); void load(); } });
onReachBottom(loadMore);
onHide(() => { visible = false; generation++; listRevision++; listLoading.value = false; purchase.suspend(); });
onUnload(() => { disposed = true; visible = false; generation++; listRevision++; purchase.dispose(); });
</script>

<style scoped>
.integral-page {
  padding: 20rpx;
}

.points-card {
  background: linear-gradient(135deg, var(--view-theme, #e93323), var(--view-gradient, #FF7931));
  border-radius: 16rpx;
  padding: 30rpx;
  color: #fff;
  margin-bottom: 20rpx;
  display: flex;
  align-items: center;
}

.points-label {
  font-size: 24rpx;
  opacity: 0.9;
}

.points-num {
  font-size: 48rpx;
  font-weight: 700;
  flex: 1;
  padding-left: 20rpx;
}

.points-action {
  font-size: 24rpx;
  background: rgba(255, 255, 255, 0.2);
  padding: 10rpx 20rpx;
  border-radius: 28rpx;
}

.mall-nav, .range-row, .recommended-row { display:flex; gap:12rpx; margin:16rpx 0; }
.range-row, .recommended-row { align-items:stretch; }
.range-row button, .recommended-card { flex-shrink:0; }
.range-row .chosen { color:var(--view-theme, #e93323); border:1px solid currentColor; }
.section-title { font-weight:600; margin:20rpx 0 12rpx; }
.recommended-card { width:210rpx; background:#fff; padding:12rpx; border-radius:12rpx; }
.recommended-image { width:100%; height:190rpx; background:#f7f7f7; }
.recommended-price { font-size:24rpx; color:var(--view-theme, #e93323); font-weight:600; }
.brand { color:var(--view-theme, #e93323); margin-right:8rpx; font-weight:600; }
.sales { font-size:22rpx; color:#666; }
.goods-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
}

.goods-card {
  width: 48%;
  background: #fff;
  border-radius: 12rpx;
  margin-bottom: 20rpx;
  overflow: hidden;
  position: relative;
}

.goods-image {
  width: 100%;
  height: 300rpx;
  background: #f7f7f7;
}

.goods-info {
  padding: 16rpx;
}

.goods-name {
  font-size: 26rpx;
  height: 72rpx;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.goods-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 10rpx;
}

.integral-price {
  display: flex;
  align-items: baseline;
}

.int-val {
  font-size: 32rpx;
  font-weight: 700;
  color: var(--view-theme, #e93323);
}

.int-unit {
  font-size: 20rpx;
  color: var(--view-theme, #e93323);
}

.cash-price {
  font-size: 20rpx;
  color: #999;
  margin-left: 6rpx;
}

.exchange-btn {
  background: var(--view-theme, #e93323);
  color: #fff;
  font-size: 24rpx;
  padding: 8rpx 20rpx;
  border-radius: 26rpx;
}

.goods-stock {
  position: absolute;
  top: 120rpx;
  left: 0;
  right: 0;
  text-align: center;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  font-size: 26rpx;
  padding: 10rpx 0;
}

.empty {
  text-align: center;
  color: #999;
  font-size: 26rpx;
  padding: 100rpx 0;
}

.logs-link {
  background: #fff;
  border-radius: 16rpx;
  padding: 20rpx 24rpx;
  font-size: 26rpx;
  color: #666;
  margin-bottom: 20rpx;
}

.mask { position: fixed; inset: 0; z-index: 100; background: rgba(0, 0, 0, 0.5); display: flex; align-items: flex-end; }
.sku-sheet { width: 100%; max-height: 80vh; display:flex; flex-direction:column; padding: 28rpx 20rpx calc(28rpx + env(safe-area-inset-bottom)); box-sizing: border-box; background: #f5f5f5; border-radius: 24rpx 24rpx 0 0; }
.sheet-scroll {max-height:48vh;min-height:0;overflow-y:auto;}.sheet-notice {font-size:24rpx;line-height:1.7;color:#666;margin:16rpx 0;overflow-wrap:anywhere;}.list-error {color:#a72823;background:var(--view-minorColorT, rgba(233, 51, 35, 0.1));padding:16rpx;margin:16rpx 0;font-size:25rpx;line-height:1.7;overflow-wrap:anywhere;}
.sku-title { font-size: 30rpx; font-weight: 600; margin-bottom: 20rpx; }
.sku-options { display: flex; flex-wrap: wrap; gap: 14rpx; max-height: 42vh; overflow-y: auto; }
.sku-option { display: flex; flex-direction: column; gap: 6rpx; min-width: 200rpx; padding: 16rpx; background: #fff; border: 2rpx solid #eee; border-radius: 12rpx; font-size: 24rpx; }
.sku-option.active { color: var(--view-theme, #e93323); border-color: var(--view-theme, #e93323); }
.sku-option.disabled { opacity: 0.45; }
.quantity-row { display: flex; align-items: center; justify-content: space-between; margin-top: 24rpx; }
.quantity-stepper { display: flex; align-items: center; gap: 20rpx; }
.quantity-stepper button { margin: 0; }
.sku-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 16rpx; padding-top: 24rpx; }
.confirm-button { background: var(--view-theme, #e93323); color: #fff; }
</style>
