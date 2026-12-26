<template>
  <section class="hainei" aria-label="海内产品与服务">
    <template v-if="directory">
      <section v-for="section in directorySections" :key="section.title">
        <div class="guide-head">
          <h2>{{ translate(section.title) }}</h2>
          <a :href="section.href">查看全部　›</a>
        </div>
        <div class="class-index">
          <a v-for="code in section.codes" :key="code" :href="categoryLink(code)">{{ label(code) }}</a>
        </div>
      </section>
      <div class="directory">
        <div v-for="group in directoryGroups" :key="group.code">
          <a class="cover" :href="categoryLink(group.code)">
            <picture class="hainei-media"><img :src="picture(group.items[0]!)" alt="" loading="lazy" /></picture>
            <span>{{ label(group.code) }}　›</span>
          </a>
          <div class="links">
            <a v-for="item in group.items" :key="item.slug" :href="detailLink(item)">
              {{ translate(item.name) }} <small v-if="item.basicNumbers.length">{{ numberLabel(item) }}</small>
            </a>
          </div>
        </div>
      </div>
    </template>
    <div v-if="home" class="stage" @mouseleave="active = ''" @keydown.esc="active = ''" @focusout="closeMenu">
      <div v-if="categories.length" class="categories">
        <a v-for="category in categories" :key="category" :href="categoryLink(category)"
           :class="{ active: active === category }" @mouseenter="active = category" @focus="active = category">
          {{ label(category) }}<span aria-hidden="true">›</span>
        </a>
      </div>
      <slot :paused="Boolean(active)" />
      <div v-if="active" class="flyout">
        <a class="fly-title" :href="categoryLink(active)">{{ label(active) }}　›</a>
        <div class="subcategories">
          <a v-for="item in allGuides.filter(row => row.category === active)" :key="item.slug" :href="detailLink(item)">
            <picture :class="{ 'hainei-media': !item.project }"><img :src="picture(item)" alt="" /></picture>{{ translate(item.name) }}
          </a>
        </div>
      </div>
    </div>
    <div v-if="home && matches.length" class="highlights">
      <a class="highlights-title" :href="target">
        <h2>海内精选</h2><span>全部产品　›</span>
      </a>
      <a v-for="item in matches.slice(0, 4)" :key="item.slug" :href="detailLink(item)">
        <picture :class="{ 'hainei-media': !item.project }"><img :src="picture(item)" :alt="translate(item.name)" /></picture>
        <strong>{{ translate(item.name) }}</strong><small v-if="item.basicNumbers.length">{{ numberLabel(item) }}</small>
      </a>
    </div>
    <slot name="commerce" />
    <div v-for="group in sections" :key="group.title">
      <div class="guide-head">
        <h2>{{ translate(group.title) }}</h2>
        <a :href="group.href">{{ group.label }} ›</a>
      </div>
      <div class="suggestions">
        <a v-for="item in group.items" :key="item.slug" :href="detailLink(item)">
          <picture :class="{ 'hainei-media': !item.project }"><img :src="picture(item)" :alt="translate(item.name)" loading="lazy"/></picture>
          <strong>{{ translate(item.name) }}</strong>
          <span v-if="item.basicNumbers.length">{{ numberLabel(item) }}</span>
          <span>{{ translate(item.usage) }}</span>
          <em>{{ item.referenceOnly ? '查看分类' : isService(item.category) ? '查看服务' : '查看规格' }}　›</em>
        </a>
      </div>
    </div>
    <a v-if="!keyword && !guides.length" href="/hainei/" class="guide-head">海内产品目录　›</a>
  </section>
</template>

<script setup lang="ts">
import { translate } from "@/presentation";
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import ncl from '../../../common/ncl.json';

