<template>
  <details v-if="canTemplates || canPrices">
    <summary>短信公共模板与套餐报价</summary>
    <div class="controls">
      <template v-if="canTemplates">
        <label>拥有状态
          <select v-model="owned" :disabled="busy">
            <option value="">全部</option>
            <option value="1">已拥有</option>
            <option value="0">未拥有</option>
          </select>
        </label>
        <button type="button" :disabled="busy" @click="load('templates')">查询公共模板</button>
      </template>
      <button v-if="canPrices" type="button" :disabled="busy" @click="load('prices')">查询短信套餐报价</button>
    </div>
    <p role="status">{{ message }}</p>
    <template v-if="result && selected">
      <ul>
        <li v-for="item in result.data" :key="item.id">
          <template v-if="'templateid' in item">
            <strong>{{ item.title }}</strong> · {{ item.templateid }} · {{ item.type || '其他' }}
            · {{ item.status ? '正常' : '锁定' }} · {{ item.is_have ? '已拥有' : '未拥有' }}
            <p>{{ item.content }}</p>
          </template>
          <template v-else>套餐 {{ item.id }} · {{ item.num }} 条 · ¥{{ item.price }}</template>
        </li>
      </ul>
      <div class="controls">
        <button type="button" :disabled="result.page <= 1" @click="load(selected,result.page-1)">上一页</button>
        第 {{ result.page }} 页，共 {{ result.count }} 项
        <button type="button" :disabled="result.page * result.limit >= result.count || result.page >= 5001"
          @click="load(selected,result.page+1)">下一页</button>
      </div>
    </template>
  </details>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { loadSmsCatalog, type Catalog, type Owned, type Page } from '@/api/legacySmsCatalog';

const auth = useAuthStore(), route = useRoute();
const can = (kind:Catalog) => !!auth.token && auth.token === getToken() && !!auth.userInfo &&
  (auth.userInfo.level === 0 || (auth.uniqueAuth.includes(kind === 'templates' ? 'sms_public_templates.view' : 'sms_price.view') &&
    (auth.uniqueAuth.includes('notification.view') || auth.uniqueAuth.includes('notification.manage'))));
const canTemplates = computed(()=>can('templates')), canPrices = computed(()=>can('prices'));
const owned = ref<Owned>(''), selected = ref<Catalog>(), result = ref<Page>();
const message = ref(''), busy = ref(false);
let active: AbortController | undefined;
function clear() {
  active?.abort();
  active = undefined;
  selected.value = undefined;
  result.value = undefined;
  busy.value = false;
  message.value = '';
}
function reset() {
  clear();
  owned.value = '';
}
watch(owned,clear,{flush:'sync'});
watch(()=>[auth.token,auth.userInfo,auth.uniqueAuth,route.fullPath],reset,{deep:true,flush:'sync'});
onBeforeUnmount(reset);

async function load(kind:Catalog,page=1) {
  if (busy.value || !can(kind) || !Number.isInteger(page) || page<1 || page>5001) return;
  clear();
  const request = active = new AbortController();
  busy.value = true;
  message.value = '正在查询…';
  try {
    const response = await loadSmsCatalog(kind,page,owned.value,request.signal);
    if (request.signal.aborted || !can(kind)) return;
    result.value = response;
    selected.value = kind;
    message.value = !response.data.length ? '当前页没有记录。' : kind === 'prices' ? '仅展示报价，不会购买套餐。' : '公共短信模板';
  } catch {
    if (!request.signal.aborted) message.value = '查询失败，请核对旧短信目录账号配置或稍后重试。';
  } finally {
    if (active===request) { active = undefined; busy.value = false; }
  }
}
</script>
<style scoped>
details { margin:12px 0; overflow-wrap:anywhere; }
summary,button { cursor:pointer; }
.controls { display:flex; align-items:center; flex-wrap:wrap; gap:12px; margin:10px 0; }
li { margin-bottom:8px; }
p { margin:4px 0; }
button,select { padding:6px; }
</style>
