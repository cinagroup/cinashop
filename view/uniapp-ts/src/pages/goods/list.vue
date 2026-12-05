<template>
  <ThemePage>
  <view class="goods-list">
    <!-- 分类 tab (一级) -->
    <scroll-view scroll-x class="cate-bar" v-if="categories.length">
      <view
        class="cate-tab"
        :class="{ active: activeCateId === undefined }"
        @tap="switchCate(undefined)"
      >
        全部
      </view>
      <view
        class="cate-tab"
        v-for="cate in categories"
        :key="cate.id"
        :class="{ active: activeCateId === cate.id }"
        @tap="switchCate(cate.id)"
      >
        {{ cate.cate_name }}
      </view>
    </scroll-view>

    <!-- 排序栏 -->
    <view class="sort-bar">
      <view
        class="sort-item"
        :class="{ active: sortType === '' }"
        @tap="setSort('')"
      >
        综合
      </view>
      <view
        class="sort-item"
        :class="{ active: sortType === 'sales' }"
        @tap="setSort('sales')"
      >
        销量
      </view>
      <view
        class="sort-item"
        :class="{ active: sortType.startsWith('price') }"
        @tap="togglePrice"
      >
        价格 {{ sortType === "price_desc" ? "↓" : "↑" }}
      </view>
      <button class="filter-button" size="mini" :disabled="!!state.routeError" @tap="catalogue.open">筛选 <text v-if="selectedCount">({{ selectedCount }})</text></button>
    </view>
    <view v-if="state.base.ids" class="scope-note" data-catalogue-fixed-scope>指定商品范围 · {{ state.base.ids.split(',').length }} 件候选</view>
    <view v-if="selectedCount" class="scope-note">已选 {{ state.selected.brands.length }} 个品牌 · {{ state.selected.labels.length }} 个标签</view>
    <view v-if="state.open" class="filter-mask" @tap="catalogue.close">
      <view class="filter-drawer" role="dialog" aria-label="商品筛选" @tap.stop>
        <view class="drawer-heading"><text>商品筛选</text><button size="mini" @tap="catalogue.close">关闭</button></view>
        <view v-if="state.facetLoading" class="empty" role="status">正在读取筛选选项…</view>
        <view v-else-if="state.facetError" class="empty" role="alert">{{ state.facetError }}<button size="mini" @tap="catalogue.readFacets">重试筛选</button></view>
        <template v-else>
          <view v-for="group in groups" :key="group.key" class="filter-group">
            <text class="filter-title">{{ group.name }}</text>
            <view class="filter-options">
              <button v-for="choice in state.choices[group.key]" :key="choice.id" size="mini" :aria-pressed="state.draft[group.key].includes(choice.id)" :class="{ chosen: state.draft[group.key].includes(choice.id) }" @tap="catalogue.toggle(group.key, choice.id)">{{ choice.name }}</button>
              <text v-if="!state.choices[group.key].length" class="filter-empty">当前范围暂无选项</text>
              <button v-for="id in missingChoices(group.key)" :key="'missing-'+id" size="mini" class="chosen" @tap="removeDraft(group.key,id)">已选 #{{ id }} ×</button>
            </view>
          </view>
          <view class="filter-actions"><button @tap="catalogue.resetDraft">清除已选</button><button class="confirm-filter" @tap="catalogue.apply">确定筛选</button></view>
        </template>
      </view>
    </view>

    <!-- 商品网格 -->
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

    <view v-if="error" class="empty" role="alert">{{ error }}<button size="mini" @tap="catalogue.retry">重新读取商品</button></view>
    <view v-else-if="!goods.length && !loading" class="empty">暂无商品</view>
    <view v-if="loading" class="empty" role="status">正在读取商品…</view>

    <!-- 加载更多 -->
    <view v-if="goods.length && hasMore && !error" class="load-more" @tap="loadMore">加载更多</view>
    <view v-if="goods.length && !hasMore && !error && !loading" class="load-more">没有更多了</view>
  </view>
  <DiySuspendedNavigation />
  </ThemePage>
</template>

