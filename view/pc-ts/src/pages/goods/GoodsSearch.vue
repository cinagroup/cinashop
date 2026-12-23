<template>
  <div class="goods-search container">
    <h2 class="title">
      搜索: <span class="keyword">{{ keyword }}</span>
    </h2>

    <HaineiGuides v-if="routeValid && keyword.trim() && page === 1" :keyword="keyword" />
    <!-- 热门搜索 -->
    <div v-if="routeValid && !keyword && hotKeywords.length" class="hot-section">
      <span class="hot-label">热门搜索:</span>
      <span
        v-for="word in hotKeywords"
        :key="word"
        class="hot-word"
        @click="goKeyword(word)"
      >
        {{ word }}
      </span>
    </div>

    <p v-if="loading" role="status">正在搜索商品…</p>
    <div v-else-if="error" class="search-error" role="alert">
      {{ error }}
      <button v-if="routeValid" type="button" @click="retry">重新搜索</button>
    </div>
    <div v-else-if="goods.length" class="goods-grid">
      <div
        v-for="item in goods"
        :key="item.id"
        class="goods-card"
        @click="goDetail(item)"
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
    <el-empty v-else-if="routeValid" :description="page > 1 ? '本页未找到相关商品，请返回上一页' : '暂无匹配的在售商品'" />
    <nav v-if="!loading && !error && routeValid && (total > limit || page > 1)" class="pagination" aria-label="商品搜索分页">
      <button type="button" :disabled="page <= 1" @click="changePage(-1)">上一页</button>
      <span>第 {{ page }} 页 · 共 {{ total }} 件商品</span>
      <span v-if="page === maximumPage && total > page * limit" role="status">已达到分页上限，请缩小搜索范围</span>
      <button type="button" :disabled="page >= lastPage" @click="changePage(1)">下一页</button>
    </nav>
  </div>
</template>

<script setup lang="ts">
import HaineiGuides from "@/components/HaineiGuides.vue";
import ProductImage from "@/components/ProductImage.vue";
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiCatalogueProducts } from "@/api/ordinaryCatalogue";
import { apiHotKeywords } from "@/api/product";
import { captureAuthSession, getUid, isCurrentAuthSession, onAuthChange } from "@/utils/auth";
import type { CategoryProduct } from "../../../../common/categoryCatalog";

const route = useRoute();
const router = useRouter();
const keyword = ref("");
const goods = ref<CategoryProduct[]>([]);
const loading = ref(false);
const error = ref("");
const routeValid = ref(false);
const hotKeywords = ref<string[]>([]);
const page = ref(1);
const total = ref(0);
const limit = 24;
// StoreProductService rejects offsets above 100000.
const maximumPage = Math.floor(100000 / limit) + 1;
const lastPage = computed(() => Math.min(maximumPage, Math.ceil(total.value / limit)));

let mounted = false;
let searchGeneration = 0;
let hotGeneration = 0;
let hotRequested = false;
let hotPending = false;
let unsubscribe: (() => void) | undefined;

function active() {
  return mounted && route.path === "/search" && routeValid.value;
}

function clearSearch() {
  searchGeneration++;
  goods.value = [];
  total.value = 0;
  loading.value = false;
  error.value = "";
}

function invalidatePendingHotwords() {
  hotGeneration++;
  if (hotPending) {
    hotPending = false;
    hotRequested = false;
  }
}

async function loadHotKeywords() {
  if (!active() || hotRequested) return;
  hotRequested = true;
  hotPending = true;
  const generation = ++hotGeneration;
  const session = captureAuthSession(), uid = getUid();
  const current = () => active() && generation === hotGeneration && isCurrentAuthSession(session) && getUid() === uid;
  try {
    const words = await apiHotKeywords();
    if (current()) hotKeywords.value = Array.isArray(words)
      ? words.flatMap(word => typeof word?.keyword === "string" ? [word.keyword] : [])
      : [];
  } catch {
    if (current()) hotKeywords.value = [];
  } finally {
    if (current()) hotPending = false;
  }
}

function goKeyword(word: string) {
  if (!active() || keyword.value || !hotKeywords.value.includes(word)) return;
  void router.push({ path: "/search", query: { keyword: word } });
}

