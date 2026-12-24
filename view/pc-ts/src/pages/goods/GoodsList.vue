<template>
  <div class="goods-list container">
    <HaineiGuides v-if="!Object.keys(route.query).length && !selectedCount && !activeCategory" />
    <!-- 筛选栏 -->
    <div class="filter-bar">
      <div class="filter-group">
        <span class="label">商品分类</span>
        <el-select v-if="platformCategories.length" :model-value="platformCategories.some(c => c.id === activeCategory) ? activeCategory : undefined"
          style="width:180px" placeholder="全部分类" clearable @change="switchCategory">
          <el-option
            v-for="cate in platformCategories"
            :key="cate.id"
            :label="cate.cate_name.replace(/^NCL /, '')"
            :value="cate.id"
          />
        </el-select>
        <router-link v-else to="/category">查看全部分类　›</router-link>
      </div>
      <div class="filter-group">
        <span class="label">排序:</span>
        <el-radio-group :model-value="state.sort" @change="setSort">
          <el-radio-button value="">综合</el-radio-button>
          <el-radio-button value="sales">销量</el-radio-button>
          <el-radio-button value="price_asc">价格↑</el-radio-button>
          <el-radio-button value="price_desc">价格↓</el-radio-button>
        </el-radio-group>
      </div>
      <button class="facet-button" :disabled="!!state.routeError" @click="catalogue.open">筛选<span v-if="selectedCount"> ({{selectedCount}})</span></button>
    </div>
    <div v-if="state.base.ids" class="scope-note" data-catalogue-fixed-scope>指定商品范围 · {{ state.base.ids.split(',').length }} 件候选</div>
    <p v-if="selectedCount" class="scope-note">已选 {{state.selected.brands.length}} 个品牌 · {{state.selected.labels.length}} 个标签</p>
    <section v-if="state.open" class="facet-panel" aria-label="商品筛选">
      <header><h2>商品筛选</h2><button @click="catalogue.close">关闭</button></header>
      <p v-if="state.facetLoading" role="status">正在读取筛选选项…</p>
      <div v-else-if="state.facetError" role="alert">{{state.facetError}} <button @click="catalogue.readFacets">重试筛选</button></div>
      <template v-else>
        <div v-for="group in groups" :key="group.key" class="facet-group">
          <h3>{{group.name}}</h3><button v-for="choice in state.choices[group.key]" :key="choice.id" :aria-pressed="state.draft[group.key].includes(choice.id)" :class="{chosen:state.draft[group.key].includes(choice.id)}" @click="catalogue.toggle(group.key,choice.id)">{{choice.name}}</button>
          <span v-if="!state.choices[group.key].length" class="facet-empty">当前范围暂无选项</span>
          <button v-for="id in missingChoices(group.key)" :key="'missing-'+id" class="chosen" @click="removeDraft(group.key,id)">已选 #{{id}} ×</button>
        </div>
        <div class="facet-actions"><button @click="catalogue.resetDraft">清除已选</button><button class="apply-facet" @click="catalogue.apply">确定筛选</button></div>
      </template>
    </section>
    <div v-if="state.error" class="list-error" role="alert">{{state.error}} <button v-if="!state.routeError" @click="catalogue.retry">重新读取商品</button></div>

    <!-- 商品网格 -->
    <div v-if="state.loading" class="loading">
      <el-skeleton :rows="8" animated />
    </div>
    <template v-else>
      <div v-if="state.list.length" class="goods-grid">
        <div
          v-for="item in state.list"
          :key="item.id"
          class="goods-card"
          @click="goDetail(item.id)"
        >
          <div class="goods-image">
            <ProductImage :src="item.image" :alt="item.store_name" loading="lazy" branded />
          </div>
          <div class="goods-info">
            <div class="goods-name">{{ item.store_name }}</div>
            <div class="goods-bottom">
              <span class="price">¥{{ item.price }}</span>
              <span class="sales">已售 {{ item.sales }}</span>
            </div>
          </div>
        </div>
      </div>
      <el-empty v-else-if="!state.error" description="暂无匹配的在售商品" />
    </template>

    <!-- 分页 -->
    <div v-if="state.total > limit && !state.routeError" class="pagination">
      <el-pagination
         :current-page="state.page"
        :page-size="limit"
        :total="state.total"
        layout="prev, pager, next"
        @current-change="changePage"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import ncl from '../../../../common/ncl.json';