<script setup lang="ts">
import ThemePage from '@/components/ThemePage.vue';
import { computed, reactive, ref, watch } from 'vue';
import { onLoad, onShow, onHide, onUnload, onReachBottom } from '@dcloudio/uni-app';
import { apiCategoryProducts, apiCategoryTree } from '@/api/product';
import { apiCatalogueFacets } from '@/api/ordinaryCatalogue';
import { useAuthStore } from '@/stores/auth';
import { categoryPath, type CategoryProduct } from '../../../../common/categoryCatalog';
import { catalogueRouteKeys, catalogueState, ordinaryCatalogue, type CatalogueGroup, type CatalogueSort } from '../../../../common/ordinaryCatalogue';
import type { CategoryNode } from '@/types/product';

const auth=useAuthStore(),visible=ref(false),categories=ref<CategoryNode[]>([]),activeCateId=ref<number|undefined>();
const state=reactive(catalogueState<CategoryProduct>()),limit=10;
let disposed=false,categoryGeneration=0,lastRoute='';
function persisted(){try{return String(uni.getStorageSync('uni_token')||'')===auth.token&&(Number(uni.getStorageSync('uni_uid'))||0)===auth.uid;}catch{return false;}}
function owner(){const actor={version:auth.sessionVersion,token:auth.token,uid:auth.uid};return ()=>visible.value&&!disposed&&persisted()&&actor.version===auth.sessionVersion&&actor.token===auth.token&&actor.uid===auth.uid;}
const catalogue=ordinaryCatalogue(state,{limit,currentActor:owner,products:params=>apiCategoryProducts(params),facets:params=>apiCatalogueFacets({...params})});
const goods=computed(()=>state.list),loading=computed(()=>state.loading),hasMore=computed(()=>state.hasMore),sortType=computed(()=>state.sort),error=computed(()=>state.error);
const selectedCount=computed(()=>state.selected.brands.length+state.selected.labels.length),groups=[{key:'brands',name:'品牌'},{key:'labels',name:'商品标签'}] as const;
function missingChoices(group:CatalogueGroup){return state.draft[group].filter(id=>!state.choices[group].some(choice=>choice.id===id));}
function removeDraft(group:CatalogueGroup,id:number){if(state.open&&missingChoices(group).includes(id))state.draft[group]=state.draft[group].filter(value=>value!==id);}
const placeholder="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Crect fill='%23eee' width='100%25' height='100%25'/%3E%3C/svg%3E";

function fetch(reset=false){return reset?catalogue.load():catalogue.load(state.page+1,true);}
function setSort(type:CatalogueSort){if(!owner()()||state.routeError)return;state.sort=type;return fetch(true);}
function togglePrice(){return setSort(state.sort==='price_asc'?'price_desc':'price_asc');}
function switchCate(id:number|undefined){if(!owner()()||state.routeError)return;activeCateId.value=id;return catalogue.changeCategory(id);}
function goDetail(id:number){if(owner()()&&!state.loading&&!state.error&&state.list.some(item=>item.id===id))uni.navigateTo({url:`/pages/goods/detail?id=${id}`});}
function loadMore(){if(hasMore.value&&!error.value)return fetch();}
function fingerprint(options:Record<string,unknown>){return JSON.stringify(catalogueRouteKeys.map(key=>[key,options[key]??null]));}
function setRoute(options:Record<string,unknown>){categoryGeneration++;lastRoute=fingerprint(options);catalogue.route(options);const selected=state.base.tid??state.base.sid??state.base.cid;activeCateId.value=selected?categoryPath(categories.value,selected)[0]?.id:undefined;}
async function readCategories(){
  const current=owner(),request=++categoryGeneration;if(!current()||state.routeError)return;
  try{const tree=await apiCategoryTree();if(current()&&request===categoryGeneration){categories.value=tree;const selected=state.base.tid??state.base.sid??state.base.cid;activeCateId.value=selected?categoryPath(tree,selected)[0]?.id:undefined;}}catch{/* Preserve the original catalogue scope rather than guess missing categories. */}
}
function readHashRoute(){
  // #ifdef H5
  if(typeof window!=='undefined'&&window.location.hash.split('?')[0]==='#/pages/goods/list'){
    try{
      const params=new URLSearchParams(window.location.hash.split('?').slice(1).join('?'));
      const raw:Record<string,unknown>=Object.fromEntries(params);
      for(const key of catalogueRouteKeys){const values=params.getAll(key);if(values.length>1)raw[key]=values;}
      if(fingerprint(raw)!==lastRoute)setRoute(raw);
    }catch{setRoute({cid:'invalid'});}return true;
  }
  // #endif
  return false;
}
function syncStoredActor(){
  if(!visible.value||disposed)return false;
  try{
    const token=uni.getStorageSync('uni_token')||'',uid=Number(uni.getStorageSync('uni_uid'))||0;
    if(typeof token!=='string'||!Number.isSafeInteger(uid)||uid<0||!!token!==(uid>0)){catalogue.invalidate();state.error='登录状态待核对，请重新打开商品列表';return false;}
    if(token!==auth.token||uid!==auth.uid){auth.$patch({token,uid,sessionVersion:auth.sessionVersion+1});return false;}
    return true;
  }catch{catalogue.invalidate();state.error='登录状态待核对，请重试';return false;}
}
function show(){if(disposed)return;visible.value=true;catalogue.activate();readHashRoute();if(syncStoredActor()){void fetch(true);void readCategories();}}
function hide(){visible.value=false;categoryGeneration++;catalogue.deactivate();categories.value=[];}
function hashChanged(){if(visible.value&&!disposed){if(readHashRoute()){void fetch(true);void readCategories();}else hide();}}
function storageChanged(){if(visible.value&&!disposed)syncStoredActor();}
onLoad(options=>setRoute(options??{}));onShow(show);onHide(hide);
onUnload(()=>{disposed=true;hide();
  // #ifdef H5
  if(typeof window!=='undefined'){window.removeEventListener('hashchange',hashChanged);window.removeEventListener('storage',storageChanged);window.removeEventListener('focus',storageChanged);}
  // #endif
});
watch(()=>auth.sessionVersion,()=>{categoryGeneration++;catalogue.invalidate();categories.value=[];void Promise.resolve().then(()=>{if(visible.value&&!disposed&&persisted()){void fetch(true);void readCategories();}});},{flush:'sync'});
// #ifdef H5
if(typeof window!=='undefined'){window.addEventListener('hashchange',hashChanged);window.addEventListener('storage',storageChanged);window.addEventListener('focus',storageChanged);}
// #endif
onReachBottom(loadMore);
</script>

