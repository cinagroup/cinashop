<template>
  <div class="home container">
    <HaineiGuides home>
      <template #default="{ paused }">
        <el-carousel class="scenes" height="100%" :interval="6500" :autoplay="!paused" arrow="hover">
          <el-carousel-item v-for="banner in banners" :key="banner.id">
            <router-link v-if="bannerLink(banner)?.kind === 'router'" class="banner-card" :to="bannerLink(banner)!.href" :aria-label="banner.title || '查看轮播内容'"><ProductImage :src="banner.image" :alt="banner.title || '首页轮播'" /><span v-if="banner.title" class="banner-title">{{ banner.title }}</span></router-link>
            <a v-else-if="bannerLink(banner)" class="banner-card" :href="bannerLink(banner)!.href" :aria-label="banner.title || '查看轮播内容'" rel="noopener noreferrer"><ProductImage :src="banner.image" :alt="banner.title || '首页轮播'" /><span v-if="banner.title" class="banner-title">{{ banner.title }}</span></a>
            <div v-else class="banner-card"><ProductImage :src="banner.image" :alt="banner.title || '首页轮播'" /><span v-if="banner.title" class="banner-title">{{ banner.title }}</span></div>
          </el-carousel-item>
          <el-carousel-item v-for="scene in scenes" :key="scene.slug">
            <a class="scene" :href="'/hainei/?product=' + scene.slug">
              <img :src="'/hainei/assets/' + scene.image + '.webp'" alt="" />
              <div><h2>{{ scene.name }}</h2><p>{{ scene.line }}</p><span>查看产品</span></div>
              <small>AI 示意图</small>
            </a>
          </el-carousel-item>
        </el-carousel>
      </template>
      <template #commerce>
        <p v-if="bannerLoading" role="status">正在读取商城活动…</p>
        <p v-else-if="bannerError" class="banner-notice" role="status">商城活动暂时无法读取。</p>

        <!-- 推荐商品 -->
        <p v-if="homeError" role="alert">首页商品暂时无法完整读取，请重新加载。</p>
        <section v-for="collection in collections.filter(group => loading || group.rows.length)" :key="collection.key" class="section" :aria-label="collection.title">
          <h2 class="section-title">{{ collection.title }} <small v-if="!loading">共 {{ collection.rows.length }} 件</small></h2>
          <div v-if="loading" class="loading">
            <el-skeleton :rows="6" animated />
          </div>
          <div v-else class="goods-grid">
            <div
              v-for="item in collection.rows"
              :key="item.id"
              class="goods-card"
              @click="$router.push(`/goods/${item.id}`)"
            >
              <div class="goods-image">
                <ProductImage :src="item.image" :alt="item.store_name" loading="lazy" />
              </div>
              <div class="goods-info">
                <div class="goods-name">{{ item.store_name }}</div>
                <div class="goods-bottom">
                  <span class="price">¥{{ item.price_type && item.vip_price ? item.vip_price : item.price }}</span>
                  <span v-if="item.price_type" class="member-price">{{ item.level_name || '会员价' }}</span>
                  <span class="sales">已售 {{ item.sales }}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

      </template>
    </HaineiGuides>
    <!-- 分类快捷入口 -->
    <section v-if="categories.length" class="section">
      <h2 class="section-title">商品分类</h2>
      <div class="cate-grid">
        <div
          v-for="cate in categories"
          :key="cate.id"
          class="cate-card"
          @click="$router.push({ path: '/goods', query: { cid: cate.id } })"
        >
          <img v-if="cate.pic" :src="cate.pic" class="cate-icon" />
          <span class="cate-name">{{ cate.cate_name }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import HaineiGuides from "@/components/HaineiGuides.vue";
import ProductImage from "@/components/ProductImage.vue";
import { computed, ref, onMounted, onBeforeUnmount } from "vue";
import { apiCategory } from "@/api/product";
import type { GoodsItem, CategoryNode } from "@/types/product";
import { apiPcHomepage } from '@/api/pcBase';
import { captureAuthSession, isCurrentAuthSession, onAuthChange } from '@/utils/auth';
import { apiPcHomeBanners, resolvePcBannerLink, type PcHomeBanner } from '@/api/pcBanner';

const scenes = [
  { slug: 'coffee-makers', name: '海内咖啡机', line: '从一杯意式浓缩开始', image: 'coffee' },
  { slug: 'towels', name: '海内毛巾', line: '洗浴、洁面与运动随行', image: 'linen' },
  { slug: 'rattan-storage', name: '藤编收纳', line: '为日常小物留一处空间', image: 'home' },
  { slug: 'thread', name: '针线与花边', line: '细看衣角的色彩与纹理', image: 'sewing' },
];

const best = ref<GoodsItem[]>([]), fresh = ref<GoodsItem[]>([]), homeError = ref(false);
const collections = computed(() => [{ key: 'best', title: '精品推荐', rows: best.value }, { key: 'new', title: '首发新品', rows: fresh.value }]);
let homeEpoch = 0, homeAbort: AbortController | undefined;
async function loadHome() {
  homeAbort?.abort(); homeAbort = new AbortController(); const controller = homeAbort, epoch = ++homeEpoch, session = captureAuthSession();
  const current = () => alive && epoch === homeEpoch && !controller.signal.aborted && isCurrentAuthSession(session);
  best.value = []; fresh.value = []; loading.value = true; homeError.value = false;
  try { const result = await apiPcHomepage(controller.signal); if (current()) { best.value = result.best; fresh.value = result.fresh; } }
  catch { if (current()) homeError.value = true; }
  finally { if (current()) loading.value = false; }
}
const stopAuth = onAuthChange(() => { if (alive) void loadHome(); });
const categories = ref<CategoryNode[]>([]);
const loading = ref(true);
const banners = ref<PcHomeBanner[]>([]), bannerLoading = ref(true), bannerError = ref(false);
const bannerAbort = new AbortController();
let alive = true;
const bannerLink = (banner: PcHomeBanner) => resolvePcBannerLink(banner.url);

onMounted(async () => {
  try { const result = await apiPcHomeBanners(bannerAbort.signal); if (alive) banners.value = result; }
  catch { if (alive) bannerError.value = true; }
  finally { if (alive) bannerLoading.value = false; }
});
onBeforeUnmount(() => { alive = false; bannerAbort.abort(); homeAbort?.abort(); homeEpoch++; stopAuth(); });

onMounted(() => { void loadHome(); });
onMounted(async () => {
  try { const result = await apiCategory(); if (alive) categories.value = result.slice(0, 8); }
  catch { /* Product categories have an independent public read. */ }
});

</script>

<style scoped>
.scenes {flex:1; min-width:0; height:100%}
.scene {height: 100%; display: flex; position: relative; align-items: center; padding-left: 6%}
.scene img {position: absolute; inset: 0; height: 100%; width: 100%; object-fit: cover; object-position: 49% center}
.scene div {position:relative; max-width: 47%}
.scene h2 {font-size: clamp(32px,3.5vw,50px); font-weight: normal; line-height: 1.4}
.scene p {font-size: clamp(16px,1.55vw,22px); margin: 10px 0 34px}
.scene span {display: inline-block; color: white; background: var(--accent); padding: 9px 32px; font-size:18px}
.scene small {position: absolute; right: 10px; bottom: 8px; color: #333; background:#fffC; font-size: 12px; padding: 0 5px}
@media(max-width:950px) {
  .scene img {object-position:45% center}
}
@media(max-width:760px) {
  .scenes {flex:none;height:clamp(165px,46vw,290px)}
  .scene h2 {font-size:clamp(22px,5vw,35px)}
  .scene p {font-size:13px; margin:6px 0 14px}
  .scene span {padding:5px 14px; font-size:13px}
  .scene small {font-size:10px}
  .scene {padding-left:5%}
  .scene img {object-position: 42% center}
}

.home {
  padding-top: 0;
}
.banner-card {position:relative;display:block;height:100%;overflow:hidden;background:#f5f5f5;color:#fff;text-decoration:none}
.banner-card > .product-media {height:100%;aspect-ratio:auto}
.banner-title {position:absolute;right:0;left:0;bottom:0;padding:14px 20px 32px;background:linear-gradient(transparent,rgba(0,0,0,.68));font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.banner-notice {padding:12px;color:#777;background:#fff;font-size:13px}
.section {
  margin-top: 22px;
}

.section-title {
  font-size: 20px;
  font-weight: 600;
  margin-bottom: 16px;
  padding-left: 10px;
  border-left: 4px solid #e64340;
}

@media(min-width:1000px) {
  .goods-grid {grid-template-columns:repeat(5,minmax(0,1fr)); gap:14px}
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

.cate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit,minmax(116px,1fr));
  gap: 16px;
}

.cate-card {
  background: #fff;
  border-radius: 8px;
  padding: 20px 10px;
  text-align: center;
  cursor: pointer;
  transition: box-shadow 0.2s;
}

.cate-card:hover {
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
}

.cate-icon {
  width: 48px;
  height: 48px;
  object-fit: contain;
  margin-bottom: 8px;
}

.cate-name {
  font-size: 13px;
  color: #555;
}
</style>
