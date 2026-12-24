<template>
  <section class="hainei" aria-label="海内产品与服务">
    <template v-if="directory && guides.length">
      <div class="guide-head">
        <h2>海内产品</h2>
        <a :href="target">全部产品　›</a>
      </div>
      <div class="directory">
        <div v-for="group in directoryGroups" :key="group.name">
          <a class="cover" :href="categoryLink(group.name)">
            <picture class="hainei-media"><img :src="picture(group.items[0]!)" alt="" /></picture>
            <span>{{ group.name }}　›</span>
          </a>
          <div class="links">
            <a v-for="item in group.items" :key="item.slug" :href="detailLink(item)">{{ item.name }}</a>
          </div>
        </div>
      </div>
    </template>
    <div v-if="home" class="stage" @mouseleave="active = ''" @keydown.esc="active = ''" @focusout="closeMenu">
      <div v-if="categories.length" class="categories">
        <a v-for="category in categories" :key="category" :href="categoryLink(category)"
           :class="{ active: active === category }" @mouseenter="active = category" @focus="active = category">
          {{ category }}<span aria-hidden="true">›</span>
        </a>
      </div>
      <slot :paused="Boolean(active)" />
      <div v-if="active" class="flyout">
        <a class="fly-title" :href="categoryLink(active)">{{ active }}　›</a>
        <div class="subcategories">
          <a v-for="item in guides.filter(row => row.category === active)" :key="item.slug" :href="detailLink(item)">
            <picture class="hainei-media"><img :src="picture(item)" alt="" /></picture>{{ item.name }}
          </a>
        </div>
      </div>
    </div>
    <div v-if="home && matches.length" class="highlights">
      <a class="highlights-title" :href="target">
        <h2>海内精选</h2><span>全部产品　›</span>
      </a>
      <a v-for="item in matches.slice(0, 4)" :key="item.slug" :href="detailLink(item)">
        <picture class="hainei-media"><img :src="picture(item)" :alt="item.name" /></picture>
        <strong>{{ item.name }}</strong>
      </a>
    </div>
    <slot name="commerce" />
    <div v-for="group in sections" :key="group.title">
      <div class="guide-head">
        <h2>{{ group.title }}</h2>
        <a :href="group.href">{{ group.label }} ›</a>
      </div>
      <div class="suggestions">
        <a v-for="item in group.items" :key="item.slug" :href="detailLink(item)">
          <picture class="hainei-media"><img :src="picture(item)" :alt="item.name" loading="lazy"/></picture>
          <strong>{{ item.name }}</strong>
          <span v-if="item.codes">{{ item.codes.join(' / ') }}</span>
          <span>{{ item.usage }}</span>
          <em>{{ item.codes ? '查看服务' : '查看规格' }}　›</em>
        </a>
      </div>
    </div>
    <a v-if="!keyword && !guides.length" href="/hainei/" class="guide-head">海内产品目录　›</a>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';

const props = defineProps<{ keyword?: string; home?: boolean; directory?: boolean }>();
const target = computed(() => props.keyword ? '/hainei/?q=' + encodeURIComponent(props.keyword) : '/hainei/?all=1');
const detailLink = ({ slug, codes }: Guide) => (codes ? '/hainei/?service=' : '/hainei/?product=') + slug;
const categoryLink = (name: string) => '/hainei/?category=' + encodeURIComponent(name);
const picture = ({ slug, codes }: Guide) => (codes ? '/hainei/assets/services/' : '/hainei/assets/products/') + slug + '.webp';
const active = ref('');
const featured = ['towels', 'furniture', 'coffee-makers', 'music-boxes', 'air-purifiers'];
type Guide = { slug: string; name: string; category: string; usage: string; search: string; codes?: string[] };
const guides = shallowRef<Guide[]>([]);
const serviceGuides = shallowRef<Guide[]>([]);
const categories = computed(() => [...new Set(guides.value.map(row => row.category))]);
const directoryGroups = computed(() => categories.value.map(name => ({
  name, items: guides.value.filter(row => row.category === name)
})));
const matches = computed(() => {
  if (props.directory) return [];
  const term = props.keyword?.trim().toLowerCase();
  if (term) return guides.value.filter(row => row.search.includes(term));
  return featured.flatMap(slug => guides.value.filter(row => row.slug === slug));
});
const sections = computed(() => {
  if (!props.home) {
    const results = matches.value.length ? [{
      title: props.keyword ? '相关产品' : '海内精选', href: target.value,
      label: props.keyword ? '查看 ' + matches.value.length + ' 项' : '全部产品',
      items: matches.value.slice(0, 5)
    }] : [];
    const term = props.keyword?.trim().toLowerCase();
    if (term) {
      const services = serviceGuides.value.filter(row => row.search.includes(term));
      if (services.length) results.push({
        title: '相关服务', href: '/hainei/?sq=' + encodeURIComponent(term) + '#services',
        label: '查看 ' + services.length + ' 项', items: services.slice(0, 5)
      });
    }
    return results;
  }
  const picked = new Set(matches.value.slice(0, 4).map(row => row.slug));
  return categories.value.slice(0, 4).map(title => ({
    title, href: categoryLink(title), label: '更多产品',
    items: guides.value.filter(row => row.category === title && !picked.has(row.slug)).slice(0, 5)
  }));
});
function closeMenu(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) active.value = '';
}