const props = defineProps<{ keyword?: string; home?: boolean; directory?: boolean }>();
const target = computed(() => props.keyword ? '/hainei/?q=' + encodeURIComponent(props.keyword) : '/hainei/?all=1');
type Guide = { slug: string; name: string; category: string; basicNumbers: string[]; usage: string; search: string; project?: boolean; referenceOnly?: boolean };
const classes: Record<string, string> = ncl.classes;
const classCodes = Object.keys(classes).sort();
const label = (code: string) => code + ' ' + translate(classes[code]);
const numberLabel = (item: Guide) => item.basicNumbers.join(' · ');
const isService = (code: string) => Number(code) > 34;
const categoryLink = (code: string) => isService(code) ? '/hainei/?group=' + code + '#services' : '/hainei/?category=' + code;
const detailLink = (item: Guide) => item.project ? '/hainei/#services/' + item.slug
  : (isService(item.category) ? '/hainei/?service=' : '/hainei/?product=') + item.slug;
const picture = (item: Guide) => item.project ? '/hainei/assets/studio.webp'
  : (isService(item.category) ? '/hainei/assets/services/' : '/hainei/assets/products/') + item.slug + '.webp';
const active = ref('');
const featured = ['towels', 'furniture', 'coffee-makers', 'music-boxes', 'air-purifiers'];
const guides = shallowRef<Guide[]>([]);
const serviceGuides = shallowRef<Guide[]>([]);
const allGuides = computed(() => [...guides.value, ...serviceGuides.value]);
const categories = computed(() => classCodes.filter(code => allGuides.value.some(item => item.category === code)));
const directorySections = computed(() => [false, true].map(service => {
  const codes = classCodes.filter(code => isService(code) === service);
  return {
    title: service ? '服务 · 35–45' : '产品 · 01–34',
    href: service ? '/hainei/#services' : target.value, codes,
  };
}));
const directoryGroups = computed(() => categories.value.map(code => ({
  code, items: allGuides.value.filter(row => row.category === code),
})));
function search(items: Guide[], term: string) {
  const number = term.match(/^(?:ncl|class|第)?\s*(\d{1,2}|\d{6})\s*[类類]?$/)?.[1];
  if (number) return items.filter(item => number.length === 6
    ? item.basicNumbers.includes(number) : item.category === number.padStart(2, '0'));
  return /^\d+$/.test(term) ? [] : items.filter(item => item.search.includes(term));
}
const matches = computed(() => {
  if (props.directory) return [];
  const term = props.keyword?.trim().toLowerCase();
  if (term) return search(guides.value, term);
  return featured.flatMap(slug => guides.value.filter(row => row.slug === slug));
});
const sections = computed(() => {
  if (!props.home) {
    const results = matches.value.length ? [{
      title: props.keyword ? '相关产品' : '海内精选', href: target.value,
      label: props.keyword ? translate("查看 {0} 项", matches.value.length) : '全部产品',
      items: matches.value.slice(0, 5)
    }] : [];
    const term = props.keyword?.trim().toLowerCase();
    if (term) {
      const services = search(serviceGuides.value, term);
      if (services.length) results.push({
        title: '相关服务', href: '/hainei/?sq=' + encodeURIComponent(term) + '#services',
        label: translate("查看 {0} 项", services.length), items: services.slice(0, 5)
      });
    }
    return results;
  }
  const picked = new Set(matches.value.slice(0, 4).map(row => row.slug));
  return ['24', '20', '26', '11'].map(code => ({
    title: label(code), href: categoryLink(code), label: '更多产品',
    items: guides.value.filter(row => row.category === code && !picked.has(row.slug)).slice(0, 5)
  })).filter(group => group.items.length);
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
    if (feed?.version !== 2 || feed.nclVersion !== ncl.version || feed.kind !== 'selection-guide') return;
    function parse(rows: unknown, service: boolean, project = false): Guide[] {
      if (!Array.isArray(rows)) return [];
      return rows.flatMap(row => {
        const slug = project ? row?.id : row?.slug;
        const name = service ? row?.name : row?.store_name;
        const usage = project ? row?.description : service ? row?.usage : row?.store_info;
        if (typeof slug !== 'string' || !/^[a-z0-9-]+$/.test(slug) ||
            typeof name !== 'string' || typeof usage !== 'string') return [];
        const { category, basicNumbers } = row;
        if (!classCodes.includes(category) || isService(category) !== service || !Array.isArray(basicNumbers)
          || !basicNumbers.every(code => typeof code === 'string' && /^\d{6}$/.test(code) && code.startsWith(category))) return [];
        if (!service && ![row.selection, row.keyword, row.spec_fields].every(Array.isArray)) return [];
        const fields = service ? [] : [...row.selection, ...row.keyword, ...row.spec_fields];
        const search = ["海内" + name, name, classes[category], usage, ...fields].flatMap(text => [text, ...(window.haineiMessages?.[text] || [])]).join(' ').toLowerCase();
        return [{ slug, name, usage, category, basicNumbers, search, project, referenceOnly: row.referenceOnly === true }];
      });
    }
    guides.value = parse(feed.list, false);
    serviceGuides.value = [...parse(feed.serviceGuides, true), ...parse(feed.services, true, true)];
  } catch {
    // A failed editorial index must not block the ordinary commerce API.
  }
});
</script>