async function search(requestedPage: number) {
  if (!active() || !Number.isSafeInteger(requestedPage) || requestedPage < 1 || requestedPage > maximumPage) return;
  clearSearch();
  const generation = searchGeneration;
  const session = captureAuthSession(), uid = getUid(), requestedKeyword = keyword.value;
  const current = () => active() && generation === searchGeneration && keyword.value === requestedKeyword
    && isCurrentAuthSession(session) && getUid() === uid;
  page.value = requestedPage;
  loading.value = true;
  try {
    // Keep the existing optional shopper identity and search-history contract;
    // a different page or retry is read only after explicit user navigation.
    const result = await apiCatalogueProducts({ keyword: requestedKeyword, page: requestedPage, limit });
    if (!current()) return;
    const offset = (requestedPage - 1) * limit;
    // The service reads rows and exact count with the same predicate in one
    // snapshot, then decorates each row without changing page cardinality.
    if (result.list.length !== Math.max(0, Math.min(limit, result.count - offset)))
      throw new Error("搜索商品分页响应无效");
    goods.value = result.list;
    total.value = result.count;
  } catch {
    if (current()) error.value = "搜索失败，请重试";
  } finally {
    if (current()) loading.value = false;
  }
}

function retry() {
  if (!active() || loading.value || !error.value) return;
  void search(page.value);
  void loadHotKeywords();
}

function changePage(delta: -1 | 1) {
  if (!active() || loading.value || error.value) return;
  const target = page.value + delta;
  // If the catalogue shrank between page reads, allow navigating back without
  // automatically issuing another search or broadening the filter.
  if (target < 1 || delta === 1 && target > lastPage.value) return;
  void search(target);
}

function goDetail(item: CategoryProduct) {
  if (active() && !loading.value && !error.value && goods.value.includes(item))
    void router.push(`/goods/${item.id}`);
}

function synchronizeRoute() {
  clearSearch();
  routeValid.value = false;
  keyword.value = "";
  page.value = 1;
  if (!mounted || route.path !== "/search") {
    invalidatePendingHotwords();
    return;
  }
  const raw = route.query.keyword;
  // A duplicate query is an array, not a valid keyword. Do not silently
  // broaden the search to the whole catalogue or choose the first value.
  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    error.value = "搜索关键词无效";
    invalidatePendingHotwords();
    return;
  }
  keyword.value = raw ?? "";
  routeValid.value = true;
  void search(1);
  void loadHotKeywords();
}

watch([() => route.path, () => route.query.keyword], synchronizeRoute, { flush: "sync" });
onMounted(() => {
  mounted = true;
  unsubscribe = onAuthChange(() => {
    if (!active()) return;
    clearSearch();
    invalidatePendingHotwords();
    page.value = 1;
    // The endpoint can record history. Do not replay a previous shopper's
    // search automatically under a newly established identity.
    error.value = "登录状态已变化，请重新搜索";
  });
  synchronizeRoute();
});
onUnmounted(() => {
  mounted = false;
  clearSearch();
  invalidatePendingHotwords();
  unsubscribe?.();
});
</script>

<style scoped>
.hot-section {
  margin-bottom: 16px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.hot-label {
  color: #999;
  font-size: 14px;
}

.hot-word {
  background: #fff;
  border-radius: 16px;
  padding: 4px 14px;
  font-size: 13px;
  color: #e64340;
  cursor: pointer;
  border: 1px solid #ffd7d3;
}

.hot-word:hover {
  background: #e64340;
  color: #fff;
}

.title {
  overflow-wrap: anywhere;
  font-size: 18px;
  margin: 20px 0;
}

.keyword {
  color: #e64340;
}

.goods-card {
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
}

.goods-image {
  aspect-ratio: 1;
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
  height: 40px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.goods-bottom {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  justify-content: space-between;
  margin-top: 8px;
}

.price {
  color: #e64340;
  font-weight: 600;
}

.sales {
  color: #999;
  font-size: 12px;
}

.search-error, .pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin: 20px 0;
}
.pagination {
  justify-content: center;
}
.search-error button, .pagination button {
  border: 1px solid #ddd;
  border-radius: 6px;
  background: #fff;
  padding: 8px 12px;
  cursor: pointer;
}
.pagination button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