// Guide identities, prices and counts remain independent of the store API.
const controller = new AbortController();
onUnmounted(() => controller.abort());
onMounted(async () => {
  try {
    const response = await fetch('/hainei/catalog.json', { signal: controller.signal, credentials: 'omit' });
    if (!response.ok) return;
    const feed = await response.json();
    if (feed?.version !== 1 || feed.kind !== 'selection-guide' || !Array.isArray(feed.list)) return;
    guides.value = feed.list.flatMap((row: Record<string, unknown>) => {
      if (!row || typeof row.slug !== 'string' || !/^[a-z0-9-]+$/.test(row.slug) ||
          typeof row.store_name !== 'string' || typeof row.store_info !== 'string' || typeof row.cate_name !== 'string' ||
          !Array.isArray(row.selection) || !Array.isArray(row.keyword) || !Array.isArray(row.spec_fields)) return [];
      const search = ['海内' + row.store_name, row.cate_name, row.store_info,
        ...row.selection, ...row.keyword, ...row.spec_fields].join(' ').toLowerCase();
      return [{ slug: row.slug, name: row.store_name, category: row.cate_name, usage: row.store_info, search }];
    });
    if (Array.isArray(feed.serviceGuides)) {
      serviceGuides.value = feed.serviceGuides.flatMap((row: Record<string, unknown>) => {
        if (!row || typeof row.slug !== 'string' || !/^[a-z0-9-]+$/.test(row.slug) ||
            typeof row.name !== 'string' || typeof row.category !== 'string' || typeof row.usage !== 'string' ||
            !Array.isArray(row.codes) || !row.codes.every(code => typeof code === 'string' && /^\d{4}$/.test(code))) return [];
        const search = ['海内' + row.name, row.category, row.usage, ...row.codes].join(' ').toLowerCase();
        return [{ slug: row.slug, name: row.name, category: row.category, usage: row.usage, codes: row.codes, search }];
      });
    }
  } catch {
    // A failed editorial index must not block the ordinary commerce API.
  }
});
</script>

