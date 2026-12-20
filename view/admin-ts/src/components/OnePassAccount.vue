<template>
  <section v-if="canReadAccount || canReadDump || canReadMeals" class="one-pass-account" aria-label="一号通服务">
    <strong>一号通服务</strong>
    <button v-if="canReadAccount" :disabled="busy" type="button" @click="load('account')">查看平台账号与用量</button>
    <button v-if="canReadDump" :disabled="busy" type="button" @click="load('dumpOpen')">核对面单开通状态</button>
    <div v-if="canReadMeals">
      <button v-for="(label, kind) in services" :key="kind" :disabled="busy" type="button"
        @click="load(kind)">{{ label }}套餐</button>
    </div>
    <button v-if="busy || account || meals || open !== null || error" type="button" @click="clear">{{ busy ? '取消' : '收起' }}</button>
    <p v-if="busy" role="status">正在查询…</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="open !== null" role="status">{{ open ? '电子面单已开通，已填写部分或全部发件设置。' : '电子面单未开通或尚未填写发件设置。' }}</p>
    <div v-else-if="meals">
      <p role="status">{{ meals.label }}套餐 · {{ meals.rows.length }} 项</p>
      <table v-if="meals.rows.length">
        <thead><tr><th>套餐名称</th><th>数量</th><th>价格（元）</th></tr></thead>
        <tbody><tr v-for="item in meals.rows" :key="item.id">
          <th>{{ item.title }}</th><td>{{ item.num }}</td><td>{{ item.price }}</td>
        </tr></tbody>
      </table>
    </div>
    <div v-else-if="account">
      <p>账号 {{ account.account }} · 绑定手机 {{ account.phone || '未绑定' }} · 累计消费 {{ account.consume }}</p>
      <table>
        <thead><tr><th>服务</th><th>状态</th><th>总量</th><th>余量</th></tr></thead>
        <tbody><tr v-for="(label, key) in labels" :key="key">
          <th>{{ label }}</th><td>{{ account[key].open ? '已开通' : '未开通' }}</td>
          <td>{{ account[key].num }}</td><td>{{ account[key].surp }}</td>
        </tr></tbody>
      </table>
      <p v-if="account.sms.sign">短信签名 {{ account.sms.sign }}</p>
    </div>
  </section>
  <OnePassActivation />
  <OnePassExpressSetup />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import OnePassExpressSetup from './OnePassExpressSetup.vue';
import OnePassActivation from './OnePassActivation.vue';
import { serviceMeals, services } from '@/api/onePassMeals';
import { serviceAccount, serviceDumpOpen } from '@/api/onePassAccount';

const auth = useAuthStore(), route = useRoute();
const labels = { sms: '短信', query: '物流查询', dump: '电子面单', copy: '商品复制' };
const can = (...keys: string[]) => auth.userInfo?.level === 0 ||
  ['express.manage', 'waybill.manage', ...keys].every(key => auth.uniqueAuth.includes(key));
const canReadAccount = computed(() => can('serve_account.view', 'sms_account.view', 'notification.manage')
  || can('serve_account.view', 'sms_account.view', 'notification.view'));
const canReadDump = computed(() => can('serve_dump.view'));
const canReadMeals = computed(() => can('serve_meals.view'));
const meals = ref<{ label: string; rows: Awaited<ReturnType<typeof serviceMeals>> } | null>(null);
const account = ref<Awaited<ReturnType<typeof serviceAccount>> | null>(null);
const busy = ref(false), open = ref<boolean | null>(null), error = ref('');
let active: AbortController | undefined;

function clear() {
  active?.abort();
  active = undefined;
  account.value = null;
  meals.value = null;
  open.value = null;
  busy.value = false;
  error.value = '';
}
async function load(kind: 'account' | 'dumpOpen' | keyof typeof services) {
  if (busy.value || !(kind === 'dumpOpen' ? canReadDump.value : kind === 'account' ? canReadAccount.value : canReadMeals.value)) return;
  clear();
  active = new AbortController();
  const { signal } = active;
  busy.value = true;
  try {
    if (kind === 'dumpOpen') {
      const result = await serviceDumpOpen(signal);
      if (!signal.aborted) open.value = result;
    } else if (kind === 'account') {
      const result = await serviceAccount(signal);
      if (!signal.aborted) account.value = result;
    } else {
      const rows = await serviceMeals(kind, signal);
      if (!signal.aborted) meals.value = { label: services[kind], rows };
    }
  } catch {
    if (!signal.aborted) error.value = '查询失败，请核对账号配置与权限后重试。';
  } finally {
    if (!signal.aborted) busy.value = false;
  }
}
watch(() => [auth.token, auth.userInfo, auth.uniqueAuth, route.fullPath], clear, { deep: true, flush: 'sync' });
onBeforeUnmount(clear);
</script>

<style scoped>
.one-pass-account { padding: 12px 0; overflow-wrap: anywhere }
button { margin: 4px 0 4px 12px; padding: 6px 12px; cursor: pointer }
table { width: min(100%, 620px); border-collapse: collapse; table-layout: fixed }
th, td { text-align: left; padding: 6px; border-bottom: 1px solid var(--el-border-color-lighter) }
</style>