<style scoped>
.goods-list {
  padding: 20rpx;
}

.cate-bar {
  white-space: nowrap;
  margin-bottom: 16rpx;
}

.cate-tab {
  display: inline-block;
  padding: 10rpx 28rpx;
  margin-right: 16rpx;
  font-size: 26rpx;
  color: #555;
  background: #f5f5f5;
  border-radius: 30rpx;
}

.cate-tab.active {
  color: #fff;
  background: var(--view-theme, #e93323);
  font-weight: 600;
}

.sort-bar {
  display: flex;
  background: #fff;
  border-radius: 12rpx;
  padding: 20rpx;
  margin-bottom: 20rpx;
}

.sort-item {
  flex: 1;
  text-align: center;
  font-size: 28rpx;
  color: #555;
}

.sort-item.active {
  color: var(--view-theme, #e93323);
  font-weight: 600;
}

.load-more {
  text-align: center;
  color: #999;
  padding: 30rpx;
  font-size: 26rpx;
}
 .filter-button{margin:0 0 0 12rpx;padding:0 16rpx;background:transparent;color:var(--view-theme,#e93323);font-size:24rpx;align-self:center}.scope-note{margin:10rpx 0 20rpx;padding:12rpx 18rpx;background:#fff;border-radius:12rpx;color:#777;font-size:24rpx}.filter-mask{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:1000;display:flex;justify-content:flex-end}.filter-drawer{width:92%;max-width:680rpx;background:#fff;overflow-y:auto;padding:28rpx 24rpx calc(36rpx + env(safe-area-inset-bottom));box-sizing:border-box}.drawer-heading{display:flex;justify-content:space-between;align-items:center;font-size:30rpx;font-weight:600}.drawer-heading button{margin:0}.filter-group{margin:24rpx 0}.filter-title{font-size:27rpx;font-weight:600}.filter-options{display:flex;flex-wrap:wrap;gap:14rpx;margin-top:16rpx}.filter-options button{margin:0;background:#f5f5f5;font-size:24rpx;padding:4rpx 16rpx;white-space:normal;line-height:1.7}.filter-options .chosen{color:var(--view-theme,#e93323);border:1px solid currentColor;background:#fff}.filter-empty{color:#999;font-size:24rpx}.filter-actions{display:flex;gap:14rpx;position:sticky;bottom:0;background:#fff;padding:15rpx 0}.filter-actions button{flex:1;margin:0;font-size:25rpx}.confirm-filter{color:white;background:var(--view-theme,#e93323)}
</style>
