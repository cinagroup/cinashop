<template>
  <details class="usage" @toggle="toggle">
    <summary>一号通物流消费记录</summary>
    <form @submit.prevent="query(1)">
      <select :value="kind" @change="kind = field($event) === '3' ? 3 : 2" aria-label="服务类型">
        <option :value="2">电子面单打印</option>
        <option :value="3">物流查询</option>
      </select>
      <input v-if="kind===3" :value="number" @input="number = field($event).trim()" required maxlength="64" pattern="[a-zA-Z0-9_\-]{5,64}"
        aria-label="快递单号" placeholder="输入完整快递单号" autocomplete="off" />
      <label>开始日期 <input aria-label="开始日期" :value="start" @input="start = field($event)" type="date" :required="!!end" /></label>
      <label>结束日期 <input aria-label="结束日期" :value="end" @input="end = field($event)" type="date" :required="!!start" :min="start" /></label>
      <button :disabled="busy">{{ busy ? '查询中…' : '查询记录' }}</button>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="result">
      <table v-if="result.list.length">
        <thead><tr><th>记录时间</th><th>物流公司编码</th><th>单号尾号</th><th>结果</th></tr></thead>
        <tbody><tr v-for="(entry,index) in result.list" :key="index">
          <td>{{ entry.add_time }}</td><td>{{ entry.code }}</td><td>{{ entry.number_tail }}</td><td>{{ entry.status }}</td>
        </tr></tbody>
      </table>
      <p v-else>未查到记录</p>
      <footer>
        共 {{ result.count }} 条 · 第 {{ result.page }} 页
        <button :disabled="result.page===1" @click="query(result.page-1)">上一页</button>
        <button :disabled="result.page*result.limit>=result.count || result.page*result.limit>10000"
          @click="query(result.page+1)">下一页</button>
      </footer>
    </template>
  </details>
</template>
<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { useRoute } from 'vue-router';
import { getUsage, type UsagePage } from '@/api/onePassUsage';

const auth = useAuthStore(), route = useRoute();
const kind = ref<2 | 3>(2), number = ref(''), start = ref(''), end = ref('');
const result = ref<UsagePage>(), busy = ref(false), error = ref('');
let controller: AbortController | undefined;
function field(event: Event) {
  return (event.target as HTMLInputElement | HTMLSelectElement).value;
}
function reset() {
  controller?.abort();
  controller = undefined;
  result.value = undefined;
  busy.value = false;
  error.value = '';
}
function clear() {
  reset();
  number.value = start.value = end.value = '';
}
function toggle(event: Event) {
  if (!(event.target as HTMLDetailsElement).open) clear();
}
watch([number, start, end],reset,{ flush:'sync' });
watch([kind, () => auth.token, () => auth.userInfo?.id, () => auth.uniqueAuth.join(','), () => route.fullPath],clear,{ flush:'sync' });
onBeforeUnmount(clear);
async function query(page: number) {
  if (busy.value) return;
  reset();
  const current = controller = new AbortController();
  busy.value = true;
  try {
    const data = await getUsage({ type:kind.value, page, limit:20,
      ...(kind.value === 3 ? {num:number.value} : {}),
      ...(start.value && end.value ? {created_at:start.value+' 00:00:00|'+end.value+' 23:59:59'} : {}),
    },current.signal);
    if (!current.signal.aborted) result.value = data;
  } catch {
    if (!current.signal.aborted) error.value = '未能读取记录，请核对查询条件和平台服务权限。';
  } finally { if (!current.signal.aborted) busy.value = false; }
}
</script>
<style scoped>
.usage{margin:12px 0;padding:14px;border:1px solid #d6dce4;border-radius:8px}
summary{cursor:pointer;font-weight:600}
form,footer{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px}
table{width:100%;margin-top:14px;border-collapse:collapse;text-align:left}
th,td{padding:8px;border-bottom:1px solid #e4e7ed}
input,select,button{padding:6px 10px}
[role=alert]{color:#ac2b25}
</style>
