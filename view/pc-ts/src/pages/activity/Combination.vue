<template>
  <div class="combination container">
    <h2 class="title">多人拼团</h2>
    <el-button :disabled="loading" @click="load(page)">刷新拼团列表</el-button>
    <p v-if="loading" role="status">正在加载拼团商品…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <el-button v-if="error" :disabled="loading" @click="load(page)">重试商品列表</el-button>
    <div v-if="list.length" class="goods-grid">
      <router-link
        v-for="item in list"
        :key="item.id"
        class="goods-card"
        :to="`/combination/${item.id}`"
      >
        <div class="goods-image">
          <ProductImage :src="item.image" :alt="item.title" loading="lazy" branded />
        </div>
        <div class="goods-info">
          <div class="goods-name"><span v-if="item.brand_name" class="group-brand">{{ item.brand_name }}</span>{{ item.title }}</div>
          <div class="goods-bottom">
            <span class="price">¥{{ item.price.toFixed(2) }}</span>
            <span class="ot-price">¥{{ (item.product_price ?? item.ot_price).toFixed(2) }}</span>
          </div>
          <div class="group-info">
            <span>{{ item.people }}人团 <small v-if="item.pink_count !== undefined">已拼{{ item.pink_count }}份</small></span>
            <span class="group-btn">去拼团</span>
          </div>
        </div>
      </router-link>
    </div>
    <el-empty v-else-if="!loading && !error" description="当前页暂无拼团活动" />
    <nav class="pagination" aria-label="拼团商品分页">
      <el-button :disabled="loading || page <= 1" @click="load(page - 1)">上一页</el-button>
      <span>第 {{ page }} 页</span>
      <el-button :disabled="loading || !!error || list.length < 20" @click="load(page + 1)">下一页</el-button>
    </nav>
  </div>
</template>

<script setup lang="ts">
import ProductImage from "@/components/ProductImage.vue";
import { ref, onMounted, onUnmounted } from "vue";
import { apiCombinationList } from "@/api/activity";
import type { CombinationItem } from '../../../../common/combinationPurchase';

const list = ref<CombinationItem[]>([]);
const loading = ref(true);
const page = ref(1), error = ref('');
let revision = 0, disposed = false;

async function load(nextPage = 1) {
  if (disposed) return;
  const current = ++revision;
  list.value = []; error.value = ''; loading.value = true; page.value = nextPage;
  try {
    const rows = await apiCombinationList(nextPage);
    if (!disposed && current === revision) list.value = rows;
  } catch (e) { if (!disposed && current === revision) error.value = e instanceof Error ? e.message : '拼团列表加载失败'; }
  finally { if (!disposed && current === revision) loading.value = false; }
}
onMounted(() => { void load(); });
onUnmounted(() => { disposed = true; revision++; });
</script>

<style scoped>
.title {
  font-size: 22px;
  margin: 20px 0;
}
.pagination { display: flex; align-items: center; justify-content: center; gap: 16px; margin: 20px 0; }

.goods-card {
  display: block;
  text-decoration: none;
  color: inherit;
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

.group-brand { margin-right: 6px; color: #e64340; font-weight: 600; }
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
  align-items: baseline;
  gap: 8px;
  margin-top: 8px;
}

.price {
  color: #e64340;
  font-size: 18px;
  font-weight: 600;
}

.ot-price {
  color: #999;
  text-decoration: line-through;
  font-size: 13px;
}

.group-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 10px;
  font-size: 13px;
  color: #666;
}

.group-btn {
  background: #e64340;
  color: #fff;
  border-radius: 16px;
  padding: 4px 16px;
  font-size: 12px;
}
</style>