<style scoped>
.hainei {margin-bottom: 22px; font: 16px/1.55 Hainei, "Source Han Serif SC", serif; color: #221f1e; --accent:#da3524}
.class-index {display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:1px;background:#eee;margin-bottom:14px}
.class-index a {background:white;padding:10px;font-size:14px}
.class-index a:hover {color:var(--accent)}
small {font:12px/1.6 Arial,sans-serif;color:#74665c;overflow-wrap:anywhere}
.directory {display:grid;gap:12px;margin-top:12px}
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
.categories {overflow-y:auto;grid-auto-rows:minmax(39px,auto);width: var(--rail); background: #41403e; color: white; display: grid; padding: 9px 0; flex: none}
.categories a {line-height:1.25; padding: 4px 18px; display:flex; justify-content: space-between; align-items:center; font-size: 15px}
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
.highlights strong {text-align:center; overflow-wrap:anywhere; padding-inline:5px; font-weight:normal; margin-top:8px}
.highlights a:hover strong {color:var(--accent)}
.highlights-title {background:#d73524;color:white;gap:6px}
.highlights h2 {font-size:28px; font-weight:normal}
.highlights-title span {font-size:14px; margin-top:14px; border:1px solid #fffb; padding:5px 14px}
.guide-head {display: flex; gap: 16px; align-items: baseline; padding: 22px 0 12px}
.guide-head a {margin-left:auto; font-size:14px}
.guide-head h2 {font-size: 25px;font-weight:normal}
.guide-head a:hover,.subcategories a:hover,.suggestions a:hover strong {color:var(--accent)}
.suggestions {display:grid; grid-template-columns:repeat(5,minmax(0,1fr));gap:14px}
.suggestions img, .subcategories img {width:100%; aspect-ratio:1; object-fit:cover}
.suggestions a {background:white; display:flex; flex-direction:column; min-width:0; transition:box-shadow .2s}
.suggestions a:hover {box-shadow: 0 3px 18px #0002}
.suggestions strong,.suggestions span,.suggestions em {margin: 0 14px}
.suggestions strong {font-weight:normal;margin-top:12px;font-size:18px}
.suggestions span {color:#65615f; margin-block:4px 10px; font-size:14px; line-height:1.6}
.suggestions em {color:var(--accent);font-size:14px;font-style:normal;margin-top:auto;margin-bottom:14px}
@media(max-width:950px) {
  .highlights {grid-template-columns:154px repeat(4,minmax(0,1fr))}
  .stage {height:365px;--rail:154px}
  .categories {grid-auto-rows:minmax(35px,auto)}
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
  .categories {width:100%; max-height:153px; grid-template-columns:repeat(auto-fit,minmax(115px,1fr));background:white; color:#252321; padding:6px}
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