<style scoped>
.hainei {margin-bottom: 22px; font: 16px/1.55 Hainei, "Source Han Serif SC", serif; color: #221f1e; --accent:#da3524}
.directory {display:grid;gap:12px}
.directory > div {display:flex;align-items:center;gap:26px;background:#fff;padding:14px 20px}
.cover {display:flex;align-items:center;gap:14px; min-width:230px; font-size:18px}
.cover picture {flex:none;width:92px; aspect-ratio:1}
.links {display:flex;flex-wrap:wrap;gap:10px 20px;font-size:14px;color:#524e4b}
.directory a:hover {color:var(--accent)}
@media(max-width:760px) {
  .directory > div {align-items:start; flex-direction:column; padding:12px;gap:12px}
  .cover picture {flex:none;width:58px}
  .links {gap:8px 16px}
}
.stage {display: flex; position: relative; height: 410px; --rail: 202px; background: #f6f2ee}
.categories {width: var(--rail); background: #41403e; color: white; display: grid; padding: 9px 0; flex: none}
.categories a {padding: 0 22px; display:flex; justify-content: space-between; align-items:center; font-size: 15px}
.categories a.active {background: var(--accent)}
.categories span {font: 19px Arial; opacity: .8}
.flyout {position:absolute; top:0; bottom:0; left:var(--rail); right: 0; z-index: 5; background:white; padding:20px 28px; overflow:auto; box-shadow: 4px 6px 14px #1112}
.fly-title {display:block; padding-bottom: 12px; border-bottom: 1px solid #eee; color:var(--accent); font-size:19px}
.subcategories {display:grid;grid-template-columns: repeat(auto-fill,minmax(180px,1fr));gap:10px; margin-top:14px}
.subcategories a {display:flex; align-items:center;gap:10px;font-size:14px}
.subcategories picture {flex:none; width:52px}
.highlights {display:grid; grid-template-columns:202px repeat(4,minmax(0,1fr)); background:white; margin:16px 0 2px}
.highlights a {display:flex; flex-direction:column; align-items:center; justify-content:center; padding:13px 0; position:relative}
.highlights a + a::before {content:"";position:absolute; left:0; height:67%; width:1px; background:#eee}
.highlights picture {width:68%; max-width:150px; aspect-ratio:1; transition:transform .2s}
.highlights a:hover picture {transform:translateY(-3px)}
.highlights strong {font-weight:normal; margin-top:8px}
.highlights a:hover strong {color:var(--accent)}
.highlights-title {background:#d73524;color:white;gap:6px}
.highlights h2 {font-size:28px; font-weight:normal}
.highlights-title span {font-size:14px; margin-top:14px; border:1px solid #fffb; padding:5px 14px}
.guide-head {display: flex; gap: 16px; align-items: baseline; padding: 22px 0 12px}
.guide-head a {margin-left:auto; font-size:14px}
.guide-head h2 {font-size: 25px;font-weight:normal}
.guide-head a:hover,.subcategories a:hover,.suggestions a:hover strong {color:var(--accent)}
.suggestions {display:grid; grid-template-columns:repeat(5,minmax(0,1fr));gap:14px}
.suggestions a {background:white; display:flex; flex-direction:column; min-width:0; transition:box-shadow .2s}
.suggestions a:hover {box-shadow: 0 3px 18px #0002}
.suggestions strong,.suggestions span,.suggestions em {margin: 0 14px}
.suggestions strong {font-weight:normal;margin-top:12px;font-size:18px}
.suggestions span {color:#65615f; margin-block:4px 10px; font-size:14px; line-height:1.6}
.suggestions em {color:var(--accent);font-size:14px;font-style:normal;margin-top:auto;margin-bottom:14px}
@media(max-width:950px) {
  .highlights {grid-template-columns:154px repeat(4,minmax(0,1fr))}
  .stage {height:365px;--rail:154px}
  .categories a {padding:0 14px;font-size:14px}
  .suggestions {grid-template-columns:repeat(4,minmax(0,1fr))}
}
@media(max-width:760px) {
  .highlights {grid-template-columns:repeat(4,minmax(0,1fr));font-size:13px}
  .highlights .highlights-title {grid-column:1/-1; flex-direction:row; padding:8px 10px; gap:8px}
  .highlights h2 {font-size:18px}
  .highlights-title span {margin:0 0 0 auto; font-size:13px; padding:0; border:none}
  .highlights picture {width:88%}
  .stage {height:auto; flex-direction:column-reverse; background:white}
  .categories {width:100%; grid-template-columns:repeat(3,1fr);background:white; color:#252321; padding:6px}
  .categories a {justify-content:center;padding:8px 0;font-size:13px}
  .categories a.active {background:transparent;color:var(--accent)}
  .flyout,.categories span {display:none}
  .suggestions {grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .suggestions span,.suggestions strong,.suggestions em {margin-inline:10px}
  .suggestions span,.suggestions em {font-size:13px}
  .suggestions strong {font-size:16px}
  .guide-head {gap:9px;padding-top:14px}
  .guide-head h2 {font-size:20px}
}
</style>