import HaineiGuides from "@/components/HaineiGuides.vue";
import ProductImage from "@/components/ProductImage.vue";
import { computed, reactive, ref, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { apiCatalogueFacets, apiCatalogueProducts, apiCatalogueTree } from '@/api/ordinaryCatalogue';
import { captureAuthSession, isCurrentAuthSession, getUid, onAuthChange } from '@/utils/auth';
import { categoryPath, type CategoryProduct } from '../../../../common/categoryCatalog';
import { catalogueState, ordinaryCatalogue, type CatalogueGroup, type CatalogueSort } from '../../../../common/ordinaryCatalogue';

const route=useRoute(),router=useRouter(),state=reactive(catalogueState<CategoryProduct>()),limit=12,categories=ref<Awaited<ReturnType<typeof apiCatalogueTree>>>([]);
let mounted=false,categoryGeneration=0,unsubscribe:(()=>void)|undefined;
function owner(){const actor=captureAuthSession(),uid=getUid();return ()=>mounted&&route.path==='/goods'&&isCurrentAuthSession(actor)&&getUid()===uid;}
const catalogue=ordinaryCatalogue(state,{limit,currentActor:owner,products:params=>apiCatalogueProducts({...params}),facets:params=>apiCatalogueFacets({...params})});
const activeCategory=computed(()=>{const id=state.base.tid??state.base.sid??state.base.cid;return id?categoryPath(categories.value,id)[0]?.id??state.base.cid:undefined;});
const nclLabels = new Set(Object.entries(ncl.classes).map(([code, name]) => 'NCL ' + code + ' ' + name));
const platformCategories = computed(() => categories.value.filter(row => nclLabels.has(row.cate_name)));
const selectedCount=computed(()=>state.selected.brands.length+state.selected.labels.length);
const groups=[{key:'brands',name:'品牌'},{key:'labels',name:'商品标签'}] as const;
function missingChoices(group:CatalogueGroup){return state.draft[group].filter(id=>!state.choices[group].some(choice=>choice.id===id));}
function removeDraft(group:CatalogueGroup,id:number){if(state.open&&missingChoices(group).includes(id))state.draft[group]=state.draft[group].filter(value=>value!==id);}
function fetch(page=1){return catalogue.load(page);}
function setSort(value:unknown){
  if(!owner()()||state.routeError||!(['','sales','price_asc','price_desc'] as unknown[]).includes(value))return;
  state.sort=value as CatalogueSort;return fetch();
}
function switchCategory(value:unknown){
  if(!owner()()||state.routeError)return;
  if(value===undefined||value===null||value==='')return catalogue.changeCategory();
  if(typeof value==='number'&&categories.value.some(item=>item.id===value))return catalogue.changeCategory(value);
}
function changePage(value:number){if(owner()()&&!state.routeError&&!state.loading&&value!==state.page&&Number.isSafeInteger(value)&&value>=1&&value<=Math.ceil(state.total/limit))return fetch(value);}
function goDetail(id:number){if(owner()()&&!state.loading&&!state.error&&state.list.some(item=>item.id===id))void router.push(`/goods/${id}`);}
async function readCategories(){
  const current=owner(),ticket=++categoryGeneration;if(!current()||state.routeError)return;
  try{const result=await apiCatalogueTree();if(current()&&ticket===categoryGeneration)categories.value=result;}catch{/* Existing base scope remains authoritative. */}
}
function setRoute(){categoryGeneration++;catalogue.route(route.query);categories.value=[];if(mounted&&route.path==='/goods'){void fetch();void readCategories();}}
watch(()=>route.fullPath,()=>{if(mounted){if(route.path==='/goods'){catalogue.activate();setRoute();}else catalogue.deactivate();}},{flush:'sync'});
onMounted(()=>{mounted=true;catalogue.activate();unsubscribe=onAuthChange(()=>{categoryGeneration++;catalogue.invalidate();categories.value=[];if(route.path==='/goods'){void fetch();void readCategories();}});setRoute();});
onUnmounted(()=>{mounted=false;categoryGeneration++;catalogue.deactivate();unsubscribe?.();});
</script>

<style scoped>
.goods-list {
  padding-top: 20px;
}

.filter-bar {
  background: #fff;
  border-radius: 8px;
  padding: 16px 20px;
  margin-bottom: 20px;
  display: flex;
  gap: 32px;
  align-items: center;
  flex-wrap: wrap;
}

.filter-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.label {
  color: #666;
  font-size: 14px;
}

.goods-card {
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
  transition: transform 0.2s, box-shadow 0.2s;
}

.goods-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.1);
}

.goods-image {
  aspect-ratio: 1;
  overflow: hidden;
  background: #f8f8f8;
}

.goods-image > .product-media {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.goods-info {
  padding: 12px;
}

.goods-name {
  font-size: 14px;
  line-height: 1.4;
  height: 40px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.goods-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 8px;
}

.price {
  color: #e64340;
  font-size: 18px;
  font-weight: 600;
}

.sales {
  color: #999;
  font-size: 12px;
}

.pagination {
  display: flex;
  justify-content: center;
  margin-top: 24px;
}
.facet-button,.facet-panel button,.list-error button{background:#fff;border:1px solid #ddd;border-radius:7px;padding:8px 14px;font-size:14px;cursor:pointer;color:#555}.facet-button{color:#a92c24}.facet-button:disabled{opacity:.45;cursor:default}.scope-note{margin:0 0 12px;color:#777;font-size:13px}.facet-panel{background:white;padding:18px 20px;margin-bottom:18px;border-radius:8px;color:#555}.facet-panel header{display:flex;justify-content:space-between;align-items:center}.facet-panel h2{font-size:17px;margin:0}.facet-group{margin:16px 0}.facet-group h3{font-size:14px;margin:0 0 9px}.facet-group button{margin:4px 8px 4px 0}.facet-group .chosen{color:#a92c24;border-color:#a92c24;background:#fff4f3}.facet-empty{color:#999;font-size:13px}.facet-actions{display:flex;justify-content:flex-end;gap:10px}.facet-actions .apply-facet{background:#a92c24;color:white;border-color:#a92c24}.list-error{background:#fff1ed;color:#a72d24;padding:12px 18px;margin-bottom:16px;border-radius:8px}.list-error button{margin-left:12px;color:#a92c24}
</style>
