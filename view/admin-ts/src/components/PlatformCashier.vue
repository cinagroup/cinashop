<template>
  <section v-if="canList || canCode" class="cashier" aria-label="平台线下收银">
    <h2>平台线下收银</h2>
    <p>收款方为平台。此处独立查询，不计入供应商订单统计。</p>
    <form v-if="canList" @submit.prevent="search">
      <label>消费订单号 <input v-model.trim="filters.order_id" maxlength="32" :disabled="busy" /></label>
      <label>用户昵称 <input v-model.trim="filters.name" maxlength="64" :disabled="busy" /></label>
      <label>创建日期（北京时间）<input v-model="filters.add_time" type="date" :disabled="busy" /></label>
      <button type="submit" :disabled="busy">核对平台收银记录</button>
    </form>
    <div class="actions">
      <template v-if="canCode">
        <button type="button" :disabled="busy" @click="show(0)">查看平台收银码</button>
        <button type="button" :disabled="busy" @click="show(1)">查看平台收银海报</button>
      </template>
      <button v-if="busy || result || image || error" type="button" @click="clear">{{ busy ? '取消' : '收起' }}</button>
    </div>
    <p v-if="busy" role="status">正在核对平台收银…</p>
    <p v-else-if="error" role="alert">无法核对平台收银，请检查权限、查询条件和收银配置。</p>
    <div v-else-if="result && canList" class="records">
      <p role="status">原标记已付 {{ result.count }} 条。请以收款凭据的核验结果为准。</p>
      <table v-if="result.list.length">
        <thead><tr><th>消费订单号</th><th>昵称</th><th>创建时间</th><th>原价（元）</th><th>折扣（元）</th><th>应付（元）</th><th>核验结果</th></tr></thead>
        <tbody><tr v-for="row in result.list" :key="row.id">
          <td>{{ row.order_id }}</td><td>{{ row.nickname }}</td><td>{{ offlineTime(row.add_time) }}</td>
          <td>{{ row.money ?? '—' }}</td><td>{{ row.true_price ?? '—' }}</td><td>{{ row.pay_price ?? '—' }}</td>
          <td>{{ offlineStateLabel(row) }}</td>
        </tr></tbody>
      </table>
      <div v-if="result.count > 20" class="actions">
        <button type="button" :disabled="result.page === 1" @click="load(result.page-1)">上一页</button>
        第 {{ result.page }} 页
        <button type="button" :disabled="result.page*20 >= result.count || result.page >= 10000" @click="load(result.page+1)">下一页</button>
      </div>
    </div>
    <div v-else-if="image && canCode">
      <p>扫码进入平台收银台。此码不能作为付款凭据。</p>
      <div class="images">
        <figure><img :src="image.wechat" alt="平台 H5 收银" /><figcaption>H5 收银台</figcaption></figure>
        <figure v-if="image.routine"><img :src="image.routine" alt="平台小程序收银" /><figcaption>小程序收银台</figcaption></figure>
        <p v-else>{{ image.routineStatus === 'not_configured' ? '未配置小程序收银码' : '小程序收银码暂不可用' }}</p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { cashierAllowed, platformRecords, platformScan } from '@/api/platformCashier';
import { offlineStateLabel, offlineTime } from '@/utils/offlineOrderRead';

const auth = useAuthStore();
const allowed = (action:'list'|'code') => !!auth.token && auth.userInfo?.division_id === 0 &&
  cashierAllowed(action,auth.userInfo.level,auth.uniqueAuth);
const canList = computed(()=>allowed('list')), canCode = computed(()=>allowed('code'));
const filters = reactive({order_id:'', name:'', add_time:''});
const busy = ref(false), error = ref(false);
const result = ref<Awaited<ReturnType<typeof platformRecords>>>();
const image = ref<Awaited<ReturnType<typeof platformScan>>>();
let active: AbortController | undefined;
function clear() {
  active?.abort();
  active = undefined;
  busy.value = error.value = false;
  image.value = result.value = undefined;
}
async function run(action:'list'|'code', work:(signal:AbortSignal)=>Promise<void>) {
  if (busy.value || !allowed(action)) return;
  clear();
  active = new AbortController();
  const {signal} = active;
  busy.value = true;
  try { await work(signal); }
  catch { if (!signal.aborted) error.value = true; }
  finally { if (!signal.aborted) busy.value = false; }
}
function load(page:number) {
  return run('list', async signal => {
    const data = await platformRecords(filters,page,signal);
    if (!signal.aborted) result.value = data;
  });
}
function search() { return load(1); }
function show(type:0|1) {
  return run('code', async signal => {
    const data = await platformScan(type,signal);
    if (!signal.aborted) image.value = data;
  });
}
watch([filters,()=>auth.userInfo,()=>auth.uniqueAuth,()=>auth.token], clear, {deep:true, flush:'sync'});
onBeforeUnmount(clear);
</script>

<style scoped>
.cashier { padding: 20px; background: var(--el-bg-color); border: 1px solid var(--el-border-color-light); border-radius: 6px }
h2 { font-size: 16px; margin: 0 }
form, .actions, .images { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 12px }
input, button { padding: 6px 10px; border: 1px solid var(--el-border-color); border-radius: 4px; color: inherit; background: var(--el-bg-color) }
button:not(:disabled) { cursor: pointer; color: var(--el-color-primary) }
button:disabled { opacity: .55 }
.records { overflow: auto }
table { min-width: 760px; width: 100%; border-collapse: collapse }
td, th { text-align: left; padding: 8px; border-bottom: 1px solid var(--el-border-color-light); overflow-wrap: anywhere }
figure { margin: 0; text-align: center; max-width: 100% }
img { width: 260px; max-width: 100% }
</style>
