<template>
  <section v-if="allowed" aria-label="一号通服务开通">
    <template v-if="!selected">
      <button type="button" @click="choose('query')">开通物流查询</button>
      <button v-if="copyAllowed" type="button" @click="choose('copy')">开通商品复制</button>
    </template>
    <template v-else>
      <p>将为平台一号通账号开通{{ label }}服务。请先核对账号和服务条款。本操作不会购买套餐。</p>
      <button type="button" :disabled="busy" @click="submit">
        {{ id ? '使用原编号核对并重试' : '确认开通' + label }}
      </button>
      <button v-if="!id" type="button" @click="clear">取消开通</button>
      <p v-else>请求编号 {{ id }}</p>
    </template>
    <p role="status">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { openService, type Target } from '@/api/onePassActivation';

const auth = useAuthStore(), route = useRoute();
const can = (...keys: string[]) => !!auth.userInfo && !!auth.token && getToken() === auth.token &&
  (auth.userInfo.level === 0 || ['express.manage', 'waybill.manage', 'serve_open.manage', ...keys]
    .every(key => auth.uniqueAuth.includes(key)));
const allowed = computed(() => can());
const copyAllowed = computed(() => can('product.manage', 'product_collect.manage'));
const selected = ref<Target>();
const label = computed(() => selected.value === 'copy' ? '商品复制' : '物流查询');
const message = ref(''), id = ref(''), busy = ref(false);
let active: AbortController | undefined;

function clear() {
  active?.abort();
  active = undefined;
  selected.value = undefined;
  busy.value = false;
  message.value = id.value = '';
}
function choose(target: Target) {
  if (selected.value || !can() || (target === 'copy' && !copyAllowed.value)) return;
  message.value = '';
  selected.value = target;
}
async function submit() {
  if (!selected.value || busy.value || !can() || (selected.value === 'copy' && !copyAllowed.value)) return;
  const request = new AbortController();
  id.value ||= crypto.randomUUID();
  active = request;
  busy.value = true;
  message.value = '正在核对服务状态…';
  try {
    await openService(selected.value, id.value, request.signal);
    if (request.signal.aborted) return;
    message.value = label.value + '已开通。请求编号 ' + id.value;
    selected.value = undefined;
    id.value = '';
  } catch {
    if (!request.signal.aborted) message.value = '未确认开通结果。重试会核对服务状态，原请求未送达时会提交。';
  } finally {
    if (active === request) { active = undefined; busy.value = false; }
  }
}
watch(() => [auth.token, auth.userInfo, auth.uniqueAuth, route.fullPath], clear, { deep: true, flush: 'sync' });
onBeforeUnmount(clear);
</script>

<style scoped>
section { margin:12px 0; overflow-wrap:anywhere; }
button { margin:4px 12px 4px 0; padding:6px 12px; cursor:pointer; }
p { margin:6px 0; }
</style>
