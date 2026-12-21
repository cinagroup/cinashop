<template>
  <details v-if="allowed" @toggle="toggle">
    <summary>开通电子面单并保存发件资料</summary>
    <p>请先核对平台一号通账号和服务条款。已开通时只更新配置。此处不会开启发货开关、购买套餐或试打面单。</p>
    <form v-if="expanded" autocomplete="off" @submit.prevent="submit">
      <fieldset :disabled="busy">
        <label>快递公司编码<input v-model="draft.com" maxlength="50" required /></label>
        <label>面单模板 ID<input v-model="draft.temp_id" maxlength="255" required /></label>
        <label>云打印机编号<input v-model="draft.siid" maxlength="50" placeholder="10 至 50 位字母或数字" required /></label>
        <label>发件人<input v-model="draft.to_name" maxlength="128" required /></label>
        <label>发件手机<input v-model="draft.to_tel" type="tel" maxlength="11" required /></label>
        <label>发件地址<input v-model="draft.to_address" maxlength="255" required /></label>
        <label>原请求编号（首次请留空）<input v-model="recovery" maxlength="36" /></label>
        <label><input v-model="confirmed" type="checkbox" />确认开通并覆盖平台发件配置</label>
        <button :disabled="!confirmed || !valid">{{ requestId || recovery ? '按原编号核对并重试' : '确认开通并保存' }}</button>
      </fieldset>
    </form>
    <p v-if="requestId">请保留请求编号 {{ requestId }}，核对时需使用同一账号和相同资料。</p>
    <p role="status">{{ message }}</p>
  </details>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { getToken } from '@/utils/auth';
import { setupExpress, type Sender } from '@/api/onePassExpressSetup';

const auth = useAuthStore(), route = useRoute();
const permissions = ['serve_express_open.manage', 'serve_open.manage', 'serve_dump.view', 'serve_templates.view',
  'express.manage', 'waybill.manage', 'config.manage'];
const can = () => !!auth.token && auth.token === getToken() && !!auth.userInfo &&
  (auth.userInfo.level === 0 || permissions.every(key => auth.uniqueAuth.includes(key)));
const allowed = computed(can);
const expanded = ref(false);
function toggle(event: Event) {
  expanded.value = can() && (event.currentTarget as HTMLDetailsElement).open;
}
const empty = (): Sender => ({ com:'', temp_id:'', siid:'', to_name:'', to_tel:'', to_address:'' });
const draft = reactive(empty());
const busy = ref(false), confirmed = ref(false), requestId = ref(''), recovery = ref(''), message = ref('');
const valid = computed(() => Object.values(draft).every(s => s && s === s.trim() && !/^[\[{"\]]|[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(s)) &&
  /^[A-Za-z0-9_-]{1,50}$/u.test(draft.com) && /^[A-Za-z0-9_.:-]{1,255}$/u.test(draft.temp_id) &&
  /^[A-Za-z0-9]{10,50}$/u.test(draft.siid) && /^1[3-9]\d{9}$/u.test(draft.to_tel) &&
  draft.to_name.length <= 128 && draft.to_address.length <= 255 &&
  (!recovery.value || /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(recovery.value)));
let active: AbortController | undefined;
function clear() {
  active?.abort();
  active = undefined;
  busy.value = confirmed.value = false;
  requestId.value = recovery.value = message.value = '';
  Object.assign(draft, empty());
}
watch([draft, recovery], () => {
  confirmed.value = false;
  if (requestId.value) {
    message.value = '资料已变化。原请求 ' + requestId.value + ' 如未确认，请填回原编号和原资料核对。';
    requestId.value = '';
  }
}, { flush:'sync' });
watch(() => [auth.token, auth.userInfo, auth.uniqueAuth, route.fullPath], clear, { deep:true, flush:'sync' });
onBeforeUnmount(clear);

async function submit() {
  if (!expanded.value || busy.value || !confirmed.value || !valid.value || !can()) return;
  const request = active = new AbortController();
  const id = requestId.value ||= recovery.value || crypto.randomUUID();
  busy.value = true;
  message.value = '正在核对面单服务和模板…';
  try {
    const cache = await setupExpress(draft, id, request.signal);
    if (request.signal.aborted) return;
    if (cache === 'pending') message.value = '已开通并保存。缓存刷新失败，请按原编号重试。';
    else {
      clear();
      message.value = '已开通并保存发件资料。请求编号 ' + id;
    }
  } catch {
    if (!request.signal.aborted) message.value = '未确认保存结果。请核对账号、公司和模板，按原编号重试。';
  } finally {
    if (active === request) { active = undefined; busy.value = false; }
  }
}
</script>
<style scoped>
details { margin:12px 0; overflow-wrap:anywhere; }
summary,button { cursor:pointer; }
fieldset { display:grid; gap:10px; max-width:36rem; padding:12px; }
label { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
input:not([type=checkbox]) { flex:1; min-width:10rem; padding:6px; }
button { padding:8px; }
</style>
